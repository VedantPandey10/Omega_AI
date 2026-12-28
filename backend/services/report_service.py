"""AI Medical Report Extraction, Strict Non-Hallucination Summarization & PDF Export.

Extracts text from PDF (pypdf with page tags), DOCX (python-docx), TXT, and
images (Gemini multimodal vision OCR when GOOGLE_API_KEY is configured).
Never fabricates laboratory values, diagnoses, or medications.
"""

import asyncio
import io
import json
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from config import GEMINI_MODEL, GOOGLE_API_KEY
from services.ai_service import generate_json_response

DISCLAIMER = (
    "This summary is AI-generated from the uploaded medical document. "
    "It is not a medical diagnosis or a replacement for interpretation by a "
    "qualified healthcare professional. Always verify findings against the original report."
)


def _extract_pdf_text(file_path: str) -> Tuple[str, int, str]:
    from pypdf import PdfReader

    reader = PdfReader(file_path)
    pages: List[str] = []
    for idx, page in enumerate(reader.pages, start=1):
        txt = (page.extract_text() or "").strip()
        if txt:
            pages.append(f"[Page {idx}]\n{txt}")
    return "\n\n".join(pages), len(reader.pages), "pypdf"


def _extract_docx_text(file_path: str) -> Tuple[str, int, str]:
    import docx

    doc = docx.Document(file_path)
    blocks = [p.text.strip() for p in doc.paragraphs if p.text and p.text.strip()]
    for table in doc.tables:
        for row in table.rows:
            cells = [c.text.strip() for c in row.cells if c.text and c.text.strip()]
            if cells:
                blocks.append(" | ".join(cells))
    return "\n".join(blocks), 1, "docx"


def _extract_image_ocr_sync(file_path: str, mime_type: str) -> str:
    if not GOOGLE_API_KEY:
        return ""
    import google.generativeai as genai
    from google.api_core import retry as api_retry

    genai.configure(api_key=GOOGLE_API_KEY)
    model = genai.GenerativeModel(GEMINI_MODEL)
    img_bytes = Path(file_path).read_bytes()
    response = model.generate_content(
        [
            "Perform faithful OCR on this medical document image. "
            "Transcribe ONLY visible text, preserving numbers, units, reference ranges, and dates verbatim. "
            "Mark unreadable text as [unclear]. Do NOT interpret, summarize, or invent values.",
            {"mime_type": mime_type, "data": img_bytes},
        ],
        request_options={"timeout": 25, "retry": api_retry.Retry(predicate=lambda _: False)},
    )
    return (response.text or "").strip()


async def extract_document_text(file_path: str, mime_type: str) -> Tuple[str, int, str]:
    """Return (extracted_text, page_count, extraction_method)."""
    ext = Path(file_path).suffix.lower()
    if ext == ".pdf":
        text, pages, method = await asyncio.to_thread(_extract_pdf_text, file_path)
        if not text.strip():
            return "", pages, "scanned_pdf_no_ocr"
        return text, pages, method
    if ext == ".docx":
        return await asyncio.to_thread(_extract_docx_text, file_path)
    if ext == ".txt":
        return Path(file_path).read_text(encoding="utf-8", errors="replace"), 1, "text"
    if ext in (".jpg", ".jpeg", ".png", ".webp"):
        if not GOOGLE_API_KEY:
            return "", 1, "unavailable_no_ai_key"
        try:
            text = await asyncio.wait_for(
                asyncio.to_thread(_extract_image_ocr_sync, file_path, mime_type),
                timeout=28,
            )
            return text, 1, "gemini_ocr" if text else "unavailable"
        except Exception:
            return "", 1, "ocr_failed"
    return "", 1, "unsupported"


