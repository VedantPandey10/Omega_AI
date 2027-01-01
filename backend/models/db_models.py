import enum
import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Enum as SAEnum,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import relationship
from database.connection import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


# ─── Enums ────────────────────────────────────────────────────────────────────

class EmotionType(str, enum.Enum):
    HAPPY = "happy"
    SAD = "sad"
    PAIN = "pain"
    FEAR = "fear"
    NEUTRAL = "neutral"
    TIRED = "tired"


class AlertSeverity(str, enum.Enum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    EMERGENCY = "emergency"


class AlertLevel(str, enum.Enum):
    GREEN = "green"
    YELLOW = "yellow"
    RED = "red"


class AlertStatus(str, enum.Enum):
    TRIGGERED = "triggered"
    CONFIRMED = "confirmed"
    ACKNOWLEDGED = "acknowledged"
    ESCALATED = "escalated"
    RESOLVED = "resolved"
    CANCELLED = "cancelled"


# ─── Defaults ─────────────────────────────────────────────────────────────────

DEFAULT_QUICK_PHRASES = [
    "I need water",
    "I need food",
    "I need medicine",
    "I need help",
    "I am in pain",
    "I need to use the bathroom",
    "I am tired",
    "I want to sleep",
    "Please call my caretaker",
    "Call emergency",
    "Yes",
    "No",
    "Thank you",
]

DEFAULT_GESTURE_MAPPINGS = {
    "open_palm": "activate_assistant",
    "thumbs_up": "confirm",
    "thumbs_down": "reject",
    "index_finger": "select",
    "closed_fist": "stop",
    "two_fingers": "next_option",
}


# ─── User & Patient ──────────────────────────────────────────────────────────

class User(Base):
    __tablename__ = "users"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_code = Column(String(32), unique=True, nullable=True, index=True)  # PAT-xxxxYYYY | CARE-xxxxYYYY
    username = Column(String(100), unique=True, nullable=False, index=True)
    hashed_password = Column(String(255), nullable=False)
    full_name = Column(String(200), nullable=True)
    email = Column(String(200), nullable=True)
    phone = Column(String(50), nullable=True)
    address = Column(Text, nullable=True)
    role = Column(String(50), default="patient", index=True)  # patient | caregiver | doctor
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    # Relationships
    patient_profile = relationship(
        "PatientProfile",
        back_populates="user",
        uselist=False,
        foreign_keys="[PatientProfile.user_id]",
    )
    chat_sessions = relationship("ChatSession", back_populates="user")
    conversations = relationship("Conversation", back_populates="user")
    memories = relationship("Memory", back_populates="user")
    emotion_history = relationship("EmotionHistory", back_populates="user")
    analytics = relationship("Analytics", back_populates="user")
    settings = relationship("Settings", back_populates="user", uselist=False)
    medicines = relationship("Medicine", back_populates="user")
    reminders = relationship("Reminder", back_populates="user")
    emergency_contacts = relationship("EmergencyContact", back_populates="user")
    devices = relationship("DeviceRegistry", back_populates="patient")
    health_readings = relationship("HealthReading", back_populates="patient")
    gesture_history = relationship("GestureHistory", back_populates="user")


class PatientAccount(Base):
    """Dedicated Supabase table containing ONLY registered patient records."""

    __tablename__ = "patients"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_code = Column(String(32), unique=True, nullable=False, index=True)  # PAT-xxxxYYYY
    user_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), unique=True, nullable=False, index=True)
    username = Column(String(100), unique=True, nullable=False, index=True)
    full_name = Column(String(200), nullable=True)
    email = Column(String(200), nullable=True)
    phone = Column(String(50), nullable=True)
    address = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class CaretakerAccount(Base):
    """Dedicated Supabase table containing ONLY registered caretaker/doctor records."""

    __tablename__ = "caretakers"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    caretaker_code = Column(String(32), unique=True, nullable=False, index=True)  # CARE-xxxxYYYY
    user_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), unique=True, nullable=False, index=True)
    username = Column(String(100), unique=True, nullable=False, index=True)
    full_name = Column(String(200), nullable=True)
    email = Column(String(200), nullable=True)
    phone = Column(String(50), nullable=True)
    address = Column(Text, nullable=True)
    role = Column(String(50), default="caregiver")  # caregiver | doctor
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class PatientProfile(Base):
    __tablename__ = "patient_profiles"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), unique=True, nullable=False)
    condition = Column(String(200), nullable=True)  # ALS, Stroke, etc.
    date_of_birth = Column(DateTime(timezone=True), nullable=True)
    blood_group = Column(String(10), nullable=True)
    room_number = Column(String(50), nullable=True)
    allergies = Column(Text, nullable=True)
    current_medications = Column(Text, nullable=True)
    primary_language = Column(String(50), default="en")
    secondary_language = Column(String(50), nullable=True)
    caregiver_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=True)
    doctor_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=True)
    consent_monitoring = Column(Boolean, default=True)
    consent_camera = Column(Boolean, default=False)
    consent_ai_memory = Column(Boolean, default=True)
    thresholds_json = Column(JSON, nullable=True)  # Clinician-configured vital thresholds
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    user = relationship("User", back_populates="patient_profile", foreign_keys=[user_id])
    medical_history = relationship("MedicalHistory", back_populates="patient_profile")


