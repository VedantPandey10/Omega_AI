"""Unified WebSocket manager for real-time patient & caretaker updates.

Caretakers and patients connect via /ws/caretaker/{user_id}?token=<jwt>.
Patient status, typing events, emotion changes, HealthGuard readings, and alerts
are routed through this single manager instance.
"""

import json
from datetime import datetime, timezone
from typing import Dict, List
from uuid import UUID

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from jose import JWTError, jwt

from config import ALGORITHM, SECRET_KEY

router = APIRouter(tags=["WebSocket"])


class ConnectionManager:
    """Manages active WebSocket connections and latest patient status."""

    def __init__(self):
        self.active_connections: Dict[str, List[WebSocket]] = {}
        self.patient_status: Dict[str, dict] = {}

    async def connect(self, websocket: WebSocket, user_id: str):
        await websocket.accept()
        self.active_connections.setdefault(user_id, []).append(websocket)

    def disconnect(self, websocket: WebSocket, user_id: str):
        if user_id in self.active_connections:
            self.active_connections[user_id] = [
                ws for ws in self.active_connections[user_id] if ws != websocket
            ]
            if not self.active_connections[user_id]:
                del self.active_connections[user_id]

    def update_patient_status(self, patient_id: str, status: dict):
        self.patient_status[patient_id] = {
            **self.patient_status.get(patient_id, {}),
            **status,
            "last_update": datetime.now(timezone.utc).isoformat(),
        }

    def get_patient_status(self, patient_id: str) -> dict:
        return self.patient_status.get(patient_id, {})

    def is_user_online(self, user_id: str) -> bool:
        return bool(self.active_connections.get(user_id))

    async def send_to_user(self, user_id: str, data: dict):
        if user_id in self.active_connections:
            dead = []
            for ws in self.active_connections[user_id]:
                try:
                    await ws.send_json(data)
                except Exception:
                    dead.append(ws)
            for ws in dead:
                self.disconnect(ws, user_id)

    async def broadcast(self, data: dict):
        for user_id in list(self.active_connections.keys()):
            await self.send_to_user(user_id, data)

    @property
    def connected_count(self) -> int:
        return sum(len(conns) for conns in self.active_connections.values())


manager = ConnectionManager()


async def notify_caretaker(caretaker_id: str, event_type: str, payload: dict):
    await manager.send_to_user(
        caretaker_id,
        {
            "type": event_type,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            **payload,
        },
    )


async def broadcast_event(event_type: str, payload: dict):
    await manager.broadcast(
        {
            "type": event_type,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            **payload,
        }
    )


def _decode_ws_token(token: str | None) -> dict | None:
    if not token or not SECRET_KEY:
        return None
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        UUID(payload.get("sub", ""))
        return payload
    except (JWTError, ValueError, TypeError):
        return None


@router.websocket("/ws/caretaker/{user_id}")
async def caretaker_websocket(websocket: WebSocket, user_id: str):
    """Unified WebSocket endpoint for live patient/caretaker feeds."""
    token = websocket.query_params.get("token")
    claims = _decode_ws_token(token)
    if token and claims is None:
        await websocket.close(code=4401)
        return

    # If authenticated, ensure user connects to their own channel
    channel_id = claims["sub"] if claims else user_id
    await manager.connect(websocket, channel_id)
    manager.update_patient_status(channel_id, {"is_online": True})

    try:
        await websocket.send_json(
            {
                "type": "connected",
                "message": "Connected to Omega AI real-time feed",
                "authenticated": claims is not None,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        )
        while True:
            raw = await websocket.receive_text()
            try:
                msg = json.loads(raw)
                msg_type = msg.get("type")
                if msg_type == "ping":
                    await websocket.send_json({"type": "pong"})
                elif msg_type in ("webrtc_offer", "webrtc_answer", "webrtc_ice"):
                    target_id = msg.get("target_id")
                    if not target_id or not claims:
                        continue
                    try:
                        from database import get_session_maker
                        from models.db_models import User
                        from services.security import can_access_patient

                        sender_uuid = UUID(claims["sub"])
                        target_uuid = UUID(str(target_id))
                        session_factory = get_session_maker()
                        async with session_factory() as db:
                            sender = await db.get(User, sender_uuid)
                            if not sender:
                                continue
                            # Authorize patient <-> linked caretaker signaling in both directions
                            allowed = (
                                await can_access_patient(db, sender, target_uuid)
                                if sender.role != "patient"
                                else False
                            )
                            if not allowed and sender.role == "patient":
                                target_user = await db.get(User, target_uuid)
                                if target_user:
                                    allowed = await can_access_patient(db, target_user, sender_uuid)
                            if not allowed:
                                await websocket.send_json(
                                    {"type": "webrtc_error", "detail": "Unauthorized signaling target"}
                                )
                                continue
                        await manager.send_to_user(
                            str(target_uuid),
                            {
                                "type": msg_type,
                                "from_id": channel_id,
                                "sdp": msg.get("sdp"),
                                "candidate": msg.get("candidate"),
                                "timestamp": datetime.now(timezone.utc).isoformat(),
                            },
                        )
                    except Exception:
                        pass
                elif msg_type == "face_cues":
                    # Non-diagnostic visual cues only (sweat/sheen, uneasiness, discomfort) — never HR/SpO2.
                    if not claims:
                        continue
                    cues_payload = {
                        "ml_cue": str(msg.get("ml_cue")) if msg.get("ml_cue") else None,
                        "ml_confidence": float(msg.get("ml_confidence") or 0.0),
                        "sweat_cue": max(0, min(100, int(msg.get("sweat_cue") or 0))),
                        "uneasiness_cue": max(0, min(100, int(msg.get("uneasiness_cue") or 0))),
                        "discomfort_cue": max(0, min(100, int(msg.get("discomfort_cue") or 0))),
                        "condition_state": str(msg.get("condition_state") or "UNCERTAIN"),
                        "signals": list(msg.get("signals") or [])[:5],
                        "updated_at": datetime.now(timezone.utc).isoformat(),
                    }
                    manager.update_patient_status(channel_id, {"face_cues": cues_payload})
                    try:
                        from database import get_session_maker
                        from models.db_models import User
                        from services.notification_service import get_linked_caretakers

                        session_factory = get_session_maker()
                        async with session_factory() as db:
                            patient_user = await db.get(User, UUID(channel_id))
                            patient_name = (
                                (patient_user.full_name or patient_user.username)
                                if patient_user
                                else "Patient"
                            )
                            caretakers = await get_linked_caretakers(
                                db, UUID(channel_id), escalation_level=2
                            )
                        for cid in caretakers:
                            await notify_caretaker(
                                str(cid),
                                "face_cues",
                                {"patient_id": channel_id, "patient_name": patient_name, **cues_payload},
                            )
                    except Exception:
                        pass
                elif msg_type in ("typing", "emotion_change", "status", "gesture"):
                    manager.update_patient_status(
                        channel_id,
                        {"last_event": msg_type, "content": msg.get("content")},
                    )
                    # Relay non-sensitive activity to other connected listeners
                    await broadcast_event(
                        "patient_activity",
                        {
                            "patient_id": channel_id,
                            "event_type": msg_type,
                            "content": msg.get("content", ""),
                        },
                    )
            except json.JSONDecodeError:
                pass
    except WebSocketDisconnect:
        manager.disconnect(websocket, channel_id)
        if not manager.is_user_online(channel_id):
            manager.update_patient_status(channel_id, {"is_online": False})