def _deterministic_fallback_summary(text: str, title: str, report_type: str, report_date: Optional[str]) -> Dict[str, Any]:
    """Conservative text-extraction summary when AI provider is offline/unavailable.

    Never fabricates values — strictly pulls matching lines verbatim.
    """
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    med_lines = [
        ln for ln in lines
        if re.search(r"\b(mg|mcg|ml|tablet|capsule|syrup|rx|medication|dose|dosage|daily|bid|tid)\b", ln, re.I)
    ][:12]
    allergy_lines = [
        ln for ln in lines if re.search(r"\b(allerg|nkda|no known drug)\b", ln, re.I)
    ][:8]
    abnormal_lines = [
        ln for ln in lines
        if re.search(r"\b(high|low|abnormal|elevated|critical|positive|flag|\*|\bH\b|\bL\b)\b", ln, re.I)
    ][:15]
    advice_lines = [
        ln for ln in lines
        if re.search(r"\b(advic|recommend|avoid|diet|rest|consult|instruction|care)\b", ln, re.I)
    ][:10]
    followup_lines = [
        ln for ln in lines
        if re.search(r"\b(follow[- ]?up|review|repeat|appointment|next visit|recheck)\b", ln, re.I)
    ][:8]

    return {
        "patient_information": {
            "name": "See original document" if not lines else "Not automatically extracted",
            "age": "Not documented",
            "report_date": report_date or "Not documented",
            "report_type": report_type,
            "title": title,
        },
        "medical_history": [],
        "current_conditions": [],
        "test_results": [],
        "abnormal_findings": [
            {"finding": ln, "value": "See original text", "reference_range": "See original", "page": "N/A"}
            for ln in abnormal_lines
        ],
        "medications": med_lines,
        "allergies": allergy_lines,
        "doctors_advice": advice_lines,
        "follow_up": followup_lines,
        "missing_information": [
            "Automated AI structuring was unavailable; please verify all sections directly against the extracted/original text."
        ],
        "plain_language_explanation": (
            f"Extracted {len(lines)} lines of text from '{title}'. "
            "Keyword-matched highlights are listed below without AI interpretation."
            if lines
            else "No readable text could be extracted from this file. Scanned PDFs/images require OCR with a configured AI vision key."
        ),
        "source_page_references": re.findall(r"\[Page \d+\]", text)[:20],
        "ai_generated": False,
        "disclaimer": DISCLAIMER,
    }


async def summarize_medical_report(
    extracted_text: str,
    title: str,
    report_type: str,
    report_date: Optional[str] = None,
) -> Tuple[Dict[str, Any], str]:
    """Generate a strict, traceable structured summary from extracted report text."""
    if not extracted_text.strip():
        return _deterministic_fallback_summary("", title, report_type, report_date), "unavailable"

    clipped = extracted_text[:18000]
    prompt = f"""Extract a strictly faithful structured JSON summary from this medical document.

CRITICAL RULES:
1. NEVER invent, guess, or extrapolate medical values, diagnoses, reference ranges, or medications.
2. Preserve exact numeric values, units, reference ranges, and dates verbatim from the text.
3. For every test result or abnormal finding, include the `[Page N]` reference if present, else `"N/A"`.
4. If a section is not mentioned in the document, return an empty list `[]` or `"Not documented"`.
5. Clearly list missing/unclear details in `missing_information`.
6. Write `plain_language_explanation` in simple, non-diagnostic language for a caretaker.

Return ONLY valid JSON with this exact schema:
{{
  "patient_information": {{"name": "", "age": "", "report_date": "{report_date or ''}", "report_type": "{report_type}", "title": "{title}"}},
  "medical_history": [],
  "current_conditions": [],
  "test_results": [{{"name": "", "value": "", "unit": "", "reference_range": "", "flag": "normal|high|low|abnormal|unknown", "page": ""}}],
  "abnormal_findings": [{{"finding": "", "value": "", "reference_range": "", "page": ""}}],
  "medications": [],
  "allergies": [],
  "doctors_advice": [],
  "follow_up": [],
  "missing_information": [],
  "plain_language_explanation": "",
  "source_page_references": []
}}

DOCUMENT TEXT:
{clipped}
"""
    ai_json = await generate_json_response(prompt)
    if isinstance(ai_json, dict) and "patient_information" in ai_json:
        ai_json.setdefault("disclaimer", DISCLAIMER)
        ai_json["ai_generated"] = True
        return ai_json, "ai_provider"

    return _deterministic_fallback_summary(extracted_text, title, report_type, report_date), "deterministic_fallback"


