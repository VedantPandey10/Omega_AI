const API_BASE = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000';

const TOKEN_KEY = 'omega_caretaker_access_token';
const REFRESH_KEY = 'omega_caretaker_refresh_token';
const USER_KEY = 'omega_caretaker_user';

export interface CaretakerUser {
  id: string;
  user_code?: string | null;
  username: string;
  full_name?: string | null;
  role: 'patient' | 'caregiver' | 'doctor';
  email?: string | null;
  phone?: string | null;
  address?: string | null;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  user: CaretakerUser;
}

export interface LivePatient {
  id: string;
  user_code?: string | null;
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

export interface CaretakerMLAssessment {
  available: boolean;
  classification?: 'Normal' | 'Doubtful' | 'Severe' | null;
  category?: 'Normal' | 'Abnormal' | 'Critical' | null;
  severity_color?: 'green' | 'yellow' | 'red' | null;
  prediction?: 'May need doctor' | 'Urgent need' | null;
  response_message?: string;
  vital_flags?: string[];
  recommended_actions?: string[];
  urgent_precautions?: string[];
  adversity_score?: number | null;
  confidence?: number;
  probabilities?: Record<string, number>;
  model_version?: string;
  clinically_validated?: boolean;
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
  metadata_json?: { ml_assessment?: CaretakerMLAssessment } | null;
  ml_assessment?: CaretakerMLAssessment | null;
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

export function saveUser(user: CaretakerUser) {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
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
  phone?: string;
  email?: string;
  address?: string;
  role: 'caregiver' | 'doctor';
}) =>
  apiFetch<TokenResponse>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const fetchMe = () => apiFetch<CaretakerUser>('/auth/me');

export const updateMyProfile = (payload: {
  full_name?: string;
  phone?: string;
  email?: string;
  address?: string;
}) =>
  apiFetch<CaretakerUser>('/auth/me', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });

export const fetchDashboard = () => apiFetch<DashboardData>('/caregiver/dashboard');
export const fetchPatients = () => apiFetch<LivePatient[]>('/caregiver/patients');
export const linkPatient = (
  patient_username: string,
  relationship_role: 'primary' | 'secondary' | 'doctor' = 'primary',
) =>
  apiFetch<{ status: string; patient_id: string; patient_code?: string | null; patient_name: string }>(
    '/caregiver/patients/link',
    {
      method: 'POST',
      body: JSON.stringify({
        patient_username,
        relationship_role,
        is_primary: relationship_role === 'primary',
      }),
    },
  );

export const linkPatientByCode = (
  patient_code: string,
  relationship_role: 'primary' | 'secondary' | 'doctor' = 'primary',
) =>
  apiFetch<{ status: string; patient_id: string; patient_code?: string | null; patient_name: string }>(
    '/caregiver/patients/link',
    {
      method: 'POST',
      body: JSON.stringify({
        patient_code: patient_code.trim().toUpperCase(),
        relationship_role,
        is_primary: relationship_role === 'primary',
      }),
    },
  );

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

// ─── Messaging & Notifications ───────────────────────────────────────────────

export interface MessageAttachmentItem {
  id: string;
  attachment_type: 'voice' | 'image' | 'file';
  filename: string;
  mime_type: string;
  size_bytes: number;
  duration_seconds?: number | null;
  download_url: string;
}

export interface PatientMessageItem {
  id: string;
  patient_id: string;
  sender_id: string;
  sender_name: string;
  sender_role: string;
  message_type: string;
  priority: 'normal' | 'urgent' | 'emergency';
  body: string;
  delivery_status: 'sent' | 'delivered' | 'read';
  delivered_at?: string | null;
  read_at?: string | null;
  acknowledged_at?: string | null;
  created_at: string;
  attachments: MessageAttachmentItem[];
}

export interface UnreadCounts {
  total_unread_messages: number;
  by_patient: Record<string, number>;
  unread_notifications: number;
}

export interface NotificationItem {
  id: string;
  patient_id?: string | null;
  category: string;
  priority: string;
  title: string;
  body: string;
  resource_type?: string | null;
  resource_id?: string | null;
  is_read: boolean;
  created_at: string;
}

export const fetchPatientMessages = (patientId: string) =>
  apiFetch<PatientMessageItem[]>(`/messages/${patientId}`);

