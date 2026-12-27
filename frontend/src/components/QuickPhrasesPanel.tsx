import { useState } from "react";
import { tts } from "../features/accessibility/TTSEngine";

interface QuickPhrasesPanelProps {
  phrases: string[];
  onSavePhrases: (next: string[]) => Promise<void>;
  onSendPhrase: (phrase: string) => void;
  onSendToCaretaker: (phrase: string) => void;
  onInsertPhrase: (phrase: string) => void;
  onEmergencyRequest: () => void;
}

export default function QuickPhrasesPanel({
  phrases,
  onSavePhrases,
  onSendPhrase,
  onSendToCaretaker,
  onInsertPhrase,
  onEmergencyRequest,
}: QuickPhrasesPanelProps) {
  const [newPhrase, setNewPhrase] = useState("");
  const [saving, setSaving] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newPhrase.trim();
    if (!cleaned || phrases.includes(cleaned)) return;
    setSaving(true);
    try {
      await onSavePhrases([...phrases, cleaned]);
      setNewPhrase("");
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async (phrase: string) => {
    await onSavePhrases(phrases.filter((p) => p !== phrase));
  };

  return (
    <div className="module-panel">
      <div className="module-header">
        <div>
          <h2>Quick Communication Phrases</h2>
          <p>Tap once to speak aloud or send directly to Omega AI. Designed for large-target accessibility.</p>
        </div>
        <button type="button" className="emergency-inline-btn" onClick={onEmergencyRequest}>
          🚨 EMERGENCY
        </button>
      </div>

      <div className="quick-phrases-grid">
        {phrases.map((phrase) => {
          const isEmergency = phrase.toLowerCase().includes("emergency");
          return (
            <div key={phrase} className={`phrase-card ${isEmergency ? "phrase-card--urgent" : ""}`}>
              <button
                type="button"
                className="phrase-main-btn"
                onClick={() => {
                  if (isEmergency) {
                    onEmergencyRequest();
                  } else {
                    tts.speak(phrase);
                    onSendToCaretaker(phrase);
                  }
                }}
                title="Tap or dwell to speak aloud and send straight to caretaker"
              >
                {phrase}
              </button>
              <div className="phrase-actions">
                <button
                  type="button"
                  onClick={() => (isEmergency ? onEmergencyRequest() : onSendToCaretaker(phrase))}
                  title="Send directly to Caretaker"
                >
                  📣 Caretaker
                </button>
                <button
                  type="button"
                  onClick={() => (isEmergency ? onEmergencyRequest() : onSendPhrase(phrase))}
                  title="Send to AI Assistant"
                >
                  🤖 AI
                </button>
                <button
                  type="button"
                  onClick={() => {
                    tts.speak(phrase);
                    onInsertPhrase(phrase);
                  }}
                  title="Speak aloud"
                >
                  🔊
                </button>
                <button
                  type="button"
                  className="danger-ghost"
                  onClick={() => handleRemove(phrase)}
                  title="Remove custom phrase"
                >
                  ×
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <form onSubmit={handleAdd} className="add-phrase-form">
        <input
          value={newPhrase}
          onChange={(e) => setNewPhrase(e.target.value)}
          placeholder="Add a custom phrase (e.g., Please call Priya)..."
        />
        <button type="submit" className="neural-button" disabled={saving || !newPhrase.trim()}>
          {saving ? "SAVING..." : "+ ADD PHRASE"}
        </button>
      </form>
    </div>
  );
}
