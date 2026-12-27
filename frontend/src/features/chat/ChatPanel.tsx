import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChatSessionItem,
  ContextMetadata,
  createSession,
  deleteSession,
  getChatHistory,
  listSessions,
  sendMessage,
} from "../../services/api";
import { Message } from "../../types/chat";
import MessageBubble from "./MessageBubble";
import { tts } from "../accessibility/TTSEngine";
import VoiceInputButton from "../../components/VoiceInputButton";

interface ChatPanelProps {
  messages: Message[];
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  text: string;
  setText: React.Dispatch<React.SetStateAction<string>>;
  loading: boolean;
  setLoading: React.Dispatch<React.SetStateAction<boolean>>;
  currentEmotion?: string | null;
  activeSessionId: string | null;
  setActiveSessionId: (id: string | null) => void;
  onSendToCaretaker?: (text: string) => void;
  sendSource?: string;
}

const EMOTION_ICONS: Record<string, string> = {
  happy: "😊",
  sad: "😢",
  pain: "😣",
  fear: "😰",
  tired: "😴",
  neutral: "😐",
};

const TREND_LABELS: Record<string, { label: string; color: string }> = {
  stable: { label: "STABLE", color: "#6f8d42" },
  improving: { label: "IMPROVING", color: "#4d7c2b" },
  declining: { label: "DECLINING", color: "#c93832" },
};

