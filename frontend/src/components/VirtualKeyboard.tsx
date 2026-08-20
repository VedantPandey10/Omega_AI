import { useState, useEffect, useRef, useCallback } from "react";

interface VirtualKeyboardProps {
    cursor: { x: number; y: number };
    onKeyPress: (key: string) => void;
    onHoverKey: (key: string | null) => void;
    active: boolean;
    pressedKey?: string | null;
}

const KEYS = [
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
    ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
    ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
    ["Z", "X", "C", "V", "B", "N", "M", ",", ".", "?"],
    [" ", "enter", "⌫"]
];

export default function VirtualKeyboard({
    cursor,
    onKeyPress,
    onHoverKey,
    active,
    pressedKey
}: VirtualKeyboardProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const [hoveredKey, setHoveredKey] = useState<string | null>(null);
    const [activeKeyFlash, setActiveKeyFlash] = useState<string | null>(null);

    const triggerKey = useCallback((key: string) => {
        setActiveKeyFlash(key);
        onKeyPress(key);
        setTimeout(() => {
            setActiveKeyFlash(null);
        }, 220);
    }, [onKeyPress]);

    // Visual flash when pressedKey prop updates (e.g. eye blink trigger)
    useEffect(() => {
        if (pressedKey) {
            setActiveKeyFlash(pressedKey);
            const timer = setTimeout(() => setActiveKeyFlash(null), 220);
            return () => clearTimeout(timer);
        }
    }, [pressedKey]);

    // Check hit testing with the gaze cursor
    useEffect(() => {
        if (!active || !containerRef.current) return;

        const elements = containerRef.current.querySelectorAll(".v-key");
        let foundKey: string | null = null;

        elements.forEach((el) => {
            const rect = el.getBoundingClientRect();
            if (
                cursor.x >= rect.left &&
                cursor.x <= rect.right &&
                cursor.y >= rect.top &&
                cursor.y <= rect.bottom
            ) {
                foundKey = el.getAttribute("data-key");
            }
        });

        if (foundKey !== hoveredKey) {
            setHoveredKey(foundKey);
            onHoverKey(foundKey);
        }
    }, [cursor, active, hoveredKey, onHoverKey]);

    if (!active) return null;

    return (
        <div className="virtual-keyboard" ref={containerRef}>
            {KEYS.map((row, i) => (
                <div key={i} className="v-row">
                    {row.map((key) => {
                        let label = key;
                        let extraClass = "";

                        if (key === " ") {
                            label = "␣ SPACE";
                            extraClass = " space";
                        } else if (key === "⌫") {
                            label = "⌫ DELETE";
                            extraClass = " backspace";
                        } else if (key === "enter") {
                            label = "↵ SEND_CMD";
                            extraClass = " enter";
                        }

                        const isHovered = hoveredKey === key;
                        const isFlashing = activeKeyFlash === key || (pressedKey === key);

                        return (
                            <div
                                key={key}
                                data-key={key}
                                className={`v-key${extraClass}${isHovered ? " hovered" : ""}${isFlashing ? " active-press" : ""}`}
                                onClick={() => triggerKey(key)}
                            >
                                <span className="v-key-text">{label}</span>
                            </div>
                        );
                    })}
                </div>
            ))}
        </div>
    );
}
