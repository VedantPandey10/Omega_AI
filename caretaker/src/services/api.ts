const API_BASE = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000';

const TOKEN_KEY = 'omega_caretaker_access_token';
const REFRESH_KEY = 'omega_caretaker_refresh_token';
const USER_KEY = 'omega_caretaker_user';

export interface CaretakerUser {
  id: string;
  username: string;
  full_name?: string | null;
  role: 'patient' | 'caregiver' | 'doctor';
  email?: string | null;
  phone?: string | null;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  user: CaretakerUser;
}

export interface LivePatient {
  id: string;
  username: string;
  name: string;
  condition: string;
  room: string;
  status: 'online' | 'offline';
  last_seen: string | null;
  current_emotion: string | null;
  condition_state: 'GOOD' | 'CONCERNING' | 'CRITICAL' | 'UNCERTAIN';
  rule_level: 'green' | 'yellow' | 'red';
  risk_score: number | null;
  ml_classification?: 'Normal' | 'Doubtful' | 'Severe' | null;
  ml_prediction?: 'May need doctor' | 'Urgent need' | null;
  adversity_score?: number | null;
  heart_rate: number | null;
  spo2: number | null;
  body_temperature: number | null;
  respiratory_rate: number | null;
  eda_level: number | null;
  movement_status: string | null;
  fall_detected: boolean;
  open_alerts: number;
  messages_24h: number;
  joined_at: string;
}

export interface LiveAlert {
  id: string;
  patient_id: string;
  patient_name?: string | null;
  level: 'green' | 'yellow' | 'red';
  severity: string;
  status: string;
  alert_type?: string;
  title: string;
  message: string;
  detected_conditions?: string[] | null;
  risk_score?: number | null;
  is_predicted?: boolean;
  requires_emergency_services?: boolean;
  escalation_level?: number;
  created_at: string;
}

export interface DashboardData {
  kpis: {
    total_patients: number;
    active_patients: number;
    critical_alerts: number;
    warning_alerts: number;
    avg_risk_score: number | null;
  };
  patients: LivePatient[];
  recent_alerts: LiveAlert[];
}

export interface HealthReadingItem {
  id: string;
  patient_id: string;
  heart_rate: number | null;
  spo2: number | null;
  body_temperature: number | null;
  respiratory_rate: number | null;
  eda_level: number | null;
  movement_status: string | null;
  fall_detected: boolean;
  source_type: string;
  rule_level: string;
  condition_state: string;
  risk_score: number | null;
  recorded_at: string;
}

export interface CaregiverNoteItem {
  id: string;
  patient_id: string;
  author_id: string;
  content: string;
  created_at: string;
}

export interface ConversationEntry {
  role: string;
  content: string;
  emotion?: string | null;
  source?: string;
  timestamp: string;
}

export interface EmergencyContactItem {
  id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  relationship_type?: string | null;
  is_primary: boolean;
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): CaretakerUser | null {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as CaretakerUser;
  } catch {
    return null;
  }
}

export function saveAuth(data: TokenResponse) {
  localStorage.setItem(TOKEN_KEY, data.access_token);
  localStorage.setItem(REFRESH_KEY, data.refresh_token);
  localStorage.setItem(USER_KEY, JSON.stringify(data.user));
}

export function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(USER_KEY);
}

async function apiFetch<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (res.status === 401 && retry && !path.includes('/auth/')) {
    const refresh = localStorage.getItem(REFRESH_KEY);
    if (refresh) {
      const r = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refresh }),
      });
      if (r.ok) {
        const data = (await r.json()) as TokenResponse;
        saveAuth(data);
        return apiFetch<T>(path, init, false);
      }
      clearAuth();
    }
  }
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.detail) detail = body.detail;
    } catch {
      // ignore
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export const loginCaretaker = (username: string, password: string) =>
  apiFetch<TokenResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });

export const registerCaretaker = (payload: {
  username: string;
  password: string;
  full_name?: string;
  role: 'caregiver' | 'doctor';
}) =>
  apiFetch<TokenResponse>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const fetchMe = () => apiFetch<CaretakerUser>('/auth/me');
export const fetchDashboard = () => apiFetch<DashboardData>('/caregiver/dashboard');
export const fetchPatients = () => apiFetch<LivePatient[]>('/caregiver/patients');
export const linkPatient = (patient_username: string, relationship_role: 'primary' | 'secondary' | 'doctor' = 'primary') =>
  apiFetch('/caregiver/patients/link', {
    method: 'POST',
    body: JSON.stringify({
      patient_username,
      relationship_role,
      is_primary: relationship_role === 'primary',
    }),
  });

export const fetchAlerts = (status?: string) =>
  apiFetch<LiveAlert[]>(`/health/alerts${status ? `?status=${encodeURIComponent(status)}` : ''}`);

export const actOnAlert = (
  alertId: string,
  action: 'acknowledge' | 'escalate' | 'resolve' | 'cancel',
  notes?: string,
) =>
  apiFetch<LiveAlert>(`/health/alerts/${alertId}/${action}`, {
    method: 'POST',
    body: JSON.stringify({ notes }),
  });

export const fetchPatientReadings = (patientId: string, hours = 48) =>
  apiFetch<HealthReadingItem[]>(`/health/readings/${patientId}?hours=${hours}`);

export const recordPatientReading = (payload: {
  patient_id: string;
  heart_rate?: number;
  spo2?: number;
  body_temperature?: number;
  respiratory_rate?: number;
  eda_level?: number;
  movement_status?: 'normal' | 'restless' | 'minimal' | 'immobile';
  fall_detected?: boolean;
  source_type: 'manual' | 'sensor' | 'simulated';
}) =>
  apiFetch<HealthReadingItem>('/health/readings', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const fetchPatientConversations = (patientId: string) =>
  apiFetch<ConversationEntry[]>(`/caregiver/conversations/${patientId}?limit=50`);

export const sendCaretakerReply = (patientId: string, text: string) =>
  apiFetch<{ status: string; message_id: string; text: string }>(`/caregiver/message/${patientId}`, {
    method: 'POST',
    body: JSON.stringify({ text, priority: 'normal' }),
  });

export const fetchPatientNotes = (patientId: string) =>
  apiFetch<CaregiverNoteItem[]>(`/caregiver/notes/${patientId}`);

export const addPatientNote = (patientId: string, content: string) =>
  apiFetch<CaregiverNoteItem>(`/caregiver/notes/${patientId}`, {
    method: 'POST',
    body: JSON.stringify({ content }),
  });

export const fetchEmergencyContacts = (patientId: string) =>
  apiFetch<EmergencyContactItem[]>(`/resources/emergency-contacts?patient_id=${patientId}`);