def build_summary_pdf_bytes(
    patient_name: str,
    report_title: str,
    report_type: str,
    report_date: Optional[str],
    summary: Dict[str, Any],
    caretaker_notes: Optional[str] = None,
) -> bytes:
    """Render a clean downloadable PDF summary using reportlab."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, title=f"Omega AI Summary - {report_title}")
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "OmegaTitle",
        parent=styles["Heading1"],
        textColor=colors.HexColor("#3f5222"),
        spaceAfter=8,
    )
    h2_style = ParagraphStyle(
        "OmegaH2",
        parent=styles["Heading3"],
        textColor=colors.HexColor("#1e231c"),
        spaceBefore=12,
        spaceAfter=4,
    )
    body_style = styles["BodyText"]

    def esc(val: Any) -> str:
        s = str(val if val is not None else "Not documented")
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    story: List[Any] = [
        Paragraph("OMEGA AI - MEDICAL REPORT SUMMARY", title_style),
        Paragraph(f"<b>Patient:</b> {esc(patient_name)}", body_style),
        Paragraph(f"<b>Report Title:</b> {esc(report_title)}", body_style),
        Paragraph(f"<b>Report Type:</b> {esc(report_type)} &nbsp;|&nbsp; <b>Date:</b> {esc(report_date or 'Not documented')}", body_style),
        Spacer(1, 10),
    ]

    if summary.get("plain_language_explanation"):
        story.append(Paragraph("1. Plain-Language Overview", h2_style))
        story.append(Paragraph(esc(summary.get("plain_language_explanation")), body_style))

    def add_list_section(heading: str, items: Any):
        story.append(Paragraph(heading, h2_style))
        if isinstance(items, list) and items:
            for item in items:
                story.append(Paragraph(f"&bull; {esc(item)}", body_style))
        else:
            story.append(Paragraph("Not documented in uploaded report.", body_style))

    abnormal = summary.get("abnormal_findings") or []
    story.append(Paragraph("2. Abnormal Findings (Flagged in Original Report)", h2_style))
    if abnormal:
        rows = [["Finding", "Value", "Reference Range", "Page"]]
        for f in abnormal:
            if isinstance(f, dict):
                rows.append([esc(f.get("finding")), esc(f.get("value")), esc(f.get("reference_range")), esc(f.get("page", "N/A"))])
            else:
                rows.append([esc(f), "-", "-", "N/A"])
        tbl = Table(rows, repeatRows=1)
        tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#fdecec")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#a12727")),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#d6dcd0")),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
        ]))
        story.append(tbl)
    else:
        story.append(Paragraph("No abnormal findings flagged in the extracted text.", body_style))

    results = summary.get("test_results") or []
    if results:
        story.append(Paragraph("3. Laboratory / Test Results", h2_style))
        rows = [["Test", "Value", "Unit", "Reference", "Flag", "Page"]]
        for r in results:
            if isinstance(r, dict):
                rows.append([
                    esc(r.get("name")), esc(r.get("value")), esc(r.get("unit")),
                    esc(r.get("reference_range")), esc(r.get("flag")), esc(r.get("page", "N/A")),
                ])
        tbl = Table(rows, repeatRows=1)
        tbl.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#edf2e4")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#3f5222")),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#d6dcd0")),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
        ]))
        story.append(tbl)

    add_list_section("4. Medical History", summary.get("medical_history"))
    add_list_section("5. Current Conditions", summary.get("current_conditions"))
    add_list_section("6. Medications", summary.get("medications"))
    add_list_section("7. Allergies", summary.get("allergies"))
    add_list_section("8. Doctor's Recommendations", summary.get("doctors_advice"))
    add_list_section("9. Follow-Up", summary.get("follow_up"))

    if caretaker_notes:
        story.append(Paragraph("10. Caretaker Notes", h2_style))
        story.append(Paragraph(esc(caretaker_notes), body_style))

    story.append(Spacer(1, 14))
    story.append(Paragraph(f"<b>AI Disclaimer:</b> {esc(summary.get('disclaimer') or DISCLAIMER)}", body_style))
    doc.build(story)
    return buf.getvalue()
