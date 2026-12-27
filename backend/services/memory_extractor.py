"""Automatic Memory Extractor — Extracts personal facts from conversations.

Uses the unified AI service (Gemini default or OpenAI toggle) and safely degrades
to a no-op if the AI provider is unavailable or offline.
"""

from uuid import UUID
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from models.db_models import Memory
from services.ai_service import generate_json_response

EXTRACTION_PROMPT = """Analyze the following user message from a conversation with an AI assistant designed for people with motor disabilities (ALS, stroke, etc.).

Extract any personal facts, preferences, or important details worth remembering for future personalization. Return a JSON array of objects with keys: "key", "value", "category".
Categories must be one of: family, preference, medical, routine, emotional.
Rules:
- Only extract concrete, specific facts
- Use snake_case for keys
- Return [] if there is nothing worth remembering
- Do NOT invent medical diagnoses

User message: "{user_message}"

Conversation context:
{context}

Return ONLY the JSON array:"""


async def extract_memories(
    db: AsyncSession,
    user_id: UUID,
    user_message: str,
    conversation_context: list[dict] | None = None,
) -> list[dict]:
    if len(user_message.strip()) < 10:
        return []

    context_str = (
        "\n".join(
            f"  {msg.get('role', 'user')}: {msg.get('content', '')}"
            for msg in (conversation_context or [])[-5:]
        )
        or "  (No prior context)"
    )

    prompt = EXTRACTION_PROMPT.format(
        user_message=user_message,
        context=context_str,
    )

    try:
        extracted = await generate_json_response(prompt)
        if not isinstance(extracted, list):
            return []

        saved = []
        for entry in extracted:
            if not isinstance(entry, dict):
                continue
            key = str(entry.get("key", "")).strip()
            value = str(entry.get("value", "")).strip()
            category = str(entry.get("category", "")).strip()
            if not key or not value:
                continue

            existing_result = await db.execute(
                select(Memory).where(and_(Memory.user_id == user_id, Memory.key == key))
            )
            existing = existing_result.scalar_one_or_none()
            if existing:
                if existing.value != value:
                    existing.value = value
                    existing.category = category or existing.category
                    saved.append({"key": key, "value": value, "category": category, "action": "updated"})
            else:
                db.add(Memory(user_id=user_id, key=key, value=value, category=category or None))
                saved.append({"key": key, "value": value, "category": category, "action": "created"})

        if saved:
            await db.commit()
        return saved
    except Exception as exc:
        print(f"[MemoryExtractor] Extraction failed (non-blocking): {exc}")
        return []
