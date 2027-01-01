import axios, { AxiosError, InternalAxiosRequestConfig } from "axios";

const API_BASE = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

const TOKEN_KEY = "omega_patient_access_token";
const REFRESH_KEY = "omega_patient_refresh_token";
const USER_KEY = "omega_patient_user";

export const api = axios.create({
  baseURL: API_BASE,
});

export interface AuthUser {
  id: string;
  user_code?: string | null;
  username: string;
  full_name?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  role: "patient" | "caregiver" | "doctor";
  is_active: boolean;
  created_at: string;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  user: AuthUser;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): AuthUser | null {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export function saveAuth(data: TokenResponse) {
  localStorage.setItem(TOKEN_KEY, data.access_token);
  localStorage.setItem(REFRESH_KEY, data.refresh_token);
  localStorage.setItem(USER_KEY, JSON.stringify(data.user));
}

export function saveStoredUser(user: AuthUser) {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(USER_KEY);
}

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  async (err: AxiosError) => {
    const original = err.config as InternalAxiosRequestConfig & { _retry?: boolean };
    if (
      err.response?.status === 401 &&
      original &&
      !original._retry &&
      !original.url?.includes("/auth/")
    ) {
      const refreshToken = localStorage.getItem(REFRESH_KEY);
      if (refreshToken) {
        original._retry = true;
        try {
          const refreshRes = await axios.post<TokenResponse>(`${API_BASE}/auth/refresh`, {
            refresh_token: refreshToken,
          });
          saveAuth(refreshRes.data);
          original.headers.Authorization = `Bearer ${refreshRes.data.access_token}`;
          return api(original);
        } catch {
          clearAuth();
        }
      }
    }
    return Promise.reject(err);
  },
);

// ─── Auth API ────────────────────────────────────────────────────────────────

export const loginUser = (username: string, password: string) =>
  api.post<TokenResponse>("/auth/login", { username, password });

export const registerUser = (payload: {
  username: string;
  password: string;
  full_name?: string;
  email?: string;
  phone?: string;
  address?: string;
  role?: "patient" | "caregiver" | "doctor";
}) => api.post<TokenResponse>("/auth/register", { role: "patient", ...payload });

export const fetchMe = () => api.get<AuthUser>("/auth/me");

export const updateMyProfile = (payload: {
  full_name?: string;
  phone?: string;
  email?: string;
  address?: string;
}) => api.put<AuthUser>("/auth/me", payload);

// ─── Chat & Sessions ─────────────────────────────────────────────────────────

export interface ContextMetadata {
  emotion_trend: string;
  current_emotion: string | null;
  memories_used: number;
  session_message_count: number;
  patient_condition: string | null;
  personalization_level: string;
  ai_provider?: string;
  memories_extracted: Array<{ key: string; value: string; category: string; action: string }>;
}

export interface ChatResponseData {
  reply: string;
  suggestions?: string[];
  emotion_detected?: string | null;
  session_id?: string | null;
  context?: ContextMetadata | null;
}

export interface ChatSessionItem {
  id: string;
  title: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  emotion?: string | null;
  session_id?: string | null;
  source?: string;
  created_at: string;
}

export const sendMessage = (
  text: string,
  emotion?: string | null,
  emotionConfidence?: number | null,
  sessionId?: string | null,
  source: string = "text",
) =>
  api.post<ChatResponseData>("/chat/", {
    text,
    emotion: emotion || undefined,
    emotion_confidence: emotionConfidence || undefined,
    session_id: sessionId || undefined,
    source,
  });

export const listSessions = () => api.get<ChatSessionItem[]>("/chat/sessions");
export const createSession = (title: string) =>
  api.post<ChatSessionItem>("/chat/sessions", { title });
export const deleteSession = (sessionId: string) =>
  api.delete(`/chat/sessions/${sessionId}`);
export const getChatHistory = (sessionId?: string | null, limit = 50) =>
  api.get<ChatMessageItem[]>("/chat/history", {
    params: { session_id: sessionId || undefined, limit },
  });

export const predictText = (partial_text: string, max_suggestions = 5) =>
  api.post<{ words: string[]; sentences: string[] }>("/chat/predict", {
    partial_text,
    max_suggestions,
  });

export const smartExpand = (keyword: string, context?: string) =>
  api.post<{ expanded: string[] }>("/chat/expand", { keyword, context });

// ─── Settings & Profile ──────────────────────────────────────────────────────

