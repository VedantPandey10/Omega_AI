from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc
from models.schemas import MemoryCreate, MemoryResponse
from services.auth_service import get_current_user
from models.db_models import User, Memory
from database import get_db
from typing import List
from uuid import UUID

router = APIRouter(prefix="/memory", tags=["Memory"])


@router.get("/", response_model=List[MemoryResponse])
async def get_memories(
    category: str | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Get all memories for the current user, optionally filtered by category."""
    query = select(Memory).where(Memory.user_id == current_user.id)
    if category:
        query = query.where(Memory.category == category)
    query = query.order_by(Memory.key)
    result = await db.execute(query)
    return [MemoryResponse.model_validate(m) for m in result.scalars().all()]


@router.post("/", response_model=MemoryResponse)
async def create_memory(
    req: MemoryCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Add or update a memory entry. If the key exists, update its value."""
    result = await db.execute(
        select(Memory).where(Memory.user_id == current_user.id, Memory.key == req.key)
    )
    existing = result.scalar_one_or_none()
    if existing:
        existing.value = req.value
        existing.category = req.category or existing.category
        await db.commit()
        await db.refresh(existing)
        return MemoryResponse.model_validate(existing)

    memory = Memory(
        user_id=current_user.id,
        key=req.key,
        value=req.value,
        category=req.category,
    )
    db.add(memory)
    await db.commit()
    await db.refresh(memory)
    return MemoryResponse.model_validate(memory)


@router.delete("/{memory_id}")
async def delete_memory(
    memory_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Delete a memory entry."""
    result = await db.execute(
        select(Memory).where(Memory.id == memory_id, Memory.user_id == current_user.id)
    )
    memory = result.scalar_one_or_none()
    if not memory:
        raise HTTPException(status_code=404, detail="Memory not found")
    await db.delete(memory)
    await db.commit()
    return {"status": "deleted"}
