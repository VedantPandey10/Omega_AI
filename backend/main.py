"""Omega AI v2.1 — FastAPI Application Entrypoint.

Serves the Patient App, Caretaker App, HealthGuard Monitoring Engine,
Vision/Accessibility APIs, and unified WebSocket feed.
"""

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from api.auth import router as auth_router
from api.camera import router as camera_router
from api.caregiver import router as caregiver_router
from api.chat import router as chat_router
from api.health import router as health_router
from api.memory import router as memory_router
from api.messages import router as messages_router
from api.patient import router as patient_router
from api.reports import router as reports_router
from api.resources import router as resources_router
from api.settings import router as settings_router
from api.sos import router as sos_router
from api.vision import router as vision_router
from api.websocket import router as ws_router
from config import APP_NAME, APP_VERSION, CORS_ORIGIN_REGEX, CORS_ORIGINS
from database import get_active_database_backend, init_db
from services.ai_service import generate_response, get_active_ai_provider


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    print(
        f"[OK] {APP_NAME} v{APP_VERSION} initialized | "
        f"db={get_active_database_backend()} | ai={get_active_ai_provider()}"
    )
    yield
    print(f"[OK] {APP_NAME} - Shutting down")


app = FastAPI(
    title=APP_NAME,
    version=APP_VERSION,
    description=(
        "Multimodal assistive communication and HealthGuard patient monitoring platform"
    ),
    lifespan=lifespan,
)

# ── CORS ──────────────────────────────────────────────────────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Routers (mounted both at root and /api for compatibility) ────────────────
routers = [
    auth_router,
    camera_router,
    caregiver_router,
    chat_router,
    health_router,
    memory_router,
    messages_router,
    patient_router,
    reports_router,
    resources_router,
    settings_router,
    sos_router,
    vision_router,
    ws_router,
]

for router in routers:
    app.include_router(router)
    app.include_router(router, prefix="/api")

# Alias settings under /patient/settings as well
app.include_router(settings_router, prefix="/patient")
app.include_router(settings_router, prefix="/api/patient")


# ── System Health ────────────────────────────────────────────────────────────
@app.api_route("/", methods=["GET", "HEAD"], tags=["System"])
async def root():
    return {
        "message": f"{APP_NAME} Backend is running",
        "version": APP_VERSION,
        "status": "online",
        "database": get_active_database_backend(),
        "ai_provider": get_active_ai_provider(),
    }


@app.get("/healthz", tags=["System"])
async def healthz():
    return {
        "status": "ok",
        "version": APP_VERSION,
        "database": get_active_database_backend(),
        "ai_provider": get_active_ai_provider(),
    }


# ── Backward-compatible legacy chat endpoint ─────────────────────────────────
class LegacyChatRequest(BaseModel):
    text: str


@app.post("/chat", tags=["Legacy"])
async def legacy_chat(req: LegacyChatRequest):
    reply, provider = await generate_response(req.text)
    return {"reply": reply, "provider": provider}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
