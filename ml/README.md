# Omega Condition Monitoring ML

This package is the initial, non-clinical condition-monitoring foundation described in `docs/Omega_AI_Required_Updates.md`.

It intentionally separates:

1. Feature extraction from camera-derived landmarks.
2. Subject-independent dataset splitting.
3. Temporal smoothing and confidence handling.
4. Baseline model training and evaluation.
5. Versioned inference responses.

The system does not diagnose medical conditions. A missing face, unavailable camera, insufficient window, or low-confidence prediction returns `UNCERTAIN`.

## Layout

- `features/`: canonical feature names and landmark feature extraction.
- `preprocessing/`: subject-independent splits and temporal windows.
- `training/`: optional XGBoost baseline adapter.
- `evaluation/`: classification metrics.
- `inference/`: versioned response types and temporal inference pipeline.
- `models/`: model metadata and future serialized artifacts.

## Example

```python
from ml.inference.pipeline import TemporalInferencePipeline

pipeline = TemporalInferencePipeline(model=None)
result = pipeline.predict([])
assert result.status == "UNCERTAIN"
```

A real deployment must use clinically appropriate labels, approved protocols, privacy controls, and independent validation. Facial features alone must not be presented as a diagnosis.
