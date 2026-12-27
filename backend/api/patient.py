from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models.db_models import PatientProfile, User
from models.schemas import PatientProfileCreate, PatientProfileResponse
from services.auth_service import get_current_user

router = APIRouter(prefix="/patient", tags=["Patient"])


@router.get("/profile", response_model=PatientProfileResponse)
async def get_profile(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(PatientProfile).where(PatientProfile.user_id == current_user.id)
    )
    profile = result.scalar_one_or_none()
    if profile is None:
        profile = PatientProfile(user_id=current_user.id)
        db.add(profile)
        await db.commit()
        await db.refresh(profile)
    return PatientProfileResponse.model_validate(profile)


@router.put("/profile", response_model=PatientProfileResponse)
async def update_profile(
    req: PatientProfileCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(PatientProfile).where(PatientProfile.user_id == current_user.id)
    )
    profile = result.scalar_one_or_none()
    if profile is None:
        profile = PatientProfile(user_id=current_user.id)
        db.add(profile)

    for field, value in req.model_dump(exclude_unset=True).items():
        setattr(profile, field, value)

    await db.commit()
    await db.refresh(profile)
    return PatientProfileResponse.model_validate(profile)
