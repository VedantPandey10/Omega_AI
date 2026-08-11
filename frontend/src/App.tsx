import { useState, useRef, useEffect } from "react";
import EyeTrackingWrapper from "./features/accessibility/EyeTrackingWrapper";
import VirtualKeyboard from "./components/VirtualKeyboard";
import ChatPanel from "./features/chat/ChatPanel";
import { Message } from "./types/chat";
import { caretakerWs } from "./services/websocket";
import "./index.css";

export default function App() {
  const [messages, setMessages] = useState<Message[]>([
    { from: "bot", text: "Omega AI initialized. Awaiting biometric input. Please enable camera access to calibrate face-tracking cursor. Move head to control the red pointer. Hover over keys to type." }
  ]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [cursor, setCursor] = useState({ x: 0, y: 0 });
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
      // Send logic is handled inside ChatPanel now, but we need to trigger it.
      // Easiest is to simulate Enter keydown which ChatPanel listens to if focused,
      // or we can pass a send trigger. For now, let's just dispatch an event or refactor.
      // Since ChatPanel is separated, it's better if `send` is passed as a prop, but ChatPanel currently implements it.
      // Let's just dispatch a custom event for now to avoid prop drilling.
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
    setTimeout(() => setIsClicking(false), 200);

    if (now - lastBlinkRef.current < 500) {
      caretakerWs.sendEvent('alert', 'Double blink detected (Emergency)');
      // Trigger send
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

  // Handle emotion detection from face tracker (if available)
  const handleEmotionDetected = (emotion: string) => {
    if (emotion !== detectedEmotion) {
      setDetectedEmotion(emotion);
      caretakerWs.sendEvent('emotion_change', `Emotion: ${emotion}`);
    }
  };

  // Personalization level label for header
  const getPersonalizationIcon = () => {
    if (!detectedEmotion) return "STANDBY";
    return "CONTEXT_ACTIVE";
  };

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="brand">
          <span className="icon">🤖</span>
          <div className="brand-text">
            <div>Omega AI</div>
            <div className="subtitle">Context-Aware Conversational AI Framework for Personalized Virtual Assistance Using Transformer-Based Language Models</div>
          </div>
        </div>
        <div className="system-status">
          <span className="header-context-label">{getPersonalizationIcon()}</span>
          <span style={{ margin: '0 6px', opacity: 0.3 }}>│</span>
          SYSTEM: {showCamera ? "ACTIVE" : "STANDBY"}
          <div className="status-dot" style={{ backgroundColor: showCamera ? "#00f0ff" : "#ff4b4b", boxShadow: showCamera ? "0 0 8px #00f0ff" : "0 0 8px #ff4b4b" }}></div>
        </div>
      </header>

      <ChatPanel 
        messages={messages} 
        setMessages={setMessages} 
        text={text} 
        setText={setText} 
        loading={loading} 
        setLoading={setLoading}
        currentEmotion={detectedEmotion}
      />

      <aside className="right-panel">
        <section className="tracker-section">
          <div className="panel-label">CAM_01: {showCamera ? "ACTIVE" : "OFFLINE"}</div>
          <div className="tracker-container">
            {!showCamera && (
              <div className="calibration-overlay">
                <h2>CALIBRATION REQUIRED</h2>
                <p>Allow camera access to enable face-tracking. Your face motion will control the on-screen cursor.</p>
                <button className="neural-button" onClick={() => setShowCamera(true)}>
                  INITIALIZE SENSORS
                </button>
              </div>
            )}
            <EyeTrackingWrapper
              onCoords={(x, y) => setCursor({ x: x * window.innerWidth, y: y * window.innerHeight })}
              onBlink={handleBlink}
              active={showCamera}
            />
            <div className="scanline"></div>
          </div>
        </section>
      </aside>

      <section className="keyboard-section">
        <div className="panel-label">VIRTUAL_KEYBOARD_INTERFACE</div>
        <VirtualKeyboard
          cursor={cursor}
          active={showCamera}
          onKeyPress={handleVirtualKeyPress}
          onHoverKey={setHoveredKey}
        />
      </section>

      <div
        className={`virtual-cursor ${isClicking ? 'clicking' : ''}`}
        style={{
          left: `${cursor.x}px`,
          top: `${cursor.y}px`
        }}
      />

      <div className="debug-panel">
        <div>X: {Math.round(cursor.x)}</div>
        <div>Y: {Math.round(cursor.y)}</div>
        <div>STATUS: {showCamera ? "ACTIVE" : "STANDBY"}</div>
        <div>HOVER: {hoveredKey || "NONE"}</div>
        {detectedEmotion && <div>EMOTION: {detectedEmotion.toUpperCase()}</div>}
      </div>
    </div>
  );
}
