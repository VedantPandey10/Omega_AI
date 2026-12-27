from dataclasses import dataclass, fields


@dataclass(frozen=True)
class FeatureVector:
    """Canonical non-clinical feature vector for one video sample."""

    head_pitch: float = 0.0
    head_yaw: float = 0.0
    head_roll: float = 0.0
    left_eye_openness: float = 0.0
    right_eye_openness: float = 0.0
    blink_rate: float = 0.0
    blink_duration: float = 0.0
    eye_closure_duration: float = 0.0
    mouth_open_ratio: float = 0.0
    mouth_motion: float = 0.0
    eyebrow_motion: float = 0.0
    facial_motion_energy: float = 0.0
    head_motion_energy: float = 0.0
    gaze_x: float = 0.0
    gaze_y: float = 0.0
    movement_variance: float = 0.0
    inactivity_duration: float = 0.0
    tracking_confidence: float = 0.0

    @classmethod
    def names(cls) -> tuple[str, ...]:
        return tuple(field.name for field in fields(cls))

    def values(self) -> tuple[float, ...]:
        return tuple(getattr(self, name) for name in self.names())
