"""AI Medical Report Summarizer API — RBAC-protected upload, analysis & PDF export.

All uploaded medical documents are stored privately under backend/uploads/reports/
and served exclusively through authenticated, RBAC-checked endpoints.
"""

import os
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from api.websocket import notify_caretaker
from config import BASE_DIR
from database import get_db
from models.db_models import (
    CaretakerNotification,
    MedicalReport,
    MedicalSummary,
    User,
)
from services.auth_service import get_current_user
from services.notification_service import get_linked_caretakers
from services.report_service import (
    build_summary_pdf_bytes,
    extract_document_text,
    summarize_medical_report,
)
from services.security import ensure_patient_access, log_audit

router = APIRouter(prefix="/reports", tags=["Medical Reports"])

REPORTS_DIR = BASE_DIR / "uploads" / "reports"
REPORTS_DIR.mkdir(parents=True, exist_ok=True)

MAX_REPORT_BYTES = 15 * 1024 * 1024  # 15 MB
ALLOWED_REPORT_EXTS = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".txt": "text/plain",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}


class NotesUpdateRequest(BaseModel):
    caretaker_notes: str = Field(max_length=5000)


class CompareReportsRequest(BaseModel):
    report_id_a: UUID
    report_id_b: UUID


def _serialize_summary(s: MedicalSummary) -> dict:
    return {
        "id": str(s.id),
        "report_id": str(s.report_id),
        "patient_id": str(s.patient_id),
        "generated_by_provider": s.generated_by_provider,
        "structured_json": s.structured_json,
        "plain_language_explanation": s.plain_language_explanation,
        "caretaker_notes": s.caretaker_notes,
        "doctor_reviewed": s.doctor_reviewed,
        "doctor_reviewed_by": str(s.doctor_reviewed_by) if s.doctor_reviewed_by else None,
        "doctor_reviewed_at": s.doctor_reviewed_at.isoformat() if s.doctor_reviewed_at else None,
        "ai_generated": s.ai_generated,
        "created_at": s.created_at.isoformat() if s.created_at else None,
    }


def _serialize_report(r: MedicalReport, latest_summary: Optional[MedicalSummary] = None) -> dict:
    return {
        "id": str(r.id),
        "patient_id": str(r.patient_id),
        "uploaded_by": str(r.uploaded_by),
        "title": r.title,
        "report_type": r.report_type,
        "report_date": r.report_date,
        "original_filename": r.original_filename,
        "mime_type": r.mime_type,
        "size_bytes": r.size_bytes,
        "page_count": r.page_count,
        "extraction_method": r.extraction_method,
        "has_text": bool(r.extracted_text and r.extracted_text.strip()),
        "file_download_url": f"/reports/file/{r.id}",
        "created_at": r.created_at.isoformat() if r.created_at else None,
        "summary": _serialize_summary(latest_summary) if latest_summary else None,
    }


