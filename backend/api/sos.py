"""Instant Emergency SOS API — zero AI delay.

Patient-initiated SOS events bypass all AI/ML pipelines and notify every
authorized primary caretaker immediately, attaching the latest available
health reading snapshot and patient phone number for one-tap calling.
"""

import secrets
from datetime import datetime, timezone
from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from api.websocket import notify_caretaker
from database import get_db
from models.db_models import (
    CaretakerNotification,
    EmergencyContact,
    HealthReading,
    PatientCaretaker,
    PatientProfile,
    SosAcknowledgement,
    SosAlert,
    User,
)
from services.auth_service import get_current_user
from services.notification_service import create_and_notify_alert, get_linked_caretakers
from services.security import ensure_patient_access, log_audit

router = APIRouter(prefix="/sos", tags=["SOS Emergency"])


class SosTriggerRequest(BaseModel):
    trigger_source: str = "manual_button"  # manual_button | gesture | voice | blink | auto_monitor
    message: str = Field(default="Patient needs immediate help.", max_length=1000)


class SosActionRequest(BaseModel):
    notes: Optional[str] = None


def _serialize_sos(sos: SosAlert, patient_name: str, acks: List[SosAcknowledgement]) -> dict:
    return {
        "id": str(sos.id),
        "event_code": sos.event_code,
        "patient_id": str(sos.patient_id),
        "patient_name": patient_name,
        "patient_phone": sos.patient_phone,
        "trigger_source": sos.trigger_source,
        "message": sos.message,
        "status": sos.status,
        "escalation_level": sos.escalation_level,
        "latest_vitals_snapshot": sos.latest_vitals_snapshot,
        "created_at": sos.created_at.isoformat() if sos.created_at else None,
        "acknowledged_at": sos.acknowledged_at.isoformat() if sos.acknowledged_at else None,
        "escalated_at": sos.escalated_at.isoformat() if sos.escalated_at else None,
        "resolved_at": sos.resolved_at.isoformat() if sos.resolved_at else None,
        "acknowledgements": [
            {
                "id": str(a.id),
                "caretaker_id": str(a.caretaker_id),
                "action": a.action,
                "notes": a.notes,
                "created_at": a.created_at.isoformat() if a.created_at else None,
            }
            for a in acks
        ],
    }


async def _accessible_patient_ids(db: AsyncSession, user: User) -> List[UUID]:
    if user.role == "patient":
        return [user.id]
    ids = set()
    links = (
        await db.execute(
            select(PatientCaretaker.patient_id).where(
                PatientCaretaker.caretaker_id == user.id,
                PatientCaretaker.status == "active",
            )
        )
    ).scalars().all()
    ids.update(links)
    profs = (
        await db.execute(
            select(PatientProfile.user_id).where(
                (PatientProfile.caregiver_id == user.id)
                | (PatientProfile.doctor_id == user.id)
            )
        )
    ).scalars().all()
    ids.update(profs)
    return list(ids)


