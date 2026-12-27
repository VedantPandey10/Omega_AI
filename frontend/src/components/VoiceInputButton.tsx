import { useRef, useState } from "react";

interface VoiceInputButtonProps {
  onTranscript: (text: string) => void;
  disabled?: boolean;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

export default function VoiceInputButton({ onTranscript, disabled }: VoiceInputButtonProps) {
  const [listening, setListening] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const recRef = useRef<SpeechRecognitionLike | null>(null);

  const toggleListening = () => {
    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }

    const SpeechCtor =
      (window as unknown as Record<string, new () => SpeechRecognitionLike>).SpeechRecognition ||
      (window as unknown as Record<string, new () => SpeechRecognitionLike>).webkitSpeechRecognition;

    if (!SpeechCtor) {
      setStatus("Voice input not supported in this browser");
      setTimeout(() => setStatus(null), 3500);
      return;
    }

    const recognition = new SpeechCtor();
    recognition.lang = "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (transcript.trim()) {
        onTranscript(transcript.trim());
      }
    };
    recognition.onerror = (event) => {
      setStatus(`Mic error: ${event.error}`);
      setTimeout(() => setStatus(null), 3500);
      setListening(false);
    };
    recognition.onend = () => {
      setListening(false);
    };

    recRef.current = recognition;
    setListening(true);
    setStatus("Listening...");
    try {
      recognition.start();
    } catch {
      setListening(false);
      setStatus("Could not start microphone");
    }
  };

  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <button
        type="button"
        onClick={toggleListening}
        disabled={disabled}
        className={`icon-action-btn ${listening ? "listening" : ""}`}
        title={listening ? "Stop voice input" : "Start voice input (Speech-to-Text)"}
      >
        {listening ? "⏹ STOP MIC" : "🎤 VOICE"}
      </button>
      {status && <span className="inline-status-text">{status}</span>}
    </div>
  );
}
