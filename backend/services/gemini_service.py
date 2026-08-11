"""Gemini AI Service — Context-Aware Conversational AI Pipeline.

This module implements the core AI interaction pipeline using Google's Gemini.
It builds rich, context-enriched prompts using the UserContext from the
ContextEngine, and supports emotion-adaptive responses.
"""

# pyrefly: ignore [missing-import]
import google.generativeai as genai
from uuid import UUID
from datetime import datetime, timezone
# pyrefly: ignore [missing-import]
from sqlalchemy import select, desc
# pyrefly: ignore [missing-import]
from sqlalchemy.ext.asyncio import AsyncSession

from config import GOOGLE_API_KEY, GEMINI_MODEL
from models.db_models import Conversation, Memory
from services.context_service import UserContext

# Configure Gemini
genai.configure(api_key=GOOGLE_API_KEY)
model = genai.GenerativeModel(GEMINI_MODEL)


# ─── System Prompt Builder ───────────────────────────────────────────────────

BASE_SYSTEM_PROMPT = (
    "You are Omega, a compassionate, patient, and highly accurate AI assistant "
    "designed for people with motor disabilities such as ALS or stroke. "
    "Keep responses clear, concise, and warm. Use simple language. "
    "If the user seems distressed, offer comforting words. "
    "Always be respectful and supportive."
)

EMOTION_GUIDELINES = {
    "happy": (
        "The user seems happy. Match their positive energy while staying helpful. "
        "Feel free to be slightly more conversational and upbeat."
    ),
    "sad": (
        "The user appears sad. Be extra gentle, empathetic, and comforting. "
        "Acknowledge their feelings. Offer supportive words without being patronizing."
    ),
    "pain": (
        "The user appears to be in pain. Be extremely concise — they may struggle to read. "
        "Prioritize actionable help. Ask if they need to alert their caregiver. "
        "Use short sentences."
    ),
    "fear": (
        "The user seems anxious or fearful. Be calm, reassuring, and steady. "
        "Help ground them with clear, simple information. Avoid overwhelming them."
    ),
    "tired": (
        "The user appears tired or fatigued. Keep responses very brief and to the point. "
        "Suggest taking a break if appropriate. Minimize cognitive load."
    ),
    "neutral": "",
}


def build_system_prompt(context: UserContext) -> str:
    """Build a rich system prompt incorporating all context layers.

    Args:
        context: The assembled UserContext from ContextEngine.

    Returns:
        A complete system prompt string for Gemini.
    """
    parts = [BASE_SYSTEM_PROMPT]

    # Emotion-adaptive guidelines
    if context.current_emotion and context.current_emotion in EMOTION_GUIDELINES:
        guideline = EMOTION_GUIDELINES[context.current_emotion]
        if guideline:
            parts.append(f"\n\nEMOTION-ADAPTIVE GUIDANCE:\n{guideline}")

    # Emotion trend warning
    if context.emotion_trend == "declining":
        parts.append(
            "\n\nIMPORTANT: The user's emotional state has been declining recently. "
            "Be extra attentive and consider gently asking how they're feeling."
        )

    # Context block from ContextEngine
    context_block = context.to_prompt_block()
    if context_block:
        parts.append(f"\n\n--- USER CONTEXT ---\n{context_block}\n--- END CONTEXT ---")

    # Personalization instructions
    if context.memories:
        parts.append(
            "\n\nUse the remembered facts naturally in conversation when relevant. "
            "Don't list them out — weave them in organically. For example, if you know "
            "the user's daughter's name, use it when they mention their daughter."
        )

    return "\n".join(parts)


# ─── Chat Pipeline ───────────────────────────────────────────────────────────

