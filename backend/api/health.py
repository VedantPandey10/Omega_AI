"""HealthGuard API — Devices, Sensor Readings, Rule + ML Risk Engine, Alerts & Escalation."""

from datetime import datetime, timedelta, timezone
from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models.db_models import (
    DeviceRegistry,
    HealthAlert,
    HealthReading,
    PatientCaretaker,
    PatientProfile,
    User,
)
from models.schemas import (
    AlertActionRequest,
    AutoSosRequest,
    DeviceCreate,
    DeviceResponse,
    EmergencyTriggerRequest,
    HealthAlertResponse,
    HealthMLPredictRequest,
    HealthReadingCreate,
    HealthReadingResponse,
    MLInferenceRequest,
)
from services.auth_service import get_current_user
from services.health_analysis import (
    DEFAULT_THRESHOLDS,
    analyze_health_reading,
    merge_thresholds,
    run_ml_temporal_inference,
)
from services.health_ml_service import get_model_info, predict_health_severity
from services.notification_service import (
    create_and_notify_alert,
    notify_caretaker,
    record_alert_action,
)
from services.security import ensure_patient_access, log_audit

router = APIRouter(prefix="/health", tags=["HealthGuard"])


async def _get_accessible_patient_ids(db: AsyncSession, actor: User) -> List[UUID]:
    if actor.role == "patient":
        return [actor.id]

    ids = set()
    link_res = await db.execute(
        select(PatientCaretaker.patient_id).where(
            PatientCaretaker.caretaker_id == actor.id,
            PatientCaretaker.status == "active",
        )
    )
    for pid in link_res.scalars().all():
        ids.add(pid)

    prof_res = await db.execute(
        select(PatientProfile.user_id).where(
            (PatientProfile.caregiver_id == actor.id)
            | (PatientProfile.doctor_id == actor.id)
        )
    )
    for pid in prof_res.scalars().all():
        ids.add(pid)
    return list(ids)


@router.get("/thresholds")
async def get_default_thresholds(current_user: User = Depends(get_current_user)):
    """Return default illustrative physiological thresholds."""
    return {
        "thresholds": DEFAULT_THRESHOLDS,
        "note": (
            "Illustrative, clinician-configurable defaults only — not universal "
            "clinical criteria or diagnostic limits."
        ),
    }


