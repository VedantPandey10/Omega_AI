# Omega AI — Required Updates

## 1. Purpose

This document defines the required development updates for the next version of **Omega AI**.

The upgraded system will consist of:

1. **Main Patient App** — assistive communication and patient interaction.
2. **Caretaker App** — patient monitoring, progress tracking, alerts, and analytics.
3. **Shared Backend** — authentication, AI services, ML inference, monitoring, database, real-time communication, notifications, and security.

The goal is to move the current prototype toward a modular, production-ready assistive platform.

---

# 2. Target Architecture

```text
                         ┌─────────────────────────┐
                         │      Shared Backend     │
                         │        FastAPI          │
                         ├─────────────────────────┤
                         │ Authentication          │
                         │ Patient APIs            │
                         │ Caretaker APIs          │
                         │ AI / Gemini             │
                         │ ML Inference            │
                         │ Monitoring              │
                         │ WebSocket Events        │
                         │ Notifications           │
                         │ PostgreSQL              │
                         └────────────┬────────────┘
                                      │
                    ┌─────────────────┴─────────────────┐
                    │                                   │
          ┌─────────▼─────────┐               ┌─────────▼─────────┐
          │   Patient App     │               │   Caretaker App   │
          │ React + TypeScript│               │ React + TypeScript│
          ├───────────────────┤               ├───────────────────┤
          │ Virtual Keyboard  │               │ Patient Dashboard │
          │ Eye Tracking      │               │ Live Monitoring   │
          │ Blink Detection   │               │ Alerts            │
          │ Head Tracking     │               │ Progress          │
          │ AI Assistant      │               │ Analytics         │
          │ TTS / STT         │               │ History           │
          │ Emergency         │               │ Patient Management │
          └───────────────────┘               └───────────────────┘
```

---

# 3. Repository Structure

The repository should be reorganized into clearly separated applications and backend services.

```text
omega-ai/
│
├── apps/
│   ├── patient-app/
│   │   ├── src/
│   │   │   ├── components/
│   │   │   ├── pages/
│   │   │   ├── layouts/
│   │   │   ├── hooks/
│   │   │   ├── services/
│   │   │   ├── stores/
│   │   │   ├── types/
│   │   │   └── utils/
│   │   ├── public/
│   │   ├── package.json
│   │   └── vite.config.ts
│   │
│   └── caretaker-app/
│       ├── src/
│       │   ├── components/
│       │   ├── pages/
│       │   ├── layouts/
│       │   ├── hooks/
│       │   ├── services/
│       │   ├── stores/
│       │   ├── types/
│       │   └── utils/
│       ├── public/
│       ├── package.json
│       └── vite.config.ts
│
├── backend/
│   ├── app/
│   │   ├── api/
│   │   ├── core/
│   │   ├── models/
│   │   ├── schemas/
│   │   ├── services/
│   │   ├── ml/
│   │   ├── ai/
│   │   ├── websocket/
│   │   ├── notifications/
│   │   └── main.py
│   ├── tests/
│   ├── requirements.txt
│   └── .env.example
│
├── ml/
│   ├── datasets/
│   ├── preprocessing/
│   ├── features/
│   ├── training/
│   ├── evaluation/
│   ├── models/
│   └── notebooks/
│
├── docs/
│   ├── architecture/
│   ├── api/
│   ├── ml/
│   └── deployment/
│
├── docker/
├── .gitignore
├── README.md
└── DEVELOPMENT.md
```

---

# 4. Patient App — Required Updates

## 4.1 Authentication

Implement:

- Login
- Registration
- Logout
- Token refresh
- Session persistence
- Password reset
- Protected routes
- Patient profile

Use JWT-based authentication through the shared backend.

---

## 4.2 Patient Dashboard

Create an accessibility-first dashboard containing:

- Current communication status
- AI assistant
- Quick phrases
- Virtual keyboard
- Emergency button
- Monitoring status
- Connection status
- Recent messages
- Daily activity summary

The interface must remain usable with minimal physical interaction.

