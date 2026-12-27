"""Portable async SQLAlchemy database setup.

Supports PostgreSQL (production) and automatically falls back to local SQLite
when AUTO_SQLITE_FALLBACK=true and PostgreSQL is unreachable.
"""

from typing import AsyncGenerator
from sqlalchemy import event
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase
from config import AUTO_SQLITE_FALLBACK, DATABASE_URL, SQLITE_FALLBACK_URL


class Base(DeclarativeBase):
    pass


def _build_engine(url: str) -> AsyncEngine:
    if url.startswith("sqlite"):
        eng = create_async_engine(
            url,
            echo=False,
            connect_args={"check_same_thread": False},
        )

        @event.listens_for(eng.sync_engine, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

        return eng

    return create_async_engine(url, echo=False, pool_size=10, max_overflow=20)


active_database_url: str = DATABASE_URL
engine: AsyncEngine = _build_engine(active_database_url)
async_session: async_sessionmaker[AsyncSession] = async_sessionmaker(
    engine, class_=AsyncSession, expire_on_commit=False
)


def get_active_database_backend() -> str:
    return "sqlite" if active_database_url.startswith("sqlite") else "postgresql"


def get_session_maker() -> async_sessionmaker[AsyncSession]:
    """Return the currently active async sessionmaker (safe after fallback)."""
    return async_session


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency yielding an async database session."""
    session_factory = get_session_maker()
    async with session_factory() as session:
        try:
            yield session
        finally:
            await session.close()


async def _switch_to_sqlite_fallback(reason: Exception) -> None:
    global active_database_url, engine, async_session
    print(
        f"[WARN] PostgreSQL unavailable ({reason.__class__.__name__}: {reason}). "
        f"Falling back to local SQLite database at {SQLITE_FALLBACK_URL}"
    )
    await engine.dispose()
    active_database_url = SQLITE_FALLBACK_URL
    engine = _build_engine(active_database_url)
    async_session = async_sessionmaker(
        engine, class_=AsyncSession, expire_on_commit=False
    )


async def init_db() -> None:
    """Create all tables on startup, falling back to SQLite if configured."""
    # Ensure all models are imported before create_all
    import models.db_models  # noqa: F401

    try:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
    except Exception as exc:
        if AUTO_SQLITE_FALLBACK and not active_database_url.startswith("sqlite"):
            await _switch_to_sqlite_fallback(exc)
            async with engine.begin() as conn:
                await conn.run_sync(Base.metadata.create_all)
        else:
            raise
