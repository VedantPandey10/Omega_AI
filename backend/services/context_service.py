"""Context Engine — Aggregates all user context for personalized AI interactions.

The ContextEngine is the core of the Context-Aware Conversational AI Framework.
Before every Gemini interaction, it assembles a rich UserContext from:
  - PatientProfile (condition, language, allergies)
  - Memory entries (personal facts, preferences)
  - EmotionHistory (recent emotions, trend detection)
  - Active medicines & pending reminders
  - Current session conversation summary
"""

from dataclasses import dataclass, field
from datetime import datetime, timezone, timedelta
from uuid import UUID

from sqlalchemy import select, desc, and_
from sqlalchemy.ext.asyncio import AsyncSession

from models.db_models import (
    User, PatientProfile, Memory, EmotionHistory,
    Medicine, Reminder, Conversation,
)


@dataclass
class UserContext:
    """Rich context object assembled from all available data sources."""
    # Identity
    patient_name: str | None = None
    user_id: UUID | None = None

    # Medical
    condition: str | None = None
    allergies: str | None = None
    blood_group: str | None = None
    language: str = "en"

    # Personalization
    memories: list[dict] = field(default_factory=list)

    # Emotion
    current_emotion: str | None = None
    emotion_confidence: float | None = None
    recent_emotions: list[dict] = field(default_factory=list)
    emotion_trend: str = "stable"  # stable | declining | improving

    # Medical context
    active_medicines: list[str] = field(default_factory=list)
    pending_reminders: list[str] = field(default_factory=list)

    # Session
    conversation_summary: str | None = None
    session_message_count: int = 0
    session_id: str | None = None

    def to_prompt_block(self) -> str:
        """Serialize context into a structured prompt block for Gemini."""
        sections = []

        # Patient identity & condition
        if self.patient_name or self.condition:
            identity_parts = []
            if self.patient_name:
                identity_parts.append(f"Name: {self.patient_name}")
            if self.condition:
                identity_parts.append(f"Condition: {self.condition}")
            if self.allergies:
                identity_parts.append(f"Allergies: {self.allergies}")
            if self.language and self.language != "en":
                identity_parts.append(f"Preferred language: {self.language}")
            sections.append("PATIENT PROFILE:\n" + "\n".join(f"  - {p}" for p in identity_parts))

        # Memories / personal facts
        if self.memories:
            mem_lines = [f"  - {m['key']}: {m['value']}" for m in self.memories[:15]]
            sections.append("THINGS YOU REMEMBER ABOUT THIS USER:\n" + "\n".join(mem_lines))

        # Emotion state
        if self.current_emotion:
            emotion_line = f"Current emotion: {self.current_emotion}"
            if self.emotion_confidence:
                emotion_line += f" (confidence: {self.emotion_confidence:.0%})"
            emotion_line += f" | Trend: {self.emotion_trend}"
            sections.append(f"EMOTIONAL STATE:\n  {emotion_line}")

        # Active medicines
        if self.active_medicines:
            med_lines = [f"  - {m}" for m in self.active_medicines]
            sections.append("ACTIVE MEDICATIONS:\n" + "\n".join(med_lines))

        # Pending reminders
        if self.pending_reminders:
            rem_lines = [f"  - {r}" for r in self.pending_reminders[:5]]
            sections.append("PENDING REMINDERS:\n" + "\n".join(rem_lines))

        # Session info
        if self.session_message_count > 0:
            sections.append(f"SESSION INFO:\n  Messages in session: {self.session_message_count}")

        if not sections:
            return ""

        return "\n\n".join(sections)


