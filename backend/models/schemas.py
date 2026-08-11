from pydantic import BaseModel, Field
from typing import Optional, List
from datetime import datetime
from uuid import UUID


# ─── Auth ─────────────────────────────────────────────────────────────────────

class UserCreate(BaseModel):
    username: str
    password: str
    full_name: Optional[str] = None
    role: str = "patient"

class UserLogin(BaseModel):
    username: str
    password: str

class UserResponse(BaseModel):
    id: UUID
    username: str
    full_name: Optional[str]
    role: str
    is_active: bool
    created_at: datetime

    class Config:
        from_attributes = True

class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class ChatRequest(BaseModel):
    text: str
    emotion: Optional[str] = None
    emotion_confidence: Optional[float] = None
    session_id: Optional[str] = None


# ─── Context-Aware Framework ─────────────────────────────────────────────────

class ContextMetadata(BaseModel):
    """Metadata about the context used for generating a response."""
    emotion_trend: str = "stable"
    current_emotion: Optional[str] = None
    memories_used: int = 0
    session_message_count: int = 0
    patient_condition: Optional[str] = None
    personalization_level: str = "basic"  # basic | moderate | rich
    memories_extracted: List[dict] = []

class ContextResponse(BaseModel):
    """Full context snapshot for frontend display."""
    patient_name: Optional[str] = None
    condition: Optional[str] = None
    language: str = "en"
    current_emotion: Optional[str] = None
    emotion_trend: str = "stable"
    memories_count: int = 0
    active_medicines: List[str] = []
    pending_reminders: List[str] = []
    session_message_count: int = 0
    personalization_level: str = "basic"


class ChatResponse(BaseModel):
    reply: str
    suggestions: List[str] = []
    emotion_detected: Optional[str] = None
    context: Optional[ContextMetadata] = None


# ─── Memory ───────────────────────────────────────────────────────────────────

class MemoryCreate(BaseModel):
    key: str
    value: str
    category: Optional[str] = None

class MemoryResponse(BaseModel):
    id: UUID
    key: str
    value: str
    category: Optional[str]

    class Config:
        from_attributes = True


# ─── Patient Profile ─────────────────────────────────────────────────────────

class PatientProfileCreate(BaseModel):
    condition: Optional[str] = None
    date_of_birth: Optional[datetime] = None
    blood_group: Optional[str] = None
    allergies: Optional[str] = None
    current_medications: Optional[str] = None
    primary_language: str = "en"
    secondary_language: Optional[str] = None
    notes: Optional[str] = None

class PatientProfileResponse(BaseModel):
    id: UUID
    user_id: UUID
    condition: Optional[str]
    blood_group: Optional[str]
    allergies: Optional[str]
    primary_language: str

    class Config:
        from_attributes = True


# ─── Medicine ─────────────────────────────────────────────────────────────────

class MedicineCreate(BaseModel):
    name: str
    dosage: Optional[str] = None
    frequency: Optional[str] = None
    time_of_day: Optional[str] = None
    notes: Optional[str] = None

class MedicineResponse(BaseModel):
    id: UUID
    name: str
    dosage: Optional[str]
    frequency: Optional[str]
    time_of_day: Optional[str]
    is_active: bool

    class Config:
        from_attributes = True


# ─── Emergency Contact ───────────────────────────────────────────────────────

class EmergencyContactCreate(BaseModel):
    name: str
    phone: Optional[str] = None
    email: Optional[str] = None
    relationship_type: Optional[str] = None
    is_primary: bool = False

class EmergencyContactResponse(BaseModel):
    id: UUID
    name: str
    phone: Optional[str]
    email: Optional[str]
    relationship_type: Optional[str]
    is_primary: bool

    class Config:
        from_attributes = True


# ─── Settings ─────────────────────────────────────────────────────────────────

class SettingsUpdate(BaseModel):
    cursor_speed: Optional[float] = None
    blink_duration_ms: Optional[int] = None
    font_size: Optional[int] = None
    high_contrast: Optional[bool] = None
    dark_mode: Optional[bool] = None
    preferred_voice: Optional[str] = None
    preferred_language: Optional[str] = None
    eye_sensitivity: Optional[float] = None
    head_range: Optional[float] = None
    tts_enabled: Optional[bool] = None

class SettingsResponse(BaseModel):
    cursor_speed: float
    blink_duration_ms: int
    font_size: int
    high_contrast: bool
    dark_mode: bool
    preferred_voice: str
    preferred_language: str
    eye_sensitivity: float
    head_range: float
    tts_enabled: bool

    class Config:
        from_attributes = True


# ─── Emotion ──────────────────────────────────────────────────────────────────

class EmotionRecord(BaseModel):
    emotion: str
    confidence: Optional[float] = None

class EmotionResponse(BaseModel):
    id: UUID
    emotion: str
    confidence: Optional[float]
    detected_at: datetime

    class Config:
        from_attributes = True


# ─── Analytics ────────────────────────────────────────────────────────────────

class AnalyticsRecord(BaseModel):
    metric_name: str
    metric_value: float
    metadata_json: Optional[dict] = None

class AnalyticsResponse(BaseModel):
    metric_name: str
    metric_value: float
    recorded_at: datetime

    class Config:
        from_attributes = True


# ─── Prediction ───────────────────────────────────────────────────────────────

class PredictionRequest(BaseModel):
    partial_text: str
    max_suggestions: int = 5

class PredictionResponse(BaseModel):
    words: List[str] = []
    sentences: List[str] = []

class SmartExpandRequest(BaseModel):
    keyword: str
    context: Optional[str] = None

class SmartExpandResponse(BaseModel):
    expanded: List[str] = []


# ─── Caregiver ────────────────────────────────────────────────────────────────

class CaregiverPatientStatus(BaseModel):
    patient_id: UUID
    patient_name: str
    is_online: bool
    current_emotion: Optional[str] = None
    last_activity: Optional[datetime] = None
    unread_alerts: int = 0


# ─── Emergency Alert ─────────────────────────────────────────────────────────

class EmergencyAlert(BaseModel):
    patient_id: UUID
    patient_name: str
    alert_type: str  # long_blink, double_blink, mouth_open, manual
    message: str
    timestamp: datetime
