"""Train standalone local face-gesture & physical-cue classifiers on RAF-DB MediaPipe features.

Trains TWO tasks with ZERO external LLM (no Gemini/OpenAI):
  1. `omega_cue` (3-class care-cue model): Calm | Uneasy | Discomfort
       - Calm       <- Happiness, Neutral
       - Uneasy     <- Surprise, Sadness
       - Discomfort <- Fear, Disgust, Anger
  2. `expression` (7-class RAF-DB benchmark): Surprise, Fear, Disgust, Happiness, Sadness, Anger, Neutral

Benchmarks:
  - Feature sets:
      (a) `landmarks_only` (37 geometric ratios — 100% compatible with FaceTracker.tsx in-browser!)
      (b) `landmarks_plus_blendshapes` (37 ratios + 52 MediaPipe FaceLandmarker blendshapes)
  - Classifiers:
      RandomForestClassifier, HistGradientBoostingClassifier, MLPClassifier (exported to JSON for JS!)

Uses RAF-DB's official train / test split (no random frame leakage across splits!).
Saves `.joblib` artifacts, `metrics.json`, `mlp_browser_weights.json`, and Matplotlib plots.
"""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Tuple, cast

import joblib
import matplotlib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
)
from sklearn.neural_network import MLPClassifier
from sklearn.preprocessing import StandardScaler

from ml.face.features import FEATURE_NAMES

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_CSV = REPO_ROOT / "ml" / "data" / "processed" / "raf_db_landmarks.csv"
DEFAULT_OUT_DIR = REPO_ROOT / "ml" / "models" / "omega-face-cue-v1.0.0"

EXPRESSION_CLASSES = ["Surprise", "Fear", "Disgust", "Happiness", "Sadness", "Anger", "Neutral"]
OMEGA_CUE_CLASSES = ["Calm", "Uneasy", "Discomfort"]


def _export_mlp_json(mlp: MLPClassifier, scaler: StandardScaler, feature_names: List[str], classes: List[str]) -> dict:
    """Export trained MLP + StandardScaler to pure JSON so FaceTracker.tsx can run it in JS."""
    return {
        "architecture": "MLP_ReLU_Softmax",
        "feature_names": feature_names,
        "classes": classes,
        "scaler_mean": [round(float(x), 7) for x in scaler.mean_.tolist()],
        "scaler_scale": [round(float(x), 7) for x in scaler.scale_.tolist()],
        "layers": [
            {
                "weights": [[round(float(v), 6) for v in row] for row in coef.tolist()],
                "biases": [round(float(b), 6) for b in intercept.tolist()],
            }
            for coef, intercept in zip(mlp.coefs_, mlp.intercepts_)
        ],
    }


def _evaluate_model(
    name: str,
    model,
    X_test: np.ndarray,
    y_test: np.ndarray,
    classes: List[str],
) -> Dict[str, Any]:
    pred = model.predict(X_test)
    report = cast(
        Dict[str, Dict[str, float]],
        classification_report(
            y_test,
            pred,
            labels=list(range(len(classes))),
            target_names=classes,
            output_dict=True,
            zero_division=cast(Any, 0),
        ),
    )
    return {
        "model": name,
        "accuracy": round(float(accuracy_score(y_test, pred)), 4),
        "macro_f1": round(float(f1_score(y_test, pred, average="macro", zero_division=cast(Any, 0))), 4),
        "weighted_f1": round(float(f1_score(y_test, pred, average="weighted", zero_division=cast(Any, 0))), 4),
        "per_class": {
            c: {
                "precision": round(float(report[c]["precision"]), 4),
                "recall": round(float(report[c]["recall"]), 4),
                "f1": round(float(report[c]["f1-score"]), 4),
                "support": int(report[c]["support"]),
            }
            for c in classes
        },
        "confusion_matrix": confusion_matrix(y_test, pred, labels=list(range(len(classes)))).tolist(),
    }


def _build_and_benchmark(
    X_train_raw: np.ndarray,
    y_train: np.ndarray,
    X_test_raw: np.ndarray,
    y_test: np.ndarray,
    classes: List[str],
    feature_names: List[str],
    seed: int,
) -> Tuple[str, Any, StandardScaler, Dict[str, Dict[str, Any]], dict]:
    scaler = StandardScaler()
    X_train = scaler.fit_transform(X_train_raw)
    X_test = scaler.transform(X_test_raw)

    # Balanced class weights keep minority cues (Fear/Disgust/Discomfort) strongly recalled
    candidates = {
        "RandomForest": RandomForestClassifier(
            n_estimators=260,
            max_depth=18,
            min_samples_leaf=2,
            class_weight="balanced",
            random_state=seed,
            n_jobs=-1,
        ),
        "HistGradientBoosting": HistGradientBoostingClassifier(
            max_iter=220,
            learning_rate=0.06,
            max_depth=8,
            class_weight="balanced",
            random_state=seed,
        ),
        "MLP_BrowserReady": MLPClassifier(
            hidden_layer_sizes=(96, 48),
            activation="relu",
            max_iter=350,
            early_stopping=True,
            validation_fraction=0.12,
            random_state=seed,
        ),
    }

    results: Dict[str, Dict[str, Any]] = {}
    fitted: Dict[str, Any] = {}
    for name, clf in candidates.items():
        # HGB & RF work fine on scaled or unscaled; scaling keeps MLP fast and pipeline uniform
        clf.fit(X_train, y_train)
        results[name] = _evaluate_model(name, clf, X_test, y_test, classes)
        fitted[name] = clf

    best_name = max(results, key=lambda k: results[k]["macro_f1"])
    mlp_json = _export_mlp_json(fitted["MLP_BrowserReady"], scaler, feature_names, classes)
    return best_name, fitted[best_name], scaler, results, mlp_json


