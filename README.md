# Omega AI — Multimodal Assistive Communication & HealthGuard Platform

Omega AI is an accessible patient communication and health monitoring monorepo combining:

- **Patient App (`frontend/`)** — React + TypeScript + Capacitor (Web / Android / iOS) featuring:
  - JWT Authentication & personalized accessibility settings (font size, high contrast, dwell speed, TTS controls).
  - Context-aware **AI Assistant** with multi-session chat history (Google Gemini default, optional OpenAI toggle).
  - Upgraded **Virtual Keyboard** supporting mouse/touch, face-tracking blink, configurable dwell selection, ABC/123/Symbols, Shift, Clear, Speak, and smart word/sentence predictions.
  - **Quick Phrases** with customizable large-button cards for one-tap speech or sending.
  - **Voice Input (STT)** via browser Web Speech API and **Text-to-Speech (TTS)** with voice/speed/repeat/stop controls.
  - **Omega Vision & Gestures** with 5-point calibration, configurable gesture-to-command mappings, mandatory command confirmation, and gesture history logging.
  - **Omega HealthGuard** patient vitals view (Heart Rate, SpO2, Temperature, Respiratory Rate, EDA/Sweating, Movement/Fall), trend charts, and rule-based abnormality detection.
  - Two-step **Emergency Confirmation** workflow with immediate caretaker escalation and emergency-services guidance.
- **Caretaker App (`caretaker/`)** — React + TypeScript + Tailwind v4 + Recharts connected to the live FastAPI backend & WebSocket stream:
  - Secure login/registration & patient linking by username.
  - Live **Dashboard** with KPIs, patient vitals, and real-time alert notifications.
  - **Patient Registry** & **Patient Detail** with physiological trend charts, recent conversations, emergency contacts, manual/sensor reading logging, and persistent clinical notes.
  - **Alert Center** with Green / Yellow / Red classification and Acknowledge → Escalate → Resolve lifecycle.
- **Backend (`backend/`)** — FastAPI + async SQLAlchemy + WebSockets:
  - Portable database layer: **PostgreSQL** for production with automatic **SQLite** fallback (`AUTO_SQLITE_FALLBACK=true`) for zero-setup local runs.
  - Unified AI service supporting **Google Gemini** (`AI_PROVIDER=gemini`, default) and **OpenAI** (`AI_PROVIDER=openai`).
  - Role-based access control (patient / caregiver / doctor), audit logging, privacy-safe push payloads, and non-diagnostic AI safety guardrails.
- **ML Foundation (`ml/`)** — Non-clinical temporal feature extraction and inference pipeline (`omega-condition-v1.0.0`) that safely returns `UNCERTAIN` when data is insufficient or tracking confidence is low.

> **Important:** Omega AI does **not** diagnose medical conditions. Facial cues and rule-based thresholds are assistive screening signals only. In a medical emergency, contact emergency medical services directly without waiting for an app response.

## Quick Start

### 1. Backend
```powershell
cd backend
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env   # Add SECRET_KEY and GOOGLE_API_KEY (or OPENAI_API_KEY)
.\.venv\Scripts\python.exe -m uvicorn main:app --reload --port 8000
```
If PostgreSQL is not running locally and `AUTO_SQLITE_FALLBACK=true`, the backend automatically creates and uses `backend/omega.db` (SQLite).

### 2. Patient App & Caretaker App
From the repository root:
```powershell
npm install
npm --workspace=frontend run dev    # Patient App (http://localhost:5173)
npm --workspace=caretaker run dev   # Caretaker App (http://localhost:5174)
```

### 3. Tests & Builds
```powershell
.\backend\.venv\Scripts\python.exe -m pytest backend/tests ml/tests -q
npm --workspace=frontend run build
npm --workspace=caretaker run build
```

## Key Environment Variables (`backend/.env`)
- `DATABASE_URL` — `postgresql+asyncpg://...` (falls back to SQLite locally when `AUTO_SQLITE_FALLBACK=true`)
- `SECRET_KEY` — long random JWT signing key
- `AI_PROVIDER` — `gemini` (default) or `openai`
- `GOOGLE_API_KEY` / `GEMINI_MODEL`
- `OPENAI_API_KEY` / `OPENAI_MODEL`
- `CORS_ORIGINS` — allowed frontend origins