@router.post("/trigger")
async def trigger_sos(
    req: SosTriggerRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Immediately create and dispatch an SOS event without waiting for AI."""
    # Capture latest available health reading snapshot (read-only fast lookup)
    latest_reading = (
        await db.execute(
            select(HealthReading)
            .where(HealthReading.patient_id == current_user.id)
            .order_by(desc(HealthReading.recorded_at))
            .limit(1)
        )
    ).scalar_one_or_none()

    snapshot = None
    if latest_reading:
        snapshot = {
            "heart_rate": latest_reading.heart_rate,
            "spo2": latest_reading.spo2,
            "body_temperature": latest_reading.body_temperature,
            "respiratory_rate": latest_reading.respiratory_rate,
            "eda_level": latest_reading.eda_level,
            "movement_status": latest_reading.movement_status,
            "condition_state": latest_reading.condition_state,
            "recorded_at": latest_reading.recorded_at.isoformat() if latest_reading.recorded_at else None,
        }

    # Resolve best phone number for one-tap caretaker calling
    phone = current_user.phone
    if not phone:
        primary_contact = (
            await db.execute(
                select(EmergencyContact)
                .where(EmergencyContact.user_id == current_user.id)
                .order_by(desc(EmergencyContact.is_primary))
                .limit(1)
            )
        ).scalar_one_or_none()
        phone = primary_contact.phone if primary_contact else None

    event_code = f"SOS-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{secrets.token_hex(3).upper()}"

    # Mirror into HealthAlert so existing Alert Center stays unified
    linked_alert = await create_and_notify_alert(
        db,
        patient_id=current_user.id,
        level="red",
        alert_type=f"sos_{req.trigger_source}",
        title="OMEGA AI - SOS ALERT",
        message=req.message.strip(),
        detected_conditions=["Patient-initiated SOS", req.trigger_source],
        risk_score=100.0,
        is_predicted=False,
        source_type="patient_sos",
        status="confirmed",
    )

    sos = SosAlert(
        event_code=event_code,
        patient_id=current_user.id,
        linked_alert_id=linked_alert.id,
        trigger_source=req.trigger_source,
        message=req.message.strip(),
        status="active",
        escalation_level=1,
        latest_vitals_snapshot=snapshot,
        patient_phone=phone,
    )
    db.add(sos)
    await db.commit()
    await db.refresh(sos)

    caretakers = await get_linked_caretakers(db, current_user.id, escalation_level=1)
    serialized = _serialize_sos(sos, current_user.full_name or current_user.username, [])
    for cid in caretakers:
        db.add(
            CaretakerNotification(
                caretaker_id=cid,
                patient_id=current_user.id,
                category="sos",
                priority="critical",
                title=f"SOS ALERT • {event_code}",
                body=f"{current_user.full_name or current_user.username}: Immediate help requested.",
                resource_type="sos_alert",
                resource_id=str(sos.id),
            )
        )
        await notify_caretaker(str(cid), "sos_alert", {"sos": serialized})
    await db.commit()

    await log_audit(
        db,
        action="sos_triggered",
        actor_id=current_user.id,
        target_user_id=current_user.id,
        resource_type="sos_alert",
        resource_id=str(sos.id),
        details={"event_code": event_code, "source": req.trigger_source},
    )

    return serialized


@router.get("")
async def list_sos_alerts(
    status: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List SOS events visible to the authenticated patient or caretaker."""
    patient_ids = await _accessible_patient_ids(db, current_user)
    if not patient_ids:
        return []

    stmt = select(SosAlert).where(SosAlert.patient_id.in_(patient_ids))
    if status:
        stmt = stmt.where(SosAlert.status == status)
    rows = (
        await db.execute(stmt.order_by(desc(SosAlert.created_at)).limit(100))
    ).scalars().all()
    if not rows:
        return []

    users = (await db.execute(select(User).where(User.id.in_(patient_ids)))).scalars().all()
    name_map = {u.id: (u.full_name or u.username) for u in users}
    sos_ids = [r.id for r in rows]
    acks = (
        await db.execute(
            select(SosAcknowledgement)
            .where(SosAcknowledgement.sos_alert_id.in_(sos_ids))
            .order_by(SosAcknowledgement.created_at)
        )
    ).scalars().all()
    ack_map: dict[UUID, List[SosAcknowledgement]] = {}
    for a in acks:
        ack_map.setdefault(a.sos_alert_id, []).append(a)

    return [_serialize_sos(r, name_map.get(r.patient_id, "Patient"), ack_map.get(r.id, [])) for r in rows]


async def _transition_sos(
    db: AsyncSession,
    sos_id: UUID,
    action: str,
    notes: Optional[str],
    actor: User,
) -> dict:
    sos = (await db.execute(select(SosAlert).where(SosAlert.id == sos_id))).scalar_one_or_none()
    if not sos:
        raise HTTPException(status_code=404, detail="SOS alert not found")
    await ensure_patient_access(db, actor, sos.patient_id)

    now = datetime.now(timezone.utc)
    if action == "acknowledge":
        sos.status = "acknowledged"
        sos.acknowledged_at = now
    elif action == "escalate":
        sos.status = "escalated"
        sos.escalation_level = 2
        sos.escalated_at = now
    elif action == "resolve":
        sos.status = "resolved"
        sos.resolved_at = now
    elif action == "cancel":
        sos.status = "cancelled"
        sos.resolved_at = now
    else:
        raise HTTPException(status_code=400, detail="Unsupported SOS action")

    ack = SosAcknowledgement(
        sos_alert_id=sos.id,
        caretaker_id=actor.id,
        action=action,
        notes=notes,
    )
    db.add(ack)
    await db.commit()
    await db.refresh(sos)

    patient = (await db.execute(select(User).where(User.id == sos.patient_id))).scalar_one_or_none()
    acks = (
        await db.execute(
            select(SosAcknowledgement)
            .where(SosAcknowledgement.sos_alert_id == sos.id)
            .order_by(SosAcknowledgement.created_at)
        )
    ).scalars().all()
    serialized = _serialize_sos(sos, (patient.full_name or patient.username) if patient else "Patient", list(acks))

    notify_level = 2 if action == "escalate" else 1
    caretakers = await get_linked_caretakers(db, sos.patient_id, escalation_level=notify_level)
    for cid in caretakers:
        await notify_caretaker(str(cid), "sos_updated", {"sos": serialized, "action": action})
        if action == "escalate":
            db.add(
                CaretakerNotification(
                    caretaker_id=cid,
                    patient_id=sos.patient_id,
                    category="sos",
                    priority="critical",
                    title=f"ESCALATED SOS • {sos.event_code}",
                    body="Tier 2 escalation triggered. Open Omega Caretaker immediately.",
                    resource_type="sos_alert",
                    resource_id=str(sos.id),
                )
            )
    await db.commit()

    await notify_caretaker(
        str(sos.patient_id),
        "alert_updated",
        {"alert_id": str(sos.id), "status": sos.status, "action": action},
    )
    await log_audit(
        db,
        action=f"sos_{action}",
        actor_id=actor.id,
        target_user_id=sos.patient_id,
        resource_type="sos_alert",
        resource_id=str(sos.id),
        details={"notes": notes},
    )
    return serialized


@router.post("/{sos_id}/acknowledge")
async def acknowledge_sos(
    sos_id: UUID,
    req: SosActionRequest = SosActionRequest(),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return await _transition_sos(db, sos_id, "acknowledge", req.notes, current_user)


@router.post("/{sos_id}/escalate")
async def escalate_sos(
    sos_id: UUID,
    req: SosActionRequest = SosActionRequest(),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return await _transition_sos(db, sos_id, "escalate", req.notes, current_user)


@router.post("/{sos_id}/resolve")
async def resolve_sos(
    sos_id: UUID,
    req: SosActionRequest = SosActionRequest(),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return await _transition_sos(db, sos_id, "resolve", req.notes, current_user)


@router.post("/{sos_id}/cancel")
async def cancel_sos(
    sos_id: UUID,
    req: SosActionRequest = SosActionRequest(),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return await _transition_sos(db, sos_id, "cancel", req.notes, current_user)
