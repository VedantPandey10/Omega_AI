"""One-click / direct-run viewer for the trained RAF-DB local face-cue models.

Click Run (Play button) in VS Code / Antigravity IDE, or run:
    backend\\.venv\\Scripts\\python.exe ml\\face\\run_face_evaluation.py
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

try:
    import joblib  # noqa: F401
    import matplotlib  # noqa: F401
    import pandas  # noqa: F401
except ModuleNotFoundError:
    backend_py = REPO_ROOT / "backend" / ".venv" / "Scripts" / "python.exe"
    if backend_py.exists() and Path(sys.executable).resolve() != backend_py.resolve():
        raise SystemExit(subprocess.call([str(backend_py), str(Path(__file__).resolve())]))
    raise

import matplotlib.image as mpimg
import matplotlib.pyplot as plt
import pandas as pd

MODEL_DIR = REPO_ROOT / "ml" / "models" / "omega-face-cue-v1.0.0"
SHOW_PLOTS = True


def main() -> None:
    metrics_path = MODEL_DIR / "metrics.json"
    if not metrics_path.exists():
        raise FileNotFoundError(
            f"{metrics_path} not found yet. Run `python -m ml.face.train_face_models` first."
        )

    report = json.loads(metrics_path.read_text(encoding="utf-8"))
    print(f"\n=== {report['model_version']} (no_external_llm={report['no_external_llm']}) ===")
    print(
        f"Train faces: {report['counts']['train_faces']:,} | "
        f"Test faces: {report['counts']['test_faces']:,} | "
        f"Geom feats: {report['counts']['geometric_features']} | "
        f"Blendshapes: {report['counts']['blendshape_features']}\n"
    )

    rows = []
    for task_name, task_data in report["tasks"].items():
        for model_name, res in task_data["results"].items():
            rows.append(
                {
                    "Task": task_name,
                    "Model": model_name,
                    "Best": "*" if model_name == task_data["best_model"] else "",
                    "Features": task_data["feature_count"],
                    "Accuracy": res["accuracy"],
                    "Macro_F1": res["macro_f1"],
                    "Weighted_F1": res["weighted_f1"],
                }
            )
    print(pd.DataFrame(rows).to_string(index=False))

    plot_dir = MODEL_DIR / "eval_plots"
    pngs = sorted(plot_dir.glob("*.png"))
    if SHOW_PLOTS and pngs:
        for p in pngs:
            img = mpimg.imread(p)
            fig, ax = plt.subplots(figsize=(10, 4.8))
            ax.imshow(img)
            ax.set_title(p.stem.replace("_", " ").title())
            ax.axis("off")
            fig.tight_layout()
        plt.show()


if __name__ == "__main__":
    main()
