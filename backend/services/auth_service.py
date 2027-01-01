from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from config import SECRET_KEY, ALGORITHM, ACCESS_TOKEN_EXPIRE_MINUTES
from database import get_db
from models.db_models import User

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login", auto_error=False)


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)


def create_access_token(data: dict) -> str:
    if not SECRET_KEY:
        raise RuntimeError("SECRET_KEY must be configured before issuing tokens")
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire, "type": "access"})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)


def create_refresh_token(data: dict) -> str:
    if not SECRET_KEY:
        raise RuntimeError("SECRET_KEY must be configured before issuing tokens")
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + timedelta(days=30)
    to_encode.update({"exp": expire, "type": "refresh"})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)


async def generate_user_code(db: AsyncSession, role: str, year: int | None = None) -> str:
    """Generate a unique human-readable ID: PAT-xxxxYYYY for patients, CARE-xxxxYYYY for caretakers."""
    prefix = "PAT" if role == "patient" else "CARE"
    yr = year or datetime.now(timezone.utc).year
    pattern = f"{prefix}-%{yr}"
    existing = {
        c
        for c in (
            await db.execute(select(User.user_code).where(User.user_code.like(pattern)))
        ).scalars().all()
        if c
    }
    max_seq = 0
    for code in existing:
        tail = code.split("-", 1)[-1]
        if len(tail) >= 8 and tail[-4:] == str(yr) and tail[:-4].isdigit():
            max_seq = max(max_seq, int(tail[:-4]))

    seq = max_seq + 1
    while f"{prefix}-{seq:04d}{yr}" in existing:
        seq += 1
    return f"{prefix}-{seq:04d}{yr}"


async def sync_role_table(db: AsyncSession, user: User) -> None:
    """Keep dedicated `patients` / `caretakers` tables strictly synced with `users`."""
    from models.db_models import CaretakerAccount, PatientAccount

    if str(user.role) == "patient":
        existing = (
            await db.execute(select(PatientAccount).where(PatientAccount.user_id == user.id))
        ).scalar_one_or_none()
        if existing:
            setattr(existing, "full_name", user.full_name)
            setattr(existing, "email", user.email)
            setattr(existing, "phone", user.phone)
            setattr(existing, "address", user.address)
            setattr(existing, "is_active", user.is_active)
        else:
            db.add(
                PatientAccount(
                    patient_code=str(user.user_code),
                    user_id=user.id,
                    username=str(user.username),
                    full_name=user.full_name,
                    email=user.email,
                    phone=user.phone,
                    address=user.address,
                    is_active=user.is_active,
                    created_at=user.created_at,
                )
            )
    else:
        existing = (
            await db.execute(select(CaretakerAccount).where(CaretakerAccount.user_id == user.id))
        ).scalar_one_or_none()
        if existing:
            setattr(existing, "full_name", user.full_name)
            setattr(existing, "email", user.email)
            setattr(existing, "phone", user.phone)
            setattr(existing, "address", user.address)
            setattr(existing, "role", str(user.role))
            setattr(existing, "is_active", user.is_active)
        else:
            db.add(
                CaretakerAccount(
                    caretaker_code=str(user.user_code),
                    user_id=user.id,
                    username=str(user.username),
                    full_name=user.full_name,
                    email=user.email,
                    phone=user.phone,
                    address=user.address,
                    role=str(user.role),
                    is_active=user.is_active,
                    created_at=user.created_at,
                )
            )


async def register_user(
    db: AsyncSession,
    username: str,
    password: str,
    full_name: str | None = None,
    role: str = "patient",
) -> User:
    """Register a new user with an auto-generated PAT-/CARE-xxxxYear ID and sync role table."""
    existing = await db.execute(select(User).where(User.username == username))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Username already taken")

    user_code = await generate_user_code(db, role)
    user = User(
        user_code=user_code,
        username=username,
        hashed_password=hash_password(password),
        full_name=full_name,
        role=role,
    )
    db.add(user)
    await db.flush()
    await sync_role_table(db, user)
    await db.commit()
    await db.refresh(user)
    return user


async def authenticate_user(db: AsyncSession, username: str, password: str) -> User | None:
    """Verify credentials and return the user, or None if invalid."""
    result = await db.execute(select(User).where(User.username == username))
    user = result.scalar_one_or_none()
    if not user or not verify_password(password, user.hashed_password):
        return None
    return user


async def get_current_user(
    token: str | None = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    """Dependency: decode JWT and return the authenticated user."""
    if token is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )
    try:
        if not SECRET_KEY:
            raise HTTPException(status_code=503, detail="Authentication is not configured")
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id: str | None = payload.get("sub")
        if user_id is None:
            raise HTTPException(status_code=401, detail="Invalid token")
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid token")

    result = await db.execute(select(User).where(User.id == UUID(user_id)))
    user = result.scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=401, detail="User not found")
    return user
