import { useEffect, useState } from "react";
import EyeTrackingWrapper from "../features/accessibility/EyeTrackingWrapper";
import { HandGestureName } from "../features/accessibility/handGestureClassifier";
import { AutoSosPayload, LiveTelemetry } from "./FaceTracker";
import LiveCameraShare from "./LiveCameraShare";

interface MonitoringDockProps {
  cameraActive: boolean;
  onToggleCamera: () => void;
  autoSosEnabled: boolean;
  onToggleAutoSos: () => void;
  telemetry: LiveTelemetry | null;
  onCoords: (x: number, y: number) => void;
  onBlink: () => void;
  onTelemetry: (t: LiveTelemetry) => void;
  onAutoSosTrigger: (payload: AutoSosPayload) => void;
  onHandGesture: (gesture: HandGestureName, confidence: number) => void;
  onHeadSwipe?: (direction: "left" | "right") => void;
  onCalibrationSaved: (cal: Record<string, unknown>) => void;
  onGestureAction: (gesture: string, command: string) => void;
  onInstantSos: (reason: string) => void;
  gestureMappings: Record<string, string>;
  lastGestureNote?: string | null;
}

const GESTURE_BUTTONS = [
  { key: "open_palm", icon: "✋", label: "Activate" },
  { key: "thumbs_up", icon: "👍", label: "Confirm" },
  { key: "thumbs_down", icon: "👎", label: "Reject" },
  { key: "index_finger", icon: "☝️", label: "Select" },
  { key: "closed_fist", icon: "✊", label: "Stop" },
  { key: "two_fingers", icon: "✌️", label: "Next" },
];

function Meter({ label, value, warnAt = 55, critAt = 75 }: { label: string; value: number; warnAt?: number; critAt?: number }) {
  const color = value >= critAt ? "#d94646" : value >= warnAt ? "#d4891a" : "#6f8d42";
  return (
    <div className="dock-meter">
      <div className="dock-meter-row">
        <span>{label}</span>
        <strong style={{ color }}>{value}%</strong>
      </div>
      <div className="dock-meter-track">
        <div className="dock-meter-fill" style={{ width: `${Math.min(100, value)}%`, background: color }} />
      </div>
    </div>
  );
}

