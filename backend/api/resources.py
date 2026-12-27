"""Patient Resource APIs — Medicines, Reminders, and Emergency Contacts."""

from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models.db_models import EmergencyContact, Medicine, Reminder, User
from models.schemas import (
    EmergencyContactCreate,
    EmergencyContactResponse,
    MedicineCreate,
    MedicineResponse,
    ReminderCreate,
    ReminderResponse,
)
from services.auth_service import get_current_user
from services.security import ensure_patient_access

router = APIRouter(prefix="/resources", tags=["Patient Resources"])


# ─── Medicines ────────────────────────────────────────────────────────────────

@router.get("/medicines", response_model=List[MedicineResponse])
async def list_medicines(
    patient_id: Optional[UUID] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    target_id = patient_id or current_user.id
    await ensure_patient_access(db, current_user, target_id)
    res = await db.execute(
        select(Medicine).where(Medicine.user_id == target_id).order_by(desc(Medicine.created_at))
    )
    return [MedicineResponse.model_validate(m) for m in res.scalars().all()]


@router.post("/medicines", response_model=MedicineResponse)
async def create_medicine(
    req: MedicineCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    med = Medicine(user_id=current_user.id, **req.model_dump())
    db.add(med)
    await db.commit()
    await db.refresh(med)
    return MedicineResponse.model_validate(med)


@router.delete("/medicines/{medicine_id}")
async def delete_medicine(
    medicine_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    med = await db.get(Medicine, medicine_id)
    if not med or med.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Medicine not found")
    await db.delete(med)
    await db.commit()
    return {"status": "deleted"}


# ─── Reminders ────────────────────────────────────────────────────────────────

@router.get("/reminders", response_model=List[ReminderResponse])
async def list_reminders(
    patient_id: Optional[UUID] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    target_id = patient_id or current_user.id
    await ensure_patient_access(db, current_user, target_id)
    res = await db.execute(
        select(Reminder).where(Reminder.user_id == target_id).order_by(Reminder.scheduled_time.asc())
    )
    return [ReminderResponse.model_validate(r) for r in res.scalars().all()]


@router.post("/reminders", response_model=ReminderResponse)
async def create_reminder(
    req: ReminderCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rem = Reminder(user_id=current_user.id, **req.model_dump())
    db.add(rem)
    await db.commit()
    await db.refresh(rem)
    return ReminderResponse.model_validate(rem)


@router.post("/reminders/{reminder_id}/complete", response_model=ReminderResponse)
async def complete_reminder(
    reminder_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rem = await db.get(Reminder, reminder_id)
    if not rem:
        raise HTTPException(status_code=404, detail="Reminder not found")
    await ensure_patient_access(db, current_user, rem.user_id)
    rem.is_completed = True
    rem.is_acknowledged = True
    await db.commit()
    await db.refresh(rem)
    return ReminderResponse.model_validate(rem)


@router.delete("/reminders/{reminder_id}")
async def delete_reminder(
    reminder_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rem = await db.get(Reminder, reminder_id)
    if not rem or rem.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Reminder not found")
    await db.delete(rem)
    await db.commit()
    return {"status": "deleted"}


# ─── Emergency Contacts ──────────────────────────────────────────────────────

@router.get("/emergency-contacts", response_model=List[EmergencyContactResponse])
async def list_emergency_contacts(
    patient_id: Optional[UUID] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    target_id = patient_id or current_user.id
    await ensure_patient_access(db, current_user, target_id)
    res = await db.execute(
        select(EmergencyContact)
        .where(EmergencyContact.user_id == target_id)
        .order_by(desc(EmergencyContact.is_primary), EmergencyContact.name.asc())
    )
    return [EmergencyContactResponse.model_validate(c) for c in res.scalars().all()]


@router.post("/emergency-contacts", response_model=EmergencyContactResponse)
async def create_emergency_contact(
    req: EmergencyContactCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    contact = EmergencyContact(user_id=current_user.id, **req.model_dump())
    db.add(contact)
    await db.commit()
    await db.refresh(contact)
    return EmergencyContactResponse.model_validate(contact)


@router.delete("/emergency-contacts/{contact_id}")
async def delete_emergency_contact(
    contact_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    contact = await db.get(EmergencyContact, contact_id)
    if not contact or contact.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Emergency contact not found")
    await db.delete(contact)
    await db.commit()
    return {"status": "deleted"}