class PatientCaretaker(Base):
    __tablename__ = "patient_caretakers"
    __table_args__ = (
        UniqueConstraint("patient_id", "caretaker_id", name="uq_patient_caretaker"),
    )

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    caretaker_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    relationship_role = Column(String(50), default="primary")  # primary | secondary | doctor
    is_primary = Column(Boolean, default=True)
    escalation_order = Column(Integer, default=1)
    status = Column(String(30), default="active")  # active | paused | revoked
    created_at = Column(DateTime(timezone=True), default=utcnow)


class CaregiverNote(Base):
    __tablename__ = "caregiver_notes"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    author_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False)
    content = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)


# ─── Medical ──────────────────────────────────────────────────────────────────

class MedicalHistory(Base):
    __tablename__ = "medical_history"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    profile_id = Column(Uuid(as_uuid=True), ForeignKey("patient_profiles.id"), nullable=False)
    entry_type = Column(String(100), nullable=False)  # diagnosis, procedure, note
    title = Column(String(300), nullable=False)
    description = Column(Text, nullable=True)
    date = Column(DateTime(timezone=True), default=utcnow)
    metadata_json = Column(JSON, nullable=True)

    patient_profile = relationship("PatientProfile", back_populates="medical_history")


class Medicine(Base):
    __tablename__ = "medicines"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    name = Column(String(200), nullable=False)
    dosage = Column(String(100), nullable=True)
    frequency = Column(String(100), nullable=True)
    time_of_day = Column(String(100), nullable=True)
    notes = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    user = relationship("User", back_populates="medicines")


class Reminder(Base):
    __tablename__ = "reminders"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    title = Column(String(300), nullable=False)
    description = Column(Text, nullable=True)
    scheduled_time = Column(DateTime(timezone=True), nullable=False)
    is_completed = Column(Boolean, default=False)
    is_acknowledged = Column(Boolean, default=False)
    reminder_type = Column(String(50), default="medicine")
    created_at = Column(DateTime(timezone=True), default=utcnow)

    user = relationship("User", back_populates="reminders")


# ─── Conversation & Memory ───────────────────────────────────────────────────

class ChatSession(Base):
    __tablename__ = "chat_sessions"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    title = Column(String(200), default="New Conversation")
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    user = relationship("User", back_populates="chat_sessions")


class Conversation(Base):
    __tablename__ = "conversations"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    role = Column(String(20), nullable=False)  # "user" or "assistant"
    content = Column(Text, nullable=False)
    emotion = Column(String(50), nullable=True)
    session_id = Column(String(100), nullable=True, index=True)
    source = Column(String(50), default="text")  # text | keyboard | voice | gesture | quick_phrase
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)

    user = relationship("User", back_populates="conversations")


