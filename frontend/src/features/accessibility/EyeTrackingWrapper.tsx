import { useState } from 'react';
import FaceTracker from '../../components/FaceTracker';

interface EyeTrackingWrapperProps {
  onCoords: (x: number, y: number) => void;
  onBlink: () => void;
  active: boolean;
}

/**
 * Wrapper component prepared for future WebGazer.js integration.
 * Currently uses the FaceTracker component underneath.
 */
export default function EyeTrackingWrapper({ onCoords, onBlink, active }: EyeTrackingWrapperProps) {
  const [calibrationMode, setCalibrationMode] = useState(false);

  // In the future, WebGazer logic would go here.
  
  if (calibrationMode) {
    return (
      <div style={{
        position: 'absolute',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.9)',
        zIndex: 50,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'column'
      }}>
        <h2 style={{
          color: 'var(--accent)',
          fontFamily: 'var(--font-mono)',
          fontSize: '1.25rem',
          marginBottom: '1rem',
          letterSpacing: '2px',
          textTransform: 'uppercase'
        }}>Calibration Mode</h2>
        <p style={{
          color: 'var(--text-dim)',
          maxWidth: '28rem',
          textAlign: 'center',
          marginBottom: '2rem'
        }}>
          Follow the red dot with your eyes. Currently using Face Tracking fallback.
        </p>
        <button 
          onClick={() => setCalibrationMode(false)}
          style={{
            border: '1px solid var(--accent)',
            color: 'var(--accent)',
            padding: '0.5rem 1.5rem',
            borderRadius: '0.25rem',
            fontFamily: 'var(--font-mono)',
            backgroundColor: 'transparent',
            cursor: 'pointer',
            transition: 'all 0.2s'
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = 'var(--accent)';
            e.currentTarget.style.color = 'var(--bg-deep)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'transparent';
            e.currentTarget.style.color = 'var(--accent)';
          }}
        >
          FINISH CALIBRATION
        </button>
      </div>
    );
  }

  return (
    <div style={{
      position: 'relative',
      width: '100%',
      height: '100%'
    }}>
      <FaceTracker onCoords={onCoords} onBlink={onBlink} active={active} />
      {active && (
        <button 
          onClick={() => setCalibrationMode(true)}
          style={{
            position: 'absolute',
            top: '1rem',
            right: '1rem',
            backgroundColor: 'rgba(0, 0, 0, 0.5)',
            border: '1px solid var(--accent)',
            color: 'var(--accent)',
            fontSize: '0.75rem',
            fontFamily: 'var(--font-mono)',
            padding: '0.25rem 0.75rem',
            borderRadius: '0.25rem',
            backdropFilter: 'blur(4px)',
            zIndex: 10,
            cursor: 'pointer',
            transition: 'all 0.2s'
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = 'var(--accent)';
            e.currentTarget.style.color = 'var(--bg-deep)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'rgba(0, 0, 0, 0.5)';
            e.currentTarget.style.color = 'var(--accent)';
          }}
        >
          CALIBRATE SENSORS
        </button>
      )}
    </div>
  );
}
