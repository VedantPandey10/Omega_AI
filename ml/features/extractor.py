from collections.abc import Mapping
from math import hypot

from .schema import FeatureVector


def _number(sample: Mapping[str, float], name: str) -> float:
    value = sample.get(name, 0.0)
    return float(value) if isinstance(value, (int, float)) else 0.0


def extract_features(sample: Mapping[str, float]) -> FeatureVector:
    """Normalize one landmark-derived sample into the canonical feature vector.

    The frontend should send derived features rather than raw camera frames.
    """
    return FeatureVector(
        head_pitch=_number(sample, "head_pitch"),
        head_yaw=_number(sample, "head_yaw"),
        head_roll=_number(sample, "head_roll"),
        left_eye_openness=max(0.0, _number(sample, "left_eye_openness")),
        right_eye_openness=max(0.0, _number(sample, "right_eye_openness")),
        blink_rate=max(0.0, _number(sample, "blink_rate")),
        blink_duration=max(0.0, _number(sample, "blink_duration")),
        eye_closure_duration=max(0.0, _number(sample, "eye_closure_duration")),
        mouth_open_ratio=max(0.0, _number(sample, "mouth_open_ratio")),
        mouth_motion=max(0.0, _number(sample, "mouth_motion")),
        eyebrow_motion=max(0.0, _number(sample, "eyebrow_motion")),
        facial_motion_energy=max(0.0, _number(sample, "facial_motion_energy")),
        head_motion_energy=max(0.0, _number(sample, "head_motion_energy")),
        gaze_x=_number(sample, "gaze_x"),
        gaze_y=_number(sample, "gaze_y"),
        movement_variance=max(0.0, _number(sample, "movement_variance")),
        inactivity_duration=max(0.0, _number(sample, "inactivity_duration")),
        tracking_confidence=min(1.0, max(0.0, _number(sample, "tracking_confidence"))),
    )


def movement_energy(previous: Mapping[str, float], current: Mapping[str, float]) -> float:
    """Calculate simple head/gaze movement energy between adjacent samples."""
    deltas = (
        _number(current, "head_pitch") - _number(previous, "head_pitch"),
        _number(current, "head_yaw") - _number(previous, "head_yaw"),
        _number(current, "head_roll") - _number(previous, "head_roll"),
        _number(current, "gaze_x") - _number(previous, "gaze_x"),
        _number(current, "gaze_y") - _number(previous, "gaze_y"),
    )
    return hypot(*deltas[:2]) + hypot(*deltas[2:4]) + abs(deltas[4])
