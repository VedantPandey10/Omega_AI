"""Evaluate a trained Omega AI health model using pandas, numpy, and matplotlib.

Computes held-out (subject-independent) classification metrics (accuracy, macro-F1,
weighted-F1, per-class precision/recall/F1, confusion matrix) and regression metrics
(MAE, RMSE, R^2), prints summary tables, and saves matplotlib PNG plots.

Usage:
    backend\\.venv\\Scripts\\python.exe -m ml.evaluation.evaluate_model ^
        --model-dir ml\\models\\omega-health-ml-v4.0.0 ^
        --csv ml\\data\\processed\\vitals_news2_all.csv
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any, Dict, List, cast

import joblib
import matplotlib
import numpy as np
import pandas as pd
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
    mean_absolute_error,
    r2_score,
    root_mean_squared_error,
)

CLASSES = ["Normal", "Doubtful", "Severe"]


def _subject_test_mask(subjects: pd.Series, seed: int = 42) -> np.ndarray:
    """Reproduce the exact subject-independent 70/15/15 test split used in training."""
    subj_str = subjects.astype(str)
    unique_subjects = sorted(subj_str.unique().tolist())
    rng = np.random.default_rng(seed)
    rng.shuffle(unique_subjects)
    n_train = max(1, int(len(unique_subjects) * 0.70))
    n_val = max(1, int(len(unique_subjects) * 0.15))
    test_subjs = set(unique_subjects[n_train + n_val :])
    return subj_str.isin(test_subjs).to_numpy(dtype=bool)


def evaluate(
    model_dir: Path,
    csv_path: Path,
    output_dir: Path | None = None,
    seed: int = 42,
    show_plots: bool = False,
) -> Dict[str, Any]:
    if not show_plots:
        matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    out_dir = output_dir or (model_dir / "eval_plots")
    out_dir.mkdir(parents=True, exist_ok=True)

    config = json.loads((model_dir / "config.json").read_text(encoding="utf-8"))
    feature_names: List[str] = list(config["feature_names"])

    df = pd.read_csv(csv_path)
    test_mask = _subject_test_mask(df["subject_id"], seed=seed)
    test_df = df.loc[test_mask].reset_index(drop=True)

    X_raw = test_df[feature_names].to_numpy(dtype=np.float32)
    y_cls = test_df["severity_label"].astype(int).to_numpy()
    y_reg = test_df["adversity_score"].astype(float).to_numpy()

    imputer_path = model_dir / "imputer.joblib"
    if imputer_path.exists():
        imputer = joblib.load(imputer_path)
        X_raw = imputer.transform(X_raw)
    scaler = joblib.load(model_dir / "scaler.joblib")
    clf = joblib.load(model_dir / "classifier.joblib")
    reg = joblib.load(model_dir / "regressor.joblib")

    X_test = scaler.transform(X_raw)
    y_pred = clf.predict(X_test)
    r_pred = np.clip(reg.predict(X_test), 0.0, 100.0)

    report = cast(
        Dict[str, Dict[str, float]],
        classification_report(
            y_cls,
            y_pred,
            labels=[0, 1, 2],
            target_names=CLASSES,
            output_dict=True,
            zero_division=cast(Any, 0),
        ),
    )

    acc = float(accuracy_score(y_cls, y_pred))
    macro_f1 = float(f1_score(y_cls, y_pred, average="macro", zero_division=cast(Any, 0)))
    weighted_f1 = float(f1_score(y_cls, y_pred, average="weighted", zero_division=cast(Any, 0)))
    cm = confusion_matrix(y_cls, y_pred, labels=[0, 1, 2])
    mae = float(mean_absolute_error(y_reg, r_pred))
    rmse = float(root_mean_squared_error(y_reg, r_pred))
    r2 = float(r2_score(y_reg, r_pred))

    summary_df = pd.DataFrame(
        [
            {
                "Class": name,
                "Precision": round(float(report[name]["precision"]), 4),
                "Recall": round(float(report[name]["recall"]), 4),
                "F1": round(float(report[name]["f1-score"]), 4),
                "Support": int(report[name]["support"]),
            }
            for name in CLASSES
        ]
    )
    print(f"\n=== Model Evaluation: {model_dir.name} (held-out {len(test_df):,} rows) ===")
    print(f"Accuracy: {acc:.4f} | Macro-F1: {macro_f1:.4f} | Weighted-F1: {weighted_f1:.4f}")
    print(f"Regression MAE: {mae:.3f} | RMSE: {rmse:.3f} | R^2: {r2:.4f}\n")
    print(summary_df.to_string(index=False))

    # Per-source breakdown if multiple sources exist
    per_source_rows = []
    if "label_source" in test_df.columns and test_df["label_source"].nunique() > 1:
        for src, grp in test_df.groupby("label_source"):
            idx = grp.index.to_numpy()
            ys, ps = y_cls[idx], y_pred[idx]
            rs, rps = y_reg[idx], r_pred[idx]
            sr = cast(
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
            per_source_rows.append(
                {
                    "Source": str(src),
                    "Rows": int(len(idx)),
                    "Accuracy": round(float(accuracy_score(ys, ps)), 4),
                    "Macro_F1": round(float(f1_score(ys, ps, average="macro", zero_division=cast(Any, 0))), 4),
                    "Severe_Recall": round(float(sr["Severe"]["recall"]), 4),
                    "MAE": round(float(mean_absolute_error(rs, rps)), 3),
                }
            )
        print("\n=== Per-Source Held-Out Breakdown ===")
        print(pd.DataFrame(per_source_rows).to_string(index=False))

    # Plot 1: Confusion matrix (counts + row-normalized recall %)
    fig, axes = plt.subplots(1, 2, figsize=(11, 4.5))
    cm_norm = cm / np.maximum(cm.sum(axis=1, keepdims=True), 1)
    for ax, mat, title, fmt in (
        (axes[0], cm, "Confusion Matrix (Counts)", "d"),
        (axes[1], cm_norm * 100.0, "Confusion Matrix (Recall %)", ".1f"),
    ):
        im = ax.imshow(mat, cmap="YlGnBu")
        ax.set_xticks(range(3), CLASSES)
        ax.set_yticks(range(3), CLASSES)
        ax.set_xlabel("Predicted")
        ax.set_ylabel("Actual")
        ax.set_title(title)
        thresh = mat.max() * 0.55 if mat.size else 0.0
        for i in range(3):
            for j in range(3):
                val = mat[i, j]
                label = f"{int(val):,}" if fmt == "d" else f"{val:.1f}%"
                ax.text(
                    j,
                    i,
                    label,
                    ha="center",
                    va="center",
                    color="white" if val > thresh else "black",
                    fontsize=10,
                )
        fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)
    fig.tight_layout()
    cm_path = out_dir / "confusion_matrix.png"
    fig.savefig(cm_path, dpi=150)
    if not show_plots:
        plt.close(fig)

    # Plot 2: Precision / Recall / F1 grouped bar chart
    x = np.arange(len(CLASSES))
    w = 0.25
    fig, ax = plt.subplots(figsize=(7.5, 4.5))
    ax.bar(x - w, summary_df["Precision"], width=w, label="Precision", color="#4f7c59")
    ax.bar(x, summary_df["Recall"], width=w, label="Recall", color="#e07a3c")
    ax.bar(x + w, summary_df["F1"], width=w, label="F1-Score", color="#5b7aa8")
    ax.set_xticks(x, CLASSES)
    ax.set_ylim(0.0, 1.08)
    ax.set_ylabel("Score")
    ax.set_title(f"{model_dir.name} — Per-Class Precision, Recall & F1")
    ax.grid(axis="y", linestyle="--", alpha=0.4)
    ax.legend()
    for bars in ax.containers:
        ax.bar_label(cast(Any, bars), fmt="%.3f", fontsize=8, padding=2)
    fig.tight_layout()
    cls_path = out_dir / "classification_metrics.png"
    fig.savefig(cls_path, dpi=150)
    if not show_plots:
        plt.close(fig)

    # Plot 3: Regression scatter + residuals (subsample to 8,000 points for crisp rendering)
    rng = np.random.default_rng(seed)
    n_plot = min(8000, len(y_reg))
    sel = rng.choice(len(y_reg), size=n_plot, replace=False) if len(y_reg) > n_plot else np.arange(len(y_reg))
    fig, axes = plt.subplots(1, 2, figsize=(11, 4.5))
    axes[0].scatter(y_reg[sel], r_pred[sel], s=6, alpha=0.35, color="#e07a3c")
    axes[0].plot([0, 100], [0, 100], "--", color="#2d3b2e", linewidth=1.2, label="Ideal y = x")
    axes[0].set_xlabel("Actual Adversity Score")
    axes[0].set_ylabel("Predicted Adversity Score")
    axes[0].set_title(f"Adversity Score (R²={r2:.4f}, MAE={mae:.3f})")
    axes[0].legend()
    axes[0].grid(alpha=0.3)

    residuals = r_pred - y_reg
    axes[1].hist(residuals, bins=50, color="#4f7c59", alpha=0.85)
    axes[1].axvline(0, color="#c0392b", linestyle="--", linewidth=1.2)
    axes[1].set_xlabel("Residual (Predicted - Actual)")
    axes[1].set_ylabel("Count")
    axes[1].set_title(f"Residuals (RMSE={rmse:.3f})")
    axes[1].grid(alpha=0.3)
    fig.tight_layout()
    reg_path = out_dir / "regression_diagnostics.png"
    fig.savefig(reg_path, dpi=150)
    if not show_plots:
        plt.close(fig)

    # Plot 4: Feature importances
    if hasattr(clf, "feature_importances_") and hasattr(reg, "feature_importances_"):
        fig, axes = plt.subplots(1, 2, figsize=(10.5, 4.0))
        for ax, model, title, color in (
            (axes[0], clf, "Classifier Feature Importance", "#4f7c59"),
            (axes[1], reg, "Regressor Feature Importance", "#e07a3c"),
        ):
            imp = pd.Series(model.feature_importances_, index=feature_names).sort_values()
            imp.plot(kind="barh", ax=ax, color=color)
            ax.set_title(title)
            ax.set_xlabel("Importance")
            ax.grid(axis="x", linestyle="--", alpha=0.35)
        fig.tight_layout()
        imp_path = out_dir / "feature_importance.png"
        fig.savefig(imp_path, dpi=150)
        if not show_plots:
            plt.close(fig)
    else:
        imp_path = None

    # Save tabular CSV report alongside plots
    summary_df.to_csv(out_dir / "per_class_metrics.csv", index=False)
    if per_source_rows:
        pd.DataFrame(per_source_rows).to_csv(out_dir / "per_source_metrics.csv", index=False)

    print(f"\nSaved plots and CSVs to: {out_dir}")
    if show_plots:
        plt.show()
    return {
        "model_version": model_dir.name,
        "test_rows": int(len(test_df)),
        "accuracy": round(acc, 4),
        "macro_f1": round(macro_f1, 4),
        "weighted_f1": round(weighted_f1, 4),
        "mae": round(mae, 3),
        "rmse": round(rmse, 3),
        "r2": round(r2, 4),
        "per_class": summary_df.to_dict(orient="records"),
        "per_source": per_source_rows,
        "plots": [str(cm_path), str(cls_path), str(reg_path)] + ([str(imp_path)] if imp_path else []),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Evaluate Omega AI ML model with pandas & matplotlib.")
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--csv", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, default=None)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument(
        "--show",
        action="store_true",
        help="Open interactive Matplotlib windows in addition to saving PNGs.",
    )
    args = parser.parse_args()
    evaluate(
        model_dir=args.model_dir,
        csv_path=args.csv,
        output_dir=args.output_dir,
        seed=args.seed,
        show_plots=args.show,
    )