export interface UserSettings {
  cursor_speed: number;
  blink_duration_ms: number;
  dwell_time_ms: number;
  blink_action: string;
  double_blink_action: string;
  long_blink_action: string;
  head_tracking_enabled: boolean;
  voice_input_enabled: boolean;
  font_size: number;
  high_contrast: boolean;
  dark_mode: boolean;
  preferred_voice: string;
  preferred_language: string;
  speech_rate: number;
  speech_volume: number;
  eye_sensitivity: number;
  head_range: number;
  tts_enabled: boolean;
  gesture_mappings: Record<string, string>;
  quick_phrases: string[];
  calibration_data?: Record<string, unknown> | null;
}

export const getSettings = () => api.get<UserSettings>("/settings");
export const updateSettings = (patch: Partial<UserSettings>) =>
  api.put<UserSettings>("/settings", patch);

export interface PatientProfileData {
  id: string;
  user_id: string;
  condition?: string | null;
  blood_group?: string | null;
  room_number?: string | null;
  allergies?: string | null;
  current_medications?: string | null;
  primary_language: string;
  consent_monitoring: boolean;
  consent_camera: boolean;
  consent_ai_memory: boolean;
  notes?: string | null;
}

export const getPatientProfile = () => api.get<PatientProfileData>("/patient/profile");
export const updatePatientProfile = (patch: Partial<PatientProfileData>) =>
  api.put<PatientProfileData>("/patient/profile", patch);

// ─── Vision & Gestures ───────────────────────────────────────────────────────

export interface GestureItem {
  id: string;
  gesture: string;
  interpreted_command: string;
  source: string;
  confidence?: number | null;
  confirmed: boolean;
  recorded_at: string;
}

export const logGesture = (payload: {
  gesture: string;
  interpreted_command: string;
  source?: "hand" | "blink" | "head" | "expression";
  confidence?: number;
  confirmed?: boolean;
}) => api.post<GestureItem>("/vision/gestures", payload);

export const listGestures = (limit = 20) =>
  api.get<GestureItem[]>("/vision/gestures", { params: { limit } });

// ─── HealthGuard & Emergency ─────────────────────────────────────────────────

export interface MLAssessment {
  available: boolean;
  classification: "Normal" | "Doubtful" | "Severe" | null;
  prediction: "May need doctor" | "Urgent need" | null;
  adversity_score: number | null;
  confidence: number;
  probabilities: Record<string, number>;
  model_version: string;
  external_ai_dependency: boolean;
  clinically_validated: boolean;
  disclaimer: string;
}

export interface MLModelInfo {
  available: boolean;
  model_version: string;
  external_ai_dependency?: boolean;
  clinically_validated?: boolean;
  metrics?: {
    classification?: { test_accuracy?: number; test_macro_f1?: number; val_accuracy?: number };
    regression?: { test_mae?: number; test_rmse?: number; test_r2?: number };
  };
  disclaimer?: string;
}

export interface HealthReadingItem {
  id: string;
  patient_id: string;
  heart_rate?: number | null;
  spo2?: number | null;
  body_temperature?: number | null;
  respiratory_rate?: number | null;
  eda_level?: number | null;
  movement_status?: string | null;
  fall_detected: boolean;
  facial_cue?: string | null;
  source_type: "sensor" | "manual" | "simulated";
  data_quality: string;
  rule_level: "green" | "yellow" | "red";
  condition_state: "GOOD" | "CONCERNING" | "CRITICAL" | "UNCERTAIN";
  risk_score?: number | null;
  abnormalities_json?: Array<{
    metric: string;
    level: string;
    label: string;
    measured_value: unknown;
    unit: string;
  }> | null;
  metadata_json?: { ml_assessment?: MLAssessment } | null;
  ml_assessment?: MLAssessment | null;
  recorded_at: string;
}

export interface HealthAlertItem {
  id: string;
  patient_id: string;
  patient_name?: string | null;
  level: "green" | "yellow" | "red";
  severity: string;
  status: string;
  alert_type: string;
  title: string;
  message: string;
  detected_conditions?: string[] | null;
  risk_score?: number | null;
  is_predicted: boolean;
  requires_emergency_services: boolean;
  escalation_level: number;
  created_at: string;
}

export interface HealthSummary {
  patient_id: string;
  latest_reading: HealthReadingItem | null;
  condition_state: string;
  rule_level: string;
  active_devices: Array<{ id: string; device_name: string; device_type: string; status: string }>;
  recent_alerts: HealthAlertItem[];
  open_alert_count: number;
  disclaimer: string;
}

export const getHealthSummary = (patientId: string) =>
  api.get<HealthSummary>(`/health/summary/${patientId}`);

export const getHealthReadings = (patientId: string, hours = 24) =>
  api.get<HealthReadingItem[]>(`/health/readings/${patientId}`, { params: { hours } });