---

# 5. Virtual Keyboard

The current virtual keyboard should be upgraded into a complete assistive communication engine.

## Required functionality

### Input

Support:

- Eye gaze
- Head movement
- Blink
- Dwell selection
- Optional mouse/keyboard fallback
- Touch where available

### Keyboard

Implement:

- Alphabetic keyboard
- Numbers
- Symbols
- Backspace
- Space
- Enter
- Clear
- Shift/capitalization
- Keyboard navigation

### Smart prediction

Add:

- Word prediction
- Next-word prediction
- Sentence completion
- Personalized vocabulary
- Frequently used phrases
- Medical/common communication phrases

Example:

```text
Input:
"I need"

Suggestions:
Water
Help
Medicine
Rest
Bathroom
```

---

# 6. Eye Tracking and Face Tracking

Use MediaPipe Face Landmarker/Face Mesh or an equivalent face-landmark solution.

Extract:

- Eye landmarks
- Iris position
- Eye openness
- Head pose
- Facial movement
- Mouth movement
- Blink events

Required pipeline:

```text
Camera
   ↓
Face Detection
   ↓
Landmark Detection
   ↓
Feature Extraction
   ↓
Eye / Head / Blink Detection
   ↓
Interaction Engine
   ↓
Virtual Keyboard
```

---

# 7. Calibration System

A calibration screen is mandatory.

The patient should be guided through several visual targets.

Example:

```text
        ●

   ●         ●

        ●

   ●         ●
```

The patient looks at each target.

Store:

- Gaze coordinates
- Calibration quality
- Camera parameters
- Patient-specific offsets

Allow recalibration from settings.

---

# 8. Blink Detection

Implement configurable blink detection.

Track:

- Blink duration
- Blink frequency
- Double blink
- Long blink
- Eye closure duration

Possible interaction mapping:

```text
Short Blink      → Select
Double Blink     → Confirm
Long Blink       → Emergency confirmation
```

These mappings must be configurable because patient abilities differ.

---

# 9. Head Movement

Track:

- Pitch
- Yaw
- Roll

Allow configurable mappings such as:

```text
Head Left       → Previous
Head Right      → Next
Head Up         → Scroll Up
Head Down       → Scroll Down
Head Center     → Neutral
```

---

# 10. Smart Quick Phrases

Create a one-click communication section.

Suggested phrases:

```text
I need water
I need food
I need medicine
I need help
I am in pain
I need to use the bathroom
I am tired
I want to sleep
Please call my caretaker
Call emergency
Yes
No
Thank you
```

Patients/caregivers should be able to add custom phrases.

---

# 11. AI Assistant

The AI assistant should use the shared backend rather than exposing an API key directly in the frontend.

Architecture:

```text
Patient App
    ↓
POST /api/chat
    ↓
Backend AI Service
    ↓
Context Builder
    ↓
Gemini
    ↓
Safety / Response Validation
    ↓
Patient App
```

The backend should control:

- Prompt construction
- Conversation history
- Patient preferences
- Memory
- Response validation
- Rate limiting
- API credentials

---

# 12. AI Safety Requirements

The AI must not:

- Claim to diagnose a medical condition.
- Invent sensor values.
- Invent monitoring results.
- Claim an emergency notification was sent unless the backend confirms it.
- Replace medical professionals.
- Automatically classify a patient as medically critical solely from a conversational response.

AI-generated medical-related responses should be presented as informational assistance rather than diagnosis.

---

# 13. Text-to-Speech

Add TTS support.

Required flow:

```text
Patient Input
     ↓
Generated Text
     ↓
TTS Service
     ↓
Audio Output
```

Include:

- Voice selection
- Speech speed
- Volume
- Language
- Repeat button
- Stop button

---

# 14. Speech-to-Text

Optional voice input should support:

- Microphone activation
- Speech recognition
- Text correction
- Send to AI
- Add to virtual keyboard text

Whisper or another suitable speech-recognition service can be used.

---

# 15. Emergency System

