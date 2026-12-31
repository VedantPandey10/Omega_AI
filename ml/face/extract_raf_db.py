"""Extract normalized MediaPipe FaceLandmarker features from RAF-DB images.

Reads `D:\\Downloads\\DATASET\\{train,test}\\{1..7}\\*.jpg` without copying 15,339 tiny
images into OneDrive, pads & upscales each 100x100 aligned face to 256x256 for reliable
detection, and writes ONE compact CSV (`ml/data/processed/raf_db_landmarks.csv`).

Label mapping (official RAF-DB basic 7-class):
  1=Surprise, 2=Fear, 3=Disgust, 4=Happiness, 5=Sadness, 6=Anger, 7=Neutral

Omega 3-class care-cue mapping (non-diagnostic visual cues only):
  Calm       <- Happiness (4), Neutral (7)
  Uneasy     <- Surprise (1), Sadness (5)
  Discomfort <- Fear (2), Disgust (3), Anger (6)
"""

from __future__ import annotations

import argparse
import csv
import json
import time
from collections import Counter
from pathlib import Path
from typing import Dict, List

import cv2
import mediapipe as mp
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

from ml.face.features import FEATURE_NAMES, extract_landmark_features

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_RAF_ROOT = Path(r"D:\Downloads\DATASET")
DEFAULT_TASK_PATH = REPO_ROOT / "ml" / "face" / "assets" / "face_landmarker.task"
DEFAULT_OUT_CSV = REPO_ROOT / "ml" / "data" / "processed" / "raf_db_landmarks.csv"
DEFAULT_SUMMARY = REPO_ROOT / "ml" / "data" / "processed" / "raf_db_summary.json"

RAF_LABELS: Dict[str, str] = {
    "1": "Surprise",
    "2": "Fear",
    "3": "Disgust",
    "4": "Happiness",
    "5": "Sadness",
    "6": "Anger",
    "7": "Neutral",
}

OMEGA_CUE_MAP: Dict[str, str] = {
    "Happiness": "Calm",
    "Neutral": "Calm",
    "Surprise": "Uneasy",
    "Sadness": "Uneasy",
    "Fear": "Discomfort",
    "Disgust": "Discomfort",
    "Anger": "Discomfort",
}


def _prep_image(img_bgr):
    """Pad & upscale 100x100 tightly-cropped aligned face so MediaPipe reliably detects it."""
    padded = cv2.copyMakeBorder(
        img_bgr, 32, 32, 32, 32, borderType=cv2.BORDER_REPLICATE
    )
    resized = cv2.resize(padded, (256, 256), interpolation=cv2.INTER_CUBIC)
    return cv2.cvtColor(resized, cv2.COLOR_BGR2RGB)


