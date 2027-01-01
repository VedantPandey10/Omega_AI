from typing import cast
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException
from jose import JWTError, jwt
from sqlalchemy.ext.asyncio import AsyncSession

from config import ALGORITHM, SECRET_KEY
from database import get_db
from models.db_models import PatientProfile, Settings, User
from models.schemas import (
    RefreshRequest,
    TokenResponse,
    UserCreate,
    UserLogin,
    UserProfileUpdate,
    UserResponse,
)
from services.auth_service import (
    authenticate_user,
    create_access_token,
    create_refresh_token,
    get_current_user,
    register_user,
    sync_role_table,
)
from services.security import log_audit

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/register", response_model=TokenResponse)
async def register(req: UserCreate, db: AsyncSession = Depends(get_db)):
    """Register a new patient, caregiver, or doctor account."""
    user = await register_user(db, req.username, req.password, req.full_name, req.role)
    if req.email:
        setattr(user, "email", req.email.strip())
    if req.phone:
        setattr(user, "phone", req.phone.strip())
    if req.address:
        setattr(user, "address", req.address.strip())

    # Provision default Settings, PatientProfile (for patients), and sync dedicated patients/caretakers table
    db.add(Settings(user_id=user.id))
    if cast(str, user.role) == "patient":
        db.add(PatientProfile(user_id=user.id))
    await sync_role_table(db, user)
    await db.commit()
    await db.refresh(user)

    user_id = cast(UUID, user.id)
    await log_audit(
        db,
        action="user_registered",
        actor_id=user_id,
        target_user_id=user_id,
        resource_type="user",
        resource_id=str(user_id),
        details={"role": user.role},
    )

    claims = {"sub": str(user.id), "role": user.role}
    return TokenResponse(
        access_token=create_access_token(data=claims),
        refresh_token=create_refresh_token(data=claims),
        user=UserResponse.model_validate(user),
    )


@router.post("/login", response_model=TokenResponse)
async def login(req: UserLogin, db: AsyncSession = Depends(get_db)):
    """Login with username and password."""
    user = await authenticate_user(db, req.username, req.password)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid credentials")

    user_id = cast(UUID, user.id)
    await log_audit(
        db,
        action="user_login",
        actor_id=user_id,
        target_user_id=user_id,
        resource_type="user",
        resource_id=str(user_id),
    )

    claims = {"sub": str(user.id), "role": user.role}
    return TokenResponse(
        access_token=create_access_token(data=claims),
        refresh_token=create_refresh_token(data=claims),
        user=UserResponse.model_validate(user),
    )


@router.post("/refresh", response_model=TokenResponse)
async def refresh(req: RefreshRequest, db: AsyncSession = Depends(get_db)):
    """Exchange a valid refresh token for a new access/refresh token pair."""
    try:
        if not SECRET_KEY:
            raise HTTPException(status_code=503, detail="Authentication is not configured")
        payload = jwt.decode(req.refresh_token, SECRET_KEY, algorithms=[ALGORITHM])
        if payload.get("type") != "refresh" or not payload.get("sub"):
            raise HTTPException(status_code=401, detail="Invalid refresh token")
        user_uuid = UUID(payload["sub"])
        user = await db.get(User, user_uuid)
    except (JWTError, ValueError):
        raise HTTPException(status_code=401, detail="Invalid refresh token")

    if user is None or not cast(bool, user.is_active):
        raise HTTPException(status_code=401, detail="User not found")

    claims = {"sub": str(user.id), "role": user.role}
    return TokenResponse(
        access_token=create_access_token(data=claims),
        refresh_token=create_refresh_token(data=claims),
        user=UserResponse.model_validate(user),
    )


@router.get("/me", response_model=UserResponse)
async def get_me(current_user: User = Depends(get_current_user)):
    """Get the current authenticated user."""
    return UserResponse.model_validate(current_user)


@router.put("/me", response_model=UserResponse)
async def update_me(
    req: UserProfileUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Update editable account details (name, phone, email, address).

    Auto-generated `user_code` (PAT-/CARE-xxxxYear), `id`, `username`, and `role`
    cannot be changed by this endpoint.
    """
    payload = req.model_dump(exclude_unset=True)
    for field in ("full_name", "email", "phone", "address"):
        if field in payload:
            val = payload[field]
            cleaned = val.strip() if isinstance(val, str) else val
            setattr(current_user, field, cleaned or None)

    await sync_role_table(db, current_user)
    await db.commit()
    await db.refresh(current_user)

    user_id = cast(UUID, current_user.id)
    await log_audit(
        db,
        action="user_profile_updated",
        actor_id=user_id,
        target_user_id=user_id,
        resource_type="user",
        resource_id=str(user_id),
        details={"fields": sorted(payload.keys())},
    )
    return UserResponse.model_validate(current_user)