async def chat_with_gemini(
    db: AsyncSession,
    user_id: UUID,
    user_message: str,
    context: UserContext | None = None,
    emotion: str | None = None,
    session_id: str | None = None,
) -> dict:
    """Full context-aware chat pipeline.

    Args:
        db: Database session.
        user_id: User's UUID.
        user_message: The user's message text.
        context: Pre-built UserContext (if None, falls back to basic mode).
        emotion: Current detected emotion.
        session_id: Chat session identifier.

    Returns:
        Dict with 'reply', 'emotion_detected', and 'context_metadata'.
    """
    # Save user message
    user_msg = Conversation(
        user_id=user_id,
        role="user",
        content=user_message,
        emotion=emotion,
        session_id=session_id,
        created_at=datetime.now(timezone.utc),
    )
    db.add(user_msg)
    await db.commit()

    # Fetch recent conversation history for Gemini chat context
    history_result = await db.execute(
        select(Conversation)
        .where(Conversation.user_id == user_id)
        .order_by(desc(Conversation.created_at))
        .limit(10)
    )
    history_rows = list(reversed(history_result.scalars().all()))

    # Build Gemini chat history
    gemini_history = []
    for msg in history_rows[:-1]:  # Exclude the latest user message
        role = "user" if msg.role == "user" else "model"
        gemini_history.append({"role": role, "parts": [msg.content]})

    # Build context-enriched system prompt
    if context:
        system_prompt = build_system_prompt(context)
    else:
        # Fallback: basic prompt with ad-hoc memory fetch
        system_prompt = BASE_SYSTEM_PROMPT
        mem_result = await db.execute(
            select(Memory).where(Memory.user_id == user_id).limit(20)
        )
        memories = mem_result.scalars().all()
        if memories:
            memory_lines = [f"- {m.key}: {m.value}" for m in memories]
            system_prompt += "\n\nThings you remember about this user:\n" + "\n".join(memory_lines)

    try:
        chat_session = model.start_chat(history=gemini_history)
        response = chat_session.send_message(
            f"{system_prompt}\n\nUser message: {user_message}"
        )
        reply = response.text.strip()
    except Exception as e:
        reply = f"I'm sorry, I encountered an error: {str(e)}"

    # Save assistant response
    assistant_msg = Conversation(
        user_id=user_id,
        role="assistant",
        content=reply,
        session_id=session_id,
        created_at=datetime.now(timezone.utc),
    )
    db.add(assistant_msg)
    await db.commit()

    # Build context metadata for the response
    context_metadata = {}
    if context:
        memories_count = len(context.memories)
        if memories_count >= 10:
            personalization = "rich"
        elif memories_count >= 3:
            personalization = "moderate"
        else:
            personalization = "basic"

        context_metadata = {
            "emotion_trend": context.emotion_trend,
            "current_emotion": context.current_emotion,
            "memories_used": memories_count,
            "session_message_count": context.session_message_count,
            "patient_condition": context.condition,
            "personalization_level": personalization,
        }

        # ── Caretaker escalation: notify via WebSocket if emotional state is concerning ──
        should_escalate = (
            context.emotion_trend == "declining"
            or context.current_emotion in ("pain", "fear")
        )
        if should_escalate:
            try:
                from api.websocket import broadcast_event
                await broadcast_event("emotion_escalation", {
                    "patient_id": str(user_id),
                    "patient_name": context.patient_name or "Unknown",
                    "emotion": context.current_emotion,
                    "emotion_trend": context.emotion_trend,
                    "message": (
                        f"Patient {context.patient_name or 'Unknown'} "
                        f"is showing signs of {context.current_emotion or 'distress'} "
                        f"(trend: {context.emotion_trend})."
                    ),
                })
            except Exception as e:
                # Escalation is best-effort — never block the chat pipeline
                print(f"[GeminiService] Caretaker escalation failed (non-blocking): {e}")

        print(
            f"[GeminiService] Context-aware response | "
            f"emotion={context.current_emotion} trend={context.emotion_trend} "
            f"memories={memories_count} personalization={personalization}"
        )

    return {
        "reply": reply,
        "emotion_detected": emotion or (context.current_emotion if context else None),
        "context_metadata": context_metadata,
    }


# ─── Prediction & Expansion (unchanged) ─────────────────────────────────────

async def predict_text(partial_text: str, max_suggestions: int = 5) -> dict:
    """Use Gemini to predict word/sentence completions."""
    try:
        prompt = (
            f"Given the partial text '{partial_text}', suggest {max_suggestions} "
            f"possible word completions and {max_suggestions} sentence completions. "
            f"Return as JSON with keys 'words' (list of strings) and 'sentences' (list of strings). "
            f"Keep suggestions natural and accessible."
        )
        response = model.generate_content(prompt)
        import json
        # Try to parse JSON from response
        text = response.text.strip()
        # Remove markdown code fences if present
        if text.startswith("```"):
            text = text.split("\n", 1)[1].rsplit("```", 1)[0].strip()
        result = json.loads(text)
        return {
            "words": result.get("words", [])[:max_suggestions],
            "sentences": result.get("sentences", [])[:max_suggestions],
        }
    except Exception:
        return {"words": [], "sentences": []}


async def smart_expand(keyword: str, context: str | None = None) -> list[str]:
    """Expand a keyword into full sentences using Gemini."""
    try:
        ctx_part = f" Context: {context}" if context else ""
        prompt = (
            f"The user typed the keyword '{keyword}'.{ctx_part} "
            f"Expand this into 3-5 full, natural sentences the user might want to say. "
            f"Keep them simple and accessible. Return as a JSON list of strings."
        )
        response = model.generate_content(prompt)
        import json
        text = response.text.strip()
        if text.startswith("```"):
            text = text.split("\n", 1)[1].rsplit("```", 1)[0].strip()
        return json.loads(text)
    except Exception:
        return [keyword]
