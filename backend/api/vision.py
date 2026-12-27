"""Vision & Accessibility API — Gesture history and configurable mappings."""

from typing import List
from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from api.websocket import manager
from database import get_db
from models.db_models import DEFAULT_GESTURE_MAPPINGS, GestureHistory, Settings, User
from models.schemas import GestureRecordCreate, GestureRecordResponse
from services.auth_service import get_current_user
from services.security import ensure_patient_access

router = APIRouter(prefix="/vision", tags=["Vision & Accessibility"])


@router.get("/config")
async def get_vision_config(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    settings = (
        await db.execute(select(Settings).where(Settings.user_id == current_user.id))
    ).scalar_one_or_none()
    return {
        "gesture_mappings": (settings.gesture_mappings if settings and settings.gesture_mappings else DEFAULT_GESTURE_MAPPINGS),
        "blink_action": settings.blink_action if settings else "select",
        "double_blink_action": settings.double_blink_action if settings else "send",
        "long_blink_action": settings.long_blink_action if settings else "emergency_confirm",
        "dwell_time_ms": settings.dwell_time_ms if settings else 1200,
        "blink_duration_ms": settings.blink_duration_ms if settings else 300,
        "calibration_data": settings.calibration_data if settings else None,
        "notice": (
            "Facial expression cues and gestures are assistive interaction signals only "
            "and must not be treated as medical or emotional diagnoses."
        ),
    }


@router.post("/gestures", response_model=GestureRecordResponse)
async def log_gesture(
    req: GestureRecordCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    entry = GestureHistory(
        user_id=current_user.id,
        gesture=req.gesture,
        interpreted_command=req.interpreted_command,
        source=req.source,
        confidence=req.confidence,
        confirmed=req.confirmed,
    )
    db.add(entry)
    await db.commit()
    await db.refresh(entry)

    manager.update_patient_status(
        str(current_user.id),
        {"last_gesture": req.gesture, "last_command": req.interpreted_command},
    )
    return GestureRecordResponse.model_validate(entry)


@router.get("/gestures", response_model=List[GestureRecordResponse])
async def list_gestures(
    patient_id: UUID | None = None,
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    target_id = patient_id or current_user.id
    await ensure_patient_access(db, current_user, target_id)
    res = await db.execute(
        select(GestureHistory)
        .where(GestureHistory.user_id == target_id)
        .order_by(desc(GestureHistory.recorded_at))
        .limit(min(limit, 200))
    )
    return [GestureRecordResponse.model_validate(g) for g in res.scalars().all()]
