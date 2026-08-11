import { Message } from '../../types/chat';
import { tts } from '../accessibility/TTSEngine';
import { Volume2, VolumeX } from 'lucide-react';
import { useState } from 'react';

interface MessageBubbleProps {
  message: Message;
  autoSpeak?: boolean;
}

export default function MessageBubble({ message, autoSpeak = false }: MessageBubbleProps) {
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
    <div className={`chat-bubble ${message.from} group relative`}>
      {message.text}
      
      {isBot && (
        <button 
          onClick={handleSpeak}
          className="absolute -right-10 top-1/2 -translate-y-1/2 p-2 rounded-full bg-primary/10 text-primary opacity-0 group-hover:opacity-100 transition-opacity hover:bg-primary/20"
          title={isSpeaking ? "Stop speaking" : "Speak text"}
        >
          {isSpeaking ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>
      )}
    </div>
  );
}
