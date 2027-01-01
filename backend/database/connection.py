"""Portable async SQLAlchemy database setup.

Supports:
  - Local PostgreSQL (`APP_ENV=local`, `DATABASE_URL`)
  - Deployed Supabase PostgreSQL (`APP_ENV=production`, `SUPABASE_DATABASE_URL` or `DATABASE_URL`)
    with automatic SSL and Transaction Pooler (PgBouncer) compatibility
  - Local SQLite fallback only in non-production environments when `AUTO_SQLITE_FALLBACK=true`
"""

import os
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
from config import APP_ENV, AUTO_SQLITE_FALLBACK, DATABASE_URL, IS_PRODUCTION, SQLITE_FALLBACK_URL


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
        cafile = os.getenv("DB_SSL_CA", "").strip() or None
        verify_requested = (
            sslmode in ("verify-ca", "verify-full")
            or bool(cafile)
            or os.getenv("DB_SSL_VERIFY", "").strip().lower() in ("1", "true", "yes")
        )
        ctx = ssl.create_default_context(cafile=cafile)
        if verify_requested:
            ctx.check_hostname = sslmode != "verify-ca"
            ctx.verify_mode = ssl.CERT_REQUIRED
        else:
            # Matches libpq sslmode=require and Supabase pooler's self-signed root chain
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
        connect_args["ssl"] = ctx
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


def _describe_database_target(url: str) -> str:
    """Return a safe, password-free summary of the target DB host and port."""
    if url.startswith("sqlite"):
        return "sqlite"
    parsed = urlsplit(url)
    host = parsed.hostname or "unknown"
    port = parsed.port or 5432
    db_name = (parsed.path or "").lstrip("/") or "default"
    return f"{host}:{port}/{db_name}"


async def _ensure_user_code_column_and_backfill() -> None:
    """Safely add users.user_code on existing DBs (Supabase/Postgres/SQLite) and backfill IDs."""
    from datetime import datetime, timezone
    from sqlalchemy import select, text
    from models.db_models import User

    async with engine.begin() as conn:
        if active_database_url.startswith("sqlite"):
            cols = (await conn.execute(text("PRAGMA table_info(users)"))).fetchall()
            col_names = {row[1] for row in cols}
            if "user_code" not in col_names:
                await conn.execute(text("ALTER TABLE users ADD COLUMN user_code VARCHAR(32)"))
            if "address" not in col_names:
                await conn.execute(text("ALTER TABLE users ADD COLUMN address TEXT"))
            await conn.execute(
                text("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_user_code ON users (user_code)")
            )
        else:
            await conn.execute(
                text("ALTER TABLE users ADD COLUMN IF NOT EXISTS user_code VARCHAR(32)")
            )
            await conn.execute(
                text("ALTER TABLE users ADD COLUMN IF NOT EXISTS address TEXT")
            )
            await conn.execute(
                text("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_user_code ON users (user_code)")
            )

    # Backfill any existing users missing user_code (ordered by created_at for deterministic numbering)
    session_factory = get_session_maker()
    async with session_factory() as session:
        existing_codes = {
            c
            for c in (
                await session.execute(select(User.user_code).where(User.user_code.isnot(None)))
            ).scalars().all()
            if c
        }
        missing_users = (
            await session.execute(
                select(User).where(User.user_code.is_(None)).order_by(User.created_at.asc())
            )
        ).scalars().all()

        counters: dict[tuple[str, int], int] = {}
        for code in existing_codes:
            # Parse PAT-00012027 or CARE-00012027
            if "-" in code and len(code) >= 9:
                prefix, tail = code.split("-", 1)
                if len(tail) >= 8 and tail[-4:].isdigit() and tail[:-4].isdigit():
                    key = (prefix, int(tail[-4:]))
                    counters[key] = max(counters.get(key, 0), int(tail[:-4]))

        for u in missing_users:
            prefix = "PAT" if str(u.role) == "patient" else "CARE"
            yr = (
                u.created_at.year
                if u.created_at is not None
                else datetime.now(timezone.utc).year
            )
            seq = counters.get((prefix, yr), 0) + 1
            while f"{prefix}-{seq:04d}{yr}" in existing_codes:
                seq += 1
            counters[(prefix, yr)] = seq
            new_code = f"{prefix}-{seq:04d}{yr}"
            existing_codes.add(new_code)
            setattr(u, "user_code", new_code)
        if missing_users:
            await session.commit()

    # Ensure every user is mirrored into its dedicated role table (`patients` or `caretakers`)
    from services.auth_service import sync_role_table

    async with session_factory() as session:
        all_users = (await session.execute(select(User))).scalars().all()
        for u in all_users:
            await sync_role_table(session, u)
        await session.commit()


async def init_db() -> None:
    """Create all tables on startup, falling back to SQLite only in non-production."""
    import models.db_models  # noqa: F401

    safe_env = APP_ENV if ("://" not in APP_ENV and "@" not in APP_ENV) else "<redacted-url>"
    print(
        f"[DB] Connecting | env={safe_env} | production={IS_PRODUCTION} | "
        f"target={_describe_database_target(active_database_url)} | "
        f"fallback={AUTO_SQLITE_FALLBACK}"
    )
    try:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        await _ensure_user_code_column_and_backfill()
    except Exception as exc:
        if AUTO_SQLITE_FALLBACK and not active_database_url.startswith("sqlite"):
            await _switch_to_sqlite_fallback(exc)
            async with engine.begin() as conn:
                await conn.run_sync(Base.metadata.create_all)
            await _ensure_user_code_column_and_backfill()
        else:
            raise