def extract_dataset(
    raf_root: Path = DEFAULT_RAF_ROOT,
    task_path: Path = DEFAULT_TASK_PATH,
    out_csv: Path = DEFAULT_OUT_CSV,
    summary_json: Path = DEFAULT_SUMMARY,
    limit_per_class: int = 0,
) -> dict:
    if not task_path.exists():
        raise FileNotFoundError(f"Missing face_landmarker.task at {task_path}")
    if not raf_root.exists():
        raise FileNotFoundError(f"Missing RAF-DB directory at {raf_root}")

    t0 = time.time()
    out_csv.parent.mkdir(parents=True, exist_ok=True)
    summary_json.parent.mkdir(parents=True, exist_ok=True)

    base_options = mp_python.BaseOptions(model_asset_path=str(task_path))
    options = vision.FaceLandmarkerOptions(
        base_options=base_options,
        running_mode=vision.RunningMode.IMAGE,
        num_faces=1,
        min_face_detection_confidence=0.25,
        min_face_presence_confidence=0.25,
        output_face_blendshapes=True,
    )

    blendshape_names: List[str] = []
    detected_counts: Counter[str] = Counter()
    missed_counts: Counter[str] = Counter()
    cue_counts: Counter[str] = Counter()
    total_seen = 0
    total_kept = 0

    with vision.FaceLandmarker.create_from_options(options) as landmarker:
        # Probe blendshape names lazily from the first detected image
        rows_buffer: List[dict] = []

        for split in ("train", "test"):
            split_dir = raf_root / split
            if not split_dir.exists():
                continue
            for folder_id, expr_name in sorted(RAF_LABELS.items()):
                cls_dir = split_dir / folder_id
                if not cls_dir.exists():
                    continue
                imgs = sorted(cls_dir.glob("*.jpg"))
                if limit_per_class > 0:
                    imgs = imgs[:limit_per_class]

                for img_path in imgs:
                    total_seen += 1
                    bgr = cv2.imread(str(img_path))
                    if bgr is None:
                        missed_counts[f"{split}:{expr_name}"] += 1
                        continue
                    rgb = _prep_image(bgr)
                    mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
                    res = landmarker.detect(mp_img)

                    if not res.face_landmarks:
                        missed_counts[f"{split}:{expr_name}"] += 1
                        continue

                    lms = res.face_landmarks[0]
                    feats = extract_landmark_features(lms)

                    # Optional blendshapes (52 ARKit scores)
                    bs_map: Dict[str, float] = {}
                    if res.face_blendshapes and res.face_blendshapes[0]:
                        if not blendshape_names:
                            blendshape_names = [
                                f"bs_{b.category_name}" for b in res.face_blendshapes[0]
                            ]
                        for b in res.face_blendshapes[0]:
                            bs_map[f"bs_{b.category_name}"] = round(float(b.score), 5)

                    cue = OMEGA_CUE_MAP[expr_name]
                    row: Dict[str, object] = {
                        "split": split,
                        "image_name": img_path.name,
                        "expression": expr_name,
                        "omega_cue": cue,
                    }
                    for name, val in zip(FEATURE_NAMES, feats):
                        row[name] = round(val, 6)
                    for bname in blendshape_names:
                        row[bname] = bs_map.get(bname, 0.0)

                    rows_buffer.append(row)
                    total_kept += 1
                    detected_counts[f"{split}:{expr_name}"] += 1
                    cue_counts[f"{split}:{cue}"] += 1

                    if total_seen % 1000 == 0:
                        elapsed = time.time() - t0
                        print(
                            f"[RAF-DB] {total_seen} scanned | {total_kept} detected "
                            f"({100.0 * total_kept / max(1, total_seen):.1f}%) | "
                            f"{total_seen / max(elapsed, 0.01):.1f} img/s",
                            flush=True,
                        )

    fieldnames = ["split", "image_name", "expression", "omega_cue"] + FEATURE_NAMES + blendshape_names
    with out_csv.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows_buffer)

    elapsed = round(time.time() - t0, 2)
    summary = {
        "source_dir": str(raf_root),
        "output_csv": str(out_csv),
        "total_images_scanned": total_seen,
        "faces_detected": total_kept,
        "faces_missed": total_seen - total_kept,
        "detection_rate": round(total_kept / max(1, total_seen), 4),
        "geometric_features": len(FEATURE_NAMES),
        "blendshape_features": len(blendshape_names),
        "detected_by_split_and_expression": dict(sorted(detected_counts.items())),
        "detected_by_split_and_omega_cue": dict(sorted(cue_counts.items())),
        "missed_by_split_and_expression": dict(sorted(missed_counts.items())),
        "elapsed_seconds": elapsed,
        "clinically_validated": False,
    }
    summary_json.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Extract MediaPipe landmarks from RAF-DB.")
    parser.add_argument("--raf-root", type=Path, default=DEFAULT_RAF_ROOT)
    parser.add_argument("--task-path", type=Path, default=DEFAULT_TASK_PATH)
    parser.add_argument("--out-csv", type=Path, default=DEFAULT_OUT_CSV)
    parser.add_argument("--summary", type=Path, default=DEFAULT_SUMMARY)
    parser.add_argument("--limit-per-class", type=int, default=0)
    args = parser.parse_args()
    print(
        json.dumps(
            extract_dataset(
                raf_root=args.raf_root,
                task_path=args.task_path,
                out_csv=args.out_csv,
                summary_json=args.summary,
                limit_per_class=args.limit_per_class,
            ),
            indent=2,
        )
    )
