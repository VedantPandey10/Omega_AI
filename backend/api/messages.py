"""Patient-Caretaker Messaging & Notification API.

Supports text, predefined assistance requests, voice messages, and image
attachments with delivery/read status, unread counts, and RBAC protection.
All uploaded attachments are stored privately and served only through
authenticated, access-checked endpoints.
"""

import os
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from api.websocket import notify_caretaker
from config import BASE_DIR
from database import get_db
from models.db_models import (
    CaretakerNotification,
    MessageAttachment,
    PatientCaretaker,
    PatientMessage,
    PatientProfile,
    User,
)
from services.auth_service import get_current_user
from services.notification_service import get_linked_caretakers
from services.security import ensure_patient_access, log_audit

router = APIRouter(prefix="/messages", tags=["Messaging"])

UPLOAD_DIR = BASE_DIR / "uploads" / "messages"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024  # 10 MB
ALLOWED_EXTENSIONS = {
    ".webm": ("voice", "audio/webm"),
    ".wav": ("voice", "audio/wav"),
    ".mp3": ("voice", "audio/mpeg"),
    ".m4a": ("voice", "audio/mp4"),
    ".ogg": ("voice", "audio/ogg"),
    ".jpg": ("image", "image/jpeg"),
    ".jpeg": ("image", "image/jpeg"),
    ".png": ("image", "image/png"),
    ".webp": ("image", "image/webp"),
}

PRESET_MESSAGES = [
    {"id": "help", "text": "I need help", "meaning": "General assistance required", "priority": "urgent"},
    {"id": "uncomfortable", "text": "I am feeling uncomfortable", "meaning": "Patient reports discomfort", "priority": "urgent"},
    {"id": "water", "text": "I need water", "meaning": "Basic assistance", "priority": "normal"},
    {"id": "medication", "text": "I need medication", "meaning": "Medication assistance requested", "priority": "urgent"},
    {"id": "contact", "text": "Please contact me", "meaning": "Patient wants communication", "priority": "normal"},
    {"id": "emergency", "text": "Emergency", "meaning": "Immediate attention requested", "priority": "emergency"},
]


class SendMessageRequest(BaseModel):
    patient_id: Optional[UUID] = None
    body: str = Field(min_length=1, max_length=2000)
    message_type: str = "text"  # text | preset | emergency
    priority: str = "normal"  # normal | urgent | emergency
    caretaker_id: Optional[UUID] = None


class AcknowledgeMessagesRequest(BaseModel):
    patient_id: UUID
    message_ids: Optional[List[UUID]] = None
    status: str = "read"  # delivered | read | acknowledged


def _serialize_message(msg: PatientMessage, attachments: List[MessageAttachment], sender_name: str = "") -> dict:
    return {
        "id": str(msg.id),
        "patient_id": str(msg.patient_id),
        "sender_id": str(msg.sender_id),
        "sender_name": sender_name,
        "caretaker_id": str(msg.caretaker_id) if msg.caretaker_id else None,
        "sender_role": msg.sender_role,
        "message_type": msg.message_type,
        "priority": msg.priority,
        "body": msg.body,
        "delivery_status": msg.delivery_status,
        "delivered_at": msg.delivered_at.isoformat() if msg.delivered_at else None,
        "read_at": msg.read_at.isoformat() if msg.read_at else None,
        "acknowledged_at": msg.acknowledged_at.isoformat() if msg.acknowledged_at else None,
        "created_at": msg.created_at.isoformat() if msg.created_at else None,
        "attachments": [
            {
                "id": str(a.id),
                "attachment_type": a.attachment_type,
                "filename": a.filename,
                "mime_type": a.mime_type,
                "size_bytes": a.size_bytes,
                "duration_seconds": a.duration_seconds,
                "download_url": f"/messages/attachments/{a.id}",
            }
            for a in attachments
        ],
    }