@router.post("/readings", response_model=HealthReadingResponse)
async def ingest_health_reading(
    req: HealthReadingCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Ingest a sensor, manual, or simulated health reading, analyze it, and alert if abnormal.

    Manual entry of SpO2 and Heart Rate is restricted to authorized caretakers/doctors.
    Hardware sensor feeds (`source_type="sensor"`) remain permitted for connected devices.
    """
    patient_id = req.patient_id or current_user.id
    await ensure_patient_access(db, current_user, patient_id)

    if (
        req.source_type == "manual"
        and (req.heart_rate is not None or req.spo2 is not None)
        and current_user.role == "patient"
    ):
        raise HTTPException(
            status_code=403,
            detail="SpO2 and Heart Rate must be entered by an authorized caretaker in the Caretaker App.",
        )

    prof_res = await db.execute(
        select(PatientProfile).where(PatientProfile.user_id == patient_id)
    )
    profile = prof_res.scalar_one_or_none()
    custom_thresholds = profile.thresholds_json if profile else None

    reading_dict = req.model_dump()
    assessment = analyze_health_reading(reading_dict, custom_thresholds)
    ml_result = predict_health_severity(reading_dict)

    reading = HealthReading(
        patient_id=patient_id,
        device_id=req.device_id,
        heart_rate=req.heart_rate,
        spo2=req.spo2,
        body_temperature=req.body_temperature,
        respiratory_rate=req.respiratory_rate,
        eda_level=req.eda_level,
        movement_status=req.movement_status,
        fall_detected=req.fall_detected,
        facial_cue=req.facial_cue,
        source_type=req.source_type,
        data_quality=assessment["data_quality"],
        rule_level=assessment["rule_level"],
        condition_state=assessment["condition_state"],
        risk_score=ml_result.get("adversity_score") if ml_result.get("available") else assessment["risk_score"],
        abnormalities_json=assessment["abnormalities"],
        metadata_json={
            **(req.metadata_json or {}),
            "disclaimer": assessment["disclaimer"],
            "ml_assessment": ml_result,
        },
    )
    db.add(reading)

    if req.device_id:
        device = await db.get(DeviceRegistry, req.device_id)
        if device and device.patient_id == patient_id:
            device.last_seen = datetime.now(timezone.utc)
            device.status = "online"

    await db.commit()
    await db.refresh(reading)

    # Combine Layer-1 rule alert + standalone local ML severity classification
    effective_level = assessment["rule_level"]
    ml_cls = ml_result.get("classification")
    ml_pred = ml_result.get("prediction")
    is_ml_only = False
    if ml_result.get("available"):
        if ml_cls == "Severe" and effective_level != "red":
            effective_level = "red"
            is_ml_only = True
        elif ml_cls == "Doubtful" and effective_level == "green":
            effective_level = "yellow"
            is_ml_only = True

    if effective_level in ("yellow", "red"):
        is_sos = effective_level == "red"
        ml_category = ml_result.get("category") or ("Critical" if is_sos else "Abnormal")
        title = (
            "URGENT CARE NEEDED: Critical SpO2 / Heart Rate"
            if is_sos
            else "POTENTIAL EMERGENCY: Abnormal Vitals — May Need Doctor"
        )
        conditions = list(assessment["detected_conditions"])
        if ml_result.get("available") and ml_cls != "Normal":
            conditions.append(
                f"Local ML: {ml_category} ({ml_pred or ''}, adversity {ml_result.get('adversity_score')}/100)"
            )
        base_msg = ml_result.get("response_message") if ml_result.get("available") else (
            f"Detected: {', '.join(conditions)}."
        )
        precautions = ml_result.get("urgent_precautions") or []
        precaution_suffix = ""
        if is_sos and precautions:
            precaution_suffix = " Urgent steps: " + " | ".join(precautions[:4])
        msg = f"{base_msg}{precaution_suffix}"
        await create_and_notify_alert(
            db,
            patient_id=patient_id,
            reading_id=reading.id,
            level=effective_level,
            alert_type=(
                "fall_detected"
                if req.fall_detected
                else ("auto_sos_abnormality" if is_sos else "ml_doubtful_advisory")
            ),
            title=title,
            message=msg,
            detected_conditions=conditions,
            risk_score=ml_result.get("adversity_score") if ml_result.get("available") else assessment["risk_score"],
            is_predicted=is_ml_only,
            source_type="ml_pipeline" if is_ml_only else "rule_engine",
            status="confirmed" if is_sos else "triggered",
        )
    else:
        await notify_caretaker(
            str(patient_id),
            "reading_recorded",
            {"reading_id": str(reading.id), "rule_level": "green", "ml_classification": ml_cls},
        )

    resp = HealthReadingResponse.model_validate(reading)
    resp.ml_assessment = ml_result
    return resp


@router.get("/readings/{patient_id}", response_model=List[HealthReadingResponse])
async def get_health_readings(
    patient_id: UUID,
    hours: int = 24,
    limit: int = 100,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await ensure_patient_access(db, current_user, patient_id)
    since = datetime.now(timezone.utc) - timedelta(hours=max(1, min(hours, 24 * 30)))
    res = await db.execute(
        select(HealthReading)
        .where(
            HealthReading.patient_id == patient_id,
            HealthReading.recorded_at >= since,
        )
        .order_by(desc(HealthReading.recorded_at))
        .limit(min(limit, 500))
    )
    rows = list(reversed(res.scalars().all()))
    return [HealthReadingResponse.model_validate(r) for r in rows]


@router.get("/summary/{patient_id}")
async def get_health_summary(
    patient_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    await ensure_patient_access(db, current_user, patient_id)

    latest_res = await db.execute(
        select(HealthReading)
        .where(HealthReading.patient_id == patient_id)
        .order_by(desc(HealthReading.recorded_at))
        .limit(1)
    )
    latest = latest_res.scalar_one_or_none()

    alerts_res = await db.execute(
        select(HealthAlert)
        .where(HealthAlert.patient_id == patient_id)
        .order_by(desc(HealthAlert.created_at))
        .limit(10)
    )
    alerts = alerts_res.scalars().all()

    devices_res = await db.execute(
        select(DeviceRegistry).where(DeviceRegistry.patient_id == patient_id)
    )
    devices = devices_res.scalars().all()

    prof_res = await db.execute(
        select(PatientProfile).where(PatientProfile.user_id == patient_id)
    )
    profile = prof_res.scalar_one_or_none()

    return {
        "patient_id": str(patient_id),
        "latest_reading": HealthReadingResponse.model_validate(latest).model_dump() if latest else None,
        "condition_state": latest.condition_state if latest else "UNCERTAIN",
        "rule_level": latest.rule_level if latest else "green",
        "thresholds": merge_thresholds(profile.thresholds_json if profile else None),
        "active_devices": [DeviceResponse.model_validate(d).model_dump() for d in devices],
        "recent_alerts": [
            HealthAlertResponse.model_validate(a).model_dump() for a in alerts
        ],
        "open_alert_count": sum(
            1 for a in alerts if a.status in ("triggered", "confirmed", "escalated")
        ),
        "disclaimer": (
            "Measured readings and rule-based screening indicators only. "
            "Omega AI does not diagnose medical conditions."
        ),
    }


@router.get("/alerts", response_model=List[HealthAlertResponse])
async def list_alerts(
    status: Optional[str] = None,
    level: Optional[str] = None,
    limit: int = 100,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    patient_ids = await _get_accessible_patient_ids(db, current_user)
    if not patient_ids:
        return []

    query = select(HealthAlert).where(HealthAlert.patient_id.in_(patient_ids))
    if status:
        query = query.where(HealthAlert.status == status)
    if level:
        query = query.where(HealthAlert.level == level)
    query = query.order_by(desc(HealthAlert.created_at)).limit(min(limit, 200))

    rows = (await db.execute(query)).scalars().all()
    user_cache: dict[UUID, str] = {}
    out: List[HealthAlertResponse] = []
    for a in rows:
        if a.patient_id not in user_cache:
            u = await db.get(User, a.patient_id)
            user_cache[a.patient_id] = (u.full_name or u.username) if u else "Patient"
        resp = HealthAlertResponse.model_validate(a)
        resp.patient_name = user_cache[a.patient_id]
        out.append(resp)
    return out


@router.post("/alerts/emergency", response_model=HealthAlertResponse)
async def trigger_patient_emergency(
    req: EmergencyTriggerRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Explicit patient emergency trigger (TRIGGERED -> CONFIRMED)."""
    status_val = "confirmed" if req.confirmed else "triggered"
    alert = await create_and_notify_alert(
        db,
        patient_id=current_user.id,
        level="red",
        alert_type=req.alert_type,
        title="EMERGENCY ASSISTANCE REQUESTED",
        message=(
            f"{req.message} Contact the patient immediately. "
            "Do not wait for an app response before contacting emergency medical services."
        ),
        detected_conditions=[req.alert_type],
        risk_score=100.0,
        is_predicted=False,
        source_type="patient_emergency",
        status=status_val,
    )
    resp = HealthAlertResponse.model_validate(alert)
    resp.patient_name = current_user.full_name or current_user.username
    return resp


@router.post("/alerts/auto-sos", response_model=HealthAlertResponse)
async def trigger_auto_sos(
    req: AutoSosRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Instantaneous SOS triggered by continuous monitoring (heavy breathing, distress cues, or SOS gesture).

    Applies a 30-second server-side dedupe window per trigger_type so sustained frames
    do not flood caretakers with duplicate notifications.
    """
    cooldown_since = datetime.now(timezone.utc) - timedelta(seconds=30)
    existing = (
        await db.execute(
            select(HealthAlert)
            .where(
                HealthAlert.patient_id == current_user.id,
                HealthAlert.alert_type == req.trigger_type,
                HealthAlert.created_at >= cooldown_since,
                HealthAlert.status.in_(["triggered", "confirmed", "escalated"]),
            )
            .order_by(desc(HealthAlert.created_at))
            .limit(1)
        )
    ).scalar_one_or_none()
    if existing:
        resp = HealthAlertResponse.model_validate(existing)
        resp.patient_name = current_user.full_name or current_user.username
        return resp

    alert = await create_and_notify_alert(
        db,
        patient_id=current_user.id,
        level="red",
        alert_type=req.trigger_type,
        title=f"AUTO-SOS: {req.trigger_type.replace('_', ' ').upper()}",
        message=(
            f"{req.message} Immediate check-in required. "
            "Do not wait for an app response before contacting emergency medical services if needed."
        ),
        detected_conditions=req.detected_signals or [req.trigger_type],
        risk_score=95.0,
        is_predicted=req.source_type == "continuous_monitor",
        source_type=req.source_type,
        status="confirmed",
    )
    resp = HealthAlertResponse.model_validate(alert)
    resp.patient_name = current_user.full_name or current_user.username
    return resp


@router.post("/alerts/{alert_id}/{action}", response_model=HealthAlertResponse)
async def transition_alert(
    alert_id: UUID,
    action: str,
    req: AlertActionRequest = AlertActionRequest(),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if action not in ("acknowledge", "escalate", "resolve", "cancel"):
        raise HTTPException(status_code=400, detail="Unsupported alert action")

    alert = await db.get(HealthAlert, alert_id)
    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found")

    await ensure_patient_access(db, current_user, alert.patient_id)
    updated = await record_alert_action(
        db, alert=alert, actor=current_user, action=action, notes=req.notes
    )
    patient = await db.get(User, updated.patient_id)
    resp = HealthAlertResponse.model_validate(updated)
    resp.patient_name = (patient.full_name or patient.username) if patient else "Patient"
    return resp


@router.get("/ml/info")
async def get_local_ml_info(current_user: User = Depends(get_current_user)):
    """Return metadata and held-out evaluation metrics for the standalone local ML models."""
    return get_model_info()


@router.post("/ml/predict")
async def predict_local_ml(
    req: HealthMLPredictRequest,
    current_user: User = Depends(get_current_user),
):
    """Run standalone local scikit-learn classification (Normal/Doubtful/Severe) + adversity regression (0-100).

    Completely independent of Gemini and OpenAI.
    """
    return predict_health_severity(req.model_dump())


@router.post("/ml/infer")
async def infer_condition(
    req: MLInferenceRequest,
    current_user: User = Depends(get_current_user),
):
    """Run non-clinical ML temporal condition inference safely (returns UNCERTAIN when unvalidated)."""
    return run_ml_temporal_inference(req.samples, window_size=req.window_size)


@router.get("/devices", response_model=List[DeviceResponse])
async def list_devices(
    patient_id: Optional[UUID] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    target_id = patient_id or current_user.id
    await ensure_patient_access(db, current_user, target_id)
    res = await db.execute(
        select(DeviceRegistry).where(DeviceRegistry.patient_id == target_id)
    )
    return [DeviceResponse.model_validate(d) for d in res.scalars().all()]


@router.post("/devices", response_model=DeviceResponse)
async def register_device(
    req: DeviceCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    device = DeviceRegistry(
        patient_id=current_user.id,
        device_name=req.device_name,
        device_type=req.device_type,
        identifier=req.identifier,
        status=req.status,
        last_seen=datetime.now(timezone.utc),
        metadata_json=req.metadata_json,
    )
    db.add(device)
    await db.commit()
    await db.refresh(device)
    await log_audit(
        db,
        action="device_registered",
        actor_id=current_user.id,
        target_user_id=current_user.id,
        resource_type="device",
        resource_id=str(device.id),
    )
    return DeviceResponse.model_validate(device)


@router.delete("/devices/{device_id}")
async def delete_device(
    device_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    device = await db.get(DeviceRegistry, device_id)
    if not device:
        raise HTTPException(status_code=404, detail="Device not found")
    await ensure_patient_access(db, current_user, device.patient_id)
    await db.delete(device)
    await db.commit()
    return {"status": "deleted"}
