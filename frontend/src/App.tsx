import { useCallback, useEffect, useRef, useState } from "react";
import AuthScreen from "./components/AuthScreen";
import EmergencyModal from "./components/EmergencyModal";
import HealthGuardPanel from "./components/HealthGuardPanel";
import MonitoringDock from "./components/MonitoringDock";
import QuickPhrasesPanel from "./components/QuickPhrasesPanel";
import SettingsPanel from "./components/SettingsPanel";
import SmartPromptsBar, {
  buildContextualPrompts,
  formatPromptSummary,
  SmartPromptItem,
} from "./components/SmartPromptsBar";
import VirtualKeyboard from "./components/VirtualKeyboard";
import { AutoSosPayload, LiveTelemetry } from "./components/FaceTracker";
import { tts } from "./features/accessibility/TTSEngine";
import ChatPanel from "./features/chat/ChatPanel";
import {
  AuthUser,
  clearAuth,
  fetchMe,
  getPatientProfile,
  getSettings,
  getStoredToken,
  getStoredUser,
  saveStoredUser,
  HealthAlertItem,
  logGesture,
  PatientProfileData,
  sendAutoSos,
  sendMessageToCaretaker,
  sendPatientMessageV2,
  TokenResponse,
  transitionAlert,
  triggerEmergencyAlert,
  triggerInstantSosV2,
  updatePatientProfile,
  updateSettings,
  UserSettings,
} from "./services/api";
import { caretakerWs } from "./services/websocket";
import { Message } from "./types/chat";
import "./index.css";

type TabId = "communicate" | "phrases" | "health" | "settings";