def _save_plots(
    out_dir: Path,
    task_label: str,
    classes: List[str],
    best_result: Dict[str, Any],
    all_results: Dict[str, Dict[str, Any]],
    show_plots: bool = False,
) -> None:
    if not show_plots:
        matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    plot_dir = out_dir / "eval_plots"
    plot_dir.mkdir(parents=True, exist_ok=True)

    # 1. Confusion Matrix (counts + row-normalized recall %)
    cm = np.asarray(best_result["confusion_matrix"], dtype=float)
    cm_norm = cm / np.maximum(cm.sum(axis=1, keepdims=True), 1.0)
    size = 11 if len(classes) <= 3 else 13
    fig, axes = plt.subplots(1, 2, figsize=(size, 4.8))
    for ax, mat, title, is_pct in (
        (axes[0], cm, f"{task_label} — Confusion Matrix (Counts)", False),
        (axes[1], cm_norm * 100.0, f"{task_label} — Recall %", True),
    ):
        im = ax.imshow(mat, cmap="YlGnBu")
        ax.set_xticks(range(len(classes)), classes, rotation=25 if len(classes) > 3 else 0)
        ax.set_yticks(range(len(classes)), classes)
        ax.set_xlabel("Predicted")
        ax.set_ylabel("Actual")
        ax.set_title(title)
        thresh = mat.max() * 0.55 if mat.size else 0.0
        for i in range(len(classes)):
            for j in range(len(classes)):
                v = mat[i, j]
                txt = f"{v:.1f}%" if is_pct else f"{int(v)}"
                ax.text(
                    j,
                    i,
                    txt,
                    ha="center",
                    va="center",
                    color="white" if v > thresh else "black",
                    fontsize=8 if len(classes) > 3 else 10,
                )
        fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)
    fig.tight_layout()
    fig.savefig(plot_dir / f"{task_label}_confusion_matrix.png", dpi=150)
    if not show_plots:
        plt.close(fig)

    # 2. Model Comparison (Accuracy vs Macro-F1)
    names = list(all_results.keys())
    accs = [all_results[n]["accuracy"] for n in names]
    f1s = [all_results[n]["macro_f1"] for n in names]
    x = np.arange(len(names))
    w = 0.34
    fig, ax = plt.subplots(figsize=(7.5, 4.3))
    ax.bar(x - w / 2, accs, width=w, label="Accuracy", color="#4f7c59")
    ax.bar(x + w / 2, f1s, width=w, label="Macro-F1", color="#e07a3c")
    ax.set_xticks(x, names)
    ax.set_ylim(0.0, 1.05)
    ax.set_ylabel("Score")
    ax.set_title(f"{task_label} — Classifier Comparison")
    ax.grid(axis="y", linestyle="--", alpha=0.4)
    ax.legend()
    for bars in ax.containers:
        ax.bar_label(cast(Any, bars), fmt="%.3f", fontsize=8, padding=2)
    fig.tight_layout()
    fig.savefig(plot_dir / f"{task_label}_model_comparison.png", dpi=150)
    if not show_plots:
        plt.close(fig)