class Memory(Base):
    __tablename__ = "memories"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    key = Column(String(200), nullable=False)
    value = Column(Text, nullable=False)
    category = Column(String(100), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    user = relationship("User", back_populates="memories")


# ─── Emotion, Gesture & Accessibility ─────────────────────────────────────────

class EmotionHistory(Base):
    __tablename__ = "emotion_history"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    emotion = Column(SAEnum(EmotionType), nullable=False)
    confidence = Column(Float, nullable=True)
    detected_at = Column(DateTime(timezone=True), default=utcnow, index=True)

    user = relationship("User", back_populates="emotion_history")


class GestureHistory(Base):
    __tablename__ = "gesture_history"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    gesture = Column(String(100), nullable=False)
    interpreted_command = Column(String(200), nullable=False)
    source = Column(String(50), default="hand")  # hand | blink | head | expression
    confidence = Column(Float, nullable=True)
    confirmed = Column(Boolean, default=False)
    recorded_at = Column(DateTime(timezone=True), default=utcnow, index=True)

    user = relationship("User", back_populates="gesture_history")


# ─── HealthGuard Monitoring & Alerts ─────────────────────────────────────────

class DeviceRegistry(Base):
    __tablename__ = "device_registry"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    device_name = Column(String(200), nullable=False)
    device_type = Column(String(100), nullable=False)  # ppg | pulse_oximeter | thermometer | eda | respiratory | imu | camera
    identifier = Column(String(200), unique=True, nullable=True)
    status = Column(String(50), default="online")  # online | offline | paused | calibrating
    last_seen = Column(DateTime(timezone=True), nullable=True)
    metadata_json = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    patient = relationship("User", back_populates="devices")


class HealthReading(Base):
    __tablename__ = "health_readings"
    __table_args__ = (
        Index("ix_health_readings_patient_time", "patient_id", "recorded_at"),
    )

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False)
    device_id = Column(Uuid(as_uuid=True), ForeignKey("device_registry.id"), nullable=True)

    # Measured physiological readings (nullable when not reported by sensor)
    heart_rate = Column(Float, nullable=True)          # BPM
    spo2 = Column(Float, nullable=True)                # %
    body_temperature = Column(Float, nullable=True)    # Celsius
    respiratory_rate = Column(Float, nullable=True)    # breaths/min
    eda_level = Column(Float, nullable=True)           # 0-100 normalized skin conductance / sweating indicator
    movement_status = Column(String(50), nullable=True)  # normal | restless | minimal | immobile
    fall_detected = Column(Boolean, default=False)
    facial_cue = Column(String(50), nullable=True)     # Non-diagnostic visual cue only

    # Provenance & assessment
    source_type = Column(String(30), default="manual")  # sensor | manual | simulated
    data_quality = Column(String(30), default="valid")  # valid | partial | suspect
    rule_level = Column(String(20), default="green")    # green | yellow | red
    condition_state = Column(String(20), default="GOOD")  # GOOD | CONCERNING | CRITICAL | UNCERTAIN
    risk_score = Column(Float, nullable=True)           # 0-100 estimated score (NOT a diagnosis)
    abnormalities_json = Column(JSON, nullable=True)    # List of rule-based measured abnormalities
    metadata_json = Column(JSON, nullable=True)
    recorded_at = Column(DateTime(timezone=True), default=utcnow)

    patient = relationship("User", back_populates="health_readings")


class HealthAlert(Base):
    __tablename__ = "health_alerts"
    __table_args__ = (
        Index("ix_health_alerts_patient_status", "patient_id", "status"),
    )

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    reading_id = Column(Uuid(as_uuid=True), ForeignKey("health_readings.id"), nullable=True)
    level = Column(String(20), nullable=False, default="yellow")     # green | yellow | red
    severity = Column(String(20), nullable=False, default="warning") # info | warning | critical
    status = Column(String(30), nullable=False, default="triggered") # triggered | confirmed | acknowledged | escalated | resolved | cancelled
    alert_type = Column(String(80), nullable=False)  # vitals_abnormal | fall_detected | emergency_manual | emergency_blink | emotion_distress
    title = Column(String(200), nullable=False)
    message = Column(Text, nullable=False)
    detected_conditions = Column(JSON, nullable=True)  # list of strings
    risk_score = Column(Float, nullable=True)
    is_predicted = Column(Boolean, default=False)
    requires_emergency_services = Column(Boolean, default=False)
    escalation_level = Column(Integer, default=1)  # 1=primary caretaker, 2=secondary caretakers
    source_type = Column(String(30), default="rule_engine")  # rule_engine | patient_emergency | ml_pipeline
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    resolved_at = Column(DateTime(timezone=True), nullable=True)


class AlertAcknowledgement(Base):
    __tablename__ = "alert_acknowledgements"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    alert_id = Column(Uuid(as_uuid=True), ForeignKey("health_alerts.id"), nullable=False, index=True)
    caretaker_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False)
    action = Column(String(50), nullable=False)  # acknowledge | escalate | resolve | cancel
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)


# ─── Emergency Contacts ──────────────────────────────────────────────────────

