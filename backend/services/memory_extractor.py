"""Automatic Memory Extractor — Extracts personal facts from conversations.

After each user message, this service uses a lightweight Gemini call to identify
any personal facts, preferences, or important details worth remembering.
Extracted memories are auto-saved to the Memory table, avoiding duplicates.

Categories: family, preference, medical, routine, emotional
"""

import json
from uuid import UUID

import google.generativeai as genai
from sqlalchemy import select, and_
from sqlalchemy.ext.asyncio import AsyncSession

from config import GOOGLE_API_KEY, GEMINI_MODEL
from models.db_models import Memory

# Use a separate lightweight model instance for extraction
genai.configure(api_key=GOOGLE_API_KEY)
_extractor_model = genai.GenerativeModel(GEMINI_MODEL)

EXTRACTION_PROMPT = """Analyze the following user message from a conversation with an AI assistant designed for people with motor disabilities (ALS, stroke, etc.).

Extract any personal facts, preferences, or important details that should be remembered for future personalization. Return a JSON array of objects with keys: "key", "value", "category".

Categories must be one of: family, preference, medical, routine, emotional

Rules:
- Only extract concrete, specific facts (not vague statements)
- Use snake_case for keys (e.g., "daughter_name", "favorite_food", "sleep_time")
- If there is nothing worth remembering, return an empty array: []
- Do NOT extract generic conversational fillers or greetings
- Keep values concise but complete

Examples of good extractions:
- "My daughter Priya is visiting tomorrow" → {"key": "daughter_name", "value": "Priya", "category": "family"}
- "I usually sleep by 9 PM" → {"key": "sleep_time", "value": "9 PM", "category": "routine"}
- "I love listening to old Hindi songs" → {"key": "music_preference", "value": "old Hindi songs", "category": "preference"}

User message: "{user_message}"

Conversation context (last few messages):
{context}

Return ONLY the JSON array, no markdown formatting:"""


async def extract_memories(
    db: AsyncSession,
    user_id: UUID,
    user_message: str,
    conversation_context: list[dict] | None = None,
) -> list[dict]:
    """Extract and save personal facts from a user message.

    Args:
        db: Database session.
        user_id: The user's UUID.
        user_message: The latest message from the user.
        conversation_context: Recent conversation history for context.

    Returns:
        List of extracted memory dicts [{key, value, category}].
    """
    # Skip very short messages or commands
    if len(user_message.strip()) < 10:
        return []

    # Build context string
    context_str = ""
    if conversation_context:
        context_lines = [
            f"  {msg.get('role', 'user')}: {msg.get('content', '')}"
            for msg in conversation_context[-5:]
        ]
        context_str = "\n".join(context_lines)
    else:
        context_str = "  (No prior context)"

    prompt = EXTRACTION_PROMPT.format(
        user_message=user_message,
        context=context_str,
    )

    try:
        response = _extractor_model.generate_content(prompt)
        text = response.text.strip()

        # Clean up markdown fences if present
        if text.startswith("```"):
            text = text.split("\n", 1)[1].rsplit("```", 1)[0].strip()

        extracted = json.loads(text)

        if not isinstance(extracted, list):
            return []

        # Save each extracted memory, avoiding duplicates
        saved = []
        for entry in extracted:
            key = entry.get("key", "").strip()
            value = entry.get("value", "").strip()
            category = entry.get("category", "").strip()

            if not key or not value:
                continue

            # Check if this key already exists for the user
            existing_result = await db.execute(
                select(Memory).where(
                    and_(
                        Memory.user_id == user_id,
                        Memory.key == key,
                    )
                )
            )
            existing = existing_result.scalar_one_or_none()

            if existing:
                # Update if the value has changed
                if existing.value != value:
                    existing.value = value
                    existing.category = category or existing.category
                    saved.append({"key": key, "value": value, "category": category, "action": "updated"})
            else:
                # Create new memory
                memory = Memory(
                    user_id=user_id,
                    key=key,
                    value=value,
                    category=category or None,
                )
                db.add(memory)
                saved.append({"key": key, "value": value, "category": category, "action": "created"})

        if saved:
            await db.commit()

        return saved

    except (json.JSONDecodeError, Exception) as e:
        # Memory extraction is best-effort — never block the chat pipeline
        print(f"[MemoryExtractor] Extraction failed (non-blocking): {e}")
        return []
