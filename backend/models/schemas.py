from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field


# ─── Auth ─────────────────────────────────────────────────────────────────────

class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=100)
    password: str = Field(min_length=8)
    full_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    address: Optional[str] = None
    role: Literal["patient", "caregiver", "doctor"] = "patient"


class UserLogin(BaseModel):
    username: str
    password: str


class UserProfileUpdate(BaseModel):
    """Editable account profile fields. Auto-generated `user_code`, `id`, `username`, and `role` are immutable."""

    full_name: Optional[str] = Field(default=None, max_length=200)
    email: Optional[str] = Field(default=None, max_length=200)
    phone: Optional[str] = Field(default=None, max_length=50)
    address: Optional[str] = Field(default=None, max_length=1000)


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_code: Optional[str] = None
    username: str
    full_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    address: Optional[str] = None
    role: str
    is_active: bool
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: UserResponse


class RefreshRequest(BaseModel):
    refresh_token: str


# ─── Chat & Sessions ──────────────────────────────────────────────────────────

class ChatSessionCreate(BaseModel):
    title: str = "New Conversation"


class ChatSessionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    is_active: bool
    created_at: datetime
    updated_at: datetime


class ChatMessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    role: str
    content: str
    emotion: Optional[str] = None
    session_id: Optional[str] = None
    source: str = "text"
    created_at: datetime


class ChatRequest(BaseModel):
    text: str = Field(min_length=1)
    emotion: Optional[str] = None
    emotion_confidence: Optional[float] = None
    session_id: Optional[str] = None
    source: str = "text"


class ContextMetadata(BaseModel):
    emotion_trend: str = "stable"
    current_emotion: Optional[str] = None
    memories_used: int = 0
    session_message_count: int = 0
    patient_condition: Optional[str] = None
    personalization_level: str = "basic"
    ai_provider: str = "gemini"
    memories_extracted: List[dict] = Field(default_factory=list)


class ContextResponse(BaseModel):
    patient_name: Optional[str] = None
    condition: Optional[str] = None
    language: str = "en"
    current_emotion: Optional[str] = None
    emotion_trend: str = "stable"
    memories_count: int = 0
    active_medicines: List[str] = Field(default_factory=list)
    pending_reminders: List[str] = Field(default_factory=list)
    session_message_count: int = 0
    personalization_level: str = "basic"


class ChatResponse(BaseModel):
    reply: str
    suggestions: List[str] = Field(default_factory=list)
    emotion_detected: Optional[str] = None
    session_id: Optional[str] = None
    context: Optional[ContextMetadata] = None


# ─── Memory ───────────────────────────────────────────────────────────────────

class MemoryCreate(BaseModel):
    key: str
    value: str
    category: Optional[str] = None


class MemoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    key: str
    value: str
    category: Optional[str] = None


# ─── Patient Profile ─────────────────────────────────────────────────────────

class PatientProfileCreate(BaseModel):
    condition: Optional[str] = None
    date_of_birth: Optional[datetime] = None
    blood_group: Optional[str] = None
    room_number: Optional[str] = None
    allergies: Optional[str] = None
    current_medications: Optional[str] = None
    primary_language: str = "en"
    secondary_language: Optional[str] = None
    consent_monitoring: Optional[bool] = None
    consent_camera: Optional[bool] = None
    consent_ai_memory: Optional[bool] = None
    thresholds_json: Optional[dict] = None
    notes: Optional[str] = None


class PatientProfileResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    condition: Optional[str] = None
    blood_group: Optional[str] = None
    room_number: Optional[str] = None
    allergies: Optional[str] = None
    current_medications: Optional[str] = None
    primary_language: str
    consent_monitoring: bool = True
    consent_camera: bool = False
    consent_ai_memory: bool = True
    thresholds_json: Optional[dict] = None
    notes: Optional[str] = None


# ─── Medicine & Reminders ────────────────────────────────────────────────────

class MedicineCreate(BaseModel):
    name: str
    dosage: Optional[str] = None
    frequency: Optional[str] = None
    time_of_day: Optional[str] = None
    notes: Optional[str] = None


class MedicineResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    dosage: Optional[str] = None
    frequency: Optional[str] = None
    time_of_day: Optional[str] = None
    notes: Optional[str] = None
    is_active: bool


class ReminderCreate(BaseModel):
    title: str
    description: Optional[str] = None
    scheduled_time: datetime
    reminder_type: str = "medicine"


class ReminderResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    description: Optional[str] = None
    scheduled_time: datetime
    is_completed: bool
    is_acknowledged: bool
    reminder_type: str


# ─── Emergency Contact ───────────────────────────────────────────────────────

class EmergencyContactCreate(BaseModel):
    name: str
    phone: Optional[str] = None
    email: Optional[str] = None
    relationship_type: Optional[str] = None
    is_primary: bool = False


class EmergencyContactResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    phone: Optional[str] = None
    email: Optional[str] = None
    relationship_type: Optional[str] = None
    is_primary: bool


# ─── Caregiver Notes & Links ─────────────────────────────────────────────────

class CaregiverNoteCreate(BaseModel):
    content: str = Field(min_length=1)


class CaregiverNoteResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    patient_id: UUID
    author_id: UUID
    content: str
    created_at: datetime


class LinkPatientRequest(BaseModel):
    patient_code: Optional[str] = None  # Preferred: PAT-xxxxYYYY
    patient_username: Optional[str] = None  # Backward compatible
    relationship_role: Literal["primary", "secondary", "doctor"] = "primary"
    is_primary: bool = True


# ─── Settings ─────────────────────────────────────────────────────────────────

class SettingsUpdate(BaseModel):
    cursor_speed: Optional[float] = None
    blink_duration_ms: Optional[int] = None
    dwell_time_ms: Optional[int] = None
    blink_action: Optional[str] = None
    double_blink_action: Optional[str] = None
    long_blink_action: Optional[str] = None
    head_tracking_enabled: Optional[bool] = None
    voice_input_enabled: Optional[bool] = None
    font_size: Optional[int] = None
    high_contrast: Optional[bool] = None
    dark_mode: Optional[bool] = None
    preferred_voice: Optional[str] = None
    preferred_language: Optional[str] = None
    speech_rate: Optional[float] = None
    speech_volume: Optional[float] = None
    eye_sensitivity: Optional[float] = None
    head_range: Optional[float] = None
    tts_enabled: Optional[bool] = None
    gesture_mappings: Optional[Dict[str, str]] = None
    quick_phrases: Optional[List[str]] = None
    calibration_data: Optional[dict] = None


class SettingsResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    cursor_speed: float
    blink_duration_ms: int
    dwell_time_ms: int
    blink_action: str
    double_blink_action: str
    long_blink_action: str
    head_tracking_enabled: bool
    voice_input_enabled: bool
    font_size: int
    high_contrast: bool
    dark_mode: bool
    preferred_voice: str
    preferred_language: str
    speech_rate: float
    speech_volume: float
    eye_sensitivity: float
    head_range: float
    tts_enabled: bool
    gesture_mappings: Dict[str, str]
    quick_phrases: List[str]
    calibration_data: Optional[dict] = None


# ─── Emotion & Gesture ───────────────────────────────────────────────────────

class EmotionRecord(BaseModel):
    emotion: Literal["happy", "sad", "pain", "fear", "neutral", "tired"]
    confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)


class EmotionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    emotion: str
    confidence: Optional[float] = None
    detected_at: datetime


class GestureRecordCreate(BaseModel):
    gesture: str = Field(min_length=1, max_length=100)
    interpreted_command: str = Field(min_length=1, max_length=200)
    source: Literal["hand", "blink", "head", "expression"] = "hand"
    confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    confirmed: bool = False


class GestureRecordResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    gesture: str
    interpreted_command: str
    source: str
    confidence: Optional[float] = None
    confirmed: bool
    recorded_at: datetime


# ─── HealthGuard: Devices, Readings, Alerts, ML ──────────────────────────────

class DeviceCreate(BaseModel):
    device_name: str
    device_type: str
    identifier: Optional[str] = None
    status: Literal["online", "offline", "paused", "calibrating"] = "online"
    metadata_json: Optional[dict] = None


class DeviceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    patient_id: UUID
    device_name: str
    device_type: str
    identifier: Optional[str] = None
    status: str
    last_seen: Optional[datetime] = None
    metadata_json: Optional[dict] = None
    created_at: datetime