export const sendDirectMessage = (
  patientId: string,
  body: string,
  priority: 'normal' | 'urgent' | 'emergency' = 'normal',
) =>
  apiFetch<PatientMessageItem>('/messages/send', {
    method: 'POST',
    body: JSON.stringify({ patient_id: patientId, body, priority, message_type: 'text' }),
  });

export const acknowledgePatientMessages = (patientId: string, status: 'delivered' | 'read' | 'acknowledged' = 'read') =>
  apiFetch<{ status: string; updated: number }>('/messages/acknowledge', {
    method: 'POST',
    body: JSON.stringify({ patient_id: patientId, status }),
  });

export const fetchUnreadCounts = () => apiFetch<UnreadCounts>('/messages/unread');

export const fetchNotifications = () => apiFetch<NotificationItem[]>('/messages/notifications');

export const markNotificationRead = (id: string) =>
  apiFetch(`/messages/notifications/${id}/read`, { method: 'POST' });

export const markAllNotificationsRead = () =>
  apiFetch('/messages/notifications/read-all', { method: 'POST' });

export async function fetchAuthenticatedBlob(relativeUrl: string): Promise<Blob> {
  const token = getToken();
  const res = await fetch(`${API_BASE}${relativeUrl}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error(`Failed to fetch file (${res.status})`);
  return res.blob();
}

// ─── SOS Emergency ───────────────────────────────────────────────────────────

export interface SosAlertItem {
  id: string;
  event_code: string;
  patient_id: string;
  patient_name: string;
  patient_phone?: string | null;
  trigger_source: string;
  message: string;
  status: 'active' | 'acknowledged' | 'escalated' | 'resolved' | 'cancelled';
  escalation_level: number;
  latest_vitals_snapshot?: {
    heart_rate?: number | null;
    spo2?: number | null;
    body_temperature?: number | null;
    respiratory_rate?: number | null;
    eda_level?: number | null;
    condition_state?: string | null;
    recorded_at?: string | null;
  } | null;
  created_at: string;
  acknowledged_at?: string | null;
  escalated_at?: string | null;
  resolved_at?: string | null;
  acknowledgements: Array<{
    id: string;
    caretaker_id: string;
    action: string;
    notes?: string | null;
    created_at: string;
  }>;
}

export const fetchSosAlerts = (status?: string) =>
  apiFetch<SosAlertItem[]>(`/sos${status ? `?status=${encodeURIComponent(status)}` : ''}`);

export const actOnSos = (
  sosId: string,
  action: 'acknowledge' | 'escalate' | 'resolve' | 'cancel',
  notes?: string,
) =>
  apiFetch<SosAlertItem>(`/sos/${sosId}/${action}`, {
    method: 'POST',
    body: JSON.stringify({ notes }),
  });

// ─── AI Medical Reports ──────────────────────────────────────────────────────

export interface MedicalSummaryItem {
  id: string;
  report_id: string;
  patient_id: string;
  generated_by_provider: string;
  structured_json: {
    patient_information?: Record<string, string>;
    medical_history?: string[];
    current_conditions?: string[];
    test_results?: Array<{
      name: string;
      value: string;
      unit: string;
      reference_range: string;
      flag: string;
      page?: string;
    }>;
    abnormal_findings?: Array<{
      finding: string;
      value: string;
      reference_range: string;
      page?: string;
    }>;
    medications?: string[];
    allergies?: string[];
    doctors_advice?: string[];
    follow_up?: string[];
    missing_information?: string[];
    plain_language_explanation?: string;
    source_page_references?: string[];
    ai_generated?: boolean;
    disclaimer?: string;
  };
  plain_language_explanation?: string | null;
  caretaker_notes?: string | null;
  doctor_reviewed: boolean;
  doctor_reviewed_at?: string | null;
  ai_generated: boolean;
  created_at: string;
}

export interface MedicalReportItem {
  id: string;
  patient_id: string;
  title: string;
  report_type: string;
  report_date?: string | null;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  page_count: number;
  extraction_method: string;
  has_text: boolean;
  file_download_url: string;
  created_at: string;
  summary?: MedicalSummaryItem | null;
}

export interface ReportComparison {
  patient_id: string;
  report_a: MedicalReportItem;
  report_b: MedicalReportItem;
  diff: {
    abnormal_count_a: number;
    abnormal_count_b: number;
    medications_a: string[];
    medications_b: string[];
    conditions_a: string[];
    conditions_b: string[];
  };
  disclaimer: string;
}

export const fetchMedicalReports = (patientId: string, q?: string) =>
  apiFetch<MedicalReportItem[]>(
    `/reports/${patientId}${q ? `?q=${encodeURIComponent(q)}` : ''}`,
  );

export async function uploadMedicalReport(payload: {
  file: File;
  patient_id: string;
  title: string;
  report_type: string;
  report_date?: string;
}): Promise<MedicalReportItem> {
  const token = getToken();
  const fd = new FormData();
  fd.append('file', payload.file);
  fd.append('patient_id', payload.patient_id);
  fd.append('title', payload.title);
  fd.append('report_type', payload.report_type);
  if (payload.report_date) fd.append('report_date', payload.report_date);

  const res = await fetch(`${API_BASE}/reports/upload`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: fd,
  });
  if (!res.ok) {
    let detail = `Upload failed (${res.status})`;
    try {
      const b = await res.json();
      if (b?.detail) detail = b.detail;
    } catch {
      // ignore
    }
    throw new Error(detail);
  }
  return (await res.json()) as MedicalReportItem;
}

export const saveReportNotes = (summaryId: string, caretaker_notes: string) =>
  apiFetch<MedicalSummaryItem>(`/reports/summary/${summaryId}/notes`, {
    method: 'PATCH',
    body: JSON.stringify({ caretaker_notes }),
  });

export const markReportReviewed = (summaryId: string) =>
  apiFetch<MedicalSummaryItem>(`/reports/summary/${summaryId}/review`, {
    method: 'POST',
  });

export const compareMedicalReports = (report_id_a: string, report_id_b: string) =>
  apiFetch<ReportComparison>('/reports/compare', {
    method: 'POST',
    body: JSON.stringify({ report_id_a, report_id_b }),
  });

export const deleteMedicalReport = (reportId: string) =>
  apiFetch(`/reports/${reportId}`, { method: 'DELETE' });

// ─── Live Camera (WebRTC) ────────────────────────────────────────────────────

export interface FaceCuesSnapshot {
  ml_cue?: 'Calm' | 'Uneasy' | 'Discomfort' | null;
  ml_confidence?: number;
  sweat_cue: number;
  uneasiness_cue: number;
  discomfort_cue: number;
  condition_state: 'GOOD' | 'CONCERNING' | 'CRITICAL' | 'UNCERTAIN';
  signals?: string[];
  updated_at?: string;
}

export interface CameraStatusItem {
  patient_id: string;
  patient_online: boolean;
  consent_camera: boolean;
  consent_monitoring?: boolean;
  status: 'active' | 'waiting' | 'stopped';
  session_id?: string | null;
  consent_confirmed: boolean;
  stream_quality: string;
  recording: boolean;
  started_at?: string | null;
  face_cues?: FaceCuesSnapshot | null;
}

export const setMonitoringControl = (patientId: string, enabled: boolean) =>
  apiFetch<{
    patient_id: string;
    consent_monitoring: boolean;
    consent_camera: boolean;
    requires_patient_consent: boolean;
  }>(`/camera/monitoring-control/${patientId}`, {
    method: 'POST',
    body: JSON.stringify({ enabled }),
  });

export interface CameraLogItem {
  id: string;
  actor_name: string;
  action: string;
  details?: Record<string, unknown> | null;
  created_at: string;
}

export const fetchIceConfig = () =>
  apiFetch<{ iceServers: RTCIceServer[] }>('/camera/ice-config');

export const fetchCameraStatus = (patientId: string) =>
  apiFetch<CameraStatusItem>(`/camera/status/${patientId}`);

export const startViewingCamera = (patientId: string) =>
  apiFetch<{ status: string; session_id: string; recording: boolean }>(
    `/camera/view/${patientId}/start`,
    { method: 'POST' },
  );

export const stopViewingCamera = (patientId: string) =>
  apiFetch(`/camera/view/${patientId}/stop`, { method: 'POST' });

export const stopPatientCamera = (patientId: string) =>
  apiFetch('/camera/session/stop', {
    method: 'POST',
    body: JSON.stringify({ patient_id: patientId }),
  });

export const fetchCameraLogs = (patientId: string) =>
  apiFetch<CameraLogItem[]>(`/camera/logs/${patientId}`);
