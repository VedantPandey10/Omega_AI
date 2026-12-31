"""Integration tests for Caretaker Upgrade modules:
  1. Patient-Caretaker Messaging (text, presets, voice attachments, read receipts, unread counts, RBAC)
  2. Instant Emergency SOS (zero AI delay, vitals snapshot, acknowledge, escalate, resolve)
  3. AI Medical Report Summarizer (PDF/TXT extraction, compare, notes, review, PDF export, RBAC)
  4. Consent-Gated Live Camera (consent check, session start/stop, view logs, unauthorized 403)
"""

import io
import os
import subprocess
import sys
import tempfile
from pathlib import Path

# If launched directly with the wrong venv (e.g., root .venv via IDE Play button),
# automatically re-run under backend/.venv with pytest.
if __name__ == "__main__":
    _repo_root = Path(__file__).resolve().parents[2]
    _backend_py = _repo_root / "backend" / ".venv" / "Scripts" / "python.exe"
    if _backend_py.exists() and Path(sys.executable).resolve() != _backend_py.resolve():
        raise SystemExit(
            subprocess.call([str(_backend_py), "-m", "pytest", str(Path(__file__).resolve()), "-v"])
        )

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
for path in (str(BACKEND_DIR), str(REPO_ROOT)):
    if path not in sys.path:
        sys.path.insert(0, path)

# Ensure isolated DB if this file is run standalone
if "sqlite" not in os.environ.get("DATABASE_URL", ""):
    _tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
    _tmp_db.close()
    os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{Path(_tmp_db.name).as_posix()}"
    os.environ["AUTO_SQLITE_FALLBACK"] = "false"
os.environ.setdefault("SECRET_KEY", "test-secret-key-for-omega-integration-suite-123456")
os.environ["GOOGLE_API_KEY"] = ""
os.environ["OPENAI_API_KEY"] = ""

import main  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(main.app) as c:
        yield c


def _reg(client: TestClient, username: str, role: str, full_name: str, phone: str = ""):
    r = client.post(
        "/auth/register",
        json={
            "username": username,
            "password": "TestPassword123!",
            "role": role,
            "full_name": full_name,
            "phone": phone or None,
        },
    )
    assert r.status_code in (200, 201), r.text
    data = r.json()
    return data["user"], {"Authorization": f"Bearer {data['access_token']}"}


def _make_sample_pdf(text: str) -> bytes:
    from reportlab.pdfgen import canvas

    buf = io.BytesIO()
    c = canvas.Canvas(buf)
    y = 750
    for line in text.splitlines():
        c.drawString(50, y, line)
        y -= 18
    c.save()
    return buf.getvalue()


