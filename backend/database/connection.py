"""Portable async SQLAlchemy database setup.

Supports:
  - Local PostgreSQL (`APP_ENV=local`, `DATABASE_URL`)
  - Deployed Supabase PostgreSQL (`APP_ENV=production`, `SUPABASE_DATABASE_URL` or `DATABASE_URL`)
    with automatic SSL and Transaction Pooler (PgBouncer) compatibility
  - Local SQLite fallback only in non-production environments when `AUTO_SQLITE_FALLBACK=true`
"""

import ssl
from typing import AsyncGenerator, Tuple
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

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


def normalize_async_database_url(raw_url: str) -> Tuple[str, dict]:
    """Normalize PostgreSQL/Supabase URLs for asyncpg and build required connect_args.

    Handles:
      - `postgres://` and `postgresql://` -> `postgresql+asyncpg://`
      - `sslmode=require` query param -> Python SSL context in connect_args
      - Supabase Transaction Pooler (`pooler.supabase.com` / port 6543) ->
        disables prepared statement caching for PgBouncer compatibility
    """
    url = raw_url.strip()
    if url.startswith("sqlite"):
        return url, {"check_same_thread": False}

    if url.startswith("postgres://"):
        url = "postgresql+asyncpg://" + url[len("postgres://") :]
    elif url.startswith("postgresql://"):
        url = "postgresql+asyncpg://" + url[len("postgresql://") :]

    parsed = urlsplit(url)
    host = (parsed.hostname or "").lower()
    is_supabase = "supabase.co" in host or "supabase.com" in host
    is_pooler = "pooler.supabase.com" in host or parsed.port == 6543

    query_pairs = dict(parse_qsl(parsed.query, keep_blank_values=True))
    sslmode = query_pairs.pop("sslmode", "").lower()
    # asyncpg rejects sslmode/pgbouncer URL params directly
    query_pairs.pop("pgbouncer", None)
    clean_query = urlencode(query_pairs)
    normalized = urlunsplit(
        (parsed.scheme, parsed.netloc, parsed.path, clean_query, parsed.fragment)
    )

    connect_args: dict = {}
    if is_supabase or sslmode in ("require", "verify-ca", "verify-full"):
        connect_args["ssl"] = ssl.create_default_context()
    if is_pooler:
        connect_args["statement_cache_size"] = 0
        connect_args["prepared_statement_cache_size"] = 0

    return normalized, connect_args


def _build_engine(raw_url: str) -> Tuple[AsyncEngine, str]:
    normalized_url, connect_args = normalize_async_database_url(raw_url)
    if normalized_url.startswith("sqlite"):
        eng = create_async_engine(
            normalized_url,
            echo=False,
            connect_args=connect_args,
        )

        @event.listens_for(eng.sync_engine, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

        return eng, normalized_url

    eng = create_async_engine(
        normalized_url,
        echo=False,
        pool_size=5,
        max_overflow=10,
        pool_pre_ping=True,
        connect_args=connect_args,
    )
    return eng, normalized_url


active_database_url: str
engine: AsyncEngine
engine, active_database_url = _build_engine(DATABASE_URL)
async_session: async_sessionmaker[AsyncSession] = async_sessionmaker(
    engine, class_=AsyncSession, expire_on_commit=False
)


def get_active_database_backend() -> str:
    if active_database_url.startswith("sqlite"):
        return "sqlite"
    lower = active_database_url.lower()
    if "supabase.co" in lower or "supabase.com" in lower:
        return "supabase-postgresql"
    return "postgresql"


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
    engine, active_database_url = _build_engine(SQLITE_FALLBACK_URL)
    async_session = async_sessionmaker(
        engine, class_=AsyncSession, expire_on_commit=False
    )


async def init_db() -> None:
    """Create all tables on startup, falling back to SQLite only in non-production."""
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