const DEFAULT_SETTINGS: UserSettings = {
  cursor_speed: 1.0,
  blink_duration_ms: 300,
  dwell_time_ms: 1200,
  blink_action: "select",
  double_blink_action: "send",
  long_blink_action: "emergency_confirm",
  head_tracking_enabled: true,
  voice_input_enabled: true,
  font_size: 16,
  high_contrast: false,
  dark_mode: true,
  preferred_voice: "default",
  preferred_language: "en",
  speech_rate: 1.0,
  speech_volume: 1.0,
  eye_sensitivity: 1.0,
  head_range: 1.0,
  tts_enabled: true,
  gesture_mappings: {
    open_palm: "activate_assistant",
    thumbs_up: "confirm",
    thumbs_down: "reject",
    index_finger: "select",
    closed_fist: "stop",
    two_fingers: "next_option",
  },
  quick_phrases: [
    "I need water",
    "I need food",
    "I need medicine",
    "I need help",
    "I am in pain",
    "I need to use the bathroom",
    "I am tired",
    "I want to sleep",
    "Please call my caretaker",
    "Call emergency",
    "Yes",
    "No",
    "Thank you",
  ],
};

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(getStoredUser());
  const [authReady, setAuthReady] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>("communicate");
  const [wsOnline, setWsOnline] = useState(false);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [profile, setProfile] = useState<PatientProfileData | null>(null);

  const [messages, setMessages] = useState<Message[]>([
    {
      from: "bot",
      text: "Welcome to Omega AI. Continuous monitoring and instant SOS gestures are always active in the right dock across every screen.",
    },
  ]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [autoSosEnabled, setAutoSosEnabled] = useState(true);
  const [telemetry, setTelemetry] = useState<LiveTelemetry | null>(null);
  const [cursor, setCursor] = useState({ x: 0, y: 0 });
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [isClicking, setIsClicking] = useState(false);
  const [detectedEmotion, setDetectedEmotion] = useState<string | null>(null);
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [lastGestureNote, setLastGestureNote] = useState<string | null>(null);
  const [activeSosAlert, setActiveSosAlert] = useState<HealthAlertItem | null>(null);
  const [promptIndex, setPromptIndex] = useState(0);
  const [selectedPromptIds, setSelectedPromptIds] = useState<string[]>([]);
  const summaryTimerRef = useRef<number | null>(null);

  const lastBlinkRef = useRef<number>(0);
  const gazedElRef = useRef<HTMLElement | null>(null);
  const gazeStartRef = useRef<number>(0);
  const gazeLastClickRef = useRef<number>(0);
  const [gazeProgress, setGazeProgress] = useState(0);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4500);
  }, []);

  // Validate existing JWT on load
  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthReady(true);
      return;
    }
    fetchMe()
      .then((res) => setUser(res.data))
      .catch(() => {
        clearAuth();
        setUser(null);
      })
      .finally(() => setAuthReady(true));
  }, []);

  // Load settings, profile & connect WebSocket when authenticated
  useEffect(() => {
    if (!user) {
      caretakerWs.disconnect();
      setWsOnline(false);
      return;
    }
    const token = getStoredToken();
    caretakerWs.connect(user.id, token);
    const unsub = caretakerWs.onEvent((ev) => {
      if (ev.type === "_connected") setWsOnline(true);
      if (ev.type === "_disconnected") setWsOnline(false);
      if (ev.type === "alert_updated") {
        const st = String(ev.status || "").toUpperCase();
        showToast(`Alert status updated: ${st}`);
        if (st === "RESOLVED" || st === "CANCELLED") {
          setActiveSosAlert(null);
        }
      }
      if (ev.type === "monitoring_control") {
        const enabled = Boolean(ev.enabled);
        const actor = String(ev.updated_by || "Caretaker");
        if (!enabled) {
          setShowCamera(false);
          showToast(`Monitoring paused by ${actor}`);
        } else {
          setProfile((prev) => {
            if (prev?.consent_camera) {
              setShowCamera(true);
              showToast(`Monitoring enabled by ${actor}`);
            } else {
              showToast(`${actor} requested monitoring — tap Allow Camera when ready.`);
            }
            return prev ? { ...prev, consent_monitoring: true } : prev;
          });
        }
      }
      if (ev.type === "caretaker_reply") {
        const sender = String(ev.sender_name || "Caretaker");
        const replyText = String(ev.text || "");
        if (replyText) {
          setMessages((m) => [
            ...m,
            { from: "bot", text: `📩 ${sender}: ${replyText}` },
          ]);
          tts.speak(`Message from ${sender}: ${replyText}`);
          showToast(`Caretaker reply: ${replyText}`);
        }
      }
    });

    getSettings()
      .then((res) => {
        setSettings(res.data);
        tts.setConfig(
          res.data.speech_rate,
          1.0,
          res.data.preferred_voice,
          res.data.speech_volume,
          res.data.tts_enabled,
        );
      })
      .catch(() => {});

    getPatientProfile()
      .then((res) => setProfile(res.data))
      .catch(() => {});

    return () => {
      unsub();
      caretakerWs.disconnect();
    };
  }, [user, showToast]);

  const handleAuth = (data: TokenResponse) => {
    setUser(data.user);
    showToast(`Signed in as ${data.user.full_name || data.user.username}`);
  };

  const handleLogout = () => {
    clearAuth();
    caretakerWs.disconnect();
    setUser(null);
    setShowCamera(false);
  };

  const handleSaveSettings = async (patch: Partial<UserSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    tts.setConfig(next.speech_rate, 1.0, next.preferred_voice, next.speech_volume, next.tts_enabled);
    try {
      const res = await updateSettings(patch);
      setSettings(res.data);
    } catch {
      showToast("Failed to persist settings to server.");
    }
  };

  const handleSaveProfile = async (patch: Partial<PatientProfileData>) => {
    try {
      const res = await updatePatientProfile(patch);
      setProfile(res.data);
    } catch {
      showToast("Failed to save profile.");
    }
  };

  const dispatchInstantSos = useCallback(
    async (reason: string, alertType = "gesture_sos") => {
      try {
        const triggerSource =
          alertType === "emergency_blink"
            ? "blink"
            : alertType.includes("voice")
              ? "voice"
              : alertType.includes("gesture")
                ? "gesture"
                : "manual_button";
        const sosRes = await triggerInstantSosV2(reason, triggerSource);
        setActiveSosAlert({
          id: sosRes.data.id,
          patient_id: sosRes.data.patient_id,
          level: "red",
          severity: "critical",
          status: sosRes.data.status,
          alert_type: alertType,
          title: `OMEGA AI - SOS (${sosRes.data.event_code})`,
          message: sosRes.data.message,
          is_predicted: false,
          requires_emergency_services: true,
          escalation_level: 1,
          created_at: sosRes.data.created_at,
        });
        tts.speak("Instant SOS alert sent to your caretaker.");
        setLastGestureNote(`SOS SENT (${sosRes.data.event_code})`);
        logGesture({
          gesture: "help_signal",
          interpreted_command: "instant_sos",
          source: "hand",
          confidence: 1.0,
          confirmed: true,
        }).catch(() => {});
      } catch {
        try {
          const fallback = await triggerEmergencyAlert({
            alert_type: alertType,
            message: reason,
            confirmed: true,
          });
          setActiveSosAlert(fallback.data);
        } catch {
          setEmergencyOpen(true);
          showToast("Instant SOS failed — opening manual emergency screen.");
        }
      }
    },
    [showToast],
  );

  const handleAutoSosTrigger = useCallback(
    async (payload: AutoSosPayload) => {
      try {
        const res = await sendAutoSos({
          trigger_type: payload.triggerType,
          message: payload.message,
          detected_signals: payload.signals,
          metrics: payload.metrics,
          source_type: "continuous_monitor",
        });
        setActiveSosAlert(res.data);
        tts.speak("Abnormality detected. Automatic SOS alert sent to your caretaker.");
        setLastGestureNote(`AUTO-SOS: ${payload.triggerType.replace(/_/g, " ")}`);
      } catch {
        showToast("Could not send automatic SOS alert.");
      }
    },
    [showToast],
  );

  const cancelActiveSos = async () => {
    if (!activeSosAlert) return;
    try {
      await transitionAlert(activeSosAlert.id, "cancel", "Patient cancelled alert from app.");
      setActiveSosAlert(null);
      showToast("Alert cancelled.");
    } catch {
      showToast("Failed to cancel alert.");
    }
  };

  const sendChatText = (msg: string, source = "quick_phrase") => {
    setActiveTab("communicate");
    document.dispatchEvent(new CustomEvent("custom_send_chat", { detail: { text: msg, source } }));
  };

  const handleSendToCaretaker = useCallback(
    async (msg: string, priority: "normal" | "urgent" = "normal") => {
      const cleaned = msg.trim();
      if (!cleaned) return;
      try {
        const v2Res = await sendPatientMessageV2(cleaned, priority, "preset");
        const count = v2Res.data.notified_recipients;
        setMessages((m) => [
          ...m,
          { from: "user", text: `📣 [Sent to Caretaker]: ${cleaned}` },
        ]);
        const note =
          count > 0
            ? `Sent to ${count} caretaker${count > 1 ? "s" : ""}: "${cleaned}"`
            : `Message logged for caretaker: "${cleaned}"`;
        showToast(note);
        tts.speak(`Sent to caretaker: ${cleaned}`);
        setLastGestureNote(`MSG SENT: ${cleaned.slice(0, 22)}`);
      } catch {
        try {
          const fallback = await sendMessageToCaretaker(cleaned, priority);
          const count = fallback.data.notified_caretakers;
          setMessages((m) => [
            ...m,
            { from: "user", text: `📣 [Sent to Caretaker]: ${cleaned}` },
          ]);
          showToast(
            count > 0
              ? `Sent to ${count} caretaker${count > 1 ? "s" : ""}: "${cleaned}"`
              : `Message logged for caretaker: "${cleaned}"`,
          );
          tts.speak(`Sent to caretaker: ${cleaned}`);
        } catch {
          showToast("Could not reach backend to message caretaker.");
        }
      }
    },
    [showToast],
  );

  // Universal hands-free gaze/dwell targeting across ALL buttons (tabs, Quick Phrases, dock, keyboard)
  useEffect(() => {
    if (!showCamera) {
      if (gazedElRef.current) gazedElRef.current.classList.remove("gaze-target-active");
      gazedElRef.current = null;
      setGazeProgress(0);
      return;
    }

    const under = document.elementFromPoint(cursor.x, cursor.y) as HTMLElement | null;
    const btn = under?.closest("button:not(:disabled)") as HTMLElement | null;

    // VirtualKeyboard already manages its own dwell timer for .v-key elements
    if (btn && btn.classList.contains("v-key")) {
      if (gazedElRef.current) gazedElRef.current.classList.remove("gaze-target-active");
      gazedElRef.current = null;
      setGazeProgress(0);
      return;
    }

    if (btn !== gazedElRef.current) {
      if (gazedElRef.current) gazedElRef.current.classList.remove("gaze-target-active");
      if (btn) btn.classList.add("gaze-target-active");
      gazedElRef.current = btn;
      gazeStartRef.current = performance.now();
      setGazeProgress(0);
      return;
    }

    if (btn && settings.dwell_time_ms > 0) {
      const now = performance.now();
      if (now - gazeLastClickRef.current < 900) return;
      const elapsed = now - gazeStartRef.current;
      const pct = Math.min(100, (elapsed / settings.dwell_time_ms) * 100);
      setGazeProgress(pct);
      if (elapsed >= settings.dwell_time_ms) {
        gazeLastClickRef.current = now;
        gazeStartRef.current = now + 400;
        setGazeProgress(0);
        btn.click();
      }
    }
  }, [cursor, showCamera, settings.dwell_time_ms]);

  const handleVirtualKeyPress = (key: string) => {
    caretakerWs.sendEvent("typing", `Key pressed: ${key}`);
    if (key === "⌫") {
      setText((prev) => prev.slice(0, -1));
    } else if (key === "enter") {
      document.dispatchEvent(new CustomEvent("custom_send_chat", { detail: { source: "keyboard" } }));
    } else {
      setText((prev) => prev + key);
    }
  };

  const handleSuggestion = (suggestion: string, replaceAll?: boolean) => {
    if (replaceAll) {
      setText(suggestion);
    } else {
      setText((prev) => {
        const trimmed = prev.trimEnd();
        if (!trimmed) return `${suggestion} `;
        const parts = trimmed.split(" ");
        const last = parts[parts.length - 1].toLowerCase();
        if (suggestion.toLowerCase().startsWith(last)) {
          parts[parts.length - 1] = suggestion;
          return `${parts.join(" ")} `;
        }
        return `${trimmed} ${suggestion} `;
      });
    }
  };

  const handleBlink = () => {
    const now = Date.now();
    setIsClicking(true);
    setTimeout(() => setIsClicking(false), 240);

    if (now - lastBlinkRef.current < 500) {
      if (settings.double_blink_action === "emergency_confirm") {
        dispatchInstantSos("Double-blink SOS triggered by patient.", "emergency_blink");
      } else {
        document.dispatchEvent(new CustomEvent("custom_send_chat", { detail: { source: "keyboard" } }));
      }
      lastBlinkRef.current = 0;
      return;
    }
    lastBlinkRef.current = now;
    if (activeTab === "communicate" && hoveredKey) {
      handleVirtualKeyPress(hoveredKey);
    } else if (gazedElRef.current) {
      gazeLastClickRef.current = performance.now();
      gazedElRef.current.click();
    }
  };

  const flushPromptSummary = useCallback(
    (itemsOverride?: SmartPromptItem[]) => {
      if (summaryTimerRef.current) {
        clearTimeout(summaryTimerRef.current);
        summaryTimerRef.current = null;
      }
      const list = buildContextualPrompts(telemetry?.conditionState, detectedEmotion);
      const items = itemsOverride || list.filter((p) => selectedPromptIds.includes(p.id));
      if (items.length === 0) return;
      const { text: summaryText, priority } = formatPromptSummary(items, telemetry?.conditionState);
      handleSendToCaretaker(summaryText, priority);
      setSelectedPromptIds([]);
      setLastGestureNote(`SUMMARY SENT (${items.length} items)`);
    },
    [telemetry?.conditionState, detectedEmotion, selectedPromptIds, handleSendToCaretaker],
  );

  const togglePromptInSummary = useCallback(
    (item: SmartPromptItem) => {
      setSelectedPromptIds((prev) => {
        const exists = prev.includes(item.id);
        const next = exists ? prev.filter((id) => id !== item.id) : [...prev, item.id];

        // Auto-send summary to caretaker 5s after last selection so nothing is missed
        if (summaryTimerRef.current) {
          clearTimeout(summaryTimerRef.current);
          summaryTimerRef.current = null;
        }
        if (next.length > 0) {
          const allPrompts = buildContextualPrompts(telemetry?.conditionState, detectedEmotion);
          const nextItems = allPrompts.filter((p) => next.includes(p.id));
          summaryTimerRef.current = window.setTimeout(() => {
            flushPromptSummary(nextItems);
          }, 5000);
        }
        return next;
      });
    },
    [telemetry?.conditionState, detectedEmotion, flushPromptSummary],
  );

  const handleGlobalGesture = (gesture: string, command: string) => {
    caretakerWs.sendEvent("gesture", `${gesture} -> ${command}`);
    setLastGestureNote(`${gesture.replace(/_/g, " ")} → ${command.replace(/_/g, " ")}`);
    logGesture({
      gesture,
      interpreted_command: command,
      source: "hand",
      confidence: 1.0,
      confirmed: true,
    }).catch(() => {});

    if (command === "stop") {
      // Closed Fist: stop speech AND scroll to next check-in prompt on Communicate tab
      tts.stop();
      if (activeTab === "communicate") {
        setPromptIndex((idx) => idx + 1);
        showToast("✊ Closed Fist — scrolled to next prompt");
      }
    } else if (command === "activate_assistant") {
      // Open Palm: if summary items are queued, send full summary immediately; else scroll prev / open chat
      if (activeTab === "communicate" && selectedPromptIds.length > 0) {
        flushPromptSummary();
      } else if (activeTab === "communicate") {
        setPromptIndex((idx) => idx - 1);
        showToast("✋ Open Palm — scrolled to previous prompt");
      } else {
        setActiveTab("communicate");
        tts.speak("Omega AI is ready. How can I help?");
      }
    } else if (command === "confirm") {
      // Thumbs Up: add active prompt to Summary & scroll to NEXT prompt (auto-sends summary after 5s)
      if (activeTab === "communicate" && !text.trim()) {
        const list = buildContextualPrompts(telemetry?.conditionState, detectedEmotion);
        const safe = ((promptIndex % list.length) + list.length) % list.length;
        const item = list[safe];
        if (!selectedPromptIds.includes(item.id)) {
          togglePromptInSummary(item);
        }
        setPromptIndex((idx) => idx + 1);
        tts.speak(`Added ${item.question}`);
        showToast(`👍 Added "${item.question}" to summary • moving next`);
      } else {
        document.dispatchEvent(new CustomEvent("custom_send_chat", { detail: { source: "gesture" } }));
      }
    } else if (command === "select") {
      if (activeTab === "communicate" && hoveredKey) {
        handleVirtualKeyPress(hoveredKey);
      } else if (gazedElRef.current) {
        gazeLastClickRef.current = performance.now();
        gazedElRef.current.click();
      } else if (activeTab === "communicate") {
        // Fallback: select the currently highlighted Quick Check-In prompt card!
        const list = buildContextualPrompts(telemetry?.conditionState, detectedEmotion);
        const safe = ((promptIndex % list.length) + list.length) % list.length;
        const item = list[safe];
        togglePromptInSummary(item);
        const removing = selectedPromptIds.includes(item.id);
        tts.speak(removing ? `Removed ${item.question}` : `Selected ${item.question}`);
        showToast(
          removing
            ? `☝️ Removed "${item.question}" from summary`
            : `☝️ Selected "${item.question}" into summary`,
        );
      }
    } else if (command === "next_option") {
      if (activeTab === "communicate") {
        setPromptIndex((idx) => idx + 1);
        showToast("✌️ Two Fingers — next prompt");
      } else {
        const order: TabId[] = ["communicate", "phrases", "health", "settings"];
        setActiveTab(order[(order.indexOf(activeTab) + 1) % order.length]);
      }
    } else if (command === "reject") {
      // Thumbs Down: cancel alert, clear text, or skip prompt & move next
      if (activeSosAlert) {
        cancelActiveSos();
      } else if (text.trim()) {
        setText("");
      } else if (activeTab === "communicate") {
        const list = buildContextualPrompts(telemetry?.conditionState, detectedEmotion);
        const safe = ((promptIndex % list.length) + list.length) % list.length;
        const item = list[safe];
        if (selectedPromptIds.includes(item.id)) {
          setSelectedPromptIds((prev) => prev.filter((id) => id !== item.id));
        }
        setPromptIndex((idx) => idx + 1);
        showToast(`👎 Skipped "${item.question}"`);
      }
    }
  };

  const lastCuePushRef = useRef<number>(0);
  const handleTelemetry = useCallback((t: LiveTelemetry) => {
    setTelemetry(t);
    if (t.detectedCue && t.detectedCue !== "neutral") {
      setDetectedEmotion(t.detectedCue);
    }
    const now = Date.now();
    if (t.faceDetected && now - lastCuePushRef.current > 2500) {
      lastCuePushRef.current = now;
      caretakerWs.sendJson({
        type: "face_cues",
        ml_cue: t.mlCue || null,
        ml_confidence: t.mlCueConfidence || 0,
        sweat_cue: t.sweatCue,
        uneasiness_cue: t.uneasinessCue,
        discomfort_cue: t.discomfortCue,
        condition_state: t.conditionState,
        signals: t.signals,
      });
    }
  }, []);

  if (!authReady) {
    return (
      <div className="auth-backdrop">
        <div className="muted-text">Initializing Omega AI...</div>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onAuthenticated={handleAuth} />;
  }

  return (
    <div
      className={`omega-shell ${settings.high_contrast ? "high-contrast" : ""}`}
      style={{ fontSize: `${settings.font_size}px` }}
    >
      {/* Header */}
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark">Ω</span>
          <div className="brand-text">
            <div>OMEGA AI</div>
            <div className="subtitle">
              {user.full_name || user.username}
              {user.user_code ? ` • ID: ${user.user_code}` : ""} • Assistive AI
            </div>
          </div>
        </div>

        <nav className="main-nav" aria-label="Primary">
          {(
            [
              ["communicate", "💬", "Communicate", "Chat"],
              ["phrases", "⚡", "Quick Phrases", "Phrases"],
              ["health", "❤️", "HealthGuard", "Health"],
              ["settings", "⚙", "Settings", "Settings"],
            ] as Array<[TabId, string, string, string]>
          ).map(([id, icon, fullLabel, shortLabel]) => (
            <button
              key={id}
              type="button"
              className={`nav-tab ${activeTab === id ? "active" : ""}`}
              onClick={() => setActiveTab(id)}
            >
              <span className="nav-label-full">
                {icon} {fullLabel}
              </span>
              <span className="nav-label-short">
                {icon} {shortLabel}
              </span>
            </button>
          ))}
        </nav>

        <div className="header-actions">
          <span className="conn-pill" title="Caretaker real-time feed">
            <span
              className="status-dot"
              style={{
                backgroundColor: wsOnline ? "#00ffaa" : "#ffbe3d",
                boxShadow: wsOnline ? "0 0 8px #00ffaa" : "none",
              }}
            />
            {wsOnline ? "LIVE" : "RECONNECTING"}
          </span>
          <button
            type="button"
            className="emergency-header-btn"
            onClick={() => dispatchInstantSos("Instant SOS button pressed by patient.")}
          >
            🚨 INSTANT SOS
          </button>
          <button type="button" className="icon-action-btn" onClick={handleLogout}>
            Sign Out
          </button>
        </div>
      </header>

      {/* Instant Auto-SOS / Sent SOS Alert Banner */}
      {activeSosAlert && (
        <div className="sos-active-banner">
          <span>
            🚨 <strong>SOS SENT TO CARETAKER</strong> — {activeSosAlert.title} (
            {new Date(activeSosAlert.created_at).toLocaleTimeString()}). For emergencies, call
            emergency medical services directly.
          </span>
          <button type="button" className="secondary-btn" onClick={cancelActiveSos}>
            Cancel False Alarm
          </button>
        </div>
      )}

      {toast && !activeSosAlert && <div className="toast-banner">{toast}</div>}

      {/* Main Content + Persistent Always-On Monitoring Dock */}
      <div className="omega-workspace">
        <div className="omega-main-pane">
          {activeTab === "communicate" && (
            <div className="communicate-stack">
              <ChatPanel
                messages={messages}
                setMessages={setMessages}
                text={text}
                setText={setText}
                loading={loading}
                setLoading={setLoading}
                currentEmotion={detectedEmotion}
                activeSessionId={activeSessionId}
                setActiveSessionId={setActiveSessionId}
                onSendToCaretaker={(m) => handleSendToCaretaker(m, "normal")}
              />

              <SmartPromptsBar
                conditionState={telemetry?.conditionState}
                detectedCue={detectedEmotion}
                selectedIndex={promptIndex}
                selectedPromptIds={selectedPromptIds}
                onChangeIndex={setPromptIndex}
                onToggleSelect={togglePromptInSummary}
                onSendSummary={flushPromptSummary}
                onClearSummary={() => {
                  if (summaryTimerRef.current) {
                    clearTimeout(summaryTimerRef.current);
                    summaryTimerRef.current = null;
                  }
                  setSelectedPromptIds([]);
                }}
                onSendToCaretaker={(reply, priority) => handleSendToCaretaker(reply, priority)}
                onSendToAI={(reply) => sendChatText(reply, "smart_prompt")}
              />

              <section className="keyboard-section">
                <VirtualKeyboard
                  cursor={cursor}
                  active={showCamera}
                  currentText={text}
                  dwellMs={settings.dwell_time_ms}
                  onKeyPress={handleVirtualKeyPress}
                  onHoverKey={setHoveredKey}
                  onSpeakText={() => tts.speak(text)}
                  onClearText={() => setText("")}
                  onSendToCaretaker={() => {
                    if (text.trim()) {
                      handleSendToCaretaker(text.trim(), "normal");
                      setText("");
                    }
                  }}
                  onSelectSuggestion={handleSuggestion}
                />
              </section>
            </div>
          )}

          {activeTab === "phrases" && (
            <QuickPhrasesPanel
              phrases={settings.quick_phrases}
              onSavePhrases={(quick_phrases) => handleSaveSettings({ quick_phrases })}
              onSendPhrase={(phrase) => sendChatText(phrase, "quick_phrase")}
              onSendToCaretaker={(phrase) => handleSendToCaretaker(phrase, "urgent")}
              onInsertPhrase={(phrase) => {
                setText(phrase);
                showToast(`Spoke: "${phrase}"`);
              }}
              onEmergencyRequest={() => dispatchInstantSos("Emergency quick phrase triggered.")}
            />
          )}

          {activeTab === "health" && <HealthGuardPanel userId={user.id} />}

          {activeTab === "settings" && (
            <SettingsPanel
              user={user}
              onUserUpdated={(updated) => {
                saveStoredUser(updated);
                setUser(updated);
              }}
              settings={settings}
              profile={profile}
              onSaveSettings={handleSaveSettings}
              onSaveProfile={handleSaveProfile}
            />
          )}
        </div>

        {/* Always-on monitoring dock stays mounted across every tab */}
        <MonitoringDock
          cameraActive={showCamera}
          onToggleCamera={() => setShowCamera((s) => !s)}
          autoSosEnabled={autoSosEnabled}
          onToggleAutoSos={() => setAutoSosEnabled((s) => !s)}
          telemetry={telemetry}
          onCoords={(x, y) =>
            setCursor({ x: x * window.innerWidth, y: y * window.innerHeight })
          }
          onBlink={handleBlink}
          onTelemetry={handleTelemetry}
          onAutoSosTrigger={handleAutoSosTrigger}
          onHandGesture={(gesture, confidence) => {
            const cmd = settings.gesture_mappings[gesture] || gesture;
            handleGlobalGesture(gesture, cmd);
            showToast(`Hand Gesture: ${gesture.replace(/_/g, " ")} (${Math.round(confidence * 100)}%)`);
          }}
          onHeadSwipe={(dir) => {
            if (activeTab === "communicate") {
              setPromptIndex((idx) => (dir === "left" ? idx - 1 : idx + 1));
              showToast(`Head ${dir === "left" ? "Left ◀" : "Right ▶"} — prompt scrolled`);
            }
          }}
          onCalibrationSaved={(cal) => {
            handleSaveSettings({ calibration_data: cal });
            showToast("5-point calibration saved.");
          }}
          onGestureAction={handleGlobalGesture}
          onInstantSos={(reason) => dispatchInstantSos(reason)}
          gestureMappings={settings.gesture_mappings}
          lastGestureNote={lastGestureNote}
        />
      </div>

      {/* Hands-free gaze cursor stays active on EVERY tab while camera tracking is enabled */}
      {showCamera && (
        <div
          className={`virtual-cursor ${isClicking ? "clicking" : ""}`}
          style={{
            left: `${cursor.x}px`,
            top: `${cursor.y}px`,
            outline: gazeProgress > 0 ? `3px solid rgba(0, 240, 255, ${0.35 + gazeProgress / 150})` : undefined,
            outlineOffset: gazeProgress > 0 ? `${Math.max(2, 12 - gazeProgress / 10)}px` : undefined,
          }}
        />
      )}

      <EmergencyModal
        open={emergencyOpen}
        onClose={() => setEmergencyOpen(false)}
        onTriggered={(alert) => setActiveSosAlert(alert)}
      />
    </div>
  );
}