@router.post("/upload")
async def upload_medical_report(
    file: UploadFile = File(...),
    patient_id: str = Form(...),
    title: str = Form(...),
    report_type: str = Form(default="general"),
    report_date: Optional[str] = Form(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Upload a medical report, extract text/OCR, and generate a structured summary."""
    try:
        pid = UUID(patient_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid patient_id")
    await ensure_patient_access(db, current_user, pid)

    orig_name = Path(file.filename or "report").name
    ext = Path(orig_name).suffix.lower()
    if ext not in ALLOWED_REPORT_EXTS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(ALLOWED_REPORT_EXTS.keys()))}",
        )
    mime = ALLOWED_REPORT_EXTS[ext]

    content = await file.read()
    if len(content) == 0:
        raise HTTPException(status_code=400, detail="Uploaded report is empty")
    if len(content) > MAX_REPORT_BYTES:
        raise HTTPException(status_code=413, detail="Report exceeds 15 MB limit")

    dest = REPORTS_DIR / f"{uuid.uuid4().hex}{ext}"
    dest.write_bytes(content)

    extracted_text, page_count, extraction_method = await extract_document_text(str(dest), mime)
    structured, provider = await summarize_medical_report(
        extracted_text=extracted_text,
        title=title.strip(),
        report_type=report_type.strip() or "general",
        report_date=report_date,
    )

    report = MedicalReport(
        patient_id=pid,
        uploaded_by=current_user.id,
        title=title.strip(),
        report_type=report_type.strip() or "general",
        report_date=report_date,
        original_filename=orig_name,
        stored_path=str(dest),
        mime_type=mime,
        size_bytes=len(content),
        page_count=page_count,
        extraction_method=extraction_method,
        extracted_text=extracted_text[:50000] if extracted_text else None,
    )
    db.add(report)
    await db.flush()

    summary = MedicalSummary(
        report_id=report.id,
        patient_id=pid,
        generated_by_provider=provider,
        structured_json=structured,
        plain_language_explanation=str(structured.get("plain_language_explanation") or ""),
        ai_generated=bool(structured.get("ai_generated", provider == "ai_provider")),
    )
    db.add(summary)
    await db.commit()
    await db.refresh(report)
    await db.refresh(summary)

    # Notify linked caretakers (privacy-safe: no medical findings in push text!)
    caretakers = await get_linked_caretakers(db, pid, escalation_level=1)
    for cid in caretakers:
        if cid != current_user.id:
            db.add(
                CaretakerNotification(
                    caretaker_id=cid,
                    patient_id=pid,
                    category="report",
                    priority="normal",
                    title="New Medical Report Uploaded",
                    body="Open Omega Caretaker to review the structured summary securely.",
                    resource_type="medical_report",
                    resource_id=str(report.id),
                )
            )
            await notify_caretaker(
                str(cid),
                "report_uploaded",
                {"patient_id": str(pid), "report_id": str(report.id), "title": report.title},
            )
    await db.commit()

    await log_audit(
        db,
        action="medical_report_uploaded",
        actor_id=current_user.id,
        target_user_id=pid,
        resource_type="medical_report",
        resource_id=str(report.id),
        details={"filename": orig_name, "extraction_method": extraction_method, "provider": provider},
    )

    return _serialize_report(report, summary)


@router.get("/{patient_id}")
async def list_patient_reports(
    patient_id: UUID,
    q: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List and optionally search a patient's uploaded medical reports."""
    await ensure_patient_access(db, current_user, patient_id)
    rows = (
        await db.execute(
            select(MedicalReport)
            .where(MedicalReport.patient_id == patient_id)
            .order_by(desc(MedicalReport.created_at))
        )
    ).scalars().all()
    if q:
        needle = q.strip().lower()
        rows = [
            r for r in rows
            if needle in (r.title or "").lower()
            or needle in (r.report_type or "").lower()
            or needle in (r.original_filename or "").lower()
            or needle in (r.extracted_text or "").lower()
        ]

    if not rows:
        return []

    rids = [r.id for r in rows]
    sums = (
        await db.execute(
            select(MedicalSummary)
            .where(MedicalSummary.report_id.in_(rids))
            .order_by(desc(MedicalSummary.created_at))
        )
    ).scalars().all()
    sum_map: dict[UUID, MedicalSummary] = {}
    for s in sums:
        sum_map.setdefault(s.report_id, s)

    return [_serialize_report(r, sum_map.get(r.id)) for r in rows]


@router.get("/detail/{report_id}")
async def get_report_detail(
    report_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    report = (
        await db.execute(select(MedicalReport).where(MedicalReport.id == report_id))
    ).scalar_one_or_none()
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    await ensure_patient_access(db, current_user, report.patient_id)
    latest_sum = (
        await db.execute(
            select(MedicalSummary)
            .where(MedicalSummary.report_id == report.id)
            .order_by(desc(MedicalSummary.created_at))
            .limit(1)
        )
    ).scalar_one_or_none()
    data = _serialize_report(report, latest_sum)
    data["extracted_text_preview"] = (report.extracted_text or "")[:6000]
    return data


@router.get("/file/{report_id}")
async def download_original_report(
    report_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Download the original uploaded medical report (JWT + RBAC protected)."""
    report = (
        await db.execute(select(MedicalReport).where(MedicalReport.id == report_id))
    ).scalar_one_or_none()
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    await ensure_patient_access(db, current_user, report.patient_id)
    if not os.path.exists(report.stored_path):
        raise HTTPException(status_code=404, detail="Stored report file missing")
    return FileResponse(report.stored_path, media_type=report.mime_type, filename=report.original_filename)


@router.get("/summary/{summary_id}/pdf")
async def download_summary_pdf(
    summary_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Generate and download a formatted PDF version of the structured AI summary."""
    summary = (
        await db.execute(select(MedicalSummary).where(MedicalSummary.id == summary_id))
    ).scalar_one_or_none()
    if not summary:
        raise HTTPException(status_code=404, detail="Summary not found")
    await ensure_patient_access(db, current_user, summary.patient_id)

    report = (
        await db.execute(select(MedicalReport).where(MedicalReport.id == summary.report_id))
    ).scalar_one_or_none()
    patient = (
        await db.execute(select(User).where(User.id == summary.patient_id))
    ).scalar_one_or_none()

    pdf_bytes = build_summary_pdf_bytes(
        patient_name=(patient.full_name or patient.username) if patient else "Patient",
        report_title=report.title if report else "Medical Report",
        report_type=report.report_type if report else "general",
        report_date=report.report_date if report else None,
        summary=summary.structured_json or {},
        caretaker_notes=summary.caretaker_notes,
    )
    safe_filename = f"omega-summary-{str(summary.id)[:8]}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{safe_filename}"'},
    )


@router.patch("/summary/{summary_id}/notes")
async def update_summary_notes(
    summary_id: UUID,
    req: NotesUpdateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    summary = (
        await db.execute(select(MedicalSummary).where(MedicalSummary.id == summary_id))
    ).scalar_one_or_none()
    if not summary:
        raise HTTPException(status_code=404, detail="Summary not found")
    await ensure_patient_access(db, current_user, summary.patient_id)
    summary.caretaker_notes = req.caretaker_notes.strip()
    await db.commit()
    await db.refresh(summary)
    return _serialize_summary(summary)


@router.post("/summary/{summary_id}/review")
async def mark_summary_doctor_reviewed(
    summary_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role not in ("doctor", "caregiver"):
        raise HTTPException(status_code=403, detail="Only doctors or authorized caretakers can mark reviews")
    summary = (
        await db.execute(select(MedicalSummary).where(MedicalSummary.id == summary_id))
    ).scalar_one_or_none()
    if not summary:
        raise HTTPException(status_code=404, detail="Summary not found")
    await ensure_patient_access(db, current_user, summary.patient_id)
    summary.doctor_reviewed = True
    summary.doctor_reviewed_by = current_user.id
    summary.doctor_reviewed_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(summary)
    return _serialize_summary(summary)


@router.post("/compare")
async def compare_reports(
    req: CompareReportsRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Compare two reports belonging to the same authorized patient side-by-side."""
    ra = (await db.execute(select(MedicalReport).where(MedicalReport.id == req.report_id_a))).scalar_one_or_none()
    rb = (await db.execute(select(MedicalReport).where(MedicalReport.id == req.report_id_b))).scalar_one_or_none()
    if not ra or not rb:
        raise HTTPException(status_code=404, detail="One or both reports not found")
    if ra.patient_id != rb.patient_id:
        raise HTTPException(status_code=400, detail="Reports must belong to the same patient")
    await ensure_patient_access(db, current_user, ra.patient_id)

    sa = (
        await db.execute(
            select(MedicalSummary).where(MedicalSummary.report_id == ra.id).order_by(desc(MedicalSummary.created_at)).limit(1)
        )
    ).scalar_one_or_none()
    sb = (
        await db.execute(
            select(MedicalSummary).where(MedicalSummary.report_id == rb.id).order_by(desc(MedicalSummary.created_at)).limit(1)
        )
    ).scalar_one_or_none()

    ja = (sa.structured_json if sa else {}) or {}
    jb = (sb.structured_json if sb else {}) or {}
    return {
        "patient_id": str(ra.patient_id),
        "report_a": _serialize_report(ra, sa),
        "report_b": _serialize_report(rb, sb),
        "diff": {
            "abnormal_count_a": len(ja.get("abnormal_findings") or []),
            "abnormal_count_b": len(jb.get("abnormal_findings") or []),
            "medications_a": ja.get("medications") or [],
            "medications_b": jb.get("medications") or [],
            "conditions_a": ja.get("current_conditions") or [],
            "conditions_b": jb.get("current_conditions") or [],
        },
        "disclaimer": "Side-by-side comparison reflects extracted document contents only. Verify clinically with a healthcare professional.",
    }


@router.delete("/{report_id}")
async def delete_report(
    report_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    report = (
        await db.execute(select(MedicalReport).where(MedicalReport.id == report_id))
    ).scalar_one_or_none()
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    await ensure_patient_access(db, current_user, report.patient_id)
    stored_path = report.stored_path
    await db.delete(report)
    await db.commit()
    try:
        if stored_path and os.path.exists(stored_path):
            os.remove(stored_path)
    except OSError:
        pass
    await log_audit(
        db,
        action="medical_report_deleted",
        actor_id=current_user.id,
        target_user_id=report.patient_id,
        resource_type="medical_report",
        resource_id=str(report_id),
    )
    return {"status": "deleted"}
