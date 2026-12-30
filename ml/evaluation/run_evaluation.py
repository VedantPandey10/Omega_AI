"""One-click / direct-run evaluation script for Omega AI health ML models.

Just press Run (Play button) in VS Code / Antigravity IDE, or run:
    backend\\.venv\\Scripts\\python.exe ml\\evaluation\\run_evaluation.py

Change MODEL_VERSION or SHOW_PLOTS below if you want to inspect another model.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

# Allow running directly as a file without `-m`
REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

# If launched with a Python interpreter missing ML dependencies (e.g., root .venv),
# automatically re-run with backend/.venv where joblib/sklearn/pandas/matplotlib live.
try:
    import joblib  # noqa: F401
    import matplotlib  # noqa: F401
    import pandas  # noqa: F401
except ModuleNotFoundError:
    backend_py = REPO_ROOT / "backend" / ".venv" / "Scripts" / "python.exe"
    if backend_py.exists() and Path(sys.executable).resolve() != backend_py.resolve():
        raise SystemExit(subprocess.call([str(backend_py), str(Path(__file__).resolve())]))
    raise

from ml.evaluation.evaluate_model import evaluate

# ---------------------------------------------------------------------------
# Configuration — edit these values to evaluate a different model version
# ---------------------------------------------------------------------------
MODEL_VERSION = "omega-health-ml-v4.0.0"

DATASET_BY_MODEL = {
    "omega-health-ml-v4.0.0": REPO_ROOT / "ml" / "data" / "processed" / "vitals_news2_all.csv",
    "omega-health-ml-v3.0.0": REPO_ROOT / "ml" / "data" / "processed" / "vitals_news2_physionet2019.csv",
    "omega-health-ml-v2.0.0": REPO_ROOT / "ml" / "data" / "processed" / "vitals_news2_combined.csv",
    "omega-health-ml-v2.0.0-d1": REPO_ROOT / "ml" / "data" / "processed" / "vitals_news2_d1_only.csv",
}

SHOW_PLOTS = True   # True = pop up interactive Matplotlib windows; False = save PNGs only
SEED = 42           # Must match training seed to reproduce the exact held-out test split
# ---------------------------------------------------------------------------


def main() -> None:
    model_dir = REPO_ROOT / "ml" / "models" / MODEL_VERSION
    csv_path = DATASET_BY_MODEL.get(MODEL_VERSION)

    if not model_dir.exists():
        raise FileNotFoundError(f"Model directory not found: {model_dir}")
    if csv_path is None or not csv_path.exists():
        raise FileNotFoundError(f"Dataset CSV not found for {MODEL_VERSION}: {csv_path}")

    print(f"Evaluating {MODEL_VERSION}")
    print(f"Model : {model_dir}")
    print(f"Data  : {csv_path}")
    print(f"Plots : {'interactive windows + PNGs' if SHOW_PLOTS else 'PNGs only'}")

    evaluate(
        model_dir=model_dir,
        csv_path=csv_path,
        seed=SEED,
        show_plots=SHOW_PLOTS,
    )


if __name__ == "__main__":
    main()
