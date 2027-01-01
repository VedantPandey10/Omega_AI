"""Caregiver API — RBAC-protected monitoring, patient linking, notes, and analytics.

Reuses the unified WebSocket manager from `api/websocket.py` so patient updates
and HealthGuard alerts reach connected caretakers reliably.
"""

from datetime import datetime, timedelta, timezone
from typing import List
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from api.websocket import manager, notify_caretaker
from database import get_db
from models.db_models import (
    Analytics,
    CaregiverNote,
    Conversation,
    EmotionHistory,
    HealthAlert,
    HealthReading,
    PatientCaretaker,
    PatientProfile,
    User,
)
from models.schemas import (
    AnalyticsRecord,
    AnalyticsResponse,
    CaregiverNoteCreate,
    CaregiverNoteResponse,
    EmergencyAlert,
    EmotionRecord,
    EmotionResponse,
    LinkPatientRequest,
)
from pydantic import BaseModel, Field
from services.auth_service import get_current_user
from services.notification_service import create_and_notify_alert, get_linked_caretakers
from services.security import ensure_patient_access, log_audit

router = APIRouter(prefix="/caregiver", tags=["Caregiver"])


class DirectMessageRequest(BaseModel):
    text: str = Field(min_length=1, max_length=1000)
    priority: str = "normal"  # normal | urgent


async def _list_linked_patients(db: AsyncSession, caretaker: User) -> List[User]:
    """List patients linked to the caretaker (or self if patient role)."""
    if caretaker.role == "patient":
        return [caretaker]

    ids = set()
    links = (
        await db.execute(
            select(PatientCaretaker.patient_id).where(
                PatientCaretaker.caretaker_id == caretaker.id,
                PatientCaretaker.status == "active",
            )
        )
    ).scalars().all()
    ids.update(links)

    profiles = (
        await db.execute(
            select(PatientProfile.user_id).where(
                (PatientProfile.caregiver_id == caretaker.id)
                | (PatientProfile.doctor_id == caretaker.id)
            )
        )
    ).scalars().all()
    ids.update(profiles)

    if not ids:
        return []
    users = (await db.execute(select(User).where(User.id.in_(list(ids))))).scalars().all()
    return list(users)


