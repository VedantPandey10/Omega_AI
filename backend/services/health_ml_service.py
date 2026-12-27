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


def prediction_for_class(label: str) -> Optional[str]:
    if label == "Doubtful":
        return "May need doctor"
    if label == "Severe":
        return "Urgent need"
    return None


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

    return {
        "available": True,
        "classification": classification,           # Normal | Doubtful | Severe
        "prediction": prediction,                   # None | "May need doctor" | "Urgent need"
        "adversity_score": adversity_score,         # 0.0 - 100.0 continuous regression score
        "confidence": confidence,
        "probabilities": probabilities,
        "features_used": values,
        "missing_optional_vitals": missing_fields,
        "model_version": MODEL_VERSION,
        "external_ai_dependency": False,
        "clinically_validated": False,
        "disclaimer": (
            "Standalone local ML estimate (RandomForestClassifier + GradientBoostingRegressor) "
            "trained on synthetic bootstrap data. Not a medical diagnosis."
        ),
    }