def train_all(
    csv_path: Path = DEFAULT_CSV,
    out_dir: Path = DEFAULT_OUT_DIR,
    seed: int = 42,
    show_plots: bool = False,
) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    df = pd.read_csv(csv_path)
    train_df = df[df["split"] == "train"].reset_index(drop=True)
    test_df = df[df["split"] == "test"].reset_index(drop=True)

    bs_cols = [c for c in df.columns if c.startswith("bs_")]
    geom_cols = [c for c in FEATURE_NAMES if c in df.columns]
    both_cols = geom_cols + bs_cols

    full_report: Dict[str, Any] = {
        "model_version": out_dir.name,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "source_dataset": "RAF-DB (official train/test split via MediaPipe FaceLandmarker)",
        "clinically_validated": False,
        "no_external_llm": True,
        "counts": {
            "train_faces": int(len(train_df)),
            "test_faces": int(len(test_df)),
            "geometric_features": len(geom_cols),
            "blendshape_features": len(bs_cols),
        },
        "tasks": {},
    }

    # Task 1: Omega 3-class care cues (Calm / Uneasy / Discomfort)
    cue_to_idx = {c: i for i, c in enumerate(OMEGA_CUE_CLASSES)}
    y_tr_cue = train_df["omega_cue"].map(cue_to_idx).to_numpy(dtype=np.int64)
    y_te_cue = test_df["omega_cue"].map(cue_to_idx).to_numpy(dtype=np.int64)

    # Primary browser-compatible (37 geometric landmark ratios — exact match to FaceTracker.tsx)
    best_g_name, best_g_clf, g_scaler, g_res, g_mlp_json = _build_and_benchmark(
        train_df[geom_cols].to_numpy(dtype=np.float32),
        y_tr_cue,
        test_df[geom_cols].to_numpy(dtype=np.float32),
        y_te_cue,
        OMEGA_CUE_CLASSES,
        geom_cols,
        seed,
    )
    joblib.dump(best_g_clf, out_dir / "omega_cue_landmarks_clf.joblib")
    joblib.dump(g_scaler, out_dir / "omega_cue_landmarks_scaler.joblib")
    (out_dir / "omega_cue_mlp_browser.json").write_text(json.dumps(g_mlp_json), encoding="utf-8")
    _save_plots(out_dir, "omega_cue_landmarks", OMEGA_CUE_CLASSES, g_res[best_g_name], g_res, show_plots)
    full_report["tasks"]["omega_cue_landmarks_only"] = {
        "best_model": best_g_name,
        "classes": OMEGA_CUE_CLASSES,
        "feature_count": len(geom_cols),
        "results": g_res,
    }

    # High-accuracy combined (37 ratios + 52 official MediaPipe blendshapes)
    if bs_cols:
        best_b_name, best_b_clf, b_scaler, b_res, b_mlp_json = _build_and_benchmark(
            train_df[both_cols].to_numpy(dtype=np.float32),
            y_tr_cue,
            test_df[both_cols].to_numpy(dtype=np.float32),
            y_te_cue,
            OMEGA_CUE_CLASSES,
            both_cols,
            seed,
        )
        joblib.dump(best_b_clf, out_dir / "omega_cue_full_clf.joblib")
        joblib.dump(b_scaler, out_dir / "omega_cue_full_scaler.joblib")
        (out_dir / "omega_cue_full_mlp.json").write_text(json.dumps(b_mlp_json), encoding="utf-8")
        _save_plots(out_dir, "omega_cue_full", OMEGA_CUE_CLASSES, b_res[best_b_name], b_res, show_plots)
        full_report["tasks"]["omega_cue_landmarks_plus_blendshapes"] = {
            "best_model": best_b_name,
            "classes": OMEGA_CUE_CLASSES,
            "feature_count": len(both_cols),
            "results": b_res,
        }

    # Task 2: 7-class RAF-DB expression benchmark (full features if available)
    expr_to_idx = {c: i for i, c in enumerate(EXPRESSION_CLASSES)}
    y_tr_exp = train_df["expression"].map(expr_to_idx).to_numpy(dtype=np.int64)
    y_te_exp = test_df["expression"].map(expr_to_idx).to_numpy(dtype=np.int64)
    feat_cols = both_cols if bs_cols else geom_cols
    best_e_name, best_e_clf, e_scaler, e_res, _ = _build_and_benchmark(
        train_df[feat_cols].to_numpy(dtype=np.float32),
        y_tr_exp,
        test_df[feat_cols].to_numpy(dtype=np.float32),
        y_te_exp,
        EXPRESSION_CLASSES,
        feat_cols,
        seed,
    )
    joblib.dump(best_e_clf, out_dir / "raf_expression_7class_clf.joblib")
    joblib.dump(e_scaler, out_dir / "raf_expression_7class_scaler.joblib")
    _save_plots(out_dir, "raf_expression_7class", EXPRESSION_CLASSES, e_res[best_e_name], e_res, show_plots)
    full_report["tasks"]["raf_expression_7class"] = {
        "best_model": best_e_name,
        "classes": EXPRESSION_CLASSES,
        "feature_count": len(feat_cols),
        "results": e_res,
    }

    (out_dir / "metrics.json").write_text(json.dumps(full_report, indent=2), encoding="utf-8")
    (out_dir / "config.json").write_text(
        json.dumps(
            {
                "model_version": out_dir.name,
                "clinically_validated": False,
                "no_external_llm": True,
                "omega_cue_classes": OMEGA_CUE_CLASSES,
                "expression_classes": EXPRESSION_CLASSES,
                "mapping": {
                    "Calm": ["Happiness", "Neutral"],
                    "Uneasy": ["Surprise", "Sadness"],
                    "Discomfort": ["Fear", "Disgust", "Anger"],
                },
                "geometric_features": geom_cols,
                "blendshape_features": bs_cols,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    return full_report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train local RAF-DB face gesture models.")
    parser.add_argument("--csv", type=Path, default=DEFAULT_CSV)
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--show", action="store_true")
    args = parser.parse_args()
    report = train_all(csv_path=args.csv, out_dir=args.out_dir, seed=args.seed, show_plots=args.show)
    print(json.dumps(report, indent=2))