async def _accessible_patient_ids(db: AsyncSession, user: User) -> List[UUID]:
    if user.role == "patient":
        return [user.id]
    ids = set()
    links = (
        await db.execute(
            select(PatientCaretaker.patient_id).where(
                PatientCaretaker.caretaker_id == user.id,
                PatientCaretaker.status == "active",
            )
        )
    ).scalars().all()
    ids.update(links)
    profs = (
        await db.execute(
            select(PatientProfile.user_id).where(
                (PatientProfile.caregiver_id == user.id)
                | (PatientProfile.doctor_id == user.id)
            )
        )
    ).scalars().all()
    ids.update(profs)
    return list(ids)


async def _dispatch_message_notifications(
    db: AsyncSession,
    msg: PatientMessage,
    sender: User,
    patient_id: UUID,
    attachment_count: int = 0,
) -> int:
    """Create DB notifications + push live WebSocket events."""
    now = datetime.now(timezone.utc)
    preview = msg.body[:140]
    if attachment_count > 0:
        preview = f"{preview} ({attachment_count} attachment)" if preview else "New voice/image message"

    notified = 0
    if sender.role == "patient":
        targets = (
            [msg.caretaker_id]
            if msg.caretaker_id
            else await get_linked_caretakers(db, patient_id, escalation_level=2)
        )
        for cid in targets:
            db.add(
                CaretakerNotification(
                    caretaker_id=cid,
                    patient_id=patient_id,
                    category="sos" if msg.priority == "emergency" else "message",
                    priority="critical" if msg.priority == "emergency" else ("high" if msg.priority == "urgent" else "normal"),
                    title=f"Message from {sender.full_name or sender.username}",
                    body="Open Omega Caretaker to view this message securely." if msg.priority != "emergency" else preview,
                    resource_type="patient_message",
                    resource_id=str(msg.id),
                )
            )
            await notify_caretaker(
                str(cid),
                "patient_message",
                {
                    "patient_id": str(patient_id),
                    "patient_name": sender.full_name or sender.username,
                    "text": msg.body,
                    "priority": msg.priority,
                    "message_type": msg.message_type,
                    "message_id": str(msg.id),
                },
            )
            notified += 1
        if notified > 0:
            msg.delivery_status = "delivered"
            msg.delivered_at = now
        await db.commit()
    else:
        await notify_caretaker(
            str(patient_id),
            "caretaker_reply",
            {
                "patient_id": str(patient_id),
                "sender_name": sender.full_name or sender.username,
                "text": msg.body,
                "message_id": str(msg.id),
            },
        )
        msg.delivery_status = "delivered"
        msg.delivered_at = now
        await db.commit()
        notified = 1
    return notified


@router.get("/presets")
async def get_preset_messages():
    """Return predefined assistive communication messages."""
    return PRESET_MESSAGES


