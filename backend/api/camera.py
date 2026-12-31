"""Consent-Gated Live Patient Camera API (WebRTC Session & Audit Logging).

Privacy & Safety Rules:
  - Camera streaming requires explicit patient-side consent (`consent_confirmed=true`).
  - No hidden or background camera activation.
  - No video recording or storage by default.
  - Only authorized, linked caretakers may view the feed.
  - Every start, stop, view, and denied access attempt is audit-logged.
"""

import json
import os
from datetime import datetime, timezone
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from api.websocket import manager, notify_caretaker
from database import get_db
from models.db_models import (
    CameraAccessLog,
    CameraSession,
    PatientProfile,
    User,
)
from services.auth_service import get_current_user
from services.notification_service import get_linked_caretakers
from services.security import can_access_patient, ensure_patient_access, log_audit

router = APIRouter(prefix="/camera", tags=["Live Camera"])


class StartCameraRequest(BaseModel):
    consent_confirmed: bool
    stream_quality: str = "auto"


class StopCameraRequest(BaseModel):
    patient_id: Optional[UUID] = None


class MonitoringControlRequest(BaseModel):
    enabled: bool


def _ice_servers() -> list[dict]:
    raw = os.getenv("WEBRTC_ICE_SERVERS_JSON", "").strip()
    if raw:
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, list) and parsed:
                return parsed
        except Exception:
            pass
    return [{"urls": ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"]}]


@router.get("/ice-config")
async def get_ice_config(current_user: User = Depends(get_current_user)):
    """Return WebRTC STUN/TURN configuration for authenticated peers."""
    return {"iceServers": _ice_servers()}


@router.post("/session/start")
async def start_camera_session(
    req: StartCameraRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Patient explicitly activates live camera sharing with consent."""
    if current_user.role != "patient":
        raise HTTPException(status_code=403, detail="Only the patient can activate their camera")
    if not req.consent_confirmed:
        db.add(
            CameraAccessLog(
                patient_id=current_user.id,
                actor_id=current_user.id,
                action="denied",
                details={"reason": "consent_not_confirmed"},
            )
        )
        await db.commit()
        raise HTTPException(
            status_code=400,
            detail="Explicit patient consent is required before activating the camera.",
        )

    # Close any previous open session
    open_sessions = (
        await db.execute(
            select(CameraSession).where(
                CameraSession.patient_id == current_user.id,
                CameraSession.status.in_(["active", "waiting"]),
            )
        )
    ).scalars().all()
    now = datetime.now(timezone.utc)
    for old in open_sessions:
        old.status = "stopped"
        old.ended_at = now

    # Persist patient consent preference
    prof = (
        await db.execute(select(PatientProfile).where(PatientProfile.user_id == current_user.id))
    ).scalar_one_or_none()
    if prof:
        prof.consent_camera = True

    session = CameraSession(
        patient_id=current_user.id,
        status="active",
        consent_confirmed=True,
        stream_quality=req.stream_quality,
        started_at=now,
        last_heartbeat_at=now,
    )
    db.add(session)
    await db.flush()
    db.add(
        CameraAccessLog(
            session_id=session.id,
            patient_id=current_user.id,
            actor_id=current_user.id,
            action="start",
            details={"quality": req.stream_quality, "recording": False},
        )
    )
    await db.commit()
    await db.refresh(session)

    caretakers = await get_linked_caretakers(db, current_user.id, escalation_level=2)
    for cid in caretakers:
        await notify_caretaker(
            str(cid),
            "camera_status",
            {
                "patient_id": str(current_user.id),
                "session_id": str(session.id),
                "status": "active",
                "consent_confirmed": True,
            },
        )

    await log_audit(
        db,
        action="camera_session_started",
        actor_id=current_user.id,
        target_user_id=current_user.id,
        resource_type="camera_session",
        resource_id=str(session.id),
    )

    return {
        "session_id": str(session.id),
        "patient_id": str(session.patient_id),
        "status": session.status,
        "consent_confirmed": session.consent_confirmed,
        "stream_quality": session.stream_quality,
        "recording": False,
        "started_at": session.started_at.isoformat() if session.started_at else None,
    }


@router.post("/session/stop")
async def stop_camera_session(
    req: StopCameraRequest = StopCameraRequest(),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Immediately stop live camera sharing (patient or authorized caretaker)."""
    target_pid = req.patient_id or current_user.id
    if target_pid != current_user.id:
        await ensure_patient_access(db, current_user, target_pid)

    open_sessions = (
        await db.execute(
            select(CameraSession).where(
                CameraSession.patient_id == target_pid,
                CameraSession.status.in_(["active", "waiting"]),
            )
        )
    ).scalars().all()
    now = datetime.now(timezone.utc)
    for s in open_sessions:
        s.status = "stopped"
        s.ended_at = now
        s.active_viewer_id = None
        db.add(
            CameraAccessLog(
                session_id=s.id,
                patient_id=target_pid,
                actor_id=current_user.id,
                action="stop",
                details={"stopped_by_role": current_user.role},
            )
        )
    await db.commit()

    await notify_caretaker(
        str(target_pid),
        "camera_stop",
        {"patient_id": str(target_pid), "stopped_by": str(current_user.id)},
    )
    caretakers = await get_linked_caretakers(db, target_pid, escalation_level=2)
    for cid in caretakers:
        await notify_caretaker(
            str(cid),
            "camera_status",
            {"patient_id": str(target_pid), "status": "stopped", "consent_confirmed": False},
        )
    return {"status": "stopped", "stopped_sessions": len(open_sessions)}


@router.get("/status/{patient_id}")
async def get_camera_status(
    patient_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    allowed = await can_access_patient(db, current_user, patient_id)
    if not allowed:
        db.add(
            CameraAccessLog(
                patient_id=patient_id,
                actor_id=current_user.id,
                action="denied",
                details={"endpoint": "status"},
            )
        )
        await db.commit()
        raise HTTPException(status_code=403, detail="Not authorized to view this patient camera")

    prof = (
        await db.execute(select(PatientProfile).where(PatientProfile.user_id == patient_id))
    ).scalar_one_or_none()
    session = (
        await db.execute(
            select(CameraSession)
            .where(
                CameraSession.patient_id == patient_id,
                CameraSession.status.in_(["active", "waiting"]),
            )
            .order_by(desc(CameraSession.started_at))
            .limit(1)
        )
    ).scalar_one_or_none()

    live_status = manager.get_patient_status(str(patient_id))
    return {
        "patient_id": str(patient_id),
        "patient_online": manager.is_user_online(str(patient_id)),
        "consent_camera": bool(prof.consent_camera) if prof else False,
        "consent_monitoring": bool(prof.consent_monitoring) if prof else True,
        "status": session.status if session else "stopped",
        "session_id": str(session.id) if session else None,
        "consent_confirmed": bool(session.consent_confirmed) if session else False,
        "stream_quality": session.stream_quality if session else "auto",
        "recording": False,
        "started_at": session.started_at.isoformat() if session and session.started_at else None,
        "face_cues": live_status.get("face_cues"),
    }


@router.post("/monitoring-control/{patient_id}")
async def set_monitoring_control(
    patient_id: UUID,
    req: MonitoringControlRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Authorized caretaker enables or pauses live physical-cue monitoring for a patient.

    Privacy guarantee: enabling monitoring sends a transparent request to the patient app
    and still requires visible patient-side camera consent; it never activates a hidden camera.
    """
    if current_user.role not in ("caregiver", "doctor"):
        raise HTTPException(
            status_code=403,
            detail="Only an authorized caretaker or doctor can change the monitoring control switch.",
        )
    await ensure_patient_access(db, current_user, patient_id)

    prof = (
        await db.execute(select(PatientProfile).where(PatientProfile.user_id == patient_id))
    ).scalar_one_or_none()
    if not prof:
        prof = PatientProfile(user_id=patient_id, consent_monitoring=req.enabled)
        db.add(prof)
    else:
        prof.consent_monitoring = req.enabled

    db.add(
        CameraAccessLog(
            patient_id=patient_id,
            actor_id=current_user.id,
            action="monitoring_enabled" if req.enabled else "monitoring_paused",
            details={
                "enabled": req.enabled,
                "actor_role": current_user.role,
                "requires_patient_consent": True,
            },
        )
    )
    await db.commit()

    # Immediately notify the patient device and linked caretakers
    await notify_caretaker(
        str(patient_id),
        "monitoring_control",
        {
            "patient_id": str(patient_id),
            "enabled": req.enabled,
            "updated_by": current_user.full_name or current_user.username,
            "requires_patient_consent": True,
        },
    )
    caretakers = await get_linked_caretakers(db, patient_id, escalation_level=2)
    for cid in caretakers:
        await notify_caretaker(
            str(cid),
            "camera_status",
            {
                "patient_id": str(patient_id),
                "consent_monitoring": req.enabled,
                "status": "active" if (prof.consent_camera and req.enabled) else "paused",
            },
        )

    await log_audit(
        db,
        action="monitoring_control_updated",
        actor_id=current_user.id,
        target_user_id=patient_id,
        resource_type="patient_profile",
        resource_id=str(patient_id),
    )

    return {
        "patient_id": str(patient_id),
        "consent_monitoring": req.enabled,
        "consent_camera": bool(prof.consent_camera),
        "requires_patient_consent": True,
    }


@router.post("/view/{patient_id}/start")
async def start_viewing_camera(
    patient_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Authorized caretaker requests to view the active patient camera feed."""
    allowed = await can_access_patient(db, current_user, patient_id)
    if not allowed:
        db.add(
            CameraAccessLog(
                patient_id=patient_id,
                actor_id=current_user.id,
                action="denied",
                details={"endpoint": "view_start"},
            )
        )
        await db.commit()
        raise HTTPException(status_code=403, detail="Not authorized to view this patient camera")

    session = (
        await db.execute(
            select(CameraSession)
            .where(CameraSession.patient_id == patient_id, CameraSession.status == "active")
            .order_by(desc(CameraSession.started_at))
            .limit(1)
        )
    ).scalar_one_or_none()
    if not session or not session.consent_confirmed:
        raise HTTPException(
            status_code=409,
            detail="Patient camera is not active or patient consent has not been granted.",
        )

    session.active_viewer_id = current_user.id
    session.last_heartbeat_at = datetime.now(timezone.utc)
    db.add(
        CameraAccessLog(
            session_id=session.id,
            patient_id=patient_id,
            actor_id=current_user.id,
            action="view_start",
            details={"viewer_name": current_user.full_name or current_user.username},
        )
    )
    await db.commit()

    # Tell the patient device to create and send a WebRTC offer to this authorized caretaker
    await notify_caretaker(
        str(patient_id),
        "webrtc_request_offer",
        {
            "patient_id": str(patient_id),
            "viewer_id": str(current_user.id),
            "viewer_name": current_user.full_name or current_user.username,
            "session_id": str(session.id),
        },
    )
    return {"status": "connecting", "session_id": str(session.id), "recording": False}


@router.post("/view/{patient_id}/stop")
async def stop_viewing_camera(
    patient_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await ensure_patient_access(db, current_user, patient_id)
    session = (
        await db.execute(
            select(CameraSession)
            .where(CameraSession.patient_id == patient_id, CameraSession.status == "active")
            .order_by(desc(CameraSession.started_at))
            .limit(1)
        )
    ).scalar_one_or_none()
    if session:
        session.active_viewer_id = None
        db.add(
            CameraAccessLog(
                session_id=session.id,
                patient_id=patient_id,
                actor_id=current_user.id,
                action="view_stop",
            )
        )
        await db.commit()

    await notify_caretaker(
        str(patient_id),
        "webrtc_viewer_left",
        {"viewer_id": str(current_user.id)},
    )
    return {"status": "stopped_viewing"}


@router.get("/logs/{patient_id}")
async def get_camera_logs(
    patient_id: UUID,
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await ensure_patient_access(db, current_user, patient_id)
    rows = (
        await db.execute(
            select(CameraAccessLog)
            .where(CameraAccessLog.patient_id == patient_id)
            .order_by(desc(CameraAccessLog.created_at))
            .limit(min(limit, 100))
        )
    ).scalars().all()
    actor_ids = list({r.actor_id for r in rows})
    users = (
        (await db.execute(select(User).where(User.id.in_(actor_ids)))).scalars().all()
        if actor_ids
        else []
    )
    name_map = {u.id: (u.full_name or u.username) for u in users}
    return [
        {
            "id": str(r.id),
            "session_id": str(r.session_id) if r.session_id else None,
            "actor_id": str(r.actor_id),
            "actor_name": name_map.get(r.actor_id, "User"),
            "action": r.action,
            "details": r.details,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]
