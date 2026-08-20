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

  return (
    <div className={`chat-bubble ${message.from}`}>
      <div>{message.text}</div>

      {isBot && (
        <button
          onClick={handleSpeak}
          className={`tts-button ${isSpeaking ? 'active' : ''}`}
          title={isSpeaking ? "Mute Speech" : "Speak Neural Message"}
          aria-label={isSpeaking ? "Mute Speech" : "Speak Neural Message"}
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