@router.post("/send")
async def send_message(
    req: SendMessageRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Send a text, preset, or emergency message between patient and caretaker."""
    target_patient_id = req.patient_id or current_user.id
    if current_user.role == "patient":
        target_patient_id = current_user.id
    else:
        if not req.patient_id:
            raise HTTPException(status_code=400, detail="patient_id is required for caretakers")
        await ensure_patient_access(db, current_user, target_patient_id)

    priority = req.priority if req.priority in ("normal", "urgent", "emergency") else "normal"
    msg_type = req.message_type if req.message_type in ("text", "preset", "emergency", "voice", "image") else "text"

    msg = PatientMessage(
        patient_id=target_patient_id,
        sender_id=current_user.id,
        caretaker_id=req.caretaker_id if current_user.role == "patient" else current_user.id,
        sender_role=current_user.role,
        message_type=msg_type,
        priority=priority,
        body=req.body.strip(),
        delivery_status="sent",
    )
    db.add(msg)
    await db.commit()
    await db.refresh(msg)

    notified = await _dispatch_message_notifications(db, msg, current_user, target_patient_id)
    await db.refresh(msg)
    await log_audit(
        db,
        action="patient_message_sent",
        actor_id=current_user.id,
        target_user_id=target_patient_id,
        resource_type="patient_message",
        resource_id=str(msg.id),
    )

    return {
        **_serialize_message(msg, [], current_user.full_name or current_user.username),
        "notified_recipients": notified,
    }


@router.post("/upload")
async def send_message_with_attachment(
    file: UploadFile = File(...),
    patient_id: Optional[str] = Form(default=None),
    body: str = Form(default=""),
    priority: str = Form(default="normal"),
    duration_seconds: Optional[float] = Form(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Upload a voice note or image attachment as a patient-caretaker message."""
    if current_user.role == "patient":
        target_patient_id = current_user.id
    else:
        if not patient_id:
            raise HTTPException(status_code=400, detail="patient_id is required for caretakers")
        try:
            target_patient_id = UUID(patient_id)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid patient_id")
        await ensure_patient_access(db, current_user, target_patient_id)

    orig_name = Path(file.filename or "attachment").name
    ext = Path(orig_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS.keys()))}",
        )
    attachment_type, canonical_mime = ALLOWED_EXTENSIONS[ext]

    content = await file.read()
    if len(content) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    if len(content) > MAX_ATTACHMENT_BYTES:
        raise HTTPException(status_code=413, detail="Attachment exceeds 10 MB limit")

    safe_name = f"{uuid.uuid4().hex}{ext}"
    dest = UPLOAD_DIR / safe_name
    dest.write_bytes(content)

    clean_body = body.strip() or ("Voice message" if attachment_type == "voice" else "Image attachment")
    msg = PatientMessage(
        patient_id=target_patient_id,
        sender_id=current_user.id,
        caretaker_id=current_user.id if current_user.role != "patient" else None,
        sender_role=current_user.role,
        message_type=attachment_type,
        priority=priority if priority in ("normal", "urgent", "emergency") else "normal",
        body=clean_body,
        delivery_status="sent",
    )
    db.add(msg)
    await db.flush()

    attachment = MessageAttachment(
        message_id=msg.id,
        patient_id=target_patient_id,
        attachment_type=attachment_type,
        filename=orig_name,
        stored_path=str(dest),
        mime_type=canonical_mime,
        size_bytes=len(content),
        duration_seconds=duration_seconds,
    )
    db.add(attachment)
    await db.commit()
    await db.refresh(msg)
    await db.refresh(attachment)

    notified = await _dispatch_message_notifications(
        db, msg, current_user, target_patient_id, attachment_count=1
    )
    await db.refresh(msg)
    return {
        **_serialize_message(msg, [attachment], current_user.full_name or current_user.username),
        "notified_recipients": notified,
    }