class EmergencyContact(Base):
    __tablename__ = "emergency_contacts"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    name = Column(String(200), nullable=False)
    phone = Column(String(50), nullable=True)
    email = Column(String(200), nullable=True)
    relationship_type = Column(String(100), nullable=True)
    is_primary = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    user = relationship("User", back_populates="emergency_contacts")


# ─── Analytics, Audit & Settings ─────────────────────────────────────────────

class Analytics(Base):
    __tablename__ = "analytics"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    metric_name = Column(String(100), nullable=False)
    metric_value = Column(Float, nullable=False)
    recorded_at = Column(DateTime(timezone=True), default=utcnow, index=True)
    metadata_json = Column(JSON, nullable=True)

    user = relationship("User", back_populates="analytics")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    actor_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True)
    target_user_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True)
    action = Column(String(120), nullable=False, index=True)
    resource_type = Column(String(80), nullable=True)
    resource_id = Column(String(120), nullable=True)
    details = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)


class Settings(Base):
    __tablename__ = "settings"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), unique=True, nullable=False)
    cursor_speed = Column(Float, default=1.0)
    blink_duration_ms = Column(Integer, default=300)
    dwell_time_ms = Column(Integer, default=1200)
    blink_action = Column(String(60), default="select")
    double_blink_action = Column(String(60), default="send")
    long_blink_action = Column(String(60), default="emergency_confirm")
    head_tracking_enabled = Column(Boolean, default=True)
    voice_input_enabled = Column(Boolean, default=True)
    font_size = Column(Integer, default=16)
    high_contrast = Column(Boolean, default=False)
    dark_mode = Column(Boolean, default=True)
    preferred_voice = Column(String(120), default="default")
    preferred_language = Column(String(50), default="en")
    speech_rate = Column(Float, default=1.0)
    speech_volume = Column(Float, default=1.0)
    eye_sensitivity = Column(Float, default=1.0)
    head_range = Column(Float, default=1.0)
    tts_enabled = Column(Boolean, default=True)
    gesture_mappings = Column(JSON, default=lambda: dict(DEFAULT_GESTURE_MAPPINGS))
    quick_phrases = Column(JSON, default=lambda: list(DEFAULT_QUICK_PHRASES))
    calibration_data = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    user = relationship("User", back_populates="settings")


class PredictedWord(Base):
    __tablename__ = "predicted_words"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    word = Column(String(200), nullable=False)
    frequency = Column(Integer, default=1)
    last_used = Column(DateTime(timezone=True), default=utcnow)


# ─── Caretaker Upgrade: Messaging, SOS, Medical Reports, Camera, Notifications ─

class PatientMessage(Base):
    __tablename__ = "patient_messages"
    __table_args__ = (
        Index("ix_patient_messages_patient_time", "patient_id", "created_at"),
    )

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    sender_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False)
    caretaker_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True)
    sender_role = Column(String(30), nullable=False)  # patient | caregiver | doctor
    message_type = Column(String(30), default="text")  # text | voice | image | preset | emergency
    priority = Column(String(20), default="normal")  # normal | urgent | emergency
    body = Column(Text, nullable=False)
    delivery_status = Column(String(30), default="sent")  # sent | delivered | read
    delivered_at = Column(DateTime(timezone=True), nullable=True)
    read_at = Column(DateTime(timezone=True), nullable=True)
    acknowledged_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)

    attachments = relationship("MessageAttachment", back_populates="message", cascade="all, delete-orphan")


class MessageAttachment(Base):
    __tablename__ = "message_attachments"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    message_id = Column(Uuid(as_uuid=True), ForeignKey("patient_messages.id"), nullable=False, index=True)
    patient_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    attachment_type = Column(String(30), nullable=False)  # voice | image | file
    filename = Column(String(255), nullable=False)
    stored_path = Column(String(500), nullable=False)
    mime_type = Column(String(120), nullable=False)
    size_bytes = Column(Integer, nullable=False, default=0)
    duration_seconds = Column(Float, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    message = relationship("PatientMessage", back_populates="attachments")


class SosAlert(Base):
    __tablename__ = "sos_alerts"
    __table_args__ = (
        Index("ix_sos_alerts_patient_status", "patient_id", "status"),
    )

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    event_code = Column(String(40), unique=True, nullable=False, index=True)
    patient_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    linked_alert_id = Column(Uuid(as_uuid=True), ForeignKey("health_alerts.id"), nullable=True)
    trigger_source = Column(String(50), default="manual_button")  # manual_button | gesture | voice | blink | auto_monitor
    message = Column(Text, nullable=False)
    status = Column(String(30), default="active", index=True)  # active | acknowledged | escalated | resolved | cancelled
    escalation_level = Column(Integer, default=1)  # 1=primary, 2=secondary
    latest_vitals_snapshot = Column(JSON, nullable=True)
    patient_phone = Column(String(50), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)
    acknowledged_at = Column(DateTime(timezone=True), nullable=True)
    escalated_at = Column(DateTime(timezone=True), nullable=True)
    resolved_at = Column(DateTime(timezone=True), nullable=True)

    acknowledgements = relationship("SosAcknowledgement", back_populates="sos_alert", cascade="all, delete-orphan")


class SosAcknowledgement(Base):
    __tablename__ = "sos_acknowledgements"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    sos_alert_id = Column(Uuid(as_uuid=True), ForeignKey("sos_alerts.id"), nullable=False, index=True)
    caretaker_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False)
    action = Column(String(40), nullable=False)  # acknowledge | escalate | resolve | cancel
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    sos_alert = relationship("SosAlert", back_populates="acknowledgements")


