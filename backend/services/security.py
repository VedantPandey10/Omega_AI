"""Role-based access control and audit logging helpers."""

from typing import Optional
from uuid import UUID
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from models.db_models import AuditLog, PatientCaretaker, PatientProfile, User


async def can_access_patient(
    db: AsyncSession,
    actor: User,
    patient_id: UUID,
) -> bool:
    """Verify whether actor is the patient themselves or an authorized caretaker/doctor."""
    if actor.id == patient_id:
        return True

    if actor.role not in ("caregiver", "doctor"):
        return False

    # Explicit many-to-many link check
    link = await db.execute(
        select(PatientCaretaker).where(
            PatientCaretaker.patient_id == patient_id,
            PatientCaretaker.caretaker_id == actor.id,
            PatientCaretaker.status == "active",
        )
    )
    if link.scalar_one_or_none():
        return True

    # Legacy PatientProfile direct FK check
    profile = await db.execute(
        select(PatientProfile).where(
            PatientProfile.user_id == patient_id,
            (PatientProfile.caregiver_id == actor.id)
            | (PatientProfile.doctor_id == actor.id),
        )
    )
    return profile.scalar_one_or_none() is not None


async def ensure_patient_access(
    db: AsyncSession,
    actor: User,
    patient_id: UUID,
) -> None:
    if not await can_access_patient(db, actor, patient_id):
        raise HTTPException(
            status_code=403,
            detail="You are not authorized to access this patient's records.",
        )


async def log_audit(
    db: AsyncSession,
    action: str,
    actor_id: Optional[UUID] = None,
    target_user_id: Optional[UUID] = None,
    resource_type: Optional[str] = None,
    resource_id: Optional[str] = None,
    details: Optional[dict] = None,
) -> None:
    """Persist an audit log entry (non-blocking best-effort)."""
    try:
        entry = AuditLog(
            actor_id=actor_id,
            target_user_id=target_user_id,
            action=action,
            resource_type=resource_type,
            resource_id=str(resource_id) if resource_id else None,
            details=details,
        )
        db.add(entry)
        await db.commit()
    except Exception as exc:
        print(f"[AuditLog] Failed to write audit entry: {exc}")
