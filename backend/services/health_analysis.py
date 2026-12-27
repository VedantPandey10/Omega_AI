"""Omega HealthGuard — Validation, Rule-Based Analysis & ML Pipeline Bridge.

IMPORTANT:
- Thresholds below are illustrative, clinician-configurable defaults — NOT universal clinical criteria.
- Measured abnormalities (actual sensor readings vs thresholds) are strictly separated from
  estimated risk scores and model outputs.
- This engine does NOT generate medical diagnoses.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

# Ensure repo root is importable for the `ml` package
REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from ml.features.extractor import extract_features
from ml.inference.pipeline import TemporalInferencePipeline

DEFAULT_THRESHOLDS: Dict[str, Dict[str, float]] = {
    "heart_rate": {
        "critical_low": 45,
        "warning_low": 55,
        "warning_high": 100,
        "critical_high": 120,
    },
    "spo2": {
        "critical_low": 92,
        "warning_low": 95,
    },
    "body_temperature": {
        "critical_low": 35.5,
        "warning_low": 36.0,
        "warning_high": 37.5,
        "critical_high": 38.5,
    },
    "respiratory_rate": {
        "critical_low": 10,
        "warning_low": 12,
        "warning_high": 20,
        "critical_high": 25,
    },
    "eda_level": {
        "warning_high": 60,
        "critical_high": 80,
    },
}


def merge_thresholds(custom_thresholds: Optional[dict]) -> Dict[str, Dict[str, float]]:
    merged = {k: dict(v) for k, v in DEFAULT_THRESHOLDS.items()}
    if not custom_thresholds or not isinstance(custom_thresholds, dict):
        return merged
    for metric, limits in custom_thresholds.items():
        if metric in merged and isinstance(limits, dict):
            for key, val in limits.items():
                if isinstance(val, (int, float)):
                    merged[metric][key] = float(val)
    return merged


def analyze_health_reading(
    reading: dict,
    custom_thresholds: Optional[dict] = None,
) -> Dict[str, Any]:
    """Validate a reading and perform Layer-1 rule-based assessment.

    Returns structured assessment distinguishing measured abnormalities
    from the estimated heuristic risk score.
    """
    thresholds = merge_thresholds(custom_thresholds)
    abnormalities: List[dict] = []
    detected_conditions: List[str] = []
    has_red = False
    has_yellow = False
    risk_points = 0.0
    measured_count = 0

    def add_issue(metric: str, level: str, label: str, value: Any, unit: str, weight: float):
        nonlocal has_red, has_yellow, risk_points
        if level == "red":
            has_red = True
        elif level == "yellow":
            has_yellow = True
        risk_points += weight
        abnormalities.append(
            {
                "metric": metric,
                "level": level,
                "label": label,
                "measured_value": value,
                "unit": unit,
                "kind": "measured_threshold",
            }
        )
        detected_conditions.append(f"{label} ({value}{unit})")

    hr = reading.get("heart_rate")
    if hr is not None:
        measured_count += 1
        t = thresholds["heart_rate"]
        if hr < t["critical_low"]:
            add_issue("heart_rate", "red", "Critically low heart rate", hr, " BPM", 40)
        elif hr > t["critical_high"]:
            add_issue("heart_rate", "red", "Severely elevated heart rate", hr, " BPM", 40)
        elif hr < t["warning_low"]:
            add_issue("heart_rate", "yellow", "Low heart rate", hr, " BPM", 18)
        elif hr > t["warning_high"]:
            add_issue("heart_rate", "yellow", "Elevated heart rate", hr, " BPM", 18)

    spo2 = reading.get("spo2")
    if spo2 is not None:
        measured_count += 1
        t = thresholds["spo2"]
        if spo2 < t["critical_low"]:
            add_issue("spo2", "red", "Low oxygen saturation (SpO2)", spo2, "%", 45)
        elif spo2 < t["warning_low"]:
            add_issue("spo2", "yellow", "Slightly low oxygen saturation (SpO2)", spo2, "%", 22)

    temp = reading.get("body_temperature")
    if temp is not None:
        measured_count += 1
        t = thresholds["body_temperature"]
        if temp >= t["critical_high"]:
            add_issue("body_temperature", "red", "High fever temperature", temp, "°C", 30)
        elif temp < t["critical_low"]:
            add_issue("body_temperature", "red", "Low body temperature", temp, "°C", 35)
        elif temp > t["warning_high"]:
            add_issue("body_temperature", "yellow", "Elevated body temperature", temp, "°C", 15)
        elif temp < t["warning_low"]:
            add_issue("body_temperature", "yellow", "Slightly low body temperature", temp, "°C", 15)

    rr = reading.get("respiratory_rate")
    if rr is not None:
        measured_count += 1
        t = thresholds["respiratory_rate"]
        if rr >= t["critical_high"]:
            add_issue("respiratory_rate", "red", "Rapid breathing pattern", rr, "/min", 38)
        elif rr < t["critical_low"]:
            add_issue("respiratory_rate", "red", "Slow breathing pattern", rr, "/min", 40)
        elif rr > t["warning_high"]:
            add_issue("respiratory_rate", "yellow", "Elevated breathing rate", rr, "/min", 18)
        elif rr < t["warning_low"]:
            add_issue("respiratory_rate", "yellow", "Reduced breathing rate", rr, "/min", 18)

    eda = reading.get("eda_level")
    if eda is not None:
        measured_count += 1
        t = thresholds["eda_level"]
        if eda >= t["critical_high"]:
            add_issue("eda_level", "red", "Excessive sweating / high EDA stress signal", eda, "/100", 35)
        elif eda >= t["warning_high"]:
            add_issue("eda_level", "yellow", "Elevated sweating / EDA", eda, "/100", 15)

    if reading.get("fall_detected"):
        measured_count += 1
        add_issue("fall_detected", "red", "Potential fall detected", "YES", "", 55)

    movement = reading.get("movement_status")
    if movement == "immobile":
        measured_count += 1
        add_issue("movement_status", "yellow", "Prolonged immobility observation", "immobile", "", 12)
    elif movement == "restless":
        measured_count += 1
        add_issue("movement_status", "yellow", "Elevated restlessness / agitation movement", "restless", "", 14)
    elif movement:
        measured_count += 1

    # Combined stress/sweat + elevated HR or heavy breathing escalates straight to RED (Auto-SOS)
    metrics_flagged = {a["metric"] for a in abnormalities}
    if not has_red and "eda_level" in metrics_flagged and (
        "respiratory_rate" in metrics_flagged or "heart_rate" in metrics_flagged
    ):
        has_red = True
        risk_points += 25

    # Multiple concurrent warning signals escalate to red priority
    yellow_count = sum(1 for a in abnormalities if a["level"] == "yellow")
    if not has_red and yellow_count >= 2:
        has_red = True
        risk_points += 20

    if measured_count == 0:
        return {
            "data_quality": "partial",
            "rule_level": "green",
            "condition_state": "UNCERTAIN",
            "risk_score": None,
            "abnormalities": [],
            "detected_conditions": [],
            "auto_sos": False,
            "disclaimer": "Insufficient sensor measurements to evaluate condition.",
        }

    if has_red:
        rule_level = "red"
        condition_state = "CRITICAL"
    elif has_yellow:
        rule_level = "yellow"
        condition_state = "CONCERNING"
    else:
        rule_level = "green"
        condition_state = "GOOD"

    data_quality = "valid" if measured_count >= 2 else "partial"
    risk_score = round(min(100.0, risk_points), 1)

    return {
        "data_quality": data_quality,
        "rule_level": rule_level,
        "condition_state": condition_state,
        "risk_score": risk_score,
        "abnormalities": abnormalities,
        "detected_conditions": detected_conditions,
        "auto_sos": has_red,
        "disclaimer": (
            "Rule-based physiological screening only. Not a medical diagnosis. "
            "Thresholds are configurable defaults and must be approved by a clinician."
        ),
    }


def run_ml_temporal_inference(
    raw_samples: List[Dict[str, Any]],
    window_size: int = 5,
) -> Dict[str, Any]:
    """Run the non-clinical ML temporal inference pipeline from `ml/`.

    Without a trained, clinically validated model artifact, this pipeline safely
    returns `UNCERTAIN` rather than fabricating predictions.
    """
    pipeline = TemporalInferencePipeline(
        model=None,
        model_version="omega-condition-v1.0.0",
        window_size=window_size,
        minimum_confidence=0.6,
    )
    feature_vectors = [extract_features(sample) for sample in raw_samples]
    prediction = pipeline.predict(feature_vectors)
    return {
        "status": prediction.status,
        "confidence": prediction.confidence,
        "probabilities": prediction.probabilities,
        "model_version": prediction.model_version,
        "signals": list(prediction.signals),
        "is_predicted": True,
        "disclaimer": (
            "Non-clinical visual/temporal condition indicator only. "
            "Missing face, low tracking confidence, or unvalidated model returns UNCERTAIN."
        ),
    }
