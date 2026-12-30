"""Train standalone local ML models for Omega AI severity classification & adversity regression.

Models trained (100% local, zero Gemini/OpenAI dependency):
  1. Classifier: RandomForestClassifier -> Normal | Doubtful | Severe
  2. Regressor:  GradientBoostingRegressor -> continuous adversity_score (0.0 - 100.0)

Prediction mapping (exact application contract):
  - Normal   -> None (no prediction)
  - Doubtful -> "May need doctor"
  - Severe   -> "Urgent need"

Dataset splitting is SUBJECT-INDEPENDENT (separate synthetic patient cohorts for
train / validation / test) to prevent leakage between samples from the same patient.

Usage:
    python -m ml.training.train_health_models
    python -m ml.training.train_health_models --csv path/to/clinically_validated.csv

NOTE: Default generated dataset is SYNTHETIC illustrative data for end-to-end
engineering validation only. It is NOT clinically validated and must NOT be used
as a medical diagnostic device.
"""

from __future__ import annotations

import argparse
import csv
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple, cast

import joblib
import numpy as np
from sklearn.ensemble import GradientBoostingRegressor, RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
    mean_absolute_error,
    r2_score,
    root_mean_squared_error,
)
from sklearn.preprocessing import StandardScaler

CLASSES = ["Normal", "Doubtful", "Severe"]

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

MODEL_VERSION = "omega-health-ml-v1.0.0"
DEFAULT_OUTPUT_DIR = Path(__file__).resolve().parents[1] / "models" / MODEL_VERSION


def prediction_for_class(label: str) -> str | None:
    if label == "Doubtful":
        return "May need doctor"
    if label == "Severe":
        return "Urgent need"
    return None


def _compute_reference_adversity(sample: Dict[str, float]) -> float:
    """Illustrative continuous adversity target (0-100) for synthetic bootstrap data."""
    score = 4.0

    hr = sample["heart_rate"]
    if hr > 100:
        score += min(32.0, (hr - 95) * 0.9)
    elif hr < 55:
        score += min(32.0, (58 - hr) * 1.4)

    spo2 = sample["spo2"]
    if spo2 < 95:
        score += min(45.0, (96 - spo2) * 5.2)

    temp = sample["body_temperature"]
    if temp > 37.4:
        score += min(28.0, (temp - 37.3) * 12.0)
    elif temp < 36.0:
        score += min(28.0, (36.1 - temp) * 15.0)

    rr = sample["respiratory_rate"]
    if rr > 20:
        score += min(30.0, (rr - 19) * 2.5)
    elif rr < 12:
        score += min(30.0, (12.5 - rr) * 4.5)

    eda = sample["eda_level"]
    if eda > 55:
        score += min(20.0, (eda - 50) * 0.45)

    if sample["fall_detected"] >= 0.5:
        score += 48.0

    mv = sample["movement_code"]
    if mv == 2.0:  # restless
        score += 7.0
    elif mv == 3.0:  # immobile
        score += 9.0

    # Mild weight for optional camera cues (kept subordinate to physiological sensors)
    if sample["mouth_open_cue"] > 55:
        score += (sample["mouth_open_cue"] - 50) * 0.22
    if sample["breath_motion_cue"] > 50:
        score += (sample["breath_motion_cue"] - 45) * 0.20
    if sample["stress_cue"] > 60:
        score += (sample["stress_cue"] - 55) * 0.22

    # Combined stress/sweat + HR/RR interaction
    if eda > 60 and (hr > 100 or rr > 20):
        score += 12.0

    return float(np.clip(score, 0.0, 100.0))