export default function MonitoringDock({
  cameraActive,
  onToggleCamera,
  autoSosEnabled,
  onToggleAutoSos,
  telemetry,
  onCoords,
  onBlink,
  onTelemetry,
  onAutoSosTrigger,
  onHandGesture,
  onHeadSwipe,
  onCalibrationSaved,
  onGestureAction,
  onInstantSos,
  gestureMappings,
  lastGestureNote,
}: MonitoringDockProps) {
  const [expanded, setExpanded] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 960 : true,
  );
  const state = telemetry?.conditionState || "UNCERTAIN";

  // Auto-collapse when switching/resizing into mobile viewport so chat stays visible
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth <= 960) {
        setExpanded(false);
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return (
    <aside className={`monitoring-dock ${expanded ? "is-expanded" : "is-collapsed"}`}>
      {/* Compact Header */}
      <div className="dock-header">
        <div className="dock-title">
          <span className={`dock-state-dot dock-state-dot--${state.toLowerCase()}`} />
          <span>{cameraActive ? `LIVE: ${state}` : "MONITOR: OFF"}</span>
        </div>
        <div className="dock-header-btns">
          <button
            type="button"
            className={`dock-chip-btn ${autoSosEnabled ? "dock-chip-btn--on" : ""}`}
            onClick={onToggleAutoSos}
            title="Automatically alert caretaker when sustained heavy breathing, high stress cues, or abnormal readings are detected"
          >
            AUTO-SOS {autoSosEnabled ? "ON" : "OFF"}
          </button>
          <button
            type="button"
            className="dock-chip-btn"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? "MINIMIZE" : "EXPAND"}
          </button>
        </div>
      </div>

      {/* Camera stays mounted even when minimized so continuous monitoring never stops */}
      <div className="dock-cam-frame" style={{ height: expanded ? 168 : 0, opacity: expanded ? 1 : 0, pointerEvents: expanded ? "auto" : "none" }}>
        {!cameraActive && expanded && (
          <div className="dock-cam-placeholder">
            <p>Enable continuous camera monitoring for head tracking & distress/breathing cues.</p>
            <button type="button" className="neural-button" onClick={onToggleCamera}>
              START MONITORING
            </button>
          </div>
        )}
        <EyeTrackingWrapper
          onCoords={onCoords}
          onBlink={onBlink}
          onTelemetry={onTelemetry}
          onAutoSosTrigger={onAutoSosTrigger}
          onHandGesture={onHandGesture}
          onHeadSwipe={onHeadSwipe}
          onCalibrationSaved={onCalibrationSaved}
          active={cameraActive}
          autoSosEnabled={autoSosEnabled}
        />
      </div>

      {expanded && (
        <div className="dock-body">
          <div className="dock-controls-row">
            <button type="button" className="icon-action-btn" onClick={onToggleCamera}>
              {cameraActive ? "⏹ Pause Cam" : "▶ Enable Cam"}
            </button>
            <span className="dock-blink-readout">
              Blinks/m: <strong>{telemetry?.blinkRate ?? 0}</strong>
            </span>
          </div>

          {/* Continuous Live Telemetry */}
          <div className="dock-meters">
            <Meter label="Breath / Mouth Cue" value={telemetry?.mouthOpenRatio ?? 0} warnAt={55} critAt={75} />
            <Meter label="Breath Motion" value={telemetry?.breathMotion ?? 0} warnAt={50} critAt={72} />
            <Meter label="Tension / Stress Cue" value={telemetry?.stressCue ?? 0} warnAt={60} critAt={78} />
          </div>

          {telemetry?.signals && telemetry.signals.length > 0 && (
            <div className="dock-signal-note">{telemetry.signals[0]}</div>
          )}

          {/* Live Hand Detection Status */}
          {cameraActive && (
            <div className={`dock-hand-status ${telemetry?.handGesture ? "dock-hand-status--active" : ""}`}>
              {telemetry?.handModelStatus === "error" ? (
                <span style={{ color: "#a12727" }}>
                  Hand model error: {telemetry.handModelError || "failed to load"}
                </span>
              ) : telemetry?.handModelStatus !== "ready" ? (
                <span>⏳ Loading hand gesture model...</span>
              ) : telemetry?.handGesture ? (
                <>
                  <span>
                    ✋ <strong>{telemetry.handGestureLabel}</strong>
                  </span>
                  <small>{telemetry.handHoldPct || 0}%</small>
                </>
              ) : telemetry?.handDetected ? (
                <span>✋ Hand visible — form a gesture</span>
              ) : (
                <span>Show hand in frame for gestures</span>
              )}
            </div>
          )}

          {/* Persistent One-Tap Gesture Strip (highlights live detected hand gesture) */}
          <div className="dock-gesture-grid">
            {GESTURE_BUTTONS.map((g) => (
              <button
                key={g.key}
                type="button"
                className={`dock-gesture-btn ${telemetry?.handGesture === g.key ? "dock-gesture-btn--live" : ""}`}
                title={`${g.key.replace(/_/g, " ")} → ${gestureMappings[g.key] || g.label}`}
                onClick={() => onGestureAction(g.key, gestureMappings[g.key] || g.label)}
              >
                <span>{g.icon}</span>
                <small>{g.label}</small>
              </button>
            ))}
          </div>

          <button
            type="button"
            className="dock-instant-sos-btn"
            onClick={() => onInstantSos("Instant SOS gesture triggered by patient.")}
          >
            🆘 INSTANT SOS TO CARETAKER
          </button>

          {lastGestureNote && <div className="dock-last-gesture">{lastGestureNote}</div>}

          <LiveCameraShare />

          <p className="dock-disclaimer">
            Camera signals are assistive cues only. Connect PPG/EDA sensors for real heart-rate & sweating data.
          </p>
        </div>
      )}
    </aside>
  );
}
