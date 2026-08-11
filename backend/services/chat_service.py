from uuid import UUID, uuid4
from datetime import datetime, timezone
# pyrefly: ignore [missing-import]
from sqlalchemy import select, desc
# pyrefly: ignore [missing-import]
from sqlalchemy.ext.asyncio import AsyncSession

from models.db_models import Conversation
from services.ai_service import generate_response


async def save_message(
    db: AsyncSession,
    user_id: UUID,
    role: str,
    content: str,
    emotion: str | None = None,
    session_id: str | None = None,
) -> Conversation:
    """Persist a single chat message to the database."""
    msg = Conversation(
        id=uuid4(),
        user_id=user_id,
        role=role,
        content=content,
        emotion=emotion,
        session_id=session_id,
        created_at=datetime.now(timezone.utc),
    )
    db.add(msg)
    await db.commit()
    await db.refresh(msg)
    return msg


async def get_conversation_history(
    db: AsyncSession,
    user_id: UUID,
    session_id: str | None = None,
    limit: int = 20,
) -> list[dict]:
    """Retrieve recent conversation messages for a user."""
    query = (
        select(Conversation)
        .where(Conversation.user_id == user_id)
        .order_by(desc(Conversation.created_at))
        .limit(limit)
    )
    if session_id:
        query = query.where(Conversation.session_id == session_id)

    result = await db.execute(query)
    rows = result.scalars().all()
    # Return in chronological order
    return [
        {"role": row.role, "content": row.content, "emotion": row.emotion}
        for row in reversed(rows)
    ]


async def chat_with_ai(
    db: AsyncSession,
    user_id: UUID,
    user_text: str,
    emotion: str | None = None,
    session_id: str | None = None,
) -> str:
    """Full chat pipeline: save user message, get AI response, save AI response."""
    # Save user message
    await save_message(db, user_id, "user", user_text, emotion, session_id)

    # Fetch history for context
    history = await get_conversation_history(db, user_id, session_id, limit=10)

    # Generate AI response
    reply = await generate_response(user_text, history)

    # Save AI response
    await save_message(db, user_id, "assistant", reply, session_id=session_id)

    return reply
