import { useEffect, useMemo, useRef } from "react";
import { tts } from "../features/accessibility/TTSEngine";

export interface SmartPromptItem {
  id: string;
  question: string;
  reply: string;
  category: "basic" | "urgent" | "comfort";
}

interface SmartPromptsBarProps {
  conditionState?: string | null;
  detectedCue?: string | null;
  selectedIndex: number;
  selectedPromptIds: string[];
  onChangeIndex: (next: number) => void;
  onToggleSelect: (item: SmartPromptItem) => void;
  onSendSummary: (items: SmartPromptItem[]) => void;
  onClearSummary: () => void;
  onSendToCaretaker: (text: string, priority: "normal" | "urgent") => void;
  onSendToAI: (text: string) => void;
}

const BASE_PROMPTS: SmartPromptItem[] = [
  { id: "fine", question: "Are you fine?", reply: "I am fine, thank you.", category: "basic" },
  { id: "help", question: "Do you need help?", reply: "I need help, please come check on me.", category: "urgent" },
  { id: "thirsty", question: "Are you thirsty?", reply: "I am thirsty. Please bring me water.", category: "basic" },
  { id: "hungry", question: "Are you hungry?", reply: "I am hungry. I would like some food.", category: "basic" },
  { id: "pain", question: "Are you in pain?", reply: "I am in pain right now.", category: "urgent" },
  { id: "medicine", question: "Need medicine?", reply: "I need my medicine please.", category: "urgent" },
  { id: "bathroom", question: "Need bathroom?", reply: "I need help to use the bathroom.", category: "basic" },
  { id: "pillow", question: "Uncomfortable?", reply: "Please adjust my pillow or position.", category: "comfort" },
  { id: "temp_cold", question: "Feeling cold?", reply: "I am feeling cold. Please bring a blanket.", category: "comfort" },
  { id: "temp_warm", question: "Feeling warm?", reply: "I am feeling too warm.", category: "comfort" },
  { id: "tired", question: "Are you tired?", reply: "I am tired and want to rest or sleep.", category: "comfort" },
  { id: "call", question: "Call caretaker?", reply: "Please call my caretaker right now.", category: "urgent" },
  { id: "thanks", question: "Say thanks?", reply: "Thank you so much for helping me.", category: "basic" },
];

const URGENT_FRONT: SmartPromptItem[] = [
  { id: "breath", question: "Trouble breathing?", reply: "I am having trouble breathing. Please come immediately!", category: "urgent" },
  { id: "sos_check", question: "Need urgent help?", reply: "I need urgent assistance right now.", category: "urgent" },
  { id: "false_alarm", question: "Are you okay?", reply: "I am fine — it was a false alarm.", category: "basic" },
];

export function buildContextualPrompts(
  conditionState?: string | null,
  detectedCue?: string | null,
): SmartPromptItem[] {
  if (conditionState === "CRITICAL" || conditionState === "CONCERNING") {
    return [...URGENT_FRONT, ...BASE_PROMPTS];
  }
  if (detectedCue === "tired") {
    const tired = BASE_PROMPTS.filter((p) => p.id === "tired" || p.id === "pillow");
    const rest = BASE_PROMPTS.filter((p) => p.id !== "tired" && p.id !== "pillow");
    return [...tired, ...rest];
  }
  if (detectedCue === "pain" || detectedCue === "fear") {
    const urgent = BASE_PROMPTS.filter((p) => p.category === "urgent");
    const rest = BASE_PROMPTS.filter((p) => p.category !== "urgent");
    return [...urgent, ...rest];
  }
  return BASE_PROMPTS;
}

export function formatPromptSummary(
  items: SmartPromptItem[],
  conditionState?: string | null,
): { text: string; priority: "normal" | "urgent" } {
  const hasUrgent = items.some((i) => i.category === "urgent");
  const lines = items.map((i) => `• ${i.question} → ${i.reply}`);
  const stateLabel = conditionState || "UNKNOWN";
  const text = `Check-In Summary (${items.length} item${items.length === 1 ? "" : "s"} | Monitor: ${stateLabel}):\n${lines.join("\n")}`;
  return { text, priority: hasUrgent ? "urgent" : "normal" };
}