Implement an explicit emergency workflow.

Example:

```text
Patient Gesture
      ↓
Emergency Confirmation
      ↓
Backend
      ↓
Create Emergency Event
      ↓
WebSocket / Notification
      ↓
Caretaker App Alert
```

Emergency states:

```text
TRIGGERED
CONFIRMED
ACKNOWLEDGED
RESOLVED
CANCELLED
```

The system must maintain an emergency history.

---

# 16. Caretaker App

The caretaker application is a separate frontend consuming the same backend.

## Main Dashboard

Display:

- Connected patients
- Current patient status
- Monitoring status
- Last activity
- Emergency alerts
- Recent communication
- Device status
- Daily summary

---

# 17. Patient Monitoring

The caretaker should be able to open an individual patient profile.

Display:

### Current status

```text
Status: GOOD
Confidence: 92%
Monitoring: ACTIVE
Last update: 10 sec ago
```

### Historical information

- Daily condition trends
- Activity
- Interaction frequency
- Blink rate
- Head movement
- Eye closure duration
- Communication frequency
- Emergency events

---

# 18. Condition Monitoring ML Pipeline

The condition-monitoring system should use a dedicated ML pipeline.

Recommended architecture:

```text
Camera
   ↓
Face Landmarks
   ↓
Feature Extraction
   ↓
Temporal Window
   ↓
ML Model
   ↓
Temporal Smoothing
   ↓
Confidence Check
   ↓
Condition State
   ↓
Backend
   ↓
Caretaker App
```

---

# 19. ML Features

Initial feature vector:

```text
head_pitch
head_yaw
head_roll

left_eye_openness
right_eye_openness

blink_rate
blink_duration
eye_closure_duration

mouth_open_ratio
mouth_motion

eyebrow_motion

facial_motion_energy
head_motion_energy

gaze_x
gaze_y

movement_variance
inactivity_duration

tracking_confidence
```

Future sensor inputs may include:

```text
heart_rate
skin_temperature
EDA/GSR
```

A normal RGB webcam should not be treated as a reliable sweat sensor. If sweat/EDA is required, use an appropriate physiological sensor.

---

# 20. ML Model Development

Use a staged approach.

## Stage 1 — Baseline

Train:

- Logistic Regression
- Random Forest
- XGBoost

XGBoost should be used as a strong tabular baseline.

## Stage 2 — Temporal Model

Implement:

```text
Feature Sequence
       ↓
BiLSTM
       ↓
Attention
       ↓
Dense Layer
       ↓
Classification
```

## Stage 3 — Multimodal Fusion

Future architecture:

```text
Face Features ──────┐
                    │
Movement Features ──┼──→ Fusion Model → Condition State
                    │
Sensor Features ────┘
```

---

# 21. Condition States

Use structured states:

```text
GOOD
CONCERNING
CRITICAL
UNCERTAIN
```

`UNCERTAIN` must be returned when:

- Confidence is low.
- Face tracking fails.
- Camera is unavailable.
- Data is insufficient.
- Sensor data is unreliable.

A missing face should not automatically become `CRITICAL`.

---

# 22. Temporal Processing

Do not classify individual frames as independent medical states.

Use temporal windows.

Example:

```text
20 FPS
10 second window
≈ 200 frames
```

Apply:

- Rolling average
- Exponential smoothing
- Majority voting
- Temporal hysteresis
- Consecutive-state confirmation

Example:

```text
Prediction:
GOOD
GOOD
CONCERNING
CONCERNING
CONCERNING
        ↓
State Change
GOOD → CONCERNING
```

---

# 23. Dataset Requirements

Dataset splitting must be subject-independent.

Do not perform:

```text
Patient A frames → Train + Test
```

Instead:

```text
Patient A → Train
Patient B → Train
Patient C → Validation
Patient D → Test
```

This prevents leakage between visually similar samples from the same patient.

Labels should come from a documented protocol or appropriate reference standard rather than assumptions made from facial appearance alone.

---

# 24. ML Evaluation

Track:

