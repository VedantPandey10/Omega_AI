import { useState, useRef, useEffect } from "react";
import { sendMessage, ContextMetadata } from "../../services/api";
import { Message } from "../../types/chat";
import MessageBubble from "./MessageBubble";
import { tts } from "../accessibility/TTSEngine";

interface ChatPanelProps {
  messages: Message[];
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  text: string;
  setText: React.Dispatch<React.SetStateAction<string>>;
  loading: boolean;
  setLoading: React.Dispatch<React.SetStateAction<boolean>>;
  currentEmotion?: string | null;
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
  stable: { label: "STABLE", color: "#00f0ff" },
  improving: { label: "IMPROVING", color: "#00ffaa" },
  declining: { label: "DECLINING", color: "#ff4b4b" },
};

export default function ChatPanel({ messages, setMessages, text, setText, loading, setLoading, currentEmotion }: ChatPanelProps) {
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const [contextMeta, setContextMeta] = useState<ContextMetadata | null>(null);

  const send = async () => {
    if (!text.trim() || loading) return;

    setMessages(m => [...m, { from: "user", text }]);
    setText("");
    setLoading(true);

    try {
      const res = await sendMessage(text, currentEmotion);
      const reply = res.data.reply;
      setMessages(m => [...m, { from: "bot", text: reply }]);

      // Update context metadata from response
      if (res.data.context) {
        setContextMeta(res.data.context);
      }

      // Adjust TTS based on emotion — slower when tired/in pain
      if (currentEmotion === "tired" || currentEmotion === "pain") {
        tts.setConfig(0.85, 1.0);
      } else {
        tts.setConfig(1.0, 1.0);
      }

      // Auto-speak bot response
      tts.speak(reply);

    } catch {
      const errorMsg = "ERROR: NEURAL_LINK_BROKEN. BACKEND_UNREACHABLE.";
      setMessages(m => [...m, { from: "bot", text: errorMsg }]);
      tts.speak(errorMsg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const handleCustomSend = () => send();
    document.addEventListener("custom_send_chat", handleCustomSend);
    return () => document.removeEventListener("custom_send_chat", handleCustomSend);
  }, [text, loading]); // Need dependencies because send relies on them

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  // Determine context display values
  const emotionIcon = currentEmotion ? (EMOTION_ICONS[currentEmotion] || "❓") : null;
  const trendInfo = contextMeta ? TREND_LABELS[contextMeta.emotion_trend] || TREND_LABELS.stable : null;
  const personalizationLevel = contextMeta?.personalization_level || "basic";
  const memoriesUsed = contextMeta?.memories_used || 0;

  return (
    <main className="left-panel">
      <div className="panel-label">AI_CORE</div>

      {/* Context Indicator Bar */}
      <div className="context-indicator">
        {emotionIcon && (
          <div className="context-chip" title={`Detected: ${currentEmotion}`}>
            <span className="context-icon">{emotionIcon}</span>
            <span className="context-label">{currentEmotion?.toUpperCase()}</span>
          </div>
        )}

        {trendInfo && (
          <div className="context-chip" title="Emotion trend">
            <span className="context-dot" style={{ backgroundColor: trendInfo.color, boxShadow: `0 0 6px ${trendInfo.color}` }} />
            <span className="context-label" style={{ color: trendInfo.color }}>{trendInfo.label}</span>
          </div>
        )}

        <div className="context-chip" title="Personalization level">
          <span className="context-icon">🧠</span>
          <span className="context-label">
            {personalizationLevel.toUpperCase()}
            {memoriesUsed > 0 && <span className="context-count"> ({memoriesUsed})</span>}
          </span>
        </div>

        {contextMeta?.memories_extracted && contextMeta.memories_extracted.length > 0 && (
          <div className="context-chip context-chip--highlight" title="New memories learned">
            <span className="context-icon">💾</span>
            <span className="context-label">+{contextMeta.memories_extracted.length} LEARNED</span>
          </div>
        )}
      </div>

      <div className="chat-history">
        {messages.map((m, i) => (
          <MessageBubble key={i} message={m} />
        ))}
        {loading && <div className="chat-bubble bot">Processing neural response...</div>}
        <div ref={messagesEndRef} />
      </div>

      <div className="input-container">
        <span>{">"}</span>
        <input
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => e.key === "Enter" && send()}
          placeholder="Awaiting input..."
        />
        <button onClick={send}>SEND_CMD</button>
      </div>
    </main>
  );
}
