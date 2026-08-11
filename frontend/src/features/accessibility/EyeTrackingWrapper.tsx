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
      <div className="absolute inset-0 bg-black/90 z-50 flex items-center justify-center flex-col">
        <h2 className="text-primary font-mono text-xl mb-4 tracking-widest uppercase">Calibration Mode</h2>
        <p className="text-text-dim max-w-md text-center mb-8">
          Follow the red dot with your eyes. Currently using Face Tracking fallback.
        </p>
        <button 
          onClick={() => setCalibrationMode(false)}
          className="border border-primary text-primary px-6 py-2 rounded font-mono hover:bg-primary hover:text-bg-deep transition-colors"
        >
          FINISH CALIBRATION
        </button>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full">
      <FaceTracker onCoords={onCoords} onBlink={onBlink} active={active} />
      {active && (
        <button 
          onClick={() => setCalibrationMode(true)}
          className="absolute top-4 right-4 bg-black/50 border border-primary text-primary text-xs font-mono px-3 py-1 rounded backdrop-blur-sm z-10 hover:bg-primary hover:text-black transition-colors"
        >
          CALIBRATE SENSORS
        </button>
      )}
    </div>
  );
}
