import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    Column, String, Text, Boolean, Integer, Float,
    DateTime, ForeignKey, JSON, Enum as SAEnum
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from database.connection import Base
import enum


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


# ─── User & Patient ──────────────────────────────────────────────────────────

class User(Base):
    __tablename__ = "users"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    username = Column(String(100), unique=True, nullable=False, index=True)
    hashed_password = Column(String(255), nullable=False)
    full_name = Column(String(200), nullable=True)
    role = Column(String(50), default="patient")  # patient | caregiver | doctor
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    # Relationships
    patient_profile = relationship("PatientProfile", back_populates="user", uselist=False)
    conversations = relationship("Conversation", back_populates="user")
    memories = relationship("Memory", back_populates="user")
    emotion_history = relationship("EmotionHistory", back_populates="user")
    analytics = relationship("Analytics", back_populates="user")
    settings = relationship("Settings", back_populates="user", uselist=False)
    medicines = relationship("Medicine", back_populates="user")
    reminders = relationship("Reminder", back_populates="user")
    emergency_contacts = relationship("EmergencyContact", back_populates="user")


class PatientProfile(Base):
    __tablename__ = "patient_profiles"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), unique=True, nullable=False)
    condition = Column(String(200), nullable=True)  # ALS, Stroke, etc.
    date_of_birth = Column(DateTime, nullable=True)
    blood_group = Column(String(10), nullable=True)
    allergies = Column(Text, nullable=True)
    current_medications = Column(Text, nullable=True)
    primary_language = Column(String(50), default="en")
    secondary_language = Column(String(50), nullable=True)
    caregiver_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)
    doctor_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="patient_profile", foreign_keys=[user_id])
    medical_history = relationship("MedicalHistory", back_populates="patient_profile")


# ─── Medical ──────────────────────────────────────────────────────────────────

class MedicalHistory(Base):
    __tablename__ = "medical_history"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    profile_id = Column(UUID(as_uuid=True), ForeignKey("patient_profiles.id"), nullable=False)
    entry_type = Column(String(100), nullable=False)  # diagnosis, procedure, note
    title = Column(String(300), nullable=False)
    description = Column(Text, nullable=True)
    date = Column(DateTime, default=lambda: datetime.now(timezone.utc))
    metadata_json = Column(JSON, nullable=True)

    patient_profile = relationship("PatientProfile", back_populates="medical_history")


class Medicine(Base):
    __tablename__ = "medicines"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    name = Column(String(200), nullable=False)
    dosage = Column(String(100), nullable=True)
    frequency = Column(String(100), nullable=True)  # e.g. "twice daily"
    time_of_day = Column(String(100), nullable=True)  # e.g. "morning,evening"
    notes = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="medicines")


class Reminder(Base):
    __tablename__ = "reminders"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    title = Column(String(300), nullable=False)
    description = Column(Text, nullable=True)
    scheduled_time = Column(DateTime, nullable=False)
    is_completed = Column(Boolean, default=False)
    is_acknowledged = Column(Boolean, default=False)
    reminder_type = Column(String(50), default="medicine")  # medicine, appointment, general
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="reminders")


# ─── Conversation & Memory ───────────────────────────────────────────────────

class Conversation(Base):
    __tablename__ = "conversations"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    role = Column(String(20), nullable=False)  # "user" or "assistant"
    content = Column(Text, nullable=False)
    emotion = Column(String(50), nullable=True)
    session_id = Column(String(100), nullable=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="conversations")


class Memory(Base):
    __tablename__ = "memories"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    key = Column(String(200), nullable=False)  # e.g. "daughter_name", "favorite_food"
    value = Column(Text, nullable=False)
    category = Column(String(100), nullable=True)  # family, medical, preference
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="memories")


# ─── Emotion & Fatigue ────────────────────────────────────────────────────────

class EmotionHistory(Base):
    __tablename__ = "emotion_history"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    emotion = Column(SAEnum(EmotionType), nullable=False)
    confidence = Column(Float, nullable=True)
    detected_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="emotion_history")


# ─── Emergency ────────────────────────────────────────────────────────────────

class EmergencyContact(Base):
    __tablename__ = "emergency_contacts"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    name = Column(String(200), nullable=False)
    phone = Column(String(50), nullable=True)
    email = Column(String(200), nullable=True)
    relationship_type = Column(String(100), nullable=True)  # daughter, doctor, nurse
    is_primary = Column(Boolean, default=False)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="emergency_contacts")


# ─── Analytics ────────────────────────────────────────────────────────────────

class Analytics(Base):
    __tablename__ = "analytics"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    metric_name = Column(String(100), nullable=False)  # typing_speed, eye_accuracy, etc.
    metric_value = Column(Float, nullable=False)
    recorded_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))
    metadata_json = Column(JSON, nullable=True)

    user = relationship("User", back_populates="analytics")


# ─── Settings ─────────────────────────────────────────────────────────────────

class Settings(Base):
    __tablename__ = "settings"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), unique=True, nullable=False)
    cursor_speed = Column(Float, default=1.0)
    blink_duration_ms = Column(Integer, default=300)
    font_size = Column(Integer, default=16)
    high_contrast = Column(Boolean, default=False)
    dark_mode = Column(Boolean, default=True)
    preferred_voice = Column(String(50), default="female")
    preferred_language = Column(String(50), default="en")
    eye_sensitivity = Column(Float, default=1.0)
    head_range = Column(Float, default=1.0)
    tts_enabled = Column(Boolean, default=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="settings")


# ─── Predicted Words (for personalized dictionary) ───────────────────────────

class PredictedWord(Base):
    __tablename__ = "predicted_words"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    word = Column(String(200), nullable=False)
    frequency = Column(Integer, default=1)
    last_used = Column(DateTime, default=lambda: datetime.now(timezone.utc))
