"""Optional XGBoost baseline adapter.

Install the ML training dependencies before calling train_xgboost_baseline.
"""

from collections.abc import Sequence
from typing import Any

from ml.features.schema import FeatureVector


def train_xgboost_baseline(
    features: Sequence[FeatureVector],
    labels: Sequence[str],
    *,
    model_version: str = "omega-condition-v1.0.0",
) -> Any:
    """Train a tabular XGBoost baseline; fail clearly when it is not installed."""
    if len(features) != len(labels) or not features:
        raise ValueError("features and labels must be non-empty and equally sized")
    try:
        from xgboost import XGBClassifier
    except ImportError as exc:
        raise RuntimeError("Install ml/requirements.txt to train the XGBoost baseline") from exc

    model = XGBClassifier(
        objective="multi:softprob",
        eval_metric="mlogloss",
        n_estimators=100,
        max_depth=4,
        random_state=42,
    )
    model.fit([item.values() for item in features], labels)
    model.omega_model_version = model_version
    return model
