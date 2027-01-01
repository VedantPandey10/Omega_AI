"""Integration tests for Omega AI v2.1 backend.

Uses an isolated temporary SQLite database so tests run cleanly without PostgreSQL
or external AI API calls.
"""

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

# Isolate DB & auth secret for tests BEFORE importing app modules
_tmp_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp_db.close()
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{Path(_tmp_db.name).as_posix()}"
os.environ["AUTO_SQLITE_FALLBACK"] = "false"
os.environ["SECRET_KEY"] = "test-secret-key-for-omega-integration-suite-123456"
os.environ["GOOGLE_API_KEY"] = ""
os.environ["OPENAI_API_KEY"] = ""

import main  # noqa: E402
from services.health_analysis import analyze_health_reading, run_ml_temporal_inference  # noqa: E402
from services.notification_service import build_privacy_safe_push_payload  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(main.app) as c:
        yield c
    try:
        os.unlink(_tmp_db.name)
    except OSError:
        pass


def _register(client: TestClient, username: str, role: str, full_name: str):
    res = client.post(
        "/api/auth/register",
        json={
            "username": username,
            "password": "StrongPassword123!",
            "full_name": full_name,
            "role": role,
        },
    )
    assert res.status_code == 200, res.text
    return res.json()


def test_healthz(client: TestClient):
    res = client.get("/healthz")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["database"] == "sqlite"


def test_rule_based_health_analysis():
    normal = analyze_health_reading(
        {"heart_rate": 72, "spo2": 98, "body_temperature": 36.7, "respiratory_rate": 16}
    )
    assert normal["rule_level"] == "green"
    assert normal["condition_state"] == "GOOD"

    critical = analyze_health_reading(
        {"heart_rate": 128, "spo2": 90, "body_temperature": 38.9, "respiratory_rate": 28, "eda_level": 82}
    )
    assert critical["rule_level"] == "red"
    assert critical["condition_state"] == "CRITICAL"
    assert len(critical["abnormalities"]) >= 4

    fall = analyze_health_reading({"fall_detected": True})
    assert fall["rule_level"] == "red"

    empty = analyze_health_reading({})
    assert empty["condition_state"] == "UNCERTAIN"

    # Combined elevated sweat/EDA + elevated HR/RR escalates straight to RED Auto-SOS
    stress_combo = analyze_health_reading({"eda_level": 68, "heart_rate": 108})
    assert stress_combo["rule_level"] == "red"
    assert stress_combo["auto_sos"] is True


def test_ml_pipeline_returns_uncertain_without_validated_model():
    res = run_ml_temporal_inference([], window_size=3)
    assert res["status"] == "UNCERTAIN"
    assert res["is_predicted"] is True