- Accuracy
- Precision
- Recall
- Sensitivity
- Specificity
- F1-score
- ROC-AUC
- PR-AUC
- False Positive Rate
- False Negative Rate
- Confusion Matrix

Also report performance by patient/subject where possible.

---

# 25. Model Versioning

Every deployed model must have a version.

Example:

```text
omega-condition-v1.0.0
```

Store:

```text
model.pt
scaler.pkl
label_encoder.pkl
config.json
metrics.json
```

Example:

```json
{
  "model_version": "omega-condition-v1.0.0",
  "features": 20,
  "window_seconds": 10,
  "sampling_rate": 20
}
```

---

# 26. ML Inference Response

Recommended backend response:

```json
{
  "status": "CONCERNING",
  "confidence": 0.87,
  "probabilities": {
    "GOOD": 0.07,
    "CONCERNING": 0.87,
    "CRITICAL": 0.06,
    "UNCERTAIN": 0.00
  },
  "signals": [
    "reduced movement",
    "prolonged eye closure"
  ],
  "model_version": "omega-condition-v1.0.0",
  "timestamp": "2026-09-24T10:30:00Z"
}
```

---

# 27. Shared Backend

The backend should be divided into services/modules.

```text
backend/app/

├── api/
│   ├── auth.py
│   ├── patient.py
│   ├── caregiver.py
│   ├── chat.py
│   ├── monitoring.py
│   ├── gestures.py
│   ├── emergency.py
│   └── analytics.py
│
├── services/
│   ├── auth_service.py
│   ├── chat_service.py
│   ├── monitoring_service.py
│   ├── notification_service.py
│   └── analytics_service.py
│
├── ai/
│   ├── gemini_service.py
│   ├── prompt_builder.py
│   └── response_validator.py
│
├── ml/
│   ├── inference.py
│   ├── preprocessing.py
│   └── model_manager.py
│
├── websocket/
│   └── manager.py
│
└── models/
```

---

# 28. Required API Endpoints

## Authentication

```http
POST /api/auth/register
POST /api/auth/login
POST /api/auth/refresh
POST /api/auth/logout
```

## Patient

```http
GET  /api/patient/profile
PUT  /api/patient/profile
GET  /api/patient/settings
PUT  /api/patient/settings
```

## Chat

```http
POST /api/chat
GET  /api/chat/history
DELETE /api/chat/history
```

## Monitoring

```http
POST /api/monitoring/session/start
POST /api/monitoring/session/stop
POST /api/monitoring/prediction
GET  /api/monitoring/current
GET  /api/monitoring/history
```

## Gestures

```http
POST /api/gestures/event
GET  /api/gestures/config
PUT  /api/gestures/config
```

## Emergency

```http
POST /api/emergency/trigger
POST /api/emergency/cancel
POST /api/emergency/acknowledge
GET  /api/emergency/history
```

## Caretaker

```http
GET /api/caregiver/patients
GET /api/caregiver/patient/{patient_id}
GET /api/caregiver/patient/{patient_id}/status
GET /api/caregiver/patient/{patient_id}/analytics
```

## Analytics

```http
GET /api/analytics/patient/{patient_id}
GET /api/analytics/patient/{patient_id}/daily
GET /api/analytics/patient/{patient_id}/weekly
```

---

# 29. WebSocket Events

Implement real-time communication.

Required events:

```text
PATIENT_STATUS_CHANGED
EMERGENCY_TRIGGERED
EMERGENCY_ACKNOWLEDGED
GESTURE_DETECTED
MESSAGE_CREATED
DEVICE_CONNECTED
DEVICE_DISCONNECTED
MODEL_ERROR
MONITORING_SESSION_STARTED
MONITORING_SESSION_STOPPED
```

Example:

```json
{
  "event": "PATIENT_STATUS_CHANGED",
  "patient_id": "patient-123",
  "status": "CONCERNING",
  "confidence": 0.87,
  "timestamp": "2026-09-24T10:30:00Z"
}
```

---

# 30. Database

