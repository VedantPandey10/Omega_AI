import { useEffect, useRef, useState } from "react";
import { predictText } from "../services/api";

interface VirtualKeyboardProps {
  cursor: { x: number; y: number };
  onKeyPress: (key: string) => void;
  onHoverKey: (key: string | null) => void;
  onSpeakText?: () => void;
  onClearText?: () => void;
  onSendToCaretaker?: () => void;
  onSelectSuggestion?: (suggestion: string, replaceAll?: boolean) => void;
  currentText?: string;
  active: boolean; // face-tracking cursor active
  dwellMs?: number;
}

const ALPHA_ROWS = [
  ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
  ["shift", "Z", "X", "C", "V", "B", "N", "M", "⌫"],
  ["123", " ", ",", ".", "?"],
  ["speak", "clear", "caretaker", "enter"],
];

const NUM_ROWS = [
  ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
  ["-", "/", ":", ";", "(", ")", "$", "&", "@", '"'],
  ["ABC", "!", "'", "+", "=", "%", "*", "#", "⌫"],
  ["ABC", " ", ",", ".", "?"],
  ["speak", "clear", "caretaker", "enter"],
];

export default function VirtualKeyboard({
  cursor,
  onKeyPress,
  onHoverKey,
  onSpeakText,
  onClearText,
  onSendToCaretaker,
  onSelectSuggestion,
  currentText = "",
  active,
  dwellMs = 1200,
}: VirtualKeyboardProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [dwellProgress, setDwellProgress] = useState(0);
  const [shifted, setShifted] = useState(true);
  const [mode, setMode] = useState<"alpha" | "num">("alpha");
  const [wordSuggestions, setWordSuggestions] = useState<string[]>(["I need", "Please", "Yes", "No", "Thank you"]);
  const [sentenceSuggestions, setSentenceSuggestions] = useState<string[]>([]);

  const dwellStartRef = useRef<{ key: string; start: number } | null>(null);

  // Fetch smart word/sentence predictions
  useEffect(() => {
    const timer = window.setTimeout(async () => {
      try {
        const res = await predictText(currentText, 5);
        if (res.data.words?.length) setWordSuggestions(res.data.words);
        setSentenceSuggestions(res.data.sentences || []);
      } catch {
        // Keep current suggestions on transient error
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [currentText]);

  const triggerKey = (rawKey: string) => {
    if (rawKey === "shift") {
      setShifted((s) => !s);
      return;
    }
    if (rawKey === "123") {
      setMode("num");
      return;
    }
    if (rawKey === "ABC") {
      setMode("alpha");
      return;
    }
    if (rawKey === "speak") {
      onSpeakText?.();
      return;
    }
    if (rawKey === "clear") {
      onClearText?.();
      return;
    }
    if (rawKey === "caretaker") {
      onSendToCaretaker?.();
      return;
    }
    if (rawKey === "⌫" || rawKey === "enter" || rawKey === " ") {
      onKeyPress(rawKey);
      return;
    }
    const out = mode === "alpha" && !shifted ? rawKey.toLowerCase() : rawKey;
    onKeyPress(out);
    if (mode === "alpha" && shifted && /^[A-Z]$/.test(rawKey)) {
      setShifted(false);
    }
  };

  // Hit-test face-tracking cursor + dwell progress
  useEffect(() => {
    if (!active || !containerRef.current) {
      setHoveredKey(null);
      setDwellProgress(0);
      dwellStartRef.current = null;
      return;
    }

    const elements = containerRef.current.querySelectorAll(".v-key");
    let found: string | null = null;
    elements.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (
        cursor.x >= rect.left &&
        cursor.x <= rect.right &&
        cursor.y >= rect.top &&
        cursor.y <= rect.bottom
      ) {
        found = el.getAttribute("data-key");
      }
    });

    setHoveredKey(found);
    onHoverKey(found);

    if (!found) {
      dwellStartRef.current = null;
      setDwellProgress(0);
      return;
    }

    const now = performance.now();
    if (!dwellStartRef.current || dwellStartRef.current.key !== found) {
      dwellStartRef.current = { key: found, start: now };
      setDwellProgress(0);
    } else if (dwellMs > 0) {
      const elapsed = now - dwellStartRef.current.start;
      const pct = Math.min(100, (elapsed / dwellMs) * 100);
      setDwellProgress(pct);
      if (elapsed >= dwellMs) {
        triggerKey(found);
        dwellStartRef.current = { key: found, start: now + 350 };
        setDwellProgress(0);
      }
    }
  }, [cursor, active, dwellMs]);

  const rows = mode === "alpha" ? ALPHA_ROWS : NUM_ROWS;

  return (
    <div className="virtual-keyboard-wrapper" ref={containerRef}>
      {/* Smart Prediction Bar */}
      <div className="prediction-bar">
        <span className="prediction-label">PREDICT</span>
        {wordSuggestions.map((w) => (
          <button
            key={w}
            type="button"
            className="prediction-chip"
            onClick={() => onSelectSuggestion?.(w, false)}
          >
            {w}
          </button>
        ))}
        {sentenceSuggestions.slice(0, 2).map((s) => (
          <button
            key={s}
            type="button"
            className="prediction-chip prediction-chip--sentence"
            onClick={() => onSelectSuggestion?.(s, true)}
          >
            “{s}”
          </button>
        ))}
      </div>

      {/* Keyboard Rows */}
      <div className="virtual-keyboard">
        {rows.map((row, i) => (
          <div key={i} className="v-row">
            {row.map((key) => {
              let label = mode === "alpha" && /^[A-Z]$/.test(key) && !shifted ? key.toLowerCase() : key;
              let className = "v-key";

              if (key === " ") {
                label = "SPACE";
                className += " space";
              } else if (key === "⌫") {
                label = "DEL";
                className += " backspace";
              } else if (key === "enter") {
                label = "TO AI";
                className += " enter";
              } else if (key === "caretaker") {
                label = "📣 CARETAKER";
                className += " caretaker";
              } else if (key === "shift") {
                label = shifted ? "⇧ ON" : "⇧";
                className += shifted ? " mod active-mod" : " mod";
              } else if (key === "123" || key === "ABC") {
                className += " mod";
              } else if (key === "speak") {
                label = "🔊 SPEAK";
                className += " action";
              } else if (key === "clear") {
                label = "CLEAR";
                className += " danger-mod";
              }

              const isHovered = hoveredKey === key;
              if (isHovered) className += " hovered";

              return (
                <button
                  type="button"
                  key={`${i}-${key}`}
                  data-key={key}
                  className={className}
                  onClick={() => triggerKey(key)}
                >
                  <span>{label}</span>
                  {isHovered && active && dwellMs > 0 && (
                    <span className="dwell-bar" style={{ width: `${dwellProgress}%` }} />
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
