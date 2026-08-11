import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:8000"
});

// ─── Context-Aware API ──────────────────────────────────────────────────────

export interface ContextMetadata {
  emotion_trend: string;
  current_emotion: string | null;
  memories_used: number;
  session_message_count: number;
  patient_condition: string | null;
  personalization_level: string;
  memories_extracted: Array<{ key: string; value: string; category: string; action: string }>;
}

export interface ChatResponseData {
  reply: string;
  suggestions?: string[];
  emotion_detected?: string | null;
  context?: ContextMetadata | null;
}

export interface ContextSnapshot {
  patient_name: string | null;
  condition: string | null;
  language: string;
  current_emotion: string | null;
  emotion_trend: string;
  memories_count: number;
  active_medicines: string[];
  pending_reminders: string[];
  session_message_count: number;
  personalization_level: string;
}

/**
 * Send a message to Omega AI with optional emotion context.
 */
export const sendMessage = (
  text: string,
  emotion?: string | null,
  emotionConfidence?: number | null,
  sessionId?: string | null,
) =>
  api.post<ChatResponseData>("/chat", {
    text,
    emotion: emotion || undefined,
    emotion_confidence: emotionConfidence || undefined,
    session_id: sessionId || undefined,
  });

/**
 * Fetch the current user's context snapshot (requires auth).
 */
export const getContext = (sessionId?: string | null) =>
  api.get<ContextSnapshot>("/chat/context", {
    params: sessionId ? { session_id: sessionId } : undefined,
  });