export default function ChatPanel({
  messages,
  setMessages,
  text,
  setText,
  loading,
  setLoading,
  currentEmotion,
  activeSessionId,
  setActiveSessionId,
  onSendToCaretaker,
}: ChatPanelProps) {
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const [contextMeta, setContextMeta] = useState<ContextMetadata | null>(null);
  const [sessions, setSessions] = useState<ChatSessionItem[]>([]);
  const textRef = useRef(text);
  const loadingRef = useRef(loading);
  const sessionRef = useRef(activeSessionId);

  useEffect(() => {
    textRef.current = text;
  }, [text]);
  useEffect(() => {
    loadingRef.current = loading;
  }, [loading]);
  useEffect(() => {
    sessionRef.current = activeSessionId;
  }, [activeSessionId]);

  const loadSessions = useCallback(async () => {
    try {
      const res = await listSessions();
      setSessions(res.data);
    } catch {
      // Ignore if offline
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const loadSessionHistory = async (sid: string) => {
    setActiveSessionId(sid);
    try {
      const res = await getChatHistory(sid, 100);
      setMessages(
        res.data.length
          ? res.data.map((m) => ({ from: m.role === "user" ? "user" : "bot", text: m.content }))
          : [{ from: "bot", text: "New conversation started. How can I help you today?" }],
      );
    } catch {
      // Ignore
    }
  };

  const handleNewSession = async () => {
    try {
      const res = await createSession(`Chat ${new Date().toLocaleTimeString()}`);
      setSessions((prev) => [res.data, ...prev]);
      setActiveSessionId(res.data.id);
      setMessages([{ from: "bot", text: "Started a new conversation. How can I help you?" }]);
    } catch {
      setActiveSessionId(null);
    }
  };

  const handleDeleteSession = async () => {
    if (!activeSessionId) return;
    try {
      await deleteSession(activeSessionId);
      setSessions((prev) => prev.filter((s) => s.id !== activeSessionId));
      setActiveSessionId(null);
      setMessages([{ from: "bot", text: "Conversation deleted. Ready for a new chat." }]);
    } catch {
      // Ignore
    }
  };

  const send = useCallback(
    async (overrideText?: string, source = "text") => {
      const content = (overrideText ?? textRef.current).trim();
      if (!content || loadingRef.current) return;

      setMessages((m) => [...m, { from: "user", text: content }]);
      if (!overrideText) setText("");
      setLoading(true);

      try {
        const res = await sendMessage(content, currentEmotion, undefined, sessionRef.current, source);
        const reply = res.data.reply;
        setMessages((m) => [...m, { from: "bot", text: reply }]);

        if (res.data.session_id && res.data.session_id !== sessionRef.current) {
          setActiveSessionId(res.data.session_id);
          loadSessions();
        }
        if (res.data.context) {
          setContextMeta(res.data.context);
        }
        tts.speak(reply);
      } catch {
        const errorMsg =
          "Could not reach Omega AI backend. You can still use Quick Phrases, Voice Output, and Emergency Alerts.";
        setMessages((m) => [...m, { from: "bot", text: errorMsg }]);
        tts.speak(errorMsg);
      } finally {
        setLoading(false);
      }
    },
    [currentEmotion, loadSessions, setActiveSessionId, setLoading, setMessages, setText],
  );

  useEffect(() => {
    const handleCustomSend = (e: Event) => {
      const detail = (e as CustomEvent<{ text?: string; source?: string }>).detail;
      send(detail?.text, detail?.source || "keyboard");
    };
    document.addEventListener("custom_send_chat", handleCustomSend);
    return () => document.removeEventListener("custom_send_chat", handleCustomSend);
  }, [send]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const emotionIcon = currentEmotion ? EMOTION_ICONS[currentEmotion] || "❓" : null;
  const trendInfo = contextMeta ? TREND_LABELS[contextMeta.emotion_trend] || TREND_LABELS.stable : null;

  return (
    <main className="left-panel">
      <div className="chat-toolbar">
        <div className="session-controls">
          <select
            value={activeSessionId || ""}
            onChange={(e) => (e.target.value ? loadSessionHistory(e.target.value) : handleNewSession())}
            className="session-select"
            aria-label="Conversation session"
          >
            <option value="">Active Session</option>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
          <button type="button" className="icon-action-btn" onClick={handleNewSession}>
            + NEW
          </button>
          {activeSessionId && (
            <button type="button" className="icon-action-btn danger-ghost" onClick={handleDeleteSession}>
              DEL
            </button>
          )}
        </div>

        <div className="tts-controls">
          <button type="button" className="icon-action-btn" onClick={() => tts.repeat()} title="Repeat last reply">
            🔁 REPEAT
          </button>
          <button type="button" className="icon-action-btn" onClick={() => tts.stop()} title="Stop speech">
            🔇 STOP
          </button>
        </div>
      </div>

      {/* Context Indicator Bar */}
      <div className="context-indicator">
        {emotionIcon && (
          <div className="context-chip" title={`Visual cue: ${currentEmotion}`}>
            <span className="context-icon">{emotionIcon}</span>
            <span className="context-label">{currentEmotion?.toUpperCase()}</span>
          </div>
        )}
        {trendInfo && (
          <div className="context-chip">
            <span className="context-dot" style={{ backgroundColor: trendInfo.color }} />
            <span className="context-label" style={{ color: trendInfo.color }}>
              {trendInfo.label}
            </span>
          </div>
        )}
        <div className="context-chip">
          <span className="context-icon">🧠</span>
          <span className="context-label">
            {(contextMeta?.personalization_level || "basic").toUpperCase()}
            {(contextMeta?.memories_used || 0) > 0 && (
              <span className="context-count"> ({contextMeta?.memories_used})</span>
            )}
          </span>
        </div>
        {contextMeta?.ai_provider && (
          <div className="context-chip">
            <span className="context-label">AI: {contextMeta.ai_provider.toUpperCase()}</span>
          </div>
        )}
      </div>

      {/* Chat History Stream */}
      <div className="chat-history">
        {messages.map((m, i) => (
          <MessageBubble key={i} message={m} />
        ))}
        {loading && <div className="chat-bubble bot">Omega is thinking...</div>}
        <div ref={messagesEndRef} />
      </div>

      {/* Command Input Bar */}
      <div className="input-container">
        <VoiceInputButton onTranscript={(spoken) => setText((prev) => (prev ? `${prev} ${spoken}` : spoken))} />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder="Type, use the virtual keyboard, or tap Voice..."
        />
        <button
          type="button"
          className="send-caretaker-btn"
          onClick={() => {
            if (text.trim() && onSendToCaretaker) {
              onSendToCaretaker(text.trim());
              setText("");
            }
          }}
          disabled={loading || !text.trim()}
          title="Send message directly to your Caretaker"
        >
          📣 CARETAKER
        </button>
        <button type="button" onClick={() => send()} disabled={loading}>
          TO AI
        </button>
      </div>
    </main>
  );
}