class MedicalReport(Base):
    __tablename__ = "medical_reports"
    __table_args__ = (
        Index("ix_medical_reports_patient_date", "patient_id", "created_at"),
    )

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    uploaded_by = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False)
    title = Column(String(255), nullable=False)
    report_type = Column(String(80), default="general")  # blood_test | discharge | prescription | lab | exam | scanned | general
    report_date = Column(String(60), nullable=True)
    original_filename = Column(String(255), nullable=False)
    stored_path = Column(String(500), nullable=False)
    mime_type = Column(String(120), nullable=False)
    size_bytes = Column(Integer, nullable=False, default=0)
    page_count = Column(Integer, default=1)
    extraction_method = Column(String(50), default="text")  # pypdf | docx | text | gemini_ocr | unavailable
    extracted_text = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)

    summaries = relationship("MedicalSummary", back_populates="report", cascade="all, delete-orphan")


class MedicalSummary(Base):
    __tablename__ = "medical_summaries"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    report_id = Column(Uuid(as_uuid=True), ForeignKey("medical_reports.id"), nullable=False, index=True)
    patient_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    generated_by_provider = Column(String(50), default="offline")
    structured_json = Column(JSON, nullable=False)
    plain_language_explanation = Column(Text, nullable=True)
    caretaker_notes = Column(Text, nullable=True)
    doctor_reviewed = Column(Boolean, default=False)
    doctor_reviewed_by = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=True)
    doctor_reviewed_at = Column(DateTime(timezone=True), nullable=True)
    ai_generated = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    report = relationship("MedicalReport", back_populates="summaries")


class CameraSession(Base):
    __tablename__ = "camera_sessions"
    __table_args__ = (
        Index("ix_camera_sessions_patient_status", "patient_id", "status"),
    )

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    patient_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    status = Column(String(30), default="stopped")  # active | waiting | stopped
    consent_confirmed = Column(Boolean, default=False)
    stream_quality = Column(String(30), default="auto")
    active_viewer_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=True)
    started_at = Column(DateTime(timezone=True), default=utcnow)
    ended_at = Column(DateTime(timezone=True), nullable=True)
    last_heartbeat_at = Column(DateTime(timezone=True), default=utcnow)


class CameraAccessLog(Base):
    __tablename__ = "camera_access_logs"

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    session_id = Column(Uuid(as_uuid=True), ForeignKey("camera_sessions.id"), nullable=True, index=True)
    patient_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    actor_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False)
    action = Column(String(50), nullable=False)  # start | stop | view_start | view_stop | denied | consent_change
    details = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)


class CaretakerNotification(Base):
    __tablename__ = "caretaker_notifications"
    __table_args__ = (
        Index("ix_caretaker_notifications_user_read", "caretaker_id", "is_read"),
    )

    id = Column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    caretaker_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=False, index=True)
    patient_id = Column(Uuid(as_uuid=True), ForeignKey("users.id"), nullable=True, index=True)
    category = Column(String(40), nullable=False)  # sos | message | report | camera | health_alert | system
    priority = Column(String(20), default="normal")  # normal | high | critical
    title = Column(String(200), nullable=False)
    body = Column(Text, nullable=False)
    resource_type = Column(String(50), nullable=True)
    resource_id = Column(String(120), nullable=True)
    is_read = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)
    read_at = Column(DateTime(timezone=True), nullable=True)
