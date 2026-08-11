"""Chat API — Context-Aware Conversational AI Pipeline.

Endpoints:
  POST /chat/       — Send a message with full context-awareness
  GET  /chat/context — Get current user's active context snapshot
  POST /chat/predict — Word/sentence predictions
  POST /chat/expand  — Keyword → sentence expansion
  POST /chat/legacy  — Legacy unauthenticated endpoint
"""

from fastapi import APIRouter, Depends, BackgroundTasks
from sqlalchemy.ext.asyncio import AsyncSession
from models.schemas import (
    ChatRequest, ChatResponse, ContextMetadata, ContextResponse,
    PredictionRequest, PredictionResponse,
    SmartExpandRequest, SmartExpandResponse,
)
from services.gemini_service import chat_with_gemini, predict_text, smart_expand
from services.context_service import ContextEngine
from services.memory_extractor import extract_memories
from services.auth_service import get_current_user
from models.db_models import User
from database import get_db

router = APIRouter(prefix="/chat", tags=["Chat"])


from typing import cast
from uuid import UUID

@router.post("/", response_model=ChatResponse)
async def chat(
    req: ChatRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Send a message to Omega AI with full context-aware Gemini responses.

    The pipeline:
      1. Build UserContext from all data sources (profile, memories, emotions, meds, reminders)
      2. Pass context to Gemini for a personalized, emotion-adaptive response
      3. Run memory extraction in the background to auto-learn facts from the message
      4. Return the response with context metadata for the frontend
    """
    user_uuid = cast(UUID, current_user.id)
    
    # Step 1: Build rich context
    engine = ContextEngine(db)
    context = await engine.build_context(
        user_id=user_uuid,
        current_emotion=req.emotion,
        emotion_confidence=req.emotion_confidence,
        session_id=req.session_id,
    )

    # Step 2: Chat with Gemini using full context
    result = await chat_with_gemini(
        db=db,
        user_id=user_uuid,
        user_message=req.text,
        context=context,
        emotion=req.emotion,
        session_id=req.session_id,
    )

    # Step 3: Extract memories in the background (non-blocking)
    background_tasks.add_task(
        _extract_memories_background,
        user_id=current_user.id,
        user_message=req.text,
        session_id=req.session_id,
    )

    # Step 4: Build response with context metadata
    ctx_meta = None
    raw_meta = result.get("context_metadata")
    if raw_meta:
        ctx_meta = ContextMetadata(
            emotion_trend=raw_meta.get("emotion_trend", "stable"),
            current_emotion=raw_meta.get("current_emotion"),
            memories_used=raw_meta.get("memories_used", 0),
            session_message_count=raw_meta.get("session_message_count", 0),
            patient_condition=raw_meta.get("patient_condition"),
            personalization_level=raw_meta.get("personalization_level", "basic"),
        )

    return ChatResponse(
        reply=result["reply"],
        emotion_detected=result.get("emotion_detected"),
        context=ctx_meta,
    )


async def _extract_memories_background(
    user_id, user_message: str, session_id: str | None
):
    """Run memory extraction in a separate DB session (background task)."""
    from database import async_session

    async with async_session() as db:
        try:
            extracted = await extract_memories(
                db=db,
                user_id=user_id,
                user_message=user_message,
            )
            if extracted:
                print(f"[MemoryExtractor] Extracted {len(extracted)} memories from message")
        except Exception as e:
            print(f"[MemoryExtractor] Background extraction failed: {e}")


@router.get("/context", response_model=ContextResponse)
async def get_context(
    session_id: str | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get the current user's active context snapshot for frontend display.

    Returns the full context including patient profile, emotion state,
    memories count, active medicines, and pending reminders.
    """
    engine = ContextEngine(db)
    ctx = await engine.build_context(
        user_id=cast(UUID, current_user.id),
        session_id=session_id,
    )

    # Compute personalization level
    memories_count = len(ctx.memories)
    if memories_count >= 10:
        personalization = "rich"
    elif memories_count >= 3:
        personalization = "moderate"
    else:
        personalization = "basic"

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
    """Get word and sentence predictions for partial text input."""
    result = await predict_text(req.partial_text, req.max_suggestions)
    return PredictionResponse(**result)


@router.post("/expand", response_model=SmartExpandResponse)
async def expand(
    req: SmartExpandRequest,
    current_user: User = Depends(get_current_user),
):
    """Expand a keyword into full sentences using AI."""
    expanded = await smart_expand(req.keyword, req.context)
    return SmartExpandResponse(expanded=expanded)


# ── Legacy endpoint (no auth required) for backward compatibility ─────────
@router.post("/legacy")
async def chat_legacy(req: ChatRequest):
    """Legacy chat endpoint without authentication (backward compatible)."""
    import google.generativeai as genai
    from config import GOOGLE_API_KEY, GEMINI_MODEL

    genai.configure(api_key=GOOGLE_API_KEY)
    model = genai.GenerativeModel(GEMINI_MODEL)

    try:
        chat_session = model.start_chat(history=[])
        response = chat_session.send_message(
            f"You are Omega, a helpful, polite, and accurate AI assistant. Answer clearly and concisely. User message: {req.text}"
        )
        reply = response.text.strip()
        return {"reply": reply}
    except Exception as e:
        return {"reply": f"Error: {str(e)}"}
