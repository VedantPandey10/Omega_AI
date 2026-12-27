from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Literal

ConditionStatus = Literal["GOOD", "CONCERNING", "CRITICAL", "UNCERTAIN"]


@dataclass(frozen=True)
class InferenceResponse:
    status: ConditionStatus
    confidence: float
    probabilities: dict[str, float] = field(default_factory=dict)
    signals: tuple[str, ...] = ()
    model_version: str = "omega-condition-v1.0.0"
    timestamp: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