class ContextEngine:
    """Aggregates all user context from the database for AI personalization."""

    def __init__(self, db: AsyncSession):
        self.db = db

    async def build_context(
        self,
        user_id: UUID,
        current_emotion: str | None = None,
        emotion_confidence: float | None = None,
        session_id: str | None = None,
    ) -> UserContext:
        """Build a complete UserContext for the given user.

        Args:
            user_id: The user's UUID.
            current_emotion: Emotion detected from current interaction (face/text).
            emotion_confidence: Confidence score for the detected emotion.
            session_id: Current chat session identifier.

        Returns:
            A fully populated UserContext dataclass.
        """
        ctx = UserContext(user_id=user_id, session_id=session_id)

        # Fetch all context sources concurrently-ish (sequential for simplicity,
        # but each is a fast indexed query)
        await self._load_patient_profile(ctx, user_id)
        await self._load_memories(ctx, user_id)
        await self._load_emotion_history(ctx, user_id, current_emotion, emotion_confidence)
        await self._load_medicines(ctx, user_id)
        await self._load_reminders(ctx, user_id)
        await self._load_session_info(ctx, user_id, session_id)

        return ctx

    async def _load_patient_profile(self, ctx: UserContext, user_id: UUID):
        """Load patient profile and user identity."""
        # User name
        user_result = await self.db.execute(
            select(User).where(User.id == user_id)
        )
        user = user_result.scalar_one_or_none()
        if user:
            ctx.patient_name = user.full_name

        # Patient profile
        profile_result = await self.db.execute(
            select(PatientProfile).where(PatientProfile.user_id == user_id)
        )
        profile = profile_result.scalar_one_or_none()
        if profile:
            ctx.condition = profile.condition
            ctx.allergies = profile.allergies
            ctx.blood_group = profile.blood_group
            ctx.language = profile.primary_language or "en"

    async def _load_memories(self, ctx: UserContext, user_id: UUID):
        """Load user's stored memories for personalization."""
        result = await self.db.execute(
            select(Memory)
            .where(Memory.user_id == user_id)
            .order_by(desc(Memory.updated_at))
            .limit(20)
        )
        memories = result.scalars().all()
        ctx.memories = [
            {"key": m.key, "value": m.value, "category": m.category}
            for m in memories
        ]

    async def _load_emotion_history(
        self,
        ctx: UserContext,
        user_id: UUID,
        current_emotion: str | None,
        emotion_confidence: float | None,
    ):
        """Load recent emotions and compute trend."""
        ctx.current_emotion = current_emotion
        ctx.emotion_confidence = emotion_confidence

        # Fetch last 10 emotion records from the past hour
        one_hour_ago = datetime.now(timezone.utc) - timedelta(hours=1)
        result = await self.db.execute(
            select(EmotionHistory)
            .where(
                and_(
                    EmotionHistory.user_id == user_id,
                    EmotionHistory.detected_at >= one_hour_ago,
                )
            )
            .order_by(desc(EmotionHistory.detected_at))
            .limit(10)
        )
        emotions = result.scalars().all()
        ctx.recent_emotions = [
            {
                "emotion": e.emotion.value if hasattr(e.emotion, 'value') else str(e.emotion),
                "confidence": e.confidence,
                "time": e.detected_at.isoformat() if e.detected_at else None,
            }
            for e in emotions
        ]

        # Compute emotion trend
        ctx.emotion_trend = self._compute_emotion_trend(ctx.recent_emotions)

    def _compute_emotion_trend(self, recent_emotions: list[dict]) -> str:
        """Analyze emotion trend from recent history.

        Returns 'stable', 'declining', or 'improving'.
        """
        if len(recent_emotions) < 2:
            return "stable"

        # Weight mapping: positive emotions = high, negative = low
        EMOTION_SCORES = {
            "happy": 5,
            "neutral": 3,
            "tired": 2,
            "sad": 1,
            "fear": 1,
            "pain": 0,
        }

        scores = [
            EMOTION_SCORES.get(e.get("emotion", "neutral"), 3)
            for e in recent_emotions
        ]

        # Compare first half (recent) vs second half (older)
        mid = len(scores) // 2
        recent_avg = sum(scores[:mid]) / max(mid, 1)
        older_avg = sum(scores[mid:]) / max(len(scores) - mid, 1)

        diff = recent_avg - older_avg
        if diff > 0.5:
            return "improving"
        elif diff < -0.5:
            return "declining"
        return "stable"

    async def _load_medicines(self, ctx: UserContext, user_id: UUID):
        """Load active medicines."""
        result = await self.db.execute(
            select(Medicine)
            .where(
                and_(
                    Medicine.user_id == user_id,
                    Medicine.is_active == True,
                )
            )
        )
        medicines = result.scalars().all()
        ctx.active_medicines = [
            f"{m.name} ({m.dosage})" if m.dosage else m.name
            for m in medicines
        ]

    async def _load_reminders(self, ctx: UserContext, user_id: UUID):
        """Load pending (incomplete) reminders."""
        now = datetime.now(timezone.utc)
        upcoming_window = now + timedelta(hours=24)
        result = await self.db.execute(
            select(Reminder)
            .where(
                and_(
                    Reminder.user_id == user_id,
                    Reminder.is_completed == False,
                    Reminder.scheduled_time <= upcoming_window,
                )
            )
            .order_by(Reminder.scheduled_time)
            .limit(5)
        )
        reminders = result.scalars().all()
        ctx.pending_reminders = [
            f"{r.title} at {r.scheduled_time.strftime('%I:%M %p')}"
            for r in reminders
        ]

    async def _load_session_info(
        self, ctx: UserContext, user_id: UUID, session_id: str | None
    ):
        """Load current session stats."""
        query = (
            select(Conversation)
            .where(Conversation.user_id == user_id)
            .order_by(desc(Conversation.created_at))
        )
        if session_id:
            query = query.where(Conversation.session_id == session_id)

        query = query.limit(50)
        result = await self.db.execute(query)
        messages = result.scalars().all()
        ctx.session_message_count = len(messages)