@router.get("/patients")
async def get_caretaker_patients(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return all patients connected to the authenticated caretaker with live HealthGuard summaries."""
    patients = await _list_linked_patients(db, current_user)
    items = []
    for p in patients:
        prof = (
            await db.execute(select(PatientProfile).where(PatientProfile.user_id == p.id))
        ).scalar_one_or_none()
        latest_reading = (
            await db.execute(
                select(HealthReading)
                .where(HealthReading.patient_id == p.id)
                .order_by(desc(HealthReading.recorded_at))
                .limit(1)
            )
        ).scalar_one_or_none()
        latest_emotion = (
            await db.execute(
                select(EmotionHistory)
                .where(EmotionHistory.user_id == p.id)
                .order_by(desc(EmotionHistory.detected_at))
                .limit(1)
            )
        ).scalar_one_or_none()
        open_alerts = (
            await db.execute(
                select(func.count(HealthAlert.id)).where(
                    HealthAlert.patient_id == p.id,
                    HealthAlert.status.in_(["triggered", "confirmed", "escalated"]),
                )
            )
        ).scalar() or 0
        words_today = (
            await db.execute(
                select(func.count(Conversation.id)).where(
                    Conversation.user_id == p.id,
                    Conversation.role == "user",
                    Conversation.created_at >= datetime.now(timezone.utc) - timedelta(hours=24),
                )
            )
        ).scalar() or 0

        ws_status = manager.get_patient_status(str(p.id))
        is_online = manager.is_user_online(str(p.id))
        ml_meta = (
            latest_reading.metadata_json.get("ml_assessment")
            if latest_reading and isinstance(latest_reading.metadata_json, dict)
            else None
        ) or {}
        items.append(
            {
                "id": str(p.id),
                "user_code": p.user_code,
                "username": p.username,
                "name": p.full_name or p.username,
                "condition": (prof.condition if prof else None) or "Not specified",
                "room": (prof.room_number if prof else None) or "Unassigned",
                "status": "online" if is_online else "offline",
                "last_seen": ws_status.get("last_update")
                or (latest_reading.recorded_at.isoformat() if latest_reading else None),
                "current_emotion": (
                    latest_emotion.emotion.value
                    if latest_emotion and hasattr(latest_emotion.emotion, "value")
                    else (str(latest_emotion.emotion) if latest_emotion else None)
                ),
                "condition_state": latest_reading.condition_state if latest_reading else "UNCERTAIN",
                "rule_level": latest_reading.rule_level if latest_reading else "green",
                "risk_score": latest_reading.risk_score if latest_reading else None,
                "ml_classification": ml_meta.get("classification"),
                "ml_prediction": ml_meta.get("prediction"),
                "adversity_score": ml_meta.get("adversity_score"),
                "heart_rate": latest_reading.heart_rate if latest_reading else None,
                "spo2": latest_reading.spo2 if latest_reading else None,
                "body_temperature": latest_reading.body_temperature if latest_reading else None,
                "respiratory_rate": latest_reading.respiratory_rate if latest_reading else None,
                "eda_level": latest_reading.eda_level if latest_reading else None,
                "movement_status": latest_reading.movement_status if latest_reading else None,
                "fall_detected": latest_reading.fall_detected if latest_reading else False,
                "open_alerts": int(open_alerts),
                "messages_24h": int(words_today),
                "joined_at": p.created_at.strftime("%b %Y") if p.created_at else "",
            }
        )
    return items


@router.get("/dashboard")
async def get_caretaker_dashboard(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Aggregate KPI summary + patients + recent alerts + activity feed for caretaker."""
    patients = await get_caretaker_patients(db, current_user)
    patient_ids = [UUID(p["id"]) for p in patients]

    recent_alerts = []
    if patient_ids:
        alert_rows = (
            await db.execute(
                select(HealthAlert)
                .where(HealthAlert.patient_id.in_(patient_ids))
                .order_by(desc(HealthAlert.created_at))
                .limit(20)
            )
        ).scalars().all()
        name_map = {p["id"]: p["name"] for p in patients}
        for a in alert_rows:
            recent_alerts.append(
                {
                    "id": str(a.id),
                    "patient_id": str(a.patient_id),
                    "patient_name": name_map.get(str(a.patient_id), "Patient"),
                    "level": a.level,
                    "severity": a.severity,
                    "status": a.status,
                    "title": a.title,
                    "message": a.message,
                    "created_at": a.created_at.isoformat() if a.created_at else None,
                }
            )

    critical_alerts = sum(
        1
        for a in recent_alerts
        if a["level"] == "red" and a["status"] in ("triggered", "confirmed", "escalated")
    )
    warning_alerts = sum(
        1
        for a in recent_alerts
        if a["level"] == "yellow" and a["status"] in ("triggered", "confirmed", "escalated")
    )
    risk_values = [p["risk_score"] for p in patients if p["risk_score"] is not None]
    avg_risk = round(sum(risk_values) / len(risk_values), 1) if risk_values else None

    return {
        "kpis": {
            "total_patients": len(patients),
            "active_patients": sum(1 for p in patients if p["status"] == "online"),
            "critical_alerts": critical_alerts,
            "warning_alerts": warning_alerts,
            "avg_risk_score": avg_risk,
        },
        "patients": patients,
        "recent_alerts": recent_alerts,
    }


@router.post("/patients/link")
async def link_patient(
    req: LinkPatientRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Link an existing patient account (by PAT-xxxxYear Patient ID or username) to this caretaker/doctor."""
    if current_user.role not in ("caregiver", "doctor"):
        raise HTTPException(status_code=403, detail="Only caregivers or doctors can link patients")

    code_input = (req.patient_code or "").strip().upper()
    username_input = (req.patient_username or "").strip()
    if not code_input and not username_input:
        raise HTTPException(
            status_code=400,
            detail="Please provide a Patient ID (e.g. PAT-00012027) or patient username.",
        )

    if code_input:
        from models.db_models import PatientAccount

        pat_row = (
            await db.execute(
                select(PatientAccount).where(func.upper(PatientAccount.patient_code) == code_input)
            )
        ).scalar_one_or_none()
        if pat_row:
            patient = await db.get(User, pat_row.user_id)
        else:
            patient = (
                await db.execute(select(User).where(func.upper(User.user_code) == code_input))
            ).scalar_one_or_none()
        if not patient or patient.role != "patient":
            raise HTTPException(status_code=404, detail=f"Patient ID '{code_input}' not found")
    else:
        patient = (
            await db.execute(select(User).where(User.username == username_input))
        ).scalar_one_or_none()
        if not patient or patient.role != "patient":
            raise HTTPException(status_code=404, detail="Patient username not found")

    existing = (
        await db.execute(
            select(PatientCaretaker).where(
                PatientCaretaker.patient_id == patient.id,
                PatientCaretaker.caretaker_id == current_user.id,
            )
        )
    ).scalar_one_or_none()

    if existing:
        existing.status = "active"
        existing.relationship_role = req.relationship_role
        existing.is_primary = req.is_primary
    else:
        db.add(
            PatientCaretaker(
                patient_id=patient.id,
                caretaker_id=current_user.id,
                relationship_role=req.relationship_role,
                is_primary=req.is_primary,
                escalation_order=1 if req.is_primary else 2,
                status="active",
            )
        )
    await db.commit()
    await log_audit(
        db,
        action="patient_linked",
        actor_id=current_user.id,
        target_user_id=patient.id,
        resource_type="patient_caretaker",
    )
    return {
        "status": "linked",
        "patient_id": str(patient.id),
        "patient_code": patient.user_code,
        "patient_name": patient.full_name or patient.username,
    }


@router.post("/status/{patient_id}")
async def push_patient_status(
    patient_id: str,
    status: dict,
    current_user: User = Depends(get_current_user),
):
    if str(current_user.id) != patient_id:
        raise HTTPException(status_code=403, detail="Only the patient can publish patient status")
    manager.update_patient_status(patient_id, status)
    await manager.broadcast(
        {
            "type": "status_update",
            "patient_id": patient_id,
            "data": status,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
    )
    return {"status": "broadcasted"}


@router.post("/emergency")
async def trigger_emergency(
    alert: EmergencyAlert,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.id != alert.patient_id:
        raise HTTPException(status_code=403, detail="Only the patient can trigger this emergency")
    created = await create_and_notify_alert(
        db,
        patient_id=current_user.id,
        level="red",
        alert_type=alert.alert_type,
        title="EMERGENCY ALERT",
        message=alert.message,
        detected_conditions=[alert.alert_type],
        risk_score=100.0,
        source_type="patient_emergency",
        status="confirmed",
    )
    return {"status": "emergency_broadcasted", "alert_id": str(created.id)}


@router.post("/emotion")
async def log_emotion(
    record: EmotionRecord,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    entry = EmotionHistory(
        user_id=current_user.id,
        emotion=record.emotion,
        confidence=record.confidence,
    )
    db.add(entry)
    await db.commit()

    patient_id = str(current_user.id)
    manager.update_patient_status(patient_id, {"current_emotion": record.emotion})
    await manager.broadcast(
        {
            "type": "emotion_update",
            "patient_id": patient_id,
            "data": {"emotion": record.emotion, "confidence": record.confidence},
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
    )
    return {"status": "logged"}


@router.post("/analytics")
async def log_analytics(
    record: AnalyticsRecord,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    entry = Analytics(
        user_id=current_user.id,
        metric_name=record.metric_name,
        metric_value=record.metric_value,
        metadata_json=record.metadata_json,
    )
    db.add(entry)
    await db.commit()
    return {"status": "recorded"}


@router.get("/analytics/{patient_id}", response_model=List[AnalyticsResponse])
async def get_patient_analytics(
    patient_id: UUID,
    days: int = 7,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await ensure_patient_access(db, current_user, patient_id)
    since = datetime.now(timezone.utc) - timedelta(days=days)
    result = await db.execute(
        select(Analytics)
        .where(Analytics.user_id == patient_id, Analytics.recorded_at >= since)
        .order_by(desc(Analytics.recorded_at))
    )
    return [AnalyticsResponse.model_validate(a) for a in result.scalars().all()]


@router.get("/emotions/{patient_id}", response_model=List[EmotionResponse])
async def get_emotion_history(
    patient_id: UUID,
    days: int = 7,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await ensure_patient_access(db, current_user, patient_id)
    since = datetime.now(timezone.utc) - timedelta(days=days)
    result = await db.execute(
        select(EmotionHistory)
        .where(EmotionHistory.user_id == patient_id, EmotionHistory.detected_at >= since)
        .order_by(desc(EmotionHistory.detected_at))
    )
    return [EmotionResponse.model_validate(e) for e in result.scalars().all()]


@router.get("/conversations/{patient_id}")
async def get_patient_conversations(
    patient_id: UUID,
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await ensure_patient_access(db, current_user, patient_id)
    result = await db.execute(
        select(Conversation)
        .where(Conversation.user_id == patient_id)
        .order_by(desc(Conversation.created_at))
        .limit(min(limit, 200))
    )
    conversations = list(reversed(result.scalars().all()))
    return [
        {
            "role": c.role,
            "content": c.content,
            "emotion": c.emotion,
            "source": c.source,
            "timestamp": c.created_at.isoformat(),
        }
        for c in conversations
    ]


@router.get("/notes/{patient_id}", response_model=List[CaregiverNoteResponse])
async def get_patient_notes(
    patient_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await ensure_patient_access(db, current_user, patient_id)
    result = await db.execute(
        select(CaregiverNote)
        .where(CaregiverNote.patient_id == patient_id)
        .order_by(desc(CaregiverNote.created_at))
    )
    return [CaregiverNoteResponse.model_validate(n) for n in result.scalars().all()]


@router.post("/notes/{patient_id}", response_model=CaregiverNoteResponse)
async def add_patient_note(
    patient_id: UUID,
    req: CaregiverNoteCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await ensure_patient_access(db, current_user, patient_id)
    note = CaregiverNote(
        patient_id=patient_id,
        author_id=current_user.id,
        content=req.content,
    )
    db.add(note)
    await db.commit()
    await db.refresh(note)
    return CaregiverNoteResponse.model_validate(note)


@router.post("/message")
async def send_patient_message_to_caretaker(
    req: DirectMessageRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Patient sends a direct message/request straight to all linked caretakers."""
    entry = Conversation(
        user_id=current_user.id,
        role="user",
        content=req.text.strip(),
        source="to_caretaker",
        created_at=datetime.now(timezone.utc),
    )
    db.add(entry)
    await db.commit()
    await db.refresh(entry)

    caretaker_ids = await get_linked_caretakers(db, current_user.id, escalation_level=2)
    payload = {
        "patient_id": str(current_user.id),
        "patient_name": current_user.full_name or current_user.username,
        "text": entry.content,
        "priority": req.priority,
        "message_id": str(entry.id),
    }
    if caretaker_ids:
        for cid in caretaker_ids:
            await notify_caretaker(str(cid), "patient_message", payload)
    else:
        await manager.broadcast({"type": "patient_message", "timestamp": datetime.now(timezone.utc).isoformat(), **payload})

    # If patient marked urgent, also create a Yellow review alert so it stays pinned in Alert Center
    if req.priority == "urgent":
        await create_and_notify_alert(
            db,
            patient_id=current_user.id,
            level="yellow",
            alert_type="patient_request",
            title="Patient Request",
            message=entry.content,
            detected_conditions=["Direct patient request"],
            is_predicted=False,
            source_type="patient_message",
        )

    return {
        "status": "delivered",
        "message_id": str(entry.id),
        "notified_caretakers": len(caretaker_ids),
        "text": entry.content,
    }


@router.post("/message/{patient_id}")
async def send_caretaker_reply_to_patient(
    patient_id: UUID,
    req: DirectMessageRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Caretaker replies directly to a patient (displayed and spoken aloud via TTS on Patient App)."""
    await ensure_patient_access(db, current_user, patient_id)
    entry = Conversation(
        user_id=patient_id,
        role="caretaker",
        content=req.text.strip(),
        source="from_caretaker",
        created_at=datetime.now(timezone.utc),
    )
    db.add(entry)
    await db.commit()
    await db.refresh(entry)

    await notify_caretaker(
        str(patient_id),
        "caretaker_reply",
        {
            "patient_id": str(patient_id),
            "sender_name": current_user.full_name or current_user.username,
            "text": entry.content,
            "message_id": str(entry.id),
        },
    )
    return {
        "status": "sent",
        "message_id": str(entry.id),
        "text": entry.content,
    }
