import { useState } from 'react';
import FaceTracker from '../../components/FaceTracker';

interface EyeTrackingWrapperProps {
  onCoords: (x: number, y: number) => void;
  onBlink: () => void;
  active: boolean;
}

/**
 * Premium Modern Biometric Eye & Face Tracking Frame.
 */
export default function EyeTrackingWrapper({ onCoords, onBlink, active }: EyeTrackingWrapperProps) {
  const [calibrationMode, setCalibrationMode] = useState(false);

  if (calibrationMode) {
    return (
      <div className="calibration-overlay">
        <div className="brand-icon-wrapper" style={{ width: '48px', height: '48px', marginBottom: '14px', fontSize: '1.4rem' }}>
          🎯
        </div>
        <h2>SENSOR CALIBRATION</h2>
        <p>
          Center your face in the optical frame. Move your head to guide the pointer across the screen.
        </p>
        <div
          style={{
            width: '64px',
            height: '64px',
            border: '2px dashed var(--primary)',
            borderRadius: '50%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: '20px',
            animation: 'cursorPulseLight 2s infinite ease-in-out'
          }}
        >
          <div style={{ width: '12px', height: '12px', background: 'var(--primary)', borderRadius: '50%', boxShadow: '0 0 10px rgba(37, 99, 235, 0.5)' }}></div>
        </div>
        <button
          onClick={() => setCalibrationMode(false)}
          className="neural-button"
        >
          Complete Calibration
        </button>
      </div>
    );
  }

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <FaceTracker onCoords={onCoords} onBlink={onBlink} active={active} />

      {active && (
        <>
          {/* Subtle Modern Reticle Accents */}
          <div className="hud-corner top-left"></div>
          <div className="hud-corner top-right"></div>
          <div className="hud-corner bottom-left"></div>
          <div className="hud-corner bottom-right"></div>

          {/* Telemetry Indicator Overlay */}
          <div className="hud-telemetry-overlay">
            <span>● FACE DETECTED</span>
            <span>TRACKING ACTIVE</span>
          </div>

          <button
            onClick={() => setCalibrationMode(true)}
            className="send-button"
            style={{
              position: 'absolute',
              top: '10px',
              right: '10px',
              zIndex: 12,
              padding: '4px 12px',
              fontSize: '0.7rem',
              boxShadow: 'var(--shadow-sm)'
            }}
          >
            Calibrate
          </button>
        </>
      )}
    </div>
  );
}