def test_full_patient_caretaker_workflow(client: TestClient):
    # 1. Register patient, primary caretaker, and unlinked stranger
    patient = _register(client, "alice_patient", "patient", "Alice P.")
    caretaker = _register(client, "bob_caretaker", "caregiver", "Bob C.")
    stranger = _register(client, "eve_stranger", "caregiver", "Eve S.")

    p_hdr = {"Authorization": f"Bearer {patient['access_token']}"}
    c_hdr = {"Authorization": f"Bearer {caretaker['access_token']}"}
    s_hdr = {"Authorization": f"Bearer {stranger['access_token']}"}
    patient_id = patient["user"]["id"]

    # 2. Refresh token flow works (UUID conversion bug fixed)
    ref = client.post("/api/auth/refresh", json={"refresh_token": patient["refresh_token"]})
    assert ref.status_code == 200, ref.text
    assert ref.json()["user"]["username"] == "alice_patient"

    # 3. Unlinked caretaker is denied access (RBAC)
    denied = client.get(f"/api/health/summary/{patient_id}", headers=s_hdr)
    assert denied.status_code == 403
    denied_conv = client.get(f"/api/caregiver/conversations/{patient_id}", headers=s_hdr)
    assert denied_conv.status_code == 403

    # 4. Auto-generated PAT-/CARE-xxxxYear IDs & link by Patient ID (case-insensitive)
    import re
    from datetime import datetime, timezone
    yr = datetime.now(timezone.utc).year
    pat_code = patient["user"]["user_code"]
    care_code = caretaker["user"]["user_code"]
    assert pat_code and re.match(rf"^PAT-\d{{4}}{yr}$", pat_code), pat_code
    assert care_code and re.match(rf"^CARE-\d{{4}}{yr}$", care_code), care_code

    link = client.post(
        "/api/caregiver/patients/link",
        headers=c_hdr,
        json={"patient_code": pat_code.lower(), "relationship_role": "primary", "is_primary": True},
    )
    assert link.status_code == 200, link.text
    assert link.json()["patient_code"] == pat_code

    # 4b. Profile editing updates name/phone/email/address while keeping user_code immutable
    upd = client.put(
        "/api/auth/me",
        headers=p_hdr,
        json={
            "full_name": "Alice Updated",
            "phone": "+919999900000",
            "email": "alice@example.com",
            "address": "42 Care Lane",
            "user_code": "PAT-99999999",
            "role": "doctor",
        },
    )
    assert upd.status_code == 200, upd.text
    ub = upd.json()
    assert ub["full_name"] == "Alice Updated"
    assert ub["phone"] == "+919999900000"
    assert ub["email"] == "alice@example.com"
    assert ub["address"] == "42 Care Lane"
    assert ub["user_code"] == pat_code  # Immutable!
    assert ub["role"] == "patient"       # Immutable!

    # 4c. Separate `patients` and `caretakers` tables stay strictly isolated and synced
    import asyncio
    from sqlalchemy import select
    from database.connection import get_session_maker
    from models.db_models import CaretakerAccount, PatientAccount

    async def _verify_role_tables():
        async with get_session_maker()() as s:
            pat_rows = (await s.execute(select(PatientAccount))).scalars().all()
            care_rows = (await s.execute(select(CaretakerAccount))).scalars().all()
            return pat_rows, care_rows

    pat_rows, care_rows = asyncio.run(_verify_role_tables())
    pat_by_user = {
        str(p.username): {
            "patient_code": str(p.patient_code),
            "full_name": None if p.full_name is None else str(p.full_name),
            "phone": None if p.phone is None else str(p.phone),
            "email": None if p.email is None else str(p.email),
            "address": None if p.address is None else str(p.address),
        }
        for p in pat_rows
    }
    care_by_user = {str(c.username): str(c.caretaker_code) for c in care_rows}

    assert "alice_patient" in pat_by_user
    assert "bob_caretaker" not in pat_by_user
    assert "eve_stranger" not in pat_by_user
    assert "bob_caretaker" in care_by_user
    assert "eve_stranger" in care_by_user
    assert "alice_patient" not in care_by_user

    alice_pat = pat_by_user["alice_patient"]
    assert alice_pat["patient_code"] == pat_code
    assert alice_pat["full_name"] == "Alice Updated"
    assert alice_pat["phone"] == "+919999900000"
    assert alice_pat["email"] == "alice@example.com"
    assert alice_pat["address"] == "42 Care Lane"

    assert care_by_user["bob_caretaker"] == care_code

    # 5. Chat session creation, message persistence, prediction fallback, and deletion
    sess = client.post("/api/chat/sessions", headers=p_hdr, json={"title": "Morning Check"})
    assert sess.status_code == 200
    session_id = sess.json()["id"]

    chat_res = client.post(
        "/api/chat/",
        headers=p_hdr,
        json={"text": "I need water please", "session_id": session_id, "source": "quick_phrase"},
    )
    assert chat_res.status_code == 200
    assert chat_res.json()["session_id"] == session_id

    hist = client.get(f"/api/chat/history?session_id={session_id}", headers=p_hdr)
    assert hist.status_code == 200
    assert len(hist.json()) == 2

    pred = client.post("/api/chat/predict", headers=p_hdr, json={"partial_text": "I need"})
    assert pred.status_code == 200
    assert "water" in pred.json()["words"]

    # 6. Gesture logging
    g = client.post(
        "/api/vision/gestures",
        headers=p_hdr,
        json={"gesture": "open_palm", "interpreted_command": "activate_assistant", "confirmed": True},
    )
    assert g.status_code == 200
    assert len(client.get("/api/vision/gestures", headers=p_hdr).json()) == 1

    # 7. Settings & emergency contacts CRUD
    st = client.put("/api/settings", headers=p_hdr, json={"dwell_time_ms": 900, "high_contrast": True})
    assert st.status_code == 200
    assert st.json()["dwell_time_ms"] == 900

    ec = client.post(
        "/api/resources/emergency-contacts",
        headers=p_hdr,
        json={"name": "Bob Caretaker", "phone": "555-0100", "relationship_type": "primary", "is_primary": True},
    )
    assert ec.status_code == 200

    # 8. Critical HealthGuard reading creates Red alert automatically
    reading = client.post(
        "/api/health/readings",
        headers=p_hdr,
        json={
            "heart_rate": 126,
            "spo2": 89,
            "body_temperature": 38.8,
            "respiratory_rate": 29,
            "eda_level": 78,
            "movement_status": "restless",
            "source_type": "sensor",
        },
    )
    assert reading.status_code == 200
    assert reading.json()["rule_level"] == "red"
    assert reading.json()["condition_state"] == "CRITICAL"

    # 9. Caretaker dashboard & alert center reflect live data
    dash = client.get("/api/caregiver/dashboard", headers=c_hdr)
    assert dash.status_code == 200
    assert dash.json()["kpis"]["total_patients"] == 1
    assert dash.json()["kpis"]["critical_alerts"] >= 1

    alerts = client.get("/api/health/alerts", headers=c_hdr).json()
    assert len(alerts) >= 1
    alert_id = alerts[0]["id"]

    # Acknowledge -> Escalate -> Resolve lifecycle
    ack = client.post(f"/api/health/alerts/{alert_id}/acknowledge", headers=c_hdr, json={"notes": "Calling patient"})
    assert ack.status_code == 200
    assert ack.json()["status"] == "acknowledged"

    esc = client.post(f"/api/health/alerts/{alert_id}/escalate", headers=c_hdr)
    assert esc.status_code == 200
    assert esc.json()["status"] == "escalated"
    assert esc.json()["escalation_level"] >= 2

    resv = client.post(f"/api/health/alerts/{alert_id}/resolve", headers=c_hdr, json={"notes": "Patient stable"})
    assert resv.status_code == 200
    assert resv.json()["status"] == "resolved"

    # 10. Explicit patient emergency trigger
    em = client.post(
        "/api/health/alerts/emergency",
        headers=p_hdr,
        json={"message": "Need help immediately", "confirmed": True},
    )
    assert em.status_code == 200
    assert em.json()["level"] == "red"
    assert em.json()["requires_emergency_services"] is True

    # 10b. Continuous monitoring Auto-SOS endpoint (deduplicated within 30s)
    sos1 = client.post(
        "/api/health/alerts/auto-sos",
        headers=p_hdr,
        json={
            "trigger_type": "heavy_breathing_cue",
            "message": "Sustained heavy breathing cue detected.",
            "detected_signals": ["Open-mouth & rapid breathing motion"],
        },
    )
    assert sos1.status_code == 200
    assert sos1.json()["level"] == "red"
    assert sos1.json()["status"] == "confirmed"
    sos2 = client.post(
        "/api/health/alerts/auto-sos",
        headers=p_hdr,
        json={
            "trigger_type": "heavy_breathing_cue",
            "message": "Repeated frame cue.",
            "detected_signals": ["Open-mouth & rapid breathing motion"],
        },
    )
    assert sos2.status_code == 200
    assert sos2.json()["id"] == sos1.json()["id"]

    # 11. Caregiver note persistence
    note = client.post(
        f"/api/caregiver/notes/{patient_id}",
        headers=c_hdr,
        json={"content": "Checked pulse oximeter sensor fit."},
    )
    assert note.status_code == 200
    assert len(client.get(f"/api/caregiver/notes/{patient_id}", headers=c_hdr).json()) == 1

    # 11b. Direct Patient <-> Caretaker messaging (hands-free path)
    dm = client.post(
        "/api/caregiver/message",
        headers=p_hdr,
        json={"text": "I need water", "priority": "urgent"},
    )
    assert dm.status_code == 200
    assert dm.json()["status"] == "delivered"
    assert dm.json()["notified_caretakers"] == 1

    rep = client.post(
        f"/api/caregiver/message/{patient_id}",
        headers=c_hdr,
        json={"text": "Bringing water right now"},
    )
    assert rep.status_code == 200
    assert rep.json()["status"] == "sent"

    # 12. Privacy-safe push notification excludes raw numeric vitals
    import uuid
    from datetime import datetime, timezone
    from models.db_models import HealthAlert
    payload = build_privacy_safe_push_payload(
        HealthAlert(
            id=uuid.uuid4(),
            level="red",
            severity="critical",
            requires_emergency_services=True,
            created_at=datetime.now(timezone.utc),
        )
    )
    assert "89" not in payload["body"]
    assert "126" not in payload["body"]
    assert payload["requires_auth"] is True
    assert "emergency medical services" in payload["body"].lower()


