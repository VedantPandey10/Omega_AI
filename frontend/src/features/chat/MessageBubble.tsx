import { Message } from '../../types/chat';
import { tts } from '../accessibility/TTSEngine';
import { Volume2, VolumeX } from 'lucide-react';
import { useState } from 'react';

interface MessageBubbleProps {
  message: Message;
  autoSpeak?: boolean;
}

export default function MessageBubble({ message }: MessageBubbleProps) {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const isBot = message.from === 'bot';

  const handleSpeak = () => {
    if (isSpeaking) {
      tts.stop();
      setIsSpeaking(false);
    } else {
      setIsSpeaking(true);
      tts.speak(
        message.text,
        () => setIsSpeaking(false),
        () => setIsSpeaking(false)
      );
    }
  };

  const [showButton, setShowButton] = useState(false);

  return (
    <div 
      className={`chat-bubble ${message.from}`}
      style={{ position: 'relative' }}
      onMouseEnter={() => setShowButton(true)}
      onMouseLeave={() => setShowButton(false)}
    >
      {message.text}
      
      {isBot && (
        <button
          onClick={handleSpeak}
          style={{
            position: 'absolute',
            right: '-40px',
            top: '50%',
            transform: 'translateY(-50%)',
            padding: '0.5rem',
            borderRadius: '50%',
            backgroundColor: 'rgba(0, 240, 255, 0.1)',
            border: 'none',
            color: 'var(--accent)',
            cursor: 'pointer',
            opacity: showButton ? 1 : 0,
            transition: 'opacity 0.2s, background-color 0.2s',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = 'rgba(0, 240, 255, 0.2)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'rgba(0, 240, 255, 0.1)';
          }}
          title={isSpeaking ? "Stop speaking" : "Speak text"}
        >
          {isSpeaking ? (
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <VolumeX size={14} />
              <div className="tts-wave">
                <span></span>
                <span></span>
                <span></span>
              </div>
            </div>
          ) : (
            <Volume2 size={14} />
          )}
        </button>
      )}
    </div>
  );
}
