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
      {/* Calm Header — subtle camera-active indicator preserved for privacy/consent */}
      <div className="dock-header">
        <div
          className="dock-title"
          title={
            cameraActive
              ? "Camera is active with consent for physical comfort cues (no HR/SpO2 estimates)."
              : "Camera is currently off — controlled from Caretaker App."
          }
        >
          <span
            className={`dock-state-dot ${cameraActive ? `dock-state-dot--${state.toLowerCase()}` : ""}`}
            aria-label={cameraActive ? "Camera active" : "Camera off"}
          />
          <span>{cameraActive ? "CAM ON" : "ASSIST PANEL"}</span>
        </div>
        <div className="dock-header-btns">
          <button
            type="button"
            className={`dock-chip-btn ${autoSosEnabled ? "dock-chip-btn--on" : ""}`}
            onClick={onToggleAutoSos}
            title="Automatically alert caretaker when sustained distress cues are detected"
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

      {/* Camera stays mounted even when minimized so gesture & comfort cues stay responsive */}
      <div className={`dock-cam-frame ${expanded ? "" : "is-minimized"}`}>
        {!cameraActive && expanded && (
          <div className="dock-cam-placeholder">
            <p>Monitoring switch is controlled by your caretaker. You can allow camera access below when ready.</p>
            <button type="button" className="neural-button" onClick={onToggleCamera}>
              ALLOW CAMERA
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
          {/* Calm privacy control — monitoring schedule/switch lives in Caretaker App */}
          <div className="dock-controls-row">
            <span className="dock-blink-readout">
              {cameraActive ? "Care cues active (caretaker controlled)" : "Paused by caretaker / off"}
            </span>
            {cameraActive && (
              <button
                type="button"
                className="dock-chip-btn"
                onClick={onToggleCamera}
                title="Withdraw camera permission at any time"
              >
                Stop Cam
              </button>
            )}
          </div>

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
            SpO2 &amp; Heart Rate are entered by your caretaker. Camera is used only for visible comfort cues (sweat sheen, uneasiness, discomfort).
          </p>
        </div>
      )}
    </aside>
  );
}