def test_standalone_local_ml_classification_and_regression(client: TestClient):
    """Verify standalone local ML works without Gemini/OpenAI and matches exact label/prediction contract."""
    acct = _register(client, "ml_tester", "patient", "ML Tester")
    hdr = {"Authorization": f"Bearer {acct['access_token']}"}

    info = client.get("/api/health/ml/info", headers=hdr)
    assert info.status_code == 200, info.text
    assert info.json()["available"] is True
    assert info.json()["external_ai_dependency"] is False

    normal = client.post(
        "/api/health/ml/predict",
        headers=hdr,
        json={
            "heart_rate": 72,
            "spo2": 99,
            "body_temperature": 36.7,
            "respiratory_rate": 15,
            "eda_level": 24,
            "movement_status": "normal",
            "fall_detected": False,
        },
    )
    assert normal.status_code == 200
    nb = normal.json()
    assert nb["classification"] == "Normal"
    assert nb["category"] == "Normal"
    assert nb["prediction"] is None
    assert nb["response_message"]
    assert nb["urgent_precautions"] == []
    assert 0.0 <= nb["adversity_score"] < 30.0
    assert nb["external_ai_dependency"] is False

    doubtful = client.post(
        "/api/health/ml/predict",
        headers=hdr,
        json={
            "heart_rate": 106,
            "spo2": 93.5,
            "body_temperature": 37.9,
            "respiratory_rate": 22,
            "eda_level": 60,
            "movement_status": "restless",
            "fall_detected": False,
        },
    )
    assert doubtful.status_code == 200
    db = doubtful.json()
    assert db["classification"] == "Doubtful"
    assert db["category"] == "Abnormal"
    assert db["prediction"] == "May need doctor"
    assert "potential emergency" in db["response_message"].lower()

    severe = client.post(
        "/api/health/ml/predict",
        headers=hdr,
        json={
            "heart_rate": 136,
            "spo2": 87,
            "body_temperature": 39.2,
            "respiratory_rate": 31,
            "eda_level": 88,
            "movement_status": "restless",
            "fall_detected": False,
        },
    )
    assert severe.status_code == 200
    sb = severe.json()
    assert sb["classification"] == "Severe"
    assert sb["category"] == "Critical"
    assert sb["prediction"] == "Urgent need"
    assert len(sb["urgent_precautions"]) >= 4
    assert sb["adversity_score"] >= 55.0


def test_supabase_url_normalization():
    from database.connection import normalize_async_database_url

    url, args = normalize_async_database_url(
        "postgres://postgres.wtszdtpzkuxvcagjhdfb:secret@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require&pgbouncer=true"
    )
    assert url.startswith("postgresql+asyncpg://")
    assert "sslmode=" not in url
    assert "pgbouncer=" not in url
    assert "ssl" in args
    assert args["statement_cache_size"] == 0
    assert args["prepared_statement_cache_size"] == 0

    local_url, local_args = normalize_async_database_url(
        "postgresql+asyncpg://postgres:postgres@localhost:5432/omega"
    )
    assert local_url == "postgresql+asyncpg://postgres:postgres@localhost:5432/omega"
    assert "statement_cache_size" not in local_args


if __name__ == "__main__":
    raise SystemExit(pytest.main([str(Path(__file__).resolve()), "-v"]))