export const ingestHealthReading = (payload: {
  heart_rate?: number;
  spo2?: number;
  body_temperature?: number;
  respiratory_rate?: number;
  eda_level?: number;
  movement_status?: "normal" | "restless" | "minimal" | "immobile";
  fall_detected?: boolean;
  facial_cue?: string;
  source_type: "sensor" | "manual" | "simulated";
}) => api.post<HealthReadingItem>("/health/readings", payload);

export const triggerEmergencyAlert = (payload: {
  alert_type?: string;
  message?: string;
  confirmed?: boolean;
}) => api.post<HealthAlertItem>("/health/alerts/emergency", payload);

export const sendAutoSos = (payload: {
  trigger_type: string;
  message: string;
  detected_signals: string[];
  metrics?: Record<string, unknown>;
  source_type?: string;
}) => api.post<HealthAlertItem>("/health/alerts/auto-sos", payload);

export const sendMessageToCaretaker = (text: string, priority: "normal" | "urgent" = "normal") =>
  api.post<{ status: string; message_id: string; notified_caretakers: number; text: string }>(
    "/caregiver/message",
    { text, priority },
  );

export const sendPatientMessageV2 = (
  body: string,
  priority: "normal" | "urgent" | "emergency" = "normal",
  messageType: "text" | "preset" | "emergency" = "text",
) =>
  api.post<{
    id: string;
    delivery_status: string;
    notified_recipients: number;
    body: string;
  }>("/messages/send", {
    body,
    priority,
    message_type: messageType,
  });

export const triggerInstantSosV2 = (
  message: string,
  triggerSource: "manual_button" | "gesture" | "voice" | "blink" | "auto_monitor" = "manual_button",
) =>
  api.post<{
    id: string;
    event_code: string;
    patient_id: string;
    status: string;
    message: string;
    created_at: string;
  }>("/sos/trigger", {
    message,
    trigger_source: triggerSource,
  });

export const fetchIceConfig = () =>
  api.get<{ iceServers: RTCIceServer[] }>("/camera/ice-config");

export const startLiveCameraSession = (consentConfirmed: boolean) =>
  api.post<{ session_id: string; status: string; consent_confirmed: boolean }>(
    "/camera/session/start",
    { consent_confirmed: consentConfirmed, stream_quality: "auto" },
  );

export const stopLiveCameraSession = () =>
  api.post<{ status: string }>("/camera/session/stop", {});

export const getMLModelInfo = () => api.get<MLModelInfo>("/health/ml/info");

export const predictHealthSeverity = (payload: {
  heart_rate?: number;
  spo2?: number;
  body_temperature?: number;
  respiratory_rate?: number;
  eda_level?: number;
  movement_status?: "normal" | "restless" | "minimal" | "immobile";
  fall_detected?: boolean;
  mouth_open_cue?: number;
  breath_motion_cue?: number;
  stress_cue?: number;
}) => api.post<MLAssessment>("/health/ml/predict", payload);

export const transitionAlert = (
  alertId: string,
  action: "acknowledge" | "escalate" | "resolve" | "cancel",
  notes?: string,
) => api.post<HealthAlertItem>(`/health/alerts/${alertId}/${action}`, { notes });

// ─── Resources: Medicines, Reminders, Emergency Contacts ─────────────────────

export interface MedicineItem {
  id: string;
  name: string;
  dosage?: string | null;
  frequency?: string | null;
  time_of_day?: string | null;
  is_active: boolean;
}

export interface ReminderItem {
  id: string;
  title: string;
  description?: string | null;
  scheduled_time: string;
  is_completed: boolean;
  reminder_type: string;
}

export interface EmergencyContactItem {
  id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  relationship_type?: string | null;
  is_primary: boolean;
}

export const listMedicines = () => api.get<MedicineItem[]>("/resources/medicines");
export const createMedicine = (payload: { name: string; dosage?: string; frequency?: string; time_of_day?: string }) =>
  api.post<MedicineItem>("/resources/medicines", payload);
export const deleteMedicine = (id: string) => api.delete(`/resources/medicines/${id}`);

export const listReminders = () => api.get<ReminderItem[]>("/resources/reminders");
export const createReminder = (payload: { title: string; scheduled_time: string; reminder_type?: string }) =>
  api.post<ReminderItem>("/resources/reminders", payload);
export const completeReminder = (id: string) => api.post(`/resources/reminders/${id}/complete`);

export const listEmergencyContacts = () =>
  api.get<EmergencyContactItem[]>("/resources/emergency-contacts");
export const createEmergencyContact = (payload: {
  name: string;
  phone?: string;
  email?: string;
  relationship_type?: string;
  is_primary?: boolean;
}) => api.post<EmergencyContactItem>("/resources/emergency-contacts", payload);
export const deleteEmergencyContact = (id: string) =>
  api.delete(`/resources/emergency-contacts/${id}`);
