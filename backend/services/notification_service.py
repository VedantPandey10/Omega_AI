"""Alert creation, privacy-safe push payload builder, and caretaker escalation."""

from datetime import datetime, timezone
from typing import List, Optional
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from api.websocket import broadcast_event, notify_caretaker
from models.db_models import (
    AlertAcknowledgement,
    HealthAlert,
    PatientCaretaker,
    PatientProfile,
    User,
)
from services.security import log_audit


async def get_linked_caretakers(
    db: AsyncSession,
    patient_id: UUID,
    escalation_level: int = 1,
) -> List[UUID]:
    """Return active caretaker UUIDs eligible for the requested escalation level."""
    result = await db.execute(
        select(PatientCaretaker)
        .where(
            PatientCaretaker.patient_id == patient_id,
            PatientCaretaker.status == "active",
        )
        .order_by(PatientCaretaker.escalation_order.asc())
    )
    links = result.scalars().all()
    if links:
        if escalation_level <= 1:
            primary = [l.caretaker_id for l in links if l.is_primary or l.escalation_order == 1]
            return primary or [links[0].caretaker_id]
        return [l.caretaker_id for l in links]

    # Fallback to legacy PatientProfile FK
    profile_res = await db.execute(
        select(PatientProfile).where(PatientProfile.user_id == patient_id)
    )
    profile = profile_res.scalar_one_or_none()
    ids: List[UUID] = []
    if profile:
        if profile.caregiver_id:
            ids.append(profile.caregiver_id)
        if escalation_level >= 2 and profile.doctor_id:
            ids.append(profile.doctor_id)
    return ids


def build_privacy_safe_push_payload(alert: HealthAlert) -> dict:
    """Build push notification payload WITHOUT raw patient health measurements.

    Per security requirements, ordinary push-notification text directs the caretaker
    into the authenticated application screen rather than leaking sensitive vitals.
    """
    level_label = alert.level.upper()
    if alert.level == "red":
        body = (
            "A high-priority alert requires immediate attention. "
            "Open Omega Caretaker to review. Do not delay contacting emergency medical services if needed."
        )
    elif alert.level == "yellow":
        body = "An observation requires review. Open Omega Caretaker for details."
    else:
        body = "Monitoring update available in Omega Caretaker."

    return {
        "title": f"OMEGA HEALTHGUARD — {level_label} ALERT",
        "body": body,
        "alert_id": str(alert.id),
        "level": alert.level,
        "severity": alert.severity,
        "requires_auth": True,
        "requires_emergency_services": alert.requires_emergency_services,
        "timestamp": alert.created_at.isoformat() if alert.created_at else datetime.now(timezone.utc).isoformat(),
    }


async def dispatch_alert(
    db: AsyncSession,
    alert: HealthAlert,
    patient_name: str,
) -> dict:
    """Notify linked caretakers over WebSocket (and return privacy-safe push payload)."""
    caretaker_ids = await get_linked_caretakers(db, alert.patient_id, alert.escalation_level)
    push_payload = build_privacy_safe_push_payload(alert)
    ws_event = {
        "type": "health_alert",
        "alert": {
            "id": str(alert.id),
            "patient_id": str(alert.patient_id),
            "patient_name": patient_name,
            "level": alert.level,
            "severity": alert.severity,
            "status": alert.status,
            "alert_type": alert.alert_type,
            "title": alert.title,
            "message": alert.message,
            "detected_conditions": alert.detected_conditions or [],
            "risk_score": alert.risk_score,
            "is_predicted": alert.is_predicted,
            "requires_emergency_services": alert.requires_emergency_services,
            "escalation_level": alert.escalation_level,
            "created_at": alert.created_at.isoformat() if alert.created_at else datetime.now(timezone.utc).isoformat(),
        },
        "push_preview": push_payload,
    }

    if caretaker_ids:
        for cid in caretaker_ids:
            await notify_caretaker(str(cid), "health_alert", ws_event)
    else:
        # Keep backward-compatible broadcast for demo sessions without explicit link
        await broadcast_event("health_alert", ws_event)

    return push_payload


async def create_and_notify_alert(
    db: AsyncSession,
    *,
    patient_id: UUID,
    level: str,
    alert_type: str,
    title: str,
    message: str,
    reading_id: Optional[UUID] = None,
    detected_conditions: Optional[List[str]] = None,
    risk_score: Optional[float] = None,
    is_predicted: bool = False,
    source_type: str = "rule_engine",
    status: str = "triggered",
) -> HealthAlert:
    """Persist a HealthAlert and immediately dispatch WebSocket notifications."""
    severity_map = {"green": "info", "yellow": "warning", "red": "critical"}
    severity = severity_map.get(level, "warning")
    requires_ems = level == "red"

    alert = HealthAlert(
        patient_id=patient_id,
        reading_id=reading_id,
        level=level,
        severity=severity,
        status=status,
        alert_type=alert_type,
        title=title,
        message=message,
        detected_conditions=detected_conditions or [],
        risk_score=risk_score,
        is_predicted=is_predicted,
        requires_emergency_services=requires_ems,
        escalation_level=1,
        source_type=source_type,
    )
    db.add(alert)
    await db.commit()
    await db.refresh(alert)

    patient = await db.get(User, patient_id)
    patient_name = (patient.full_name or patient.username) if patient else "Patient"
    await dispatch_alert(db, alert, patient_name)
    await log_audit(
        db,
        action="alert_created",
        actor_id=patient_id,
        target_user_id=patient_id,
        resource_type="health_alert",
        resource_id=str(alert.id),
        details={"level": level, "alert_type": alert_type},
    )
    return alert


async def record_alert_action(
    db: AsyncSession,
    *,
    alert: HealthAlert,
    actor: User,
    action: str,
    notes: Optional[str] = None,
) -> HealthAlert:
    """Apply acknowledge / escalate / resolve / cancel transition and record history."""
    status_map = {
        "acknowledge": "acknowledged",
        "escalate": "escalated",
        "resolve": "resolved",
        "cancel": "cancelled",
    }
    if action in status_map:
        alert.status = status_map[action]
    if action == "escalate":
        alert.escalation_level = max(2, alert.escalation_level + 1)
    if action in ("resolve", "cancel"):
        alert.resolved_at = datetime.now(timezone.utc)

    ack = AlertAcknowledgement(
        alert_id=alert.id,
        caretaker_id=actor.id,
        action=action,
        notes=notes,
    )
    db.add(ack)
    await db.commit()
    await db.refresh(alert)

    patient = await db.get(User, alert.patient_id)
    patient_name = (patient.full_name or patient.username) if patient else "Patient"
    if action == "escalate":
        await dispatch_alert(db, alert, patient_name)
    else:
        caretaker_ids = await get_linked_caretakers(db, alert.patient_id, escalation_level=2)
        payload = {
            "alert_id": str(alert.id),
            "patient_id": str(alert.patient_id),
            "status": alert.status,
            "action": action,
            "actor_name": actor.full_name or actor.username,
        }
        for cid in caretaker_ids:
            await notify_caretaker(str(cid), "alert_updated", payload)
        await notify_caretaker(str(alert.patient_id), "alert_updated", payload)

    await log_audit(
        db,
        action=f"alert_{action}",
        actor_id=actor.id,
        target_user_id=alert.patient_id,
        resource_type="health_alert",
        resource_id=str(alert.id),
        details={"notes": notes, "new_status": alert.status},
    )
    return alert