@router.get("/unread")
async def get_unread_counts(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return unread message counts grouped by patient plus total unread notifications."""
    patient_ids = await _accessible_patient_ids(db, current_user)
    by_patient: dict[str, int] = {}
    total_unread = 0

    if patient_ids:
        rows = (
            await db.execute(
                select(PatientMessage.patient_id, func.count(PatientMessage.id))
                .where(
                    PatientMessage.patient_id.in_(patient_ids),
                    PatientMessage.sender_id != current_user.id,
                    PatientMessage.read_at.is_(None),
                )
                .group_by(PatientMessage.patient_id)
            )
        ).all()
        for pid, count in rows:
            by_patient[str(pid)] = int(count)
            total_unread += int(count)

    unread_notifications = (
        await db.execute(
            select(func.count(CaretakerNotification.id)).where(
                CaretakerNotification.caretaker_id == current_user.id,
                CaretakerNotification.is_read.is_(False),
            )
        )
    ).scalar() or 0

    return {
        "total_unread_messages": total_unread,
        "by_patient": by_patient,
        "unread_notifications": int(unread_notifications),
    }


@router.get("/notifications")
async def list_notifications(
    limit: int = 40,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List recent persistent notifications for the authenticated user."""
    rows = (
        await db.execute(
            select(CaretakerNotification)
            .where(CaretakerNotification.caretaker_id == current_user.id)
            .order_by(desc(CaretakerNotification.created_at))
            .limit(min(limit, 100))
        )
    ).scalars().all()
    return [
        {
            "id": str(n.id),
            "patient_id": str(n.patient_id) if n.patient_id else None,
            "category": n.category,
            "priority": n.priority,
            "title": n.title,
            "body": n.body,
            "resource_type": n.resource_type,
            "resource_id": n.resource_id,
            "is_read": n.is_read,
            "created_at": n.created_at.isoformat() if n.created_at else None,
        }
        for n in rows
    ]


@router.post("/notifications/{notification_id}/read")
async def mark_notification_read(
    notification_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    row = (
        await db.execute(
            select(CaretakerNotification).where(
                CaretakerNotification.id == notification_id,
                CaretakerNotification.caretaker_id == current_user.id,
            )
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Notification not found")
    row.is_read = True
    row.read_at = datetime.now(timezone.utc)
    await db.commit()
    return {"status": "read"}


@router.post("/notifications/read-all")
async def mark_all_notifications_read(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rows = (
        await db.execute(
            select(CaretakerNotification).where(
                CaretakerNotification.caretaker_id == current_user.id,
                CaretakerNotification.is_read.is_(False),
            )
        )
    ).scalars().all()
    now = datetime.now(timezone.utc)
    for r in rows:
        r.is_read = True
        r.read_at = now
    await db.commit()
    return {"status": "ok", "updated": len(rows)}


@router.get("/attachments/{attachment_id}")
async def download_attachment(
    attachment_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Serve voice/image attachment only after JWT + RBAC authorization."""
    att = (
        await db.execute(select(MessageAttachment).where(MessageAttachment.id == attachment_id))
    ).scalar_one_or_none()
    if not att:
        raise HTTPException(status_code=404, detail="Attachment not found")
    await ensure_patient_access(db, current_user, att.patient_id)
    if not os.path.exists(att.stored_path):
        raise HTTPException(status_code=404, detail="Stored file not found")
    return FileResponse(att.stored_path, media_type=att.mime_type, filename=att.filename)


@router.post("/acknowledge")
async def acknowledge_messages(
    req: AcknowledgeMessagesRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Mark patient/caretaker messages as delivered, read, or acknowledged."""
    await ensure_patient_access(db, current_user, req.patient_id)
    stmt = select(PatientMessage).where(
        PatientMessage.patient_id == req.patient_id,
        PatientMessage.sender_id != current_user.id,
    )
    if req.message_ids:
        stmt = stmt.where(PatientMessage.id.in_(req.message_ids))

    rows = (await db.execute(stmt)).scalars().all()
    now = datetime.now(timezone.utc)
    updated = 0
    for msg in rows:
        if req.status == "delivered" and not msg.delivered_at:
            msg.delivery_status = "delivered"
            msg.delivered_at = now
            updated += 1
        elif req.status in ("read", "acknowledged"):
            if not msg.delivered_at:
                msg.delivered_at = now
            if not msg.read_at:
                msg.read_at = now
            msg.delivery_status = "read"
            if req.status == "acknowledged" and not msg.acknowledged_at:
                msg.acknowledged_at = now
            updated += 1
    await db.commit()

    # Notify counterparty so delivery/read ticks update live
    await notify_caretaker(
        str(req.patient_id),
        "message_status_updated",
        {"patient_id": str(req.patient_id), "status": req.status, "updated": updated},
    )
    return {"status": "ok", "updated": updated}


@router.get("/{patient_id}")
async def get_patient_messages(
    patient_id: UUID,
    limit: int = 100,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return full patient-caretaker message thread with attachment metadata."""
    await ensure_patient_access(db, current_user, patient_id)
    msgs = list(
        reversed(
            (
                await db.execute(
                    select(PatientMessage)
                    .where(PatientMessage.patient_id == patient_id)
                    .order_by(desc(PatientMessage.created_at))
                    .limit(min(limit, 300))
                )
            )
            .scalars()
            .all()
        )
    )
    if not msgs:
        return []

    msg_ids = [m.id for m in msgs]
    sender_ids = list({m.sender_id for m in msgs})
    atts = (
        await db.execute(select(MessageAttachment).where(MessageAttachment.message_id.in_(msg_ids)))
    ).scalars().all()
    att_map: dict[UUID, List[MessageAttachment]] = {}
    for a in atts:
        att_map.setdefault(a.message_id, []).append(a)

    senders = (await db.execute(select(User).where(User.id.in_(sender_ids)))).scalars().all()
    name_map = {s.id: (s.full_name or s.username) for s in senders}

    return [
        _serialize_message(m, att_map.get(m.id, []), name_map.get(m.sender_id, "User"))
        for m in msgs
    ]
