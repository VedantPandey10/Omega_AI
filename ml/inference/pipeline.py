from collections.abc import Callable, Sequence

from ml.features.schema import FeatureVector
from ml.preprocessing.temporal import TemporalWindow
from .types import InferenceResponse


class TemporalInferencePipeline:
    """Apply confidence gating around a model prediction over a time window."""

    def __init__(
        self,
        model: Callable[[Sequence[FeatureVector]], tuple[str, float, dict[str, float]]] | None,
        window_size: int = 200,
        minimum_confidence: float = 0.60,
        model_version: str = "omega-condition-v1.0.0",
    ):
        self.model = model
        self.window = TemporalWindow(window_size)
        self.minimum_confidence = minimum_confidence
        self.model_version = model_version

    def predict(self, samples: Sequence[FeatureVector]) -> InferenceResponse:
        self.window.extend(samples)
        if self.model is None or not self.window.ready:
            return InferenceResponse(
                status="UNCERTAIN",
                confidence=0.0,
                signals=("insufficient temporal data",),
                model_version=self.model_version,
            )

        status, confidence, probabilities = self.model(self.window.values())
        if self.window.mean_tracking_confidence() < self.minimum_confidence or confidence < self.minimum_confidence:
            return InferenceResponse(
                status="UNCERTAIN",
                confidence=max(0.0, min(1.0, confidence)),
                probabilities=probabilities,
                signals=("low tracking or model confidence",),
                model_version=self.model_version,
            )
        return InferenceResponse(
            status=status if status in {"GOOD", "CONCERNING", "CRITICAL"} else "UNCERTAIN",
            confidence=max(0.0, min(1.0, confidence)),
            probabilities=probabilities,
            model_version=self.model_version,
        )
