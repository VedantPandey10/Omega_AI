import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

# Environment: "local" (default) or "production"
APP_ENV = os.getenv("APP_ENV", "local").strip().lower()
IS_RENDER = os.getenv("RENDER", "").strip().lower() in ("1", "true", "yes")

# Database:
# - local: uses DATABASE_URL (local PostgreSQL, optional SQLite fallback for dev)
# - production: uses SUPABASE_DATABASE_URL (or DATABASE_URL), never falls back to SQLite
SUPABASE_PROJECT_REF = os.getenv("SUPABASE_PROJECT_REF", "wtszdtpzkuxvcagjhdfb")
SUPABASE_POOLER_HOST = os.getenv("SUPABASE_POOLER_HOST", "aws-1-eu-west-1.pooler.supabase.com")
SUPABASE_DATABASE_URL = os.getenv("SUPABASE_DATABASE_URL", "").strip()
IS_PRODUCTION = APP_ENV in ("production", "prod") or (IS_RENDER and bool(SUPABASE_DATABASE_URL))
LOCAL_DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql+asyncpg://postgres:postgres@localhost:5432/omega",
).strip()

DATABASE_URL = (
    SUPABASE_DATABASE_URL if (IS_PRODUCTION and SUPABASE_DATABASE_URL) else LOCAL_DATABASE_URL
)
DATABASE_URL_SYNC = os.getenv(
    "DATABASE_URL_SYNC",
    "postgresql+psycopg2://postgres:postgres@localhost:5432/omega",
)
SQLITE_FALLBACK_URL = os.getenv(
    "SQLITE_FALLBACK_URL",
    f"sqlite+aiosqlite:///{(BASE_DIR / 'omega.db').as_posix()}",
)
AUTO_SQLITE_FALLBACK = (
    False
    if IS_PRODUCTION
    else os.getenv("AUTO_SQLITE_FALLBACK", "true").lower() in ("1", "true", "yes")
)

# AI Providers (default: gemini; toggle to openai via AI_PROVIDER=openai)
AI_PROVIDER = os.getenv("AI_PROVIDER", "gemini").strip().lower()
GOOGLE_API_KEY = os.getenv("GOOGLE_API_KEY", "")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.8-flash")
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-4o-mini")

# JWT Auth
SECRET_KEY = os.getenv("SECRET_KEY", "")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", str(60 * 24 * 7)))

# CORS
CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://localhost:5174,http://127.0.0.1:5173,http://127.0.0.1:5174",
    ).split(",")
    if origin.strip()
]
CORS_ORIGIN_REGEX = os.getenv(
    "CORS_ORIGIN_REGEX",
    r"^https://([a-z0-9-]+-vedantpandey10s-projects|omega(-ai|-caretaker)?)\.vercel\.app$",
).strip() or None

# HealthGuard defaults (illustrative, clinician-configurable)
ESCALATION_TIMEOUT_SECONDS = int(os.getenv("ESCALATION_TIMEOUT_SECONDS", "120"))

# App
APP_NAME = "Omega AI"
APP_VERSION = "2.1.0"