export default function SmartPromptsBar({
  conditionState,
  detectedCue,
  selectedIndex,
  selectedPromptIds,
  onChangeIndex,
  onToggleSelect,
  onSendSummary,
  onClearSummary,
  onSendToCaretaker,
  onSendToAI,
}: SmartPromptsBarProps) {
  const prompts = useMemo(
    () => buildContextualPrompts(conditionState, detectedCue),
    [conditionState, detectedCue],
  );
  const safeIndex = ((selectedIndex % prompts.length) + prompts.length) % prompts.length;
  const activePrompt = prompts[safeIndex];
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const checkedItems = useMemo(
    () => prompts.filter((p) => selectedPromptIds.includes(p.id)),
    [prompts, selectedPromptIds],
  );

  // Smoothly scroll highlighted prompt card into view on thumb/fist/head navigation
  useEffect(() => {
    const el = cardRefs.current[safeIndex];
    el?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [safeIndex]);

  const sendActive = (target: "caretaker" | "ai", item = activePrompt) => {
    tts.speak(item.reply);
    if (target === "caretaker") {
      onSendToCaretaker(item.reply, item.category === "urgent" ? "urgent" : "normal");
    } else {
      onSendToAI(item.reply);
    }
  };

  return (
    <section className="smart-prompts-bar" aria-label="Auto-generated quick check-in prompts">
      <div className="smart-prompts-top">
        <div className="smart-prompts-label">
          <span>✨ QUICK CHECK-IN</span>
          <span className="smart-prompts-hint">
            👍 Add &amp; Next • ✊ / ✌️ Next • 👎 Skip • ✋ Send Summary • Head ◀/▶
          </span>
        </div>
        <div className="smart-prompts-nav">
          <button
            type="button"
            className="icon-action-btn"
            onClick={() => onChangeIndex(safeIndex - 1)}
            aria-label="Previous prompt"
          >
            ◀ Prev
          </button>
          <span className="smart-prompts-counter">
            {safeIndex + 1}/{prompts.length}
          </span>
          <button
            type="button"
            className="icon-action-btn"
            onClick={() => onChangeIndex(safeIndex + 1)}
            aria-label="Next prompt"
          >
            Next ▶
          </button>
        </div>
      </div>

      <div className="smart-prompts-track">
        {prompts.map((item, idx) => {
          const isActive = idx === safeIndex;
          const isChecked = selectedPromptIds.includes(item.id);
          return (
            <div
              key={item.id}
              ref={(el) => {
                cardRefs.current[idx] = el;
              }}
              className={`prompt-chip-card prompt-chip-card--${item.category} ${
                isActive ? "is-selected" : ""
              } ${isChecked ? "is-checked" : ""}`}
              onClick={() => {
                onChangeIndex(idx);
                onToggleSelect(item);
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  onChangeIndex(idx);
                  onToggleSelect(item);
                }
              }}
            >
              <div className="prompt-chip-head">
                <div className="prompt-chip-question">{item.question}</div>
                {isChecked && <span className="prompt-check-badge">✓</span>}
              </div>
              <div className="prompt-chip-reply">“{item.reply}”</div>
              <div className="prompt-chip-actions">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onChangeIndex(idx);
                    onToggleSelect(item);
                  }}
                >
                  {isChecked ? "✓ Picked" : "+ Pick"}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onChangeIndex(idx);
                    sendActive("caretaker", item);
                  }}
                >
                  📣 Send
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onChangeIndex(idx);
                    sendActive("ai", item);
                  }}
                >
                  🤖 AI
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected Summary Tray (auto-sends to caretaker after pause or immediately via button / Open Palm) */}
      {checkedItems.length > 0 && (
        <div className="summary-tray">
          <div className="summary-tray-text">
            <strong>Summary ({checkedItems.length}):</strong>{" "}
            {checkedItems.map((c) => c.question.replace("?", "")).join(", ")}
            <span className="muted-text"> • auto-sending to caretaker...</span>
          </div>
          <div className="summary-tray-actions">
            <button
              type="button"
              className="secondary-btn"
              onClick={onClearSummary}
            >
              Clear
            </button>
            <button
              type="button"
              className="neural-button"
              onClick={() => onSendSummary(checkedItems)}
            >
              📤 Send Summary Now
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
