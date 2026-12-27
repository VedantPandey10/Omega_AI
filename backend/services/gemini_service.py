"""Context-Aware Conversational AI Pipeline (Gemini default + OpenAI toggle).

Uses ContextEngine to assemble patient profile, memories, emotion trends,
active medicines, and reminders before calling the unified AI service.
"""

from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from models.db_models import ChatSession, Conversation, Memory
from services.ai_service import (
    SAFETY_SYSTEM_PROMPT,
    generate_json_response,
    generate_response,
    local_predict_text,
)
from services.context_service import UserContext

EMOTION_GUIDELINES = {
    "happy": "The user seems happy. Match their positive energy while staying concise and helpful.",
    "sad": "The user appears sad. Be extra gentle, empathetic, and comforting without being patronizing.",
    "pain": (
        "The user appears to be in pain. Be very concise — they may struggle to read. "
        "Prioritize actionable comfort/help and ask if they want to alert their caretaker."
    ),
    "fear": "The user seems anxious or fearful. Be calm, steady, and reassuring with simple steps.",
    "tired": "The user appears fatigued. Keep answers very short and minimize cognitive load.",
    "neutral": "",
}


def build_system_prompt(context: UserContext) -> str:
    parts = [SAFETY_SYSTEM_PROMPT]

    if context.current_emotion and context.current_emotion in EMOTION_GUIDELINES:
        guideline = EMOTION_GUIDELINES[context.current_emotion]
        if guideline:
            parts.append(f"\n\nEMOTION-ADAPTIVE GUIDANCE:\n{guideline}")

    if context.emotion_trend == "declining":
        parts.append(
            "\n\nIMPORTANT: Recent visual emotion cues show a declining trend. "
            "Be extra attentive and gently ask how they are feeling. Do not diagnose."
        )

    context_block = context.to_prompt_block()
    if context_block:
        parts.append(f"\n\n--- USER CONTEXT ---\n{context_block}\n--- END CONTEXT ---")

    if context.memories:
        parts.append(
            "\n\nUse remembered facts naturally when relevant instead of listing them."
        )

    return "\n".join(parts)


async def chat_with_gemini(
    db: AsyncSession,
    user_id: UUID,
    user_message: str,
    context: UserContext | None = None,
    emotion: str | None = None,
    session_id: str | None = None,
    source: str = "text",
) -> dict:
    """Full context-aware chat pipeline (supports both Gemini & OpenAI)."""
    # Ensure a session exists when session_id is omitted
    active_session_id = session_id
    if not active_session_id:
        title = (user_message.strip()[:45] + "...") if len(user_message.strip()) > 45 else user_message.strip()
        new_sess = ChatSession(user_id=user_id, title=title or "New Conversation")
        db.add(new_sess)
        await db.commit()
        await db.refresh(new_sess)
        active_session_id = str(new_sess.id)

    # Save user message
    user_msg = Conversation(
        user_id=user_id,
        role="user",
        content=user_message,
        emotion=emotion,
        session_id=active_session_id,
        source=source,
        created_at=datetime.now(timezone.utc),
    )
    db.add(user_msg)
    await db.commit()

    # Fetch recent conversation history scoped to this session
    history_query = (
        select(Conversation)
        .where(
            Conversation.user_id == user_id,
            Conversation.session_id == active_session_id,
        )
        .order_by(desc(Conversation.created_at))
        .limit(12)
    )
    history_result = await db.execute(history_query)
    history_rows = list(reversed(history_result.scalars().all()))
    history_payload = [
        {"role": msg.role, "content": msg.content}
        for msg in history_rows[:-1]
    ]

    if context:
        system_prompt = build_system_prompt(context)
    else:
        system_prompt = SAFETY_SYSTEM_PROMPT
        mem_result = await db.execute(
            select(Memory).where(Memory.user_id == user_id).limit(20)
        )
        memories = mem_result.scalars().all()
        if memories:
            system_prompt += "\n\nRemembered facts:\n" + "\n".join(
                f"- {m.key}: {m.value}" for m in memories
            )

    reply, provider_used = await generate_response(
        user_message=user_message,
        history=history_payload,
        system_prompt=system_prompt,
    )

    assistant_msg = Conversation(
        user_id=user_id,
        role="assistant",
        content=reply,
        session_id=active_session_id,
        source="ai",
        created_at=datetime.now(timezone.utc),
    )
    db.add(assistant_msg)
    await db.commit()

    # Build context metadata
    context_metadata = {"ai_provider": provider_used}
    if context:
        memories_count = len(context.memories)
        personalization = (
            "rich" if memories_count >= 10 else ("moderate" if memories_count >= 3 else "basic")
        )
        context_metadata = {
            "emotion_trend": context.emotion_trend,
            "current_emotion": context.current_emotion,
            "memories_used": memories_count,
            "session_message_count": context.session_message_count + 2,
            "patient_condition": context.condition,
            "personalization_level": personalization,
            "ai_provider": provider_used,
            "memories_extracted": [],
        }

        if context.emotion_trend == "declining" or context.current_emotion in ("pain", "fear"):
            try:
                from services.notification_service import create_and_notify_alert
                await create_and_notify_alert(
                    db,
                    patient_id=user_id,
                    level="yellow",
                    alert_type="emotion_distress",
                    title="Possible Distress Cue Observed",
                    message=(
                        f"Patient showed a visual cue of '{context.current_emotion or 'distress'}' "
                        f"(trend: {context.emotion_trend}). Facial cues are not diagnostic — please check in."
                    ),
                    detected_conditions=[f"Visual cue: {context.current_emotion or 'declining trend'}"],
                    is_predicted=True,
                    source_type="emotion_monitor",
                )
            except Exception as exc:
                print(f"[GeminiService] Distress notification failed (non-blocking): {exc}")

    return {
        "reply": reply,
        "emotion_detected": emotion or (context.current_emotion if context else None),
        "session_id": active_session_id,
        "context_metadata": context_metadata,
    }


async def predict_text(partial_text: str, max_suggestions: int = 5) -> dict:
    """Fast local word/sentence prediction for assistive typing.

    Uses the deterministic local dictionary by default so typing on the virtual
    keyboard stays instantaneous and does not consume AI API rate limits.
    """
    return local_predict_text(partial_text, max_suggestions)


async def smart_expand(keyword: str, context: str | None = None) -> list[str]:
    """Expand a keyword into 3-5 full accessible sentences."""
    ctx_part = f" Context: {context}" if context else ""
    prompt = (
        f"A patient typed the keyword '{keyword}'.{ctx_part} "
        f"Expand this into 3-5 short, clear sentences they might want to say. "
        f"Return a JSON array of strings."
    )
    ai_res = await generate_json_response(prompt)
    if isinstance(ai_res, list) and ai_res:
        return [str(item) for item in ai_res[:5]]
    return [
        f"I need {keyword}.",
        f"Can you please help me with {keyword}?",
        f"Please tell my caretaker about {keyword}.",
    ]
