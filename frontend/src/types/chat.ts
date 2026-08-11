export interface ContextMetadata {
  emotion_trend: string;
  current_emotion?: string;
  memories_used: number;
  session_message_count: number;
  patient_condition?: string;
  personalization_level: 'basic' | 'moderate' | 'rich';
}

export interface Message {
  from: "user" | "bot";
  text: string;
  context?: ContextMetadata;
}
