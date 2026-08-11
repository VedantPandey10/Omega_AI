"""WebSocket manager for real-time caretaker updates.

Caretakers connect via /ws/caretaker/{user_id} and receive live patient activity
events (messages, emotion changes, alerts, etc.) as JSON payloads.
"""

import json
from datetime import datetime, timezone
from uuid import UUID
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from typing import Any

router = APIRouter(tags=["WebSocket"])


class ConnectionManager:
    """Manages active WebSocket connections for caretaker clients."""

    def __init__(self):
        # Maps caretaker user_id -> list of active WebSocket connections
        self.active_connections: dict[str, list[WebSocket]] = {}

    async def connect(self, websocket: WebSocket, user_id: str):
        await websocket.accept()
        if user_id not in self.active_connections:
            self.active_connections[user_id] = []
        self.active_connections[user_id].append(websocket)

    def disconnect(self, websocket: WebSocket, user_id: str):
        if user_id in self.active_connections:
            self.active_connections[user_id] = [
                ws for ws in self.active_connections[user_id] if ws != websocket
            ]
            if not self.active_connections[user_id]:
                del self.active_connections[user_id]

    async def send_to_user(self, user_id: str, data: dict):
        """Send a JSON message to all connections of a specific caretaker."""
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
        """Broadcast a message to all connected caretakers."""
        for user_id in list(self.active_connections.keys()):
            await self.send_to_user(user_id, data)

    @property
    def connected_count(self) -> int:
        return sum(len(conns) for conns in self.active_connections.values())


# Global singleton
manager = ConnectionManager()


async def notify_caretaker(caretaker_id: str, event_type: str, payload: dict):
    """Helper to send a structured event to a caretaker.
    
    Args:
        caretaker_id: The UUID string of the caretaker user.
        event_type: Event name (e.g., 'patient_message', 'emotion_change', 'alert').
        payload: Event-specific data.
    """
    await manager.send_to_user(caretaker_id, {
        "type": event_type,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        **payload,
    })


async def broadcast_event(event_type: str, payload: dict):
    """Broadcast an event to all connected caretakers."""
    await manager.broadcast({
        "type": event_type,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        **payload,
    })


@router.websocket("/ws/caretaker/{user_id}")
async def caretaker_websocket(websocket: WebSocket, user_id: str):
    """WebSocket endpoint for caretaker real-time updates.
    
    Caretakers connect here to receive live patient activity events.
    The connection stays open until the client disconnects.
    """
    await manager.connect(websocket, user_id)
    try:
        # Send connection confirmation
        await websocket.send_json({
            "type": "connected",
            "message": "Connected to Omega AI real-time feed",
            "timestamp": datetime.now(timezone.utc).isoformat(),
        })
        # Keep connection alive, listen for any incoming messages
        while True:
            data = await websocket.receive_text()
            # Echo back acknowledgment (can be extended for bidirectional comms)
            try:
                parsed = json.loads(data)
                if parsed.get("type") == "ping":
                    await websocket.send_json({"type": "pong"})
            except json.JSONDecodeError:
                pass
    except WebSocketDisconnect:
        manager.disconnect(websocket, user_id)