class HealthReadingCreate(BaseModel):
    patient_id: Optional[UUID] = None
    device_id: Optional[UUID] = None
    heart_rate: Optional[float] = Field(default=None, ge=20, le=260)
    spo2: Optional[float] = Field(default=None, ge=50, le=100)
    body_temperature: Optional[float] = Field(default=None, ge=30.0, le=45.0)
    respiratory_rate: Optional[float] = Field(default=None, ge=4, le=70)
    eda_level: Optional[float] = Field(default=None, ge=0, le=100)
    movement_status: Optional[Literal["normal", "restless", "minimal", "immobile"]] = None
    fall_detected: bool = False
    facial_cue: Optional[str] = None
    source_type: Literal["sensor", "manual", "simulated"] = "manual"
    metadata_json: Optional[dict] = None


class HealthReadingResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    patient_id: UUID
    device_id: Optional[UUID] = None
    heart_rate: Optional[float] = None
    spo2: Optional[float] = None
    body_temperature: Optional[float] = None
    respiratory_rate: Optional[float] = None
    eda_level: Optional[float] = None
    movement_status: Optional[str] = None
    fall_detected: bool
    facial_cue: Optional[str] = None
    source_type: str
    data_quality: str
    rule_level: str
    condition_state: str
    risk_score: Optional[float] = None
    abnormalities_json: Optional[List[dict]] = None
    metadata_json: Optional[dict] = None
    ml_assessment: Optional[dict] = None
    recorded_at: datetime


class HealthMLPredictRequest(BaseModel):
    heart_rate: Optional[float] = Field(default=None, ge=20, le=260)
    spo2: Optional[float] = Field(default=None, ge=50, le=100)
    body_temperature: Optional[float] = Field(default=None, ge=30.0, le=45.0)
    respiratory_rate: Optional[float] = Field(default=None, ge=4, le=70)
    eda_level: Optional[float] = Field(default=None, ge=0, le=100)
    movement_status: Optional[Literal["normal", "restless", "minimal", "immobile"]] = None
    fall_detected: bool = False
    mouth_open_cue: Optional[float] = Field(default=None, ge=0, le=100)
    breath_motion_cue: Optional[float] = Field(default=None, ge=0, le=100)
    stress_cue: Optional[float] = Field(default=None, ge=0, le=100)


class HealthAlertResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    patient_id: UUID
    patient_name: Optional[str] = None
    reading_id: Optional[UUID] = None
    level: str
    severity: str
    status: str
    alert_type: str
    title: str
    message: str
    detected_conditions: Optional[List[str]] = None
    risk_score: Optional[float] = None
    is_predicted: bool
    requires_emergency_services: bool
    escalation_level: int
    source_type: str
    created_at: datetime
    updated_at: datetime
    resolved_at: Optional[datetime] = None


class AlertActionRequest(BaseModel):
    notes: Optional[str] = None


class EmergencyTriggerRequest(BaseModel):
    alert_type: str = "emergency_manual"
    message: str = "Patient requested immediate assistance."
    confirmed: bool = True


class AutoSosRequest(BaseModel):
    trigger_type: str = "heavy_breathing_cue"  # heavy_breathing_cue | distress_cue | prolonged_eye_closure | gesture_sos
    message: str
    detected_signals: List[str] = Field(default_factory=list)
    metrics: Optional[Dict[str, Any]] = None
    source_type: str = "continuous_monitor"


class MLInferenceRequest(BaseModel):
    samples: List[Dict[str, Any]] = Field(default_factory=list)
    window_size: int = Field(default=5, ge=1, le=200)


# ─── Analytics ────────────────────────────────────────────────────────────────

class AnalyticsRecord(BaseModel):
    metric_name: str
    metric_value: float
    metadata_json: Optional[dict] = None


class AnalyticsResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    metric_name: str
    metric_value: float
    recorded_at: datetime


# ─── Prediction ───────────────────────────────────────────────────────────────

class PredictionRequest(BaseModel):
    partial_text: str
    max_suggestions: int = 5


class PredictionResponse(BaseModel):
    words: List[str] = Field(default_factory=list)
    sentences: List[str] = Field(default_factory=list)


class SmartExpandRequest(BaseModel):
    keyword: str
    context: Optional[str] = None


class SmartExpandResponse(BaseModel):
    expanded: List[str] = Field(default_factory=list)


# ─── Caregiver ────────────────────────────────────────────────────────────────

class CaregiverPatientStatus(BaseModel):
    patient_id: UUID
    patient_name: str
    is_online: bool
    current_emotion: Optional[str] = None
    last_activity: Optional[datetime] = None
    unread_alerts: int = 0


class EmergencyAlert(BaseModel):
    patient_id: UUID
    patient_name: str
    alert_type: str
    message: str
    timestamp: datetime
