import { useRef, useState } from "react";
import FaceTracker, { AutoSosPayload, LiveTelemetry } from "../../components/FaceTracker";
import { HandGestureName } from "./handGestureClassifier";

interface EyeTrackingWrapperProps {
  onCoords: (x: number, y: number) => void;
  onBlink: () => void;
  onTelemetry?: (t: LiveTelemetry) => void;
  onAutoSosTrigger?: (payload: AutoSosPayload) => void;
  onHandGesture?: (gesture: HandGestureName, confidence: number) => void;
  onHeadSwipe?: (direction: "left" | "right") => void;
  onCalibrationSaved?: (calibration: Record<string, unknown>) => void;
  active: boolean;
  autoSosEnabled?: boolean;
}

const CALIBRATION_TARGETS = [
  { id: "center", label: "Look Center", x: 50, y: 50 },
  { id: "top", label: "Look Up", x: 50, y: 15 },
  { id: "bottom", label: "Look Down", x: 50, y: 85 },
  { id: "left", label: "Look Left", x: 18, y: 50 },
  { id: "right", label: "Look Right", x: 82, y: 50 },
];

export default function EyeTrackingWrapper({
  onCoords,
  onBlink,
  onTelemetry,
  onAutoSosTrigger,
  onHandGesture,
  onHeadSwipe,
  onCalibrationSaved,
  active,
  autoSosEnabled = true,
}: EyeTrackingWrapperProps) {
  const [calibrationMode, setCalibrationMode] = useState(false);
  const [step, setStep] = useState(0);
  const samplesRef = useRef<Array<{ target: string; x: number; y: number }>>([]);
  const latestRawRef = useRef<{ x: number; y: number }>({ x: 0.5, y: 0.5 });

  const handleCoords = (x: number, y: number) => {
    latestRawRef.current = { x, y };
    onCoords(x, y);
  };

  const recordTarget = () => {
    const target = CALIBRATION_TARGETS[step];
    samplesRef.current.push({
      target: target.id,
      x: latestRawRef.current.x,
      y: latestRawRef.current.y,
    });
    if (step + 1 < CALIBRATION_TARGETS.length) {
      setStep(step + 1);
    } else {
      onCalibrationSaved?.({
        calibrated_at: new Date().toISOString(),
        points: samplesRef.current,
        quality: "calibrated",
      });
      samplesRef.current = [];
      setStep(0);
      setCalibrationMode(false);
    }
  };

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <FaceTracker
        onCoords={handleCoords}
        onBlink={onBlink}
        onTelemetry={onTelemetry}
        onAutoSosTrigger={onAutoSosTrigger}
        onHandGesture={onHandGesture}
        onHeadSwipe={onHeadSwipe}
        active={active}
        autoSosEnabled={autoSosEnabled}
      />

      {active && !calibrationMode && (
        <button
          type="button"
          onClick={() => {
            samplesRef.current = [];
            setStep(0);
            setCalibrationMode(true);
          }}
          className="calibrate-btn"
        >
          CALIBRATE
        </button>
      )}

      {calibrationMode && (
        <div className="calibration-modal">
          <div className="calibration-hud">
            <h3>
              Target {step + 1}/{CALIBRATION_TARGETS.length}: {CALIBRATION_TARGETS[step].label}
            </h3>
            <p>Focus on the glowing cyan circle and click or blink to capture.</p>
            <button type="button" className="secondary-btn" onClick={() => setCalibrationMode(false)}>
              Cancel
            </button>
          </div>
          <button
            type="button"
            className="calibration-dot"
            style={{
              left: `${CALIBRATION_TARGETS[step].x}%`,
              top: `${CALIBRATION_TARGETS[step].y}%`,
            }}
            onClick={recordTarget}
            title="Capture target"
          />
        </div>
      )}
    </div>
  );
}