def test_caretaker_upgrade_end_to_end_and_rbac(client: TestClient):
    patient, p_hdr = _reg(client, "upg_patient_1", "patient", "Test Patient One", "+15550101")
    caretaker, c_hdr = _reg(client, "upg_care_1", "caregiver", "Primary Caretaker")
    secondary, s_hdr = _reg(client, "upg_care_2", "caregiver", "Secondary Caretaker")
    stranger, x_hdr = _reg(client, "upg_stranger", "caregiver", "Unauthorized User")

    pid = patient["id"]

    # Link primary and secondary caretakers
    assert client.post("/caregiver/patients/link", json={"patient_username": "upg_patient_1", "relationship_role": "primary", "is_primary": True}, headers=c_hdr).status_code == 200
    assert client.post("/caregiver/patients/link", json={"patient_username": "upg_patient_1", "relationship_role": "secondary", "is_primary": False}, headers=s_hdr).status_code == 200

    # ── 1. Messaging + Attachments + Read Receipts + Unread Counts ──
    presets = client.get("/messages/presets")
    assert presets.status_code == 200
    assert len(presets.json()) >= 6

    msg_res = client.post(
        "/messages/send",
        json={"body": "I need water", "message_type": "preset", "priority": "normal"},
        headers=p_hdr,
    )
    assert msg_res.status_code == 200, msg_res.text
    assert msg_res.json()["delivery_status"] == "delivered"

    # Voice attachment upload & protected download
    upload_res = client.post(
        "/messages/upload",
        data={"body": "Voice note", "priority": "urgent"},
        files={"file": ("note.wav", b"RIFF0000WAVEfmt ", "audio/wav")},
        headers=p_hdr,
    )
    assert upload_res.status_code == 200, upload_res.text
    att_url = upload_res.json()["attachments"][0]["download_url"]
    assert client.get(att_url, headers=c_hdr).status_code == 200
    assert client.get(att_url, headers=x_hdr).status_code == 403

    # Unread count & read acknowledgement
    unread = client.get("/messages/unread", headers=c_hdr).json()
    assert unread["total_unread_messages"] >= 2

    ack = client.post("/messages/acknowledge", json={"patient_id": pid, "status": "read"}, headers=c_hdr)
    assert ack.status_code == 200
    assert client.get("/messages/unread", headers=c_hdr).json()["total_unread_messages"] == 0

    # Unauthorized caretaker blocked from reading messages
    assert client.get(f"/messages/{pid}", headers=x_hdr).status_code == 403

    # Caretaker reply
    reply = client.post("/messages/send", json={"patient_id": pid, "body": "Bringing water now"}, headers=c_hdr)
    assert reply.status_code == 200

    # ── 2. Instant SOS (zero AI delay) + Snapshot + Acknowledge + Escalate + Resolve ──
    # Patients cannot manually enter SpO2/HR — must be entered by authorized caretaker
    denied_manual = client.post(
        "/health/readings",
        json={"heart_rate": 118, "spo2": 91, "source_type": "manual"},
        headers=p_hdr,
    )
    assert denied_manual.status_code == 403

    caretaker_reading = client.post(
        "/health/readings",
        json={
            "patient_id": pid,
            "heart_rate": 118,
            "spo2": 91,
            "body_temperature": 38.4,
            "respiratory_rate": 26,
            "source_type": "manual",
        },
        headers=c_hdr,
    )
    assert caretaker_reading.status_code == 200, caretaker_reading.text
    sos_res = client.post(
        "/sos/trigger",
        json={"trigger_source": "manual_button", "message": "Need help urgently"},
        headers=p_hdr,
    )
    assert sos_res.status_code == 200, sos_res.text
    sos = sos_res.json()
    assert sos["event_code"].startswith("SOS-")
    assert sos["patient_phone"] == "+15550101"
    assert sos["latest_vitals_snapshot"]["heart_rate"] == 118

    sos_id = sos["id"]
    assert client.post(f"/sos/{sos_id}/acknowledge", headers=x_hdr).status_code == 403
    assert client.post(f"/sos/{sos_id}/acknowledge", headers=c_hdr).json()["status"] == "acknowledged"
    esc = client.post(f"/sos/{sos_id}/escalate", headers=c_hdr).json()
    assert esc["status"] == "escalated" and esc["escalation_level"] == 2
    assert client.post(f"/sos/{sos_id}/resolve", headers=s_hdr).json()["status"] == "resolved"

    # ── 3. Medical Report Summarizer (PDF + TXT + Compare + PDF Export + RBAC) ──
    pdf_bytes = _make_sample_pdf(
        "Blood Investigation Report\n"
        "Hemoglobin: 9.8 g/dL LOW\n"
        "Medication: Aspirin 75 mg daily\n"
        "Allergies: NKDA\n"
        "Doctor Advice: Rest and hydrate\n"
        "Follow-up: Repeat CBC in 2 weeks\n"
    )
    r1 = client.post(
        "/reports/upload",
        data={"patient_id": pid, "title": "CBC Panel Jan", "report_type": "blood_test", "report_date": "2026-12-01"},
        files={"file": ("cbc_jan.pdf", pdf_bytes, "application/pdf")},
        headers=c_hdr,
    )
    assert r1.status_code == 200, r1.text
    rep1 = r1.json()
    assert rep1["extraction_method"] == "pypdf"
    assert rep1["summary"]["id"]

    r2 = client.post(
        "/reports/upload",
        data={"patient_id": pid, "title": "Discharge Summary", "report_type": "discharge", "report_date": "2026-12-20"},
        files={"file": ("discharge.txt", b"Medication: Metformin 500 mg daily\nFollow-up: Clinic visit next month", "text/plain")},
        headers=c_hdr,
    )
    assert r2.status_code == 200, r2.text
    rep2 = r2.json()

    # Unauthorized user blocked from listing/downloading/exporting reports
    assert client.get(f"/reports/{pid}", headers=x_hdr).status_code == 403
    assert client.get(rep1["file_download_url"], headers=x_hdr).status_code == 403
    assert client.get(f"/reports/summary/{rep1['summary']['id']}/pdf", headers=x_hdr).status_code == 403

    # Search, notes, review, compare, PDF export
    found = client.get(f"/reports/{pid}?q=CBC", headers=c_hdr).json()
    assert len(found) == 1
    assert client.patch(f"/reports/summary/{rep1['summary']['id']}/notes", json={"caretaker_notes": "Check iron intake"}, headers=c_hdr).status_code == 200
    assert client.post(f"/reports/summary/{rep1['summary']['id']}/review", headers=c_hdr).json()["doctor_reviewed"] is True
    cmp_res = client.post("/reports/compare", json={"report_id_a": rep1["id"], "report_id_b": rep2["id"]}, headers=c_hdr)
    assert cmp_res.status_code == 200 and "diff" in cmp_res.json()

    pdf_out = client.get(f"/reports/summary/{rep1['summary']['id']}/pdf", headers=c_hdr)
    assert pdf_out.status_code == 200
    assert pdf_out.content.startswith(b"%PDF-")

    # ── 4. Consent-Gated Live Camera + Audit Logs + Unauthorized 403 ──
    # Cannot start without explicit consent
    assert client.post("/camera/session/start", json={"consent_confirmed": False}, headers=p_hdr).status_code == 400
    assert client.post("/camera/session/start", json={"consent_confirmed": True}, headers=c_hdr).status_code == 403

    started = client.post("/camera/session/start", json={"consent_confirmed": True}, headers=p_hdr)
    assert started.status_code == 200 and started.json()["recording"] is False

    assert client.get(f"/camera/status/{pid}", headers=x_hdr).status_code == 403
    assert client.post(f"/camera/view/{pid}/start", headers=x_hdr).status_code == 403

    assert client.post(f"/camera/view/{pid}/start", headers=c_hdr).status_code == 200
    assert client.post(f"/camera/view/{pid}/stop", headers=c_hdr).status_code == 200
    assert client.post("/camera/session/stop", json={}, headers=p_hdr).status_code == 200

    # Caretaker monitoring control switch (RBAC + transparent patient consent preserved)
    assert client.post(f"/camera/monitoring-control/{pid}", json={"enabled": False}, headers=p_hdr).status_code == 403
    assert client.post(f"/camera/monitoring-control/{pid}", json={"enabled": False}, headers=x_hdr).status_code == 403
    ctrl_off = client.post(f"/camera/monitoring-control/{pid}", json={"enabled": False}, headers=c_hdr)
    assert ctrl_off.status_code == 200 and ctrl_off.json()["consent_monitoring"] is False
    assert client.get(f"/camera/status/{pid}", headers=c_hdr).json()["consent_monitoring"] is False
    ctrl_on = client.post(f"/camera/monitoring-control/{pid}", json={"enabled": True}, headers=c_hdr)
    assert ctrl_on.status_code == 200 and ctrl_on.json()["consent_monitoring"] is True

    logs = client.get(f"/camera/logs/{pid}", headers=c_hdr).json()
    actions = {l["action"] for l in logs}
    assert {"start", "view_start", "view_stop", "stop", "denied", "monitoring_paused", "monitoring_enabled"}.issubset(actions)


if __name__ == "__main__":
    raise SystemExit(pytest.main([str(Path(__file__).resolve()), "-v"]))
