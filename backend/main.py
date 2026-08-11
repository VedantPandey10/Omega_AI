"""Omega AI v2.0 — FastAPI Application Entrypoint

Slim entrypoint that registers all routers, configures middleware,
and initializes the database on startup.
"""

from contextlib import asynccontextmanager
# pyrefly: ignore [missing-import]
from fastapi import FastAPI
# pyrefly: ignore [missing-import]
from fastapi.middleware.cors import CORSMiddleware

from config import APP_NAME, APP_VERSION, CORS_ORIGINS
from database import init_db

# Import routers
from api.auth import router as auth_router
from api.chat import router as chat_router
from api.memory import router as memory_router
from api.websocket import router as ws_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan: create DB tables on startup."""
    await init_db()
    print(f"[OK] {APP_NAME} v{APP_VERSION} - Database initialized")
    yield
    print(f"[OK] {APP_NAME} - Shutting down")


app = FastAPI(
    title=APP_NAME,
    version=APP_VERSION,
    description="AI-powered accessibility assistant for patients with motor disabilities",
    lifespan=lifespan,
)

# ── CORS ──────────────────────────────────────────────────────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Register routers ─────────────────────────────────────────────────────────
app.include_router(auth_router)
app.include_router(chat_router)
app.include_router(memory_router)
app.include_router(ws_router)


# ── Root health check ────────────────────────────────────────────────────────
@app.get("/", tags=["Health"])
async def root():
    return {
        "message": f"{APP_NAME} Backend is running",
        "version": APP_VERSION,
        "status": "online",
    }


# ── Legacy chat endpoint (no auth, backward compatible) ──────────────────────
# pyright: ignore [missing-import]
from pydantic import BaseModel
from services.ai_service import generate_response


class LegacyChatRequest(BaseModel):
    text: str


@app.post("/chat", tags=["Legacy"])
async def legacy_chat(req: LegacyChatRequest):
    """Legacy chat endpoint without authentication for backward compatibility
    with the existing patient frontend."""
    reply = await generate_response(req.text)
    return {"reply": reply}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