Use PostgreSQL.

Required tables:

```text
users
patient_profiles
caregivers
caregiver_patient

conversations
messages
patient_memory

quick_phrases
gesture_events

monitoring_sessions
monitoring_predictions
emotion_events

emergency_events

medications
reminders

accessibility_settings
device_sessions

audit_logs
```

Recommended relationships:

```text
User
 │
 ├── Patient Profile
 │
 └── Caregiver Profile

Patient
 │
 ├── Conversations
 ├── Monitoring Sessions
 ├── Predictions
 ├── Emergency Events
 ├── Quick Phrases
 ├── Reminders
 └── Accessibility Settings
```

---

# 31. Caretaker Analytics

Create analytics for:

### Communication

- Messages per day
- AI interactions
- Virtual keyboard usage
- Quick phrase usage

### Interaction

- Blink events
- Head movement events
- Gaze interaction
- Session duration

### Monitoring

- GOOD duration
- CONCERNING duration
- CRITICAL events
- UNCERTAIN duration

### Safety

- Emergency events
- Emergency response time
- Acknowledgement time
- Device disconnects

Do not present these analytics as clinical diagnoses.

---

# 32. Notifications

Support:

- In-app notifications
- WebSocket alerts
- Browser notifications
- Optional email/SMS/push integrations

Priority levels:

```text
INFO
WARNING
URGENT
```

Emergency events should receive the highest priority.

---

# 33. Security Updates

Implement:

- JWT authentication
- Password hashing
- HTTPS
- CORS restrictions
- Rate limiting
- Input validation
- Authorization checks
- Secure environment variables
- API-key protection
- Audit logging

Never log:

```text
Passwords
JWT tokens
API keys
Private credentials
Unnecessary raw camera data
```

---

# 34. Privacy

The camera pipeline should preferably process frames locally.

Default behavior:

```text
Camera
 ↓
Local Feature Extraction
 ↓
Feature Vector
 ↓
Backend
```

Avoid uploading/storing raw video unless there is a documented requirement and appropriate consent/privacy controls.

Sensitive data must have:

- Access control
- Encryption in transit
- Appropriate encryption at rest
- Retention policy
- Deletion mechanism

---

# 35. Accessibility Requirements

The Patient App must support:

- Large controls
- High contrast
- Adjustable font size
- Adjustable interaction speed
- Configurable dwell time
- Custom blink sensitivity
- Custom head-movement sensitivity
- Voice feedback
- Reduced animation
- Screen-reader-compatible non-camera UI
- Minimal physical interaction
- Error recovery

---

# 36. Error Handling

Every frontend API request should handle:

```text
Loading
Success
Empty
Error
Timeout
Unauthorized
Network unavailable
Server unavailable
```

Example:

```text
Monitoring unavailable

Camera connection was interrupted.
Please reconnect the camera or restart monitoring.
```

Do not silently fail.

---

# 37. Offline / Poor Network Mode

Patient communication should degrade gracefully.

Cache locally:

- Quick phrases
- Accessibility settings
- Recent keyboard configuration
- Basic UI configuration

If backend connectivity is unavailable:

```text
Online
   ↓
Full AI + Monitoring + Sync

Offline
   ↓
Local Keyboard + Quick Phrases + Local Feedback
```

AI functionality can be restored after reconnecting.

---

# 38. Testing

## Frontend

Test:

- Components
- Routing
- Authentication
- Keyboard interaction
- Calibration
- Gesture detection
- Accessibility
- Error states

## Backend

Test:

- Authentication
- Authorization
- APIs
- Database
- WebSockets
- AI service
- ML inference
- Emergency workflow

## ML

Test:

- Dataset preprocessing
- Feature extraction
- Model inference
- Subject-independent evaluation
- False positives
- False negatives
- Low-confidence predictions

## End-to-End

Test:

```text
Patient Gesture
      ↓
Patient App
      ↓
Backend
      ↓
Event
      ↓
Caretaker App
```

---

# 39. Performance Requirements

Target:

