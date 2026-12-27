import { useEffect, useState } from "react";
import { GestureItem, listGestures, logGesture } from "../services/api";
import { tts } from "../features/accessibility/TTSEngine";

interface GesturePanelProps {
  gestureMappings: Record<string, string>;
  onExecuteCommand: (command: string, gesture: string) => void;
  detectedCue?: string | null;
}

const GESTURE_LABELS: Record<string, { icon: string; title: string; commandLabel: string }> = {
  open_palm: { icon: "✋", title: "Open Palm", commandLabel: "Activate assistant" },
  thumbs_up: { icon: "👍", title: "Thumbs Up", commandLabel: "Confirm action" },
  thumbs_down: { icon: "👎", title: "Thumbs Down", commandLabel: "Reject / Cancel" },
  index_finger: { icon: "☝️", title: "Index Finger", commandLabel: "Select option" },
  closed_fist: { icon: "✊", title: "Closed Fist", commandLabel: "Stop speech / action" },
  two_fingers: { icon: "✌️", title: "Two Fingers", commandLabel: "Next option" },
};

export default function GesturePanel({
  gestureMappings,
  onExecuteCommand,
  detectedCue,
}: GesturePanelProps) {
  const [pending, setPending] = useState<{ gesture: string; command: string } | null>(null);
  const [history, setHistory] = useState<GestureItem[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadHistory = async () => {
    try {
      const res = await listGestures(12);
      setHistory(res.data);
    } catch {
      // Ignore if offline
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  const handleSelectGesture = (gesture: string) => {
    const command = gestureMappings[gesture] || gesture;
    setPending({ gesture, command });
    const readable = GESTURE_LABELS[gesture]?.commandLabel || command;
    tts.speak(`Detected ${gesture.replace(/_/g, " ")}. Do you want to ${readable}?`);
  };

  const confirmPending = async () => {
    if (!pending) return;
    const { gesture, command } = pending;
    setPending(null);
    onExecuteCommand(command, gesture);
    setStatusMsg(`Confirmed: ${gesture.replace(/_/g, " ")} → ${command.replace(/_/g, " ")}`);
    try {
      await logGesture({
        gesture,
        interpreted_command: command,
        source: "hand",
        confidence: 1.0,
        confirmed: true,
      });
      await loadHistory();
    } catch {
      // Non-blocking
    }
  };

  const rejectPending = async () => {
    if (!pending) return;
    const { gesture, command } = pending;
    setPending(null);
    setStatusMsg(`Rejected command for ${gesture.replace(/_/g, " ")}`);
    try {
      await logGesture({
        gesture,
        interpreted_command: command,
        source: "hand",
        confidence: 1.0,
        confirmed: false,
      });
      await loadHistory();
    } catch {
      // Non-blocking
    }
  };

  return (
    <div className="module-panel">
      <div className="module-header">
        <div>
          <h2>Omega Vision & Accessibility Gestures</h2>
          <p>
            Configurable gesture-to-command controls with mandatory confirmation before executing
            sensitive actions.
          </p>
        </div>
        {detectedCue && (
          <div className="cue-badge">
            Visual Cue: <strong>{detectedCue.toUpperCase()}</strong>
          </div>
        )}
      </div>

      <div className="info-disclaimer">
        Facial expression cues are assistive observations only and are <strong>not</strong> a
        diagnosis of emotional or medical conditions.
      </div>

      {pending && (
        <div className="gesture-confirm-banner">
          <div>
            <strong>Confirm interpreted command:</strong>{" "}
            {GESTURE_LABELS[pending.gesture]?.icon || "🤚"}{" "}
            {pending.gesture.replace(/_/g, " ")} →{" "}
            <span className="accent-text">
              {GESTURE_LABELS[pending.gesture]?.commandLabel || pending.command}
            </span>
          </div>
          <div className="gesture-confirm-actions">
            <button type="button" className="neural-button" onClick={confirmPending}>
              👍 CONFIRM
            </button>
            <button type="button" className="secondary-btn" onClick={rejectPending}>
              👎 REJECT
            </button>
          </div>
        </div>
      )}

      {statusMsg && <div className="status-banner">{statusMsg}</div>}

      <div className="gesture-grid">
        {Object.entries(GESTURE_LABELS).map(([key, info]) => (
          <button
            type="button"
            key={key}
            className="gesture-card"
            onClick={() => handleSelectGesture(key)}
          >
            <span className="gesture-icon">{info.icon}</span>
            <strong>{info.title}</strong>
            <span className="gesture-command">{gestureMappings[key] || info.commandLabel}</span>
          </button>
        ))}
        <button
          type="button"
          className="gesture-card gesture-card--urgent"
          onClick={() => {
            setPending({ gesture: "help_signal", command: "request_emergency" });
            tts.speak("Do you need assistance? Confirm to alert your caretaker.");
          }}
        >
          <span className="gesture-icon">🆘</span>
          <strong>Help Signal</strong>
          <span className="gesture-command">Ask & alert caretaker</span>
        </button>
      </div>

      <div className="sub-section">
        <h3>Recent Gesture History</h3>
        {history.length === 0 ? (
          <p className="muted-text">No gestures logged yet.</p>
        ) : (
          <div className="history-list">
            {history.map((item) => (
              <div key={item.id} className="history-row">
                <span>
                  <strong>{item.gesture.replace(/_/g, " ")}</strong> → {item.interpreted_command}
                </span>
                <span className={item.confirmed ? "tag-ok" : "tag-muted"}>
                  {item.confirmed ? "CONFIRMED" : "REJECTED"}
                </span>
                <span className="muted-text">{new Date(item.recorded_at).toLocaleTimeString()}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
