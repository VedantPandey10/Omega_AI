"""Chat API — Multi-Session Context-Aware Conversational AI Pipeline."""

from typing import List, cast
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy import delete, desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db, get_session_maker
from models.db_models import ChatSession, Conversation, User
from models.schemas import (
    ChatMessageResponse,
    ChatRequest,
    ChatResponse,
    ChatSessionCreate,
    ChatSessionResponse,
    ContextMetadata,
    ContextResponse,
    PredictionRequest,
    PredictionResponse,
    SmartExpandRequest,
    SmartExpandResponse,
)
from services.ai_service import generate_response
from services.auth_service import get_current_user
from services.context_service import ContextEngine
from services.gemini_service import chat_with_gemini, predict_text, smart_expand
from services.memory_extractor import extract_memories

router = APIRouter(prefix="/chat", tags=["Chat"])


@router.post("/", response_model=ChatResponse)
@router.post("", response_model=ChatResponse, include_in_schema=False)
async def chat(
    req: ChatRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    user_uuid = cast(UUID, current_user.id)

    engine = ContextEngine(db)
    context = await engine.build_context(
        user_id=user_uuid,
        current_emotion=req.emotion,
        emotion_confidence=req.emotion_confidence,
        session_id=req.session_id,
    )

    result = await chat_with_gemini(
        db=db,
        user_id=user_uuid,
        user_message=req.text,
        context=context,
        emotion=req.emotion,
        session_id=req.session_id,
        source=req.source,
    )

    background_tasks.add_task(
        _extract_memories_background,
        user_id=user_uuid,
        user_message=req.text,
    )

    raw_meta = result.get("context_metadata") or {}
    ctx_meta = ContextMetadata(
        emotion_trend=raw_meta.get("emotion_trend", "stable"),
        current_emotion=raw_meta.get("current_emotion"),
        memories_used=raw_meta.get("memories_used", 0),
        session_message_count=raw_meta.get("session_message_count", 0),
        patient_condition=raw_meta.get("patient_condition"),
        personalization_level=raw_meta.get("personalization_level", "basic"),
        ai_provider=raw_meta.get("ai_provider", "gemini"),
        memories_extracted=raw_meta.get("memories_extracted", []),
    )

    return ChatResponse(
        reply=result["reply"],
        emotion_detected=result.get("emotion_detected"),
        session_id=result.get("session_id"),
        context=ctx_meta,
    )


async def _extract_memories_background(user_id: UUID, user_message: str):
    session_factory = get_session_maker()
    async with session_factory() as db:
        try:
            await extract_memories(db=db, user_id=user_id, user_message=user_message)
        except Exception as exc:
            print(f"[MemoryExtractor] Background extraction failed: {exc}")


@router.get("/sessions", response_model=List[ChatSessionResponse])
async def list_sessions(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(ChatSession)
        .where(ChatSession.user_id == current_user.id)
        .order_by(desc(ChatSession.updated_at))
    )
    return [ChatSessionResponse.model_validate(s) for s in result.scalars().all()]


@router.post("/sessions", response_model=ChatSessionResponse)
async def create_session(
    req: ChatSessionCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sess = ChatSession(user_id=current_user.id, title=req.title or "New Conversation")
    db.add(sess)
    await db.commit()
    await db.refresh(sess)
    return ChatSessionResponse.model_validate(sess)


@router.delete("/sessions/{session_id}")
@router.delete("/session/{session_id}", include_in_schema=False)
async def delete_session(
    session_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sess = await db.get(ChatSession, session_id)
    if not sess or sess.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Chat session not found")

    await db.execute(
        delete(Conversation).where(
            Conversation.user_id == current_user.id,
            Conversation.session_id == str(session_id),
        )
    )
    await db.delete(sess)
    await db.commit()
    return {"status": "deleted", "session_id": str(session_id)}


@router.get("/history", response_model=List[ChatMessageResponse])
async def get_history(
    session_id: str | None = None,
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    query = select(Conversation).where(Conversation.user_id == current_user.id)
    if session_id:
        query = query.where(Conversation.session_id == session_id)
    query = query.order_by(desc(Conversation.created_at)).limit(min(limit, 200))
    result = await db.execute(query)
    rows = list(reversed(result.scalars().all()))
    return [ChatMessageResponse.model_validate(r) for r in rows]


@router.get("/context", response_model=ContextResponse)
async def get_context(
    session_id: str | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    engine = ContextEngine(db)
    ctx = await engine.build_context(
        user_id=cast(UUID, current_user.id),
        session_id=session_id,
    )
    memories_count = len(ctx.memories)
    personalization = (
        "rich" if memories_count >= 10 else ("moderate" if memories_count >= 3 else "basic")
    )
    return ContextResponse(
        patient_name=ctx.patient_name,
        condition=ctx.condition,
        language=ctx.language,
        current_emotion=ctx.current_emotion,
        emotion_trend=ctx.emotion_trend,
        memories_count=memories_count,
        active_medicines=ctx.active_medicines,
        pending_reminders=ctx.pending_reminders,
        session_message_count=ctx.session_message_count,
        personalization_level=personalization,
    )


@router.post("/predict", response_model=PredictionResponse)
async def predict(
    req: PredictionRequest,
    current_user: User = Depends(get_current_user),
):
    result = await predict_text(req.partial_text, req.max_suggestions)
    return PredictionResponse(**result)


@router.post("/expand", response_model=SmartExpandResponse)
async def expand(
    req: SmartExpandRequest,
    current_user: User = Depends(get_current_user),
):
    expanded = await smart_expand(req.keyword, req.context)
    return SmartExpandResponse(expanded=expanded)


@router.post("/legacy")
async def chat_legacy(req: ChatRequest):
    """Backward-compatible endpoint using unified AI service."""
    reply, provider = await generate_response(req.text)
    return {"reply": reply, "provider": provider}