- Smooth camera processing
- Low-latency gesture recognition
- Responsive keyboard interaction
- Stable WebSocket connection
- Efficient ML inference
- Minimal unnecessary network traffic

Optimize:

- Video resolution
- Landmark processing frequency
- Model size
- API payload size
- Database queries
- WebSocket message frequency
- Frontend rendering

---

# 40. Deployment

Recommended deployment architecture:

```text
                    Internet
                       │
                 Reverse Proxy
                       │
          ┌────────────┴────────────┐
          │                         │
      Patient App              Caretaker App
          │                         │
          └────────────┬────────────┘
                       │
                  FastAPI API
                       │
        ┌──────────────┼──────────────┐
        │              │              │
    PostgreSQL       ML Service    AI Service
        │              │              │
        └──────────────┴──────────────┘
```

Use environment-specific configuration:

```text
.env.development
.env.test
.env.production
```

Never commit real secrets.

---

# 41. CI/CD

Set up:

```text
Git Push
   ↓
Lint
   ↓
Unit Tests
   ↓
Integration Tests
   ↓
Build
   ↓
Security Scan
   ↓
Deploy
```

Recommended checks:

- ESLint
- TypeScript compilation
- Python linting
- Pytest
- API tests
- Dependency vulnerability scan
- Docker build
- ML model validation

---

# 42. Logging and Monitoring

Implement structured logs.

Example:

```json
{
  "timestamp": "2026-09-24T10:30:00Z",
  "service": "monitoring",
  "event": "prediction",
  "model_version": "omega-condition-v1.0.0",
  "patient_id": "patient-123"
}
```

Do not include unnecessary sensitive information.

Monitor:

- API latency
- Error rate
- WebSocket connections
- ML inference latency
- AI request failures
- Database performance
- Device disconnects

---

# 43. Development Priority

Implement in the following order.

## Phase 1 — Foundation

- Repository restructuring
- Shared backend
- Authentication
- PostgreSQL
- API architecture
- Common TypeScript types

## Phase 2 — Patient App

- Patient dashboard
- Virtual keyboard
- Calibration
- Eye tracking
- Blink detection
- Head tracking
- Quick phrases

## Phase 3 — AI

- Backend Gemini integration
- Conversation history
- Context management
- TTS
- STT
- AI safety validation

## Phase 4 — Monitoring

- Feature extraction
- Dataset preprocessing
- XGBoost baseline
- Temporal ML model
- Inference API
- Temporal smoothing
- Monitoring dashboard

## Phase 5 — Caretaker App

- Authentication
- Patient list
- Patient details
- Live monitoring
- Alerts
- Analytics
- History

## Phase 6 — Real-Time System

- WebSockets
- Emergency events
- Notifications
- Device status
- Real-time patient updates

## Phase 7 — Hardening

- Security
- Privacy
- Accessibility
- Performance
- Testing
- Logging
- Deployment
- CI/CD

---

# 44. Definition of Done

The upgrade should be considered complete only when:

- [ ] Patient App is independently runnable.
- [ ] Caretaker App is independently runnable.
- [ ] Both applications use the shared backend.
- [ ] Authentication works end-to-end.
- [ ] PostgreSQL database is integrated.
- [ ] Virtual keyboard works.
- [ ] Calibration works.
- [ ] Eye tracking works.
- [ ] Blink detection works.
- [ ] Head tracking works.
- [ ] Quick phrases work.
- [ ] AI requests go through the backend.
- [ ] Conversation history is persisted.
- [ ] TTS works.
- [ ] STT works where enabled.
- [ ] Emergency workflow works.
- [ ] WebSocket events work.
- [ ] Caretaker receives patient updates.
- [ ] Monitoring sessions are stored.
- [ ] ML inference works.
- [ ] Low-confidence states return `UNCERTAIN`.
- [ ] Subject-independent ML evaluation is completed.
- [ ] Analytics are available.
- [ ] Security controls are implemented.
- [ ] Privacy controls are implemented.
- [ ] Accessibility settings are implemented.
- [ ] Automated tests pass.
- [ ] Production build succeeds.
- [ ] Deployment configuration is documented.

