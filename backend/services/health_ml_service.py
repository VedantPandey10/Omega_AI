"""Standalone Local ML Inference Service for Omega AI Health Severity & Adversity.

100% independent of Gemini and OpenAI — executes local scikit-learn artifacts
saved under `ml/models/omega-health-ml-v1.0.0/`.

Classification output: "Normal" | "Doubtful" | "Severe"
Regression output:     adversity_score (0.0 - 100.0)
Prediction output:
  - Normal   -> None (no prediction)
  - Doubtful -> "May need doctor"
  - Severe   -> "Urgent need"
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Dict, Optional

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

MODEL_VERSION = "omega-health-ml-v1.0.0"
MODEL_DIR = REPO_ROOT / "ml" / "models" / MODEL_VERSION

FEATURE_NAMES = [
    "heart_rate",
    "spo2",
    "body_temperature",
    "respiratory_rate",
    "eda_level",
    "fall_detected",
    "movement_code",
    "mouth_open_cue",
    "breath_motion_cue",
    "stress_cue",
]

MOVEMENT_MAP = {
    "normal": 0.0,
    "minimal": 1.0,
    "restless": 2.0,
    "immobile": 3.0,
}

# Neutral baseline defaults used only when a specific optional sensor is omitted
NEUTRAL_DEFAULTS = {
    "heart_rate": 74.0,
    "spo2": 98.0,
    "body_temperature": 36.7,
    "respiratory_rate": 16.0,
    "eda_level": 28.0,
    "fall_detected": 0.0,
    "movement_code": 0.0,
    "mouth_open_cue": 15.0,
    "breath_motion_cue": 15.0,
    "stress_cue": 15.0,
}

CLASSES = ["Normal", "Doubtful", "Severe"]

_CACHE: dict[str, Any] = {"loaded": False}


CATEGORY_MAP = {
    "Normal": "Normal",
    "Doubtful": "Abnormal",
    "Severe": "Critical",
}

COLOR_MAP = {
    "Normal": "green",
    "Abnormal": "yellow",
    "Critical": "red",
}


def prediction_for_class(label: str) -> Optional[str]:
    if label == "Doubtful":
        return "May need doctor"
    if label == "Severe":
        return "Urgent need"
    return None


def build_ml_guidance(
    classification: str,
    values: Dict[str, float],
    missing_fields: list[str],
) -> Dict[str, Any]:
    """Generate clear, non-diagnostic caretaker responses & urgent precautions from ML output.

    100% deterministic local clinical-safety guidance — zero Gemini/OpenAI dependency.
    """
    category = CATEGORY_MAP.get(classification, "Normal")
    color = COLOR_MAP.get(category, "green")

    hr = values.get("heart_rate") if "heart_rate" not in missing_fields else None
    spo2 = values.get("spo2") if "spo2" not in missing_fields else None
    temp = values.get("body_temperature") if "body_temperature" not in missing_fields else None
    rr = values.get("respiratory_rate") if "respiratory_rate" not in missing_fields else None

    flags: list[str] = []
    if spo2 is not None:
        if spo2 < 90:
            flags.append(f"Critically low SpO2 ({spo2:.1f}%)")
        elif spo2 < 95:
            flags.append(f"Low SpO2 ({spo2:.1f}%)")
    if hr is not None:
        if hr >= 120:
            flags.append(f"Severely elevated Heart Rate ({hr:.0f} BPM)")
        elif hr > 100:
            flags.append(f"Elevated Heart Rate ({hr:.0f} BPM)")
        elif hr < 45:
            flags.append(f"Critically low Heart Rate ({hr:.0f} BPM)")
        elif hr < 55:
            flags.append(f"Low Heart Rate ({hr:.0f} BPM)")
    if temp is not None:
        if temp >= 39.0:
            flags.append(f"High fever ({temp:.1f}°C)")
        elif temp >= 37.8:
            flags.append(f"Elevated temperature ({temp:.1f}°C)")
        elif temp <= 35.5:
            flags.append(f"Low body temperature ({temp:.1f}°C)")
    if rr is not None:
        if rr >= 26:
            flags.append(f"Rapid breathing ({rr:.0f}/min)")
        elif rr > 20:
            flags.append(f"Slightly fast breathing ({rr:.0f}/min)")
        elif rr < 10:
            flags.append(f"Slow breathing ({rr:.0f}/min)")

    if category == "Normal":
        return {
            "category": "Normal",
            "severity_color": color,
            "vital_flags": flags,
            "response_message": (
                "Measured SpO2 and Heart Rate are within typical resting ranges. "
                "Continue routine monitoring and keep logging readings as scheduled."
            ),
            "recommended_actions": [
                "No urgent action required.",
                "Continue regular scheduled SpO2 & Heart Rate checks.",
                "Ensure the patient remains comfortable and hydrated.",
            ],
            "urgent_precautions": [],
        }

    if category == "Abnormal":
        flag_note = f" ({', '.join(flags)})" if flags else ""
        return {
            "category": "Abnormal",
            "severity_color": color,
            "vital_flags": flags,
            "response_message": (
                f"Potential emergency: abnormal SpO2 / Heart Rate pattern detected{flag_note}. "
                "May need doctor review — check on the patient and re-measure closely."
            ),
            "recommended_actions": [
                "Re-check SpO2 and Heart Rate after 2–3 minutes with the patient resting calmly.",
                "Confirm the pulse oximeter sits snugly on a warm finger with no motion.",
                "Ask the patient about dizziness, chest discomfort, or shortness of breath.",
                "Contact the patient's doctor if abnormal readings persist or worsen.",
                "Stay nearby and prepare recent readings in case urgent care is needed.",
            ],
            "urgent_precautions": [],
        }

    # Critical category — tailored urgent precautions & immediate steps
    flag_note = f" ({', '.join(flags)})" if flags else ""
    precautions: list[str] = [
        "Call local emergency medical services (EMS) immediately — do not wait for another app reading.",
        "Stay with the patient continuously and keep them calm; never leave them unattended.",
        "Check responsiveness, airway, and breathing immediately (begin trained first aid/CPR only if unresponsive and not breathing normally).",
    ]
    if spo2 is not None and spo2 < 92:
        precautions.append(
            "Low SpO2 precaution: Help the patient sit upright (or lean slightly forward) to ease breathing, loosen tight clothing, ensure fresh airflow, and follow their prescribed oxygen plan only if previously ordered by a clinician."
        )
    if hr is not None and hr >= 120:
        precautions.append(
            "High Heart Rate precaution: Have the patient rest flat or semi-upright, avoid all physical exertion or caffeine, and watch closely for chest pain, fainting, or confusion."
        )
    elif hr is not None and hr < 50:
        precautions.append(
            "Low Heart Rate precaution: Keep the patient lying down safely to prevent falls/fainting and alert EMS immediately if dizzy, drowsy, or weak."
        )
    if temp is not None and temp >= 39.0:
        precautions.append(
            "High temperature precaution: Keep the patient cool with light clothing and inform EMS/physician of fever duration and current medications."
        )
    precautions.extend([
        "Re-verify the pulse oximeter sensor position quickly on a warm finger without delaying emergency care.",
        "Keep the patient's medication list, allergies, recent medical report summaries, and latest vitals ready for paramedics.",
    ])

    return {
        "category": "Critical",
        "severity_color": color,
        "vital_flags": flags,
        "response_message": (
            f"URGENT CARE NEEDED: Critical SpO2 / Heart Rate reading detected{flag_note}. "
            "Follow urgent precautions immediately and contact emergency medical services."
        ),
        "recommended_actions": [
            "Trigger emergency contact / call EMS right away.",
            "Monitor breathing and responsiveness continuously until help arrives.",
        ],
        "urgent_precautions": precautions,
    }


def _load_artifacts() -> bool:
    if _CACHE.get("loaded") and _CACHE.get("classifier") is not None:
        return True
    cls_path = MODEL_DIR / "classifier.joblib"
    reg_path = MODEL_DIR / "regressor.joblib"
    scaler_path = MODEL_DIR / "scaler.joblib"
    if not (cls_path.exists() and reg_path.exists() and scaler_path.exists()):
        _CACHE["loaded"] = False
        return False

    import joblib

    _CACHE["scaler"] = joblib.load(scaler_path)
    _CACHE["classifier"] = joblib.load(cls_path)
    _CACHE["regressor"] = joblib.load(reg_path)
    metrics_path = MODEL_DIR / "metrics.json"
    config_path = MODEL_DIR / "config.json"
    _CACHE["metrics"] = (
        json.loads(metrics_path.read_text(encoding="utf-8")) if metrics_path.exists() else {}
    )
    _CACHE["config"] = (
        json.loads(config_path.read_text(encoding="utf-8")) if config_path.exists() else {}
    )
    _CACHE["loaded"] = True
    return True


def get_model_info() -> Dict[str, Any]:
    available = _load_artifacts()
    if not available:
        return {
            "available": False,
            "model_version": MODEL_VERSION,
            "message": "ML model artifacts not trained yet. Run `python -m ml.training.train_health_models`.",
        }
    return {
        "available": True,
        "model_version": MODEL_VERSION,
        "external_ai_dependency": False,
        "clinically_validated": False,
        "config": _CACHE.get("config", {}),
        "metrics": _CACHE.get("metrics", {}),
        "disclaimer": (
            "Standalone local scikit-learn prototype trained on synthetic bootstrap data. "
            "Must be retrained and clinically validated before real-world medical use."
        ),
    }


def predict_health_severity(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Run local classification + regression on sensor vitals & optional camera cues."""
    if not _load_artifacts():
        return {
            "available": False,
            "classification": None,
            "prediction": None,
            "adversity_score": None,
            "confidence": 0.0,
            "probabilities": {},
            "model_version": MODEL_VERSION,
            "external_ai_dependency": False,
            "clinically_validated": False,
            "disclaimer": "ML artifacts not found. Run training script first.",
        }

    import numpy as np

    mv_raw = payload.get("movement_status")
    movement_code = (
        MOVEMENT_MAP.get(str(mv_raw).lower(), 0.0)
        if mv_raw is not None
        else float(payload.get("movement_code", NEUTRAL_DEFAULTS["movement_code"]))
    )

    missing_fields = []
    values = {}
    for name in FEATURE_NAMES:
        if name == "movement_code":
            values[name] = movement_code
            if mv_raw is None and payload.get("movement_code") is None:
                missing_fields.append("movement_status")
        elif name == "fall_detected":
            raw = payload.get("fall_detected")
            values[name] = 1.0 if raw else 0.0
        else:
            raw = payload.get(name)
            if raw is None:
                values[name] = NEUTRAL_DEFAULTS[name]
                if name in ("heart_rate", "spo2", "body_temperature", "respiratory_rate", "eda_level"):
                    missing_fields.append(name)
            else:
                values[name] = float(raw)

    vec = np.asarray([[values[f] for f in FEATURE_NAMES]], dtype=np.float32)
    X_scaled = _CACHE["scaler"].transform(vec)

    proba = _CACHE["classifier"].predict_proba(X_scaled)[0]
    cls_idx = int(np.argmax(proba))
    classification = CLASSES[cls_idx]
    confidence = round(float(proba[cls_idx]), 4)
    probabilities = {CLASSES[i]: round(float(proba[i]), 4) for i in range(len(CLASSES))}

    adversity_score = round(float(np.clip(_CACHE["regressor"].predict(X_scaled)[0], 0.0, 100.0)), 1)
    prediction = prediction_for_class(classification)
    guidance = build_ml_guidance(classification, values, missing_fields)

    return {
        "available": True,
        "classification": classification,           # Normal | Doubtful | Severe (legacy contract)
        "category": guidance["category"],           # Normal | Abnormal | Critical (caretaker UX)
        "severity_color": guidance["severity_color"],  # green | yellow | red
        "prediction": prediction,                   # None | "May need doctor" | "Urgent need"
        "response_message": guidance["response_message"],
        "vital_flags": guidance["vital_flags"],
        "recommended_actions": guidance["recommended_actions"],
        "urgent_precautions": guidance["urgent_precautions"],
        "adversity_score": adversity_score,         # 0.0 - 100.0 continuous regression score
        "confidence": confidence,
        "probabilities": probabilities,
        "features_used": values,
        "missing_optional_vitals": missing_fields,
        "model_version": MODEL_VERSION,
        "external_ai_dependency": False,
        "clinically_validated": False,
        "disclaimer": (
            "Standalone local ML estimate (RandomForestClassifier + GradientBoostingRegressor). "
            "Precautions are general emergency-preparedness guidance, not a medical diagnosis."
        ),
    }
