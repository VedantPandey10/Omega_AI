from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc, func
from models.schemas import (
    CaregiverPatientStatus, EmergencyAlert,
    EmotionRecord, EmotionResponse,
    AnalyticsResponse, AnalyticsRecord
)
from services.auth_service import get_current_user
from models.db_models import (
    User, PatientProfile, EmotionHistory, Analytics,
    Conversation, EmotionType
)
from database import get_db
from typing import List, Dict
from datetime import datetime, timedelta, timezone
import json
import asyncio

router = APIRouter(prefix="/caregiver", tags=["Caregiver"])

# ─── WebSocket Connection Manager ────────────────────────────────────────────

class ConnectionManager:
    """Manages WebSocket connections for real-time caregiver updates."""

    def __init__(self):
        self.active_connections: Dict[str, List[WebSocket]] = {}  # patient_id -> [caregiver websockets]
        self.patient_status: Dict[str, dict] = {}  # patient_id -> status dict

    async def connect(self, websocket: WebSocket, patient_id: str):
        await websocket.accept()
        if patient_id not in self.active_connections:
            self.active_connections[patient_id] = []
        self.active_connections[patient_id].append(websocket)

    def disconnect(self, websocket: WebSocket, patient_id: str):
        if patient_id in self.active_connections:
            self.active_connections[patient_id] = [
                ws for ws in self.active_connections[patient_id] if ws != websocket
            ]

    async def broadcast_to_caregivers(self, patient_id: str, message: dict):
        """Send update to all caregivers monitoring a specific patient."""
        if patient_id in self.active_connections:
            dead = []
            for ws in self.active_connections[patient_id]:
                try:
                    await ws.send_json(message)
                except Exception:
                    dead.append(ws)
            for ws in dead:
                self.active_connections[patient_id].remove(ws)

    def update_patient_status(self, patient_id: str, status: dict):
        self.patient_status[patient_id] = {
            **self.patient_status.get(patient_id, {}),
            **status,
            "last_update": datetime.now(timezone.utc).isoformat()
        }

    def get_patient_status(self, patient_id: str) -> dict:
        return self.patient_status.get(patient_id, {})


manager = ConnectionManager()


# ─── WebSocket Endpoint ──────────────────────────────────────────────────────

@router.websocket("/ws/{patient_id}")
async def caregiver_websocket(websocket: WebSocket, patient_id: str):
    """
    WebSocket for caregivers to receive real-time updates about a patient.
    Patient app pushes: emotion changes, emergency alerts, typing activity, online status.
    """
    await manager.connect(websocket, patient_id)
    try:
        # Send current status on connect
        status = manager.get_patient_status(patient_id)
        if status:
            await websocket.send_json({"type": "status", "data": status})

        while True:
            # Keep connection alive, also accept commands from caregiver
            data = await websocket.receive_text()
            try:
                msg = json.loads(data)
                if msg.get("type") == "ping":
                    await websocket.send_json({"type": "pong"})
            except json.JSONDecodeError:
                pass

    except WebSocketDisconnect:
        manager.disconnect(websocket, patient_id)


# ─── Patient Status Push (called by patient frontend) ────────────────────────

@router.post("/status/{patient_id}")
async def push_patient_status(
    patient_id: str,
    status: dict,
):
    """
    Called by the patient app to push status updates (emotion, online, activity).
    Broadcasts to all connected caregivers.
    """
    manager.update_patient_status(patient_id, status)
    await manager.broadcast_to_caregivers(patient_id, {
        "type": "status_update",
        "data": status,
        "timestamp": datetime.now(timezone.utc).isoformat()
    })
    return {"status": "broadcasted"}


# ─── Emergency Alert ─────────────────────────────────────────────────────────

@router.post("/emergency")
async def trigger_emergency(alert: EmergencyAlert):
    """
    Trigger an emergency alert. Broadcasts to all connected caregivers.
    """
    patient_id = str(alert.patient_id)
    message = {
        "type": "emergency",
        "data": {
            "patient_id": patient_id,
            "patient_name": alert.patient_name,
            "alert_type": alert.alert_type,
            "message": alert.message,
            "timestamp": alert.timestamp.isoformat()
        }
    }
    await manager.broadcast_to_caregivers(patient_id, message)
    manager.update_patient_status(patient_id, {"emergency": True, "emergency_type": alert.alert_type})
    return {"status": "emergency_broadcasted"}


# ─── Emotion Logging ─────────────────────────────────────────────────────────

@router.post("/emotion")
async def log_emotion(
    record: EmotionRecord,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Log detected emotion and broadcast to caregivers."""
    entry = EmotionHistory(
        user_id=current_user.id,
        emotion=record.emotion,
        confidence=record.confidence
    )
    db.add(entry)
    await db.commit()

    # Broadcast emotion change
    patient_id = str(current_user.id)
    await manager.broadcast_to_caregivers(patient_id, {
        "type": "emotion_update",
        "data": {"emotion": record.emotion, "confidence": record.confidence}
    })
    manager.update_patient_status(patient_id, {"current_emotion": record.emotion})

    return {"status": "logged"}


# ─── Analytics ────────────────────────────────────────────────────────────────

@router.post("/analytics")
async def log_analytics(
    record: AnalyticsRecord,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Log an analytics metric (typing speed, eye accuracy, etc.)."""
    entry = Analytics(
        user_id=current_user.id,
        metric_name=record.metric_name,
        metric_value=record.metric_value,
        metadata_json=record.metadata_json,
    )
    db.add(entry)
    await db.commit()
    return {"status": "recorded"}


@router.get("/analytics/{patient_id}", response_model=List[AnalyticsResponse])
async def get_patient_analytics(
    patient_id: str,
    days: int = 7,
    db: AsyncSession = Depends(get_db),
):
    """Get analytics for a patient over the last N days."""
    since = datetime.now(timezone.utc) - timedelta(days=days)
    result = await db.execute(
        select(Analytics)
        .where(Analytics.user_id == patient_id, Analytics.recorded_at >= since)
        .order_by(desc(Analytics.recorded_at))
    )
    return [AnalyticsResponse.model_validate(a) for a in result.scalars().all()]


# ─── Emotion History ─────────────────────────────────────────────────────────

@router.get("/emotions/{patient_id}", response_model=List[EmotionResponse])
async def get_emotion_history(
    patient_id: str,
    days: int = 7,
    db: AsyncSession = Depends(get_db),
):
    """Get emotion history for a patient over the last N days."""
    since = datetime.now(timezone.utc) - timedelta(days=days)
    result = await db.execute(
        select(EmotionHistory)
        .where(EmotionHistory.user_id == patient_id, EmotionHistory.detected_at >= since)
        .order_by(desc(EmotionHistory.detected_at))
    )
    return [EmotionResponse.model_validate(e) for e in result.scalars().all()]


# ─── Conversation History ────────────────────────────────────────────────────

@router.get("/conversations/{patient_id}")
async def get_patient_conversations(
    patient_id: str,
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
):
    """Get recent conversations for a patient (caregiver view)."""
    result = await db.execute(
        select(Conversation)
        .where(Conversation.user_id == patient_id)
        .order_by(desc(Conversation.created_at))
        .limit(limit)
    )
    conversations = result.scalars().all()
    conversations.reverse()
    return [
        {
            "role": c.role,
            "content": c.content,
            "emotion": c.emotion,
            "timestamp": c.created_at.isoformat()
        }
        for c in conversations
    ]