---

# 45. Important Engineering Constraints

1. **Do not put Gemini/API keys in the frontend.**
2. **Do not use Gemini as the condition-monitoring classifier.**
3. **Do not interpret facial expressions alone as a medical diagnosis.**
4. **Do not treat RGB-camera sweat estimation as a reliable physiological measurement.**
5. **Do not train/test using frames from the same patient across both sets.**
6. **Do not convert camera failure into a critical medical state.**
7. **Do not rely on a single ML frame for condition transitions.**
8. **Do not store raw camera footage by default.**
9. **Do not expose patient data to unauthorized caretakers.**
10. **Do not allow an AI response to claim that an emergency action occurred unless the backend confirms it.**
11. **Keep patient interaction configurable because motor abilities vary significantly between users.**
12. **Every important automated action should have an auditable backend event.**

---

# 46. Recommended Final Technology Stack

| Layer | Technology |
|---|---|
| Patient App | React + TypeScript + Vite |
| Caretaker App | React + TypeScript + Vite |
| Styling | Tailwind CSS / CSS |
| State | Zustand or Context API |
| Backend | FastAPI |
| API Validation | Pydantic |
| ORM | SQLAlchemy |
| Database | PostgreSQL |
| Authentication | JWT |
| Computer Vision | MediaPipe + OpenCV |
| ML Baseline | XGBoost |
| Temporal ML | PyTorch + BiLSTM + Attention |
| LLM | Gemini through backend |
| STT | Whisper |
| TTS | Edge TTS / suitable TTS provider |
| Real-Time | WebSockets |
| Charts | Recharts |
| Testing | Pytest + Vitest |
| Containerization | Docker |
| CI/CD | GitHub Actions |

---

# 47. Final System Flow

```text
                         PATIENT
                            │
                            ▼
                    ┌───────────────┐
                    │  Patient App  │
                    └───────┬───────┘
                            │
              ┌─────────────┼─────────────┐
              │             │             │
              ▼             ▼             ▼
        Virtual Input     AI Chat      Monitoring
              │             │             │
              │             ▼             ▼
              │          Gemini       Feature Engine
              │                           │
              │                           ▼
              │                       ML Model
              │                           │
              └──────────────┬────────────┘
                             ▼
                    ┌─────────────────┐
                    │  Shared Backend │
                    ├─────────────────┤
                    │ Auth            │
                    │ APIs            │
                    │ Database        │
                    │ AI              │
                    │ ML              │
                    │ WebSockets      │
                    │ Notifications   │
                    └────────┬────────┘
                             │
                    Real-Time Events
                             │
                             ▼
                    ┌─────────────────┐
                    │ Caretaker App   │
                    ├─────────────────┤
                    │ Live Status     │
                    │ Alerts          │
                    │ Progress        │
                    │ Analytics       │
                    │ History         │
                    └─────────────────┘
```

---

# 48. Immediate Next Actions

Start development with these tasks:

1. Audit the existing Omega AI repository.
2. Separate the Patient App and Caretaker App.
3. Establish the shared FastAPI backend.
4. Define shared TypeScript/Pydantic API contracts.
5. Implement authentication and role-based authorization.
6. Connect PostgreSQL.
7. Implement patient profile and caretaker-patient relationships.
8. Refactor the existing face-tracking implementation.
9. Build calibration.
10. Build the configurable virtual keyboard.
11. Implement quick phrases.
12. Move Gemini integration to the backend.
13. Implement monitoring-session APIs.
14. Build the ML feature-extraction pipeline.
15. Train and evaluate the baseline ML model.
16. Add temporal inference and smoothing.
17. Implement the caretaker live-monitoring dashboard.
18. Add WebSocket events.
19. Implement emergency workflow.
20. Add testing, security, privacy, logging, and deployment configuration.

This document should be treated as the implementation checklist for the next Omega AI development cycle.
