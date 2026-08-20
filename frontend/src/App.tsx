import { useState, useRef, useEffect } from "react";
import EyeTrackingWrapper from "./features/accessibility/EyeTrackingWrapper";
import VirtualKeyboard from "./components/VirtualKeyboard";
import ChatPanel from "./features/chat/ChatPanel";
import { Message } from "./types/chat";
import { caretakerWs } from "./services/websocket";
import "./index.css";

export default function App() {
  const [messages, setMessages] = useState<Message[]>([
    {
      from: "bot",
      text: "Hello! I am Omega AI, your assistive virtual assistant. Enable camera tracking to control the cursor with your head motion, and blink your eyes to select keys."
    }
  ]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [cursor, setCursor] = useState({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [isClicking, setIsClicking] = useState(false);
  const [detectedEmotion, setDetectedEmotion] = useState<string | null>(null);

  useEffect(() => {
    // Connect to Caretaker WebSocket on mount
    caretakerWs.connect();
    return () => caretakerWs.disconnect();
  }, []);

  const handleVirtualKeyPress = (key: string) => {
    caretakerWs.sendEvent('typing', `Key pressed: ${key}`);

    if (key === "⌫") {
      setText(prev => prev.slice(0, -1));
    } else if (key === "enter") {
      const event = new CustomEvent('custom_send_chat');
      document.dispatchEvent(event);
    } else {
      setText(prev => prev + key);
    }
  };

  const lastBlinkRef = useRef<number>(0);

  const handleBlink = () => {
    const now = Date.now();
    setIsClicking(true);
    setTimeout(() => setIsClicking(false), 240);

    if (now - lastBlinkRef.current < 500) {
      caretakerWs.sendEvent('alert', 'Double blink detected (Emergency)');
      const event = new CustomEvent('custom_send_chat');
      document.dispatchEvent(event);
      lastBlinkRef.current = 0;
      return;
    }

    lastBlinkRef.current = now;

    if (hoveredKey) {
      handleVirtualKeyPress(hoveredKey);
    }
  };

  return (
    <div className="app-container">
      {/* Top Header */}
      <header className="app-header">
        <div className="brand">
          <div className="brand-icon-wrapper">
            ⚡
          </div>
          <div className="brand-text">
            <div className="brand-title">
              OMEGA AI
              <span className="brand-badge">v2.4 PRO</span>
            </div>
            <div className="subtitle">
              Context-Aware Conversational AI &amp; Biometric Assistive Framework
            </div>
          </div>
        </div>

        <div className="header-status-group">
          {detectedEmotion && (
            <div className="status-badge" style={{ borderColor: 'rgba(37, 99, 235, 0.3)', color: '#2563eb' }}>
              <span>EMOTION: {detectedEmotion.toUpperCase()}</span>
            </div>
          )}

          <div className="status-badge active">
            <div className="pulse-dot active"></div>
            <span>AI CONNECTED</span>
          </div>

          <div className={`status-badge ${showCamera ? "active" : "standby"}`}>
            <div className={`pulse-dot ${showCamera ? "active" : "standby"}`}></div>
            <span>{showCamera ? "TRACKING ACTIVE" : "SENSOR STANDBY"}</span>
          </div>
        </div>
      </header>

      {/* Main AI Core Chat Stream */}
      <ChatPanel
        messages={messages}
        setMessages={setMessages}
        text={text}
        setText={setText}
        loading={loading}
        setLoading={setLoading}
        currentEmotion={detectedEmotion}
      />

      {/* Right HUD: Camera & Biometric Tracker */}
      <aside className="right-panel">
        <section className="tracker-section">
          <div className="panel-label">
            <span>📷 CAM_01 SENSOR</span>
            <span className="panel-label-badge" style={{ background: showCamera ? '#ecfdf5' : '#f1f5f9', color: showCamera ? '#059669' : '#64748b', borderColor: showCamera ? 'rgba(16, 185, 129, 0.3)' : 'rgba(226, 232, 240, 0.8)' }}>
              {showCamera ? "FACE TRACKING ACTIVE" : "STANDBY"}
            </span>
          </div>

          {/* Quick Sensor Telemetry Indicators */}
          <div className="sensor-indicator-row">
            <div className={`sensor-chip ${showCamera ? 'active' : ''}`}>
              <span className="sensor-chip-dot"></span>
              Face detected
            </div>
            <div className={`sensor-chip ${showCamera ? 'active' : ''}`}>
              <span className="sensor-chip-dot"></span>
              Tracking active
            </div>
            <div className={`sensor-chip ${showCamera ? 'active' : ''}`}>
              <span className="sensor-chip-dot"></span>
              Gesture recognition
            </div>
          </div>

          <div className="tracker-container">
            {!showCamera && (
              <div className="calibration-overlay">
                <div className="brand-icon-wrapper" style={{ width: '48px', height: '48px', marginBottom: '12px', fontSize: '1.4rem' }}>
                  👁️
                </div>
                <h2>OPTICAL TRACKING SENSOR</h2>
                <p>
                  Enable camera access to activate real-time face tracking and gaze cursor navigation.
                </p>
                <button className="neural-button" onClick={() => setShowCamera(true)}>
                  Initialize Sensors
                </button>
              </div>
            )}

            <EyeTrackingWrapper
              onCoords={(x, y) => setCursor({ x: x * window.innerWidth, y: y * window.innerHeight })}
              onBlink={handleBlink}
              active={showCamera}
            />
          </div>
        </section>
      </aside>

      {/* Bottom HUD: Assistive Virtual Keyboard */}
      <section className="keyboard-section">
        <div className="panel-label" style={{ marginBottom: '10px' }}>
          <span>⌨️ VIRTUAL KEYBOARD INTERFACE</span>
          <span className="panel-label-tag">SELECT: EYE BLINK</span>
        </div>
        <VirtualKeyboard
          cursor={cursor}
          active={showCamera}
          onKeyPress={handleVirtualKeyPress}
          onHoverKey={setHoveredKey}
          pressedKey={isClicking ? hoveredKey : null}
        />
      </section>

      {/* Biometric High-Tech Gaze Reticle Cursor */}
      {showCamera && (
        <div
          className={`virtual-cursor ${isClicking ? 'clicking' : ''}`}
          style={{
            left: `${cursor.x}px`,
            top: `${cursor.y}px`
          }}
        >
          <div className="virtual-cursor-reticle"></div>
          <div className="virtual-cursor-center"></div>
        </div>
      )}

      {/* Telemetry HUD Debug Bar */}
      <div className="debug-panel">
        <div><span>X:</span> {Math.round(cursor.x)}px</div>
        <div><span>Y:</span> {Math.round(cursor.y)}px</div>
        <div><span>HOVER:</span> {hoveredKey || "NONE"}</div>
        <div><span>TRACKING:</span> {showCamera ? "ACTIVE" : "STANDBY"}</div>
      </div>
    </div>
  );
}