def generate_synthetic_cohort(
    n_subjects: int = 120,
    samples_per_subject: int = 40,
    seed: int = 42,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Generate subject-grouped synthetic dataset balanced across Normal / Doubtful / Severe."""
    rng = np.random.default_rng(seed)
    rows: List[List[float]] = []
    y_cls: List[int] = []
    y_reg: List[float] = []
    subject_ids: List[str] = []

    for s_idx in range(n_subjects):
        sid = f"subj-{s_idx:03d}"
        # Each subject has a personal physiological baseline
        base_hr = rng.normal(73, 7)
        base_spo2 = rng.uniform(96.5, 99.5)
        base_temp = rng.normal(36.7, 0.2)
        base_rr = rng.normal(15.5, 1.5)
        base_eda = rng.uniform(18, 38)

        for _ in range(samples_per_subject):
            regime = rng.choice(["normal", "doubtful", "severe"], p=[0.42, 0.30, 0.28])

            if regime == "normal":
                hr = base_hr + rng.normal(0, 6)
                spo2 = base_spo2 - abs(rng.normal(0, 0.8))
                temp = base_temp + rng.normal(0, 0.25)
                rr = base_rr + rng.normal(0, 1.6)
                eda = base_eda + rng.normal(0, 8)
                fall = 0.0
                mv = rng.choice([0.0, 1.0], p=[0.88, 0.12])
                mouth = rng.uniform(0, 32)
                bmot = rng.uniform(0, 28)
                stress = rng.uniform(0, 35)
            elif regime == "doubtful":
                hr = base_hr + rng.choice([rng.uniform(22, 36), rng.uniform(-24, -14)])
                spo2 = rng.uniform(92.0, 94.8) if rng.random() < 0.65 else rng.uniform(94.5, 97.5)
                temp = rng.choice([rng.uniform(37.5, 38.3), rng.uniform(35.6, 36.1), base_temp])
                rr = rng.choice([rng.uniform(20.5, 24.5), rng.uniform(10.2, 11.8), base_rr + 2])
                eda = rng.uniform(50, 76)
                fall = 0.0
                mv = rng.choice([0.0, 1.0, 2.0, 3.0], p=[0.3, 0.25, 0.3, 0.15])
                mouth = rng.uniform(25, 68)
                bmot = rng.uniform(20, 62)
                stress = rng.uniform(35, 72)
            else:
                # Severe: respiratory distress, hypoxia, tachycardia/bradycardia, fever, sweat, or fall
                severe_mode = rng.choice(["cardiorespiratory", "hypoxia", "fever_stress", "fall"])
                if severe_mode == "fall":
                    hr = base_hr + rng.uniform(18, 45)
                    spo2 = rng.uniform(91, 97)
                    temp = base_temp + rng.normal(0, 0.3)
                    rr = rng.uniform(20, 29)
                    eda = rng.uniform(55, 92)
                    fall = 1.0
                    mv = rng.choice([2.0, 3.0])
                elif severe_mode == "hypoxia":
                    hr = rng.uniform(108, 142)
                    spo2 = rng.uniform(82, 91.5)
                    temp = rng.uniform(36.4, 38.6)
                    rr = rng.uniform(24, 36)
                    eda = rng.uniform(62, 96)
                    fall = 0.0
                    mv = rng.choice([2.0, 3.0])
                elif severe_mode == "fever_stress":
                    hr = rng.uniform(116, 148)
                    spo2 = rng.uniform(89, 95.5)
                    temp = rng.uniform(38.5, 40.6)
                    rr = rng.uniform(23, 33)
                    eda = rng.uniform(76, 99)
                    fall = 0.0
                    mv = rng.choice([2.0, 3.0])
                else:
                    hr = rng.choice([rng.uniform(122, 160), rng.uniform(34, 45)])
                    spo2 = rng.uniform(85, 92.5)
                    temp = rng.uniform(35.0, 39.6)
                    rr = rng.choice([rng.uniform(26, 38), rng.uniform(6, 9.8)])
                    eda = rng.uniform(65, 98)
                    fall = 0.0
                    mv = rng.choice([2.0, 3.0])
                mouth = rng.uniform(50, 96)
                bmot = rng.uniform(45, 95)
                stress = rng.uniform(55, 98)

            # Drop camera cues to neutral default on ~45% of samples so the model learns
            # to classify accurately from physiological sensors alone (no camera shortcut!)
            if rng.random() < 0.45:
                mouth = 15.0
                bmot = 15.0
                stress = 15.0

            sample = {
                "heart_rate": float(np.clip(hr, 30, 190)),
                "spo2": float(np.clip(spo2, 70, 100)),
                "body_temperature": float(np.clip(temp, 34.0, 42.0)),
                "respiratory_rate": float(np.clip(rr, 5, 48)),
                "eda_level": float(np.clip(eda, 0, 100)),
                "fall_detected": float(fall),
                "movement_code": float(mv),
                "mouth_open_cue": float(np.clip(mouth, 0, 100)),
                "breath_motion_cue": float(np.clip(bmot, 0, 100)),
                "stress_cue": float(np.clip(stress, 0, 100)),
            }

            adv = float(np.clip(_compute_reference_adversity(sample) + rng.normal(0, 2.2), 0.0, 100.0))
            if adv >= 56.0:
                cls_idx = 2  # Severe
            elif adv >= 24.0:
                cls_idx = 1  # Doubtful
            else:
                cls_idx = 0  # Normal

            rows.append([sample[f] for f in FEATURE_NAMES])
            y_cls.append(cls_idx)
            y_reg.append(adv)
            subject_ids.append(sid)

    return (
        np.asarray(rows, dtype=np.float32),
        np.asarray(y_cls, dtype=np.int64),
        np.asarray(y_reg, dtype=np.float32),
        np.asarray(subject_ids),
    )


def _load_csv_with_sources(
    csv_path: Path,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, List[str], str]:
    """Load canonical CSV plus per-row source tags (never fabricates missing sensors)."""
    with csv_path.open(newline="", encoding="utf-8-sig") as f:
        reader = csv.DictReader(f)
        cols = reader.fieldnames or []
        required = {"subject_id", "severity_label", "adversity_score"}
        missing_req = required - set(cols)
        if missing_req:
            raise ValueError(f"CSV missing required columns: {sorted(missing_req)}")

        feature_cols = [c for c in FEATURE_NAMES if c in cols]
        if not feature_cols:
            raise ValueError(f"CSV contains none of the expected feature columns: {FEATURE_NAMES}")

        rows: List[List[float]] = []
        y_cls: List[int] = []
        y_reg: List[float] = []
        subjects: List[str] = []
        row_sources: List[str] = []
        label_sources = set()

        for row in reader:
            vals: List[float] = []
            for fc in feature_cols:
                raw = (row.get(fc) or "").strip()
                vals.append(float(raw) if raw != "" else float("nan"))
            rows.append(vals)
            y_cls.append(int(float(row["severity_label"])))
            y_reg.append(float(row["adversity_score"]))
            subjects.append(str(row["subject_id"]))
            src = (row.get("label_source") or "").strip() or f"csv:{csv_path.name}"
            row_sources.append(src)
            label_sources.add(src)

    source_desc = ",".join(sorted(label_sources)) if label_sources else f"csv:{csv_path.name}"
    return (
        np.asarray(rows, dtype=np.float32),
        np.asarray(y_cls, dtype=np.int64),
        np.asarray(y_reg, dtype=np.float32),
        np.asarray(subjects),
        np.asarray(row_sources),
        feature_cols,
        source_desc,
    )


def load_csv_dataset(
    csv_path: Path,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, List[str], str]:
    """Load canonical CSV using only columns actually present (never fabricates missing sensors)."""
    X, y_cls, y_reg, subjects, _, feature_cols, source_desc = _load_csv_with_sources(csv_path)
    return X, y_cls, y_reg, subjects, feature_cols, source_desc


def train_and_save(
    output_dir: Path = DEFAULT_OUTPUT_DIR,
    seed: int = 42,
    csv_path: Optional[Path] = None,
) -> Dict:
    output_dir.mkdir(parents=True, exist_ok=True)
    if csv_path is not None:
        X, y_cls, y_reg, subjects, row_sources, active_features, dataset_type = (
            _load_csv_with_sources(csv_path)
        )
        model_version = output_dir.name
    else:
        X, y_cls, y_reg, subjects = generate_synthetic_cohort(
            n_subjects=120, samples_per_subject=40, seed=seed
        )
        row_sources = np.full(len(y_cls), "synthetic_bootstrap", dtype=object)
        active_features = list(FEATURE_NAMES)
        dataset_type = "synthetic_bootstrap_NOT_clinically_validated"
        model_version = MODEL_VERSION

    # Subject-independent 70 / 15 / 15 split
    unique_subjects = sorted(set(subjects.tolist()))
    rng = np.random.default_rng(seed)
    rng.shuffle(unique_subjects)
    n_train = max(1, int(len(unique_subjects) * 0.70))
    n_val = max(1, int(len(unique_subjects) * 0.15))
    train_subjs = set(unique_subjects[:n_train])
    val_subjs = set(unique_subjects[n_train : n_train + n_val])
    test_subjs = set(unique_subjects[n_train + n_val :])
    assert not (train_subjs & val_subjs)
    assert not (train_subjs & test_subjs)
    assert not (val_subjs & test_subjs)

    train_mask = np.isin(subjects, list(train_subjs))
    val_mask = np.isin(subjects, list(val_subjs))
    test_mask = np.isin(subjects, list(test_subjs))

    imputer = SimpleImputer(strategy="median")
    scaler = StandardScaler()
    X_train = scaler.fit_transform(imputer.fit_transform(X[train_mask]))
    X_val = scaler.transform(imputer.transform(X[val_mask]))
    X_test = scaler.transform(imputer.transform(X[test_mask]))

    classifier = RandomForestClassifier(
        n_estimators=220,
        max_depth=14,
        min_samples_leaf=2,
        class_weight="balanced",
        random_state=seed,
        n_jobs=-1,
    )
    classifier.fit(X_train, y_cls[train_mask])

    regressor = GradientBoostingRegressor(
        n_estimators=200,
        learning_rate=0.06,
        max_depth=4,
        random_state=seed,
    )
    regressor.fit(X_train, y_reg[train_mask])

    # Evaluation on strictly held-out test subjects
    cls_pred = classifier.predict(X_test)
    reg_pred = np.clip(regressor.predict(X_test), 0.0, 100.0)
    val_cls_pred = classifier.predict(X_val)
    report = cast(
        Dict[str, Dict[str, float]],
        classification_report(
            y_cls[test_mask],
            cls_pred,
            labels=[0, 1, 2],
            target_names=CLASSES,
            output_dict=True,
            zero_division=cast(Any, 0),
        ),
    )

    test_sources = row_sources[test_mask]
    y_cls_test = y_cls[test_mask]
    y_reg_test = y_reg[test_mask]
    per_source_test: Dict[str, Dict[str, Any]] = {}
    unique_test_sources = sorted(set(test_sources.tolist()))
    if len(unique_test_sources) > 1:
        for src in unique_test_sources:
            smask = test_sources == src
            if not np.any(smask):
                continue
            ys = y_cls_test[smask]
            ps = cls_pred[smask]
            rs = y_reg_test[smask]
            rps = reg_pred[smask]
            s_report = cast(
                Dict[str, Dict[str, float]],
                classification_report(
                    ys,
                    ps,
                    labels=[0, 1, 2],
                    target_names=CLASSES,
                    output_dict=True,
                    zero_division=cast(Any, 0),
                ),
            )
            per_source_test[src] = {
                "samples": int(smask.sum()),
                "class_distribution": {CLASSES[i]: int((ys == i).sum()) for i in range(3)},
                "accuracy": round(float(accuracy_score(ys, ps)), 4),
                "macro_f1": round(float(f1_score(ys, ps, average="macro", zero_division=cast(Any, 0))), 4),
                "severe_recall": round(float(s_report["Severe"]["recall"]), 4),
                "confusion_matrix": confusion_matrix(ys, ps, labels=[0, 1, 2]).tolist(),
                "mae": round(float(mean_absolute_error(rs, rps)), 3),
                "rmse": round(float(root_mean_squared_error(rs, rps)), 3),
            }

    metrics = {
        "model_version": model_version,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "dataset_type": dataset_type,
        "clinically_validated": False,
        "features_used": active_features,
        "split_strategy": "subject_independent_70_15_15",
        "counts": {
            "train_samples": int(train_mask.sum()),
            "val_samples": int(val_mask.sum()),
            "test_samples": int(test_mask.sum()),
            "train_subjects": len(train_subjs),
            "val_subjects": len(val_subjs),
            "test_subjects": len(test_subjs),
            "test_class_distribution": {
                CLASSES[i]: int((y_cls[test_mask] == i).sum()) for i in range(3)
            },
        },
        "classification": {
            "classes": CLASSES,
            "val_accuracy": round(float(accuracy_score(y_cls[val_mask], val_cls_pred)), 4),
            "test_accuracy": round(float(accuracy_score(y_cls[test_mask], cls_pred)), 4),
            "test_macro_f1": round(float(f1_score(y_cls[test_mask], cls_pred, average="macro")), 4),
            "severe_recall": round(float(report["Severe"]["recall"]), 4),
            "per_class": {
                name: {
                    "precision": round(float(report[name]["precision"]), 4),
                    "recall": round(float(report[name]["recall"]), 4),
                    "f1": round(float(report[name]["f1-score"]), 4),
                    "support": int(report[name]["support"]),
                }
                for name in CLASSES
            },
            "confusion_matrix": confusion_matrix(y_cls[test_mask], cls_pred, labels=[0, 1, 2]).tolist(),
        },
        "regression": {
            "target": "adversity_score_0_100",
            "test_mae": round(float(mean_absolute_error(y_reg[test_mask], reg_pred)), 3),
            "test_rmse": round(float(root_mean_squared_error(y_reg[test_mask], reg_pred)), 3),
            "test_r2": round(float(r2_score(y_reg[test_mask], reg_pred)), 4),
        },
        "prediction_mapping": {
            "Normal": None,
            "Doubtful": "May need doctor",
            "Severe": "Urgent need",
        },
        **({"per_source_test": per_source_test} if per_source_test else {}),
    }

    config = {
        "model_version": model_version,
        "feature_names": active_features,
        "classes": CLASSES,
        "classifier_type": "RandomForestClassifier",
        "regressor_type": "GradientBoostingRegressor",
        "clinically_validated": False,
        "dataset_type": dataset_type,
        "prediction_mapping": metrics["prediction_mapping"],
    }

    joblib.dump(imputer, output_dir / "imputer.joblib")
    joblib.dump(scaler, output_dir / "scaler.joblib")
    joblib.dump(classifier, output_dir / "classifier.joblib")
    joblib.dump(regressor, output_dir / "regressor.joblib")
    (output_dir / "metrics.json").write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    (output_dir / "config.json").write_text(json.dumps(config, indent=2), encoding="utf-8")

    return metrics


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train standalone Omega AI health ML models.")
    parser.add_argument("--csv", type=Path, default=None, help="Path to canonical training CSV.")
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    result = train_and_save(output_dir=args.output_dir, seed=args.seed, csv_path=args.csv)
    print(json.dumps(result, indent=2))
