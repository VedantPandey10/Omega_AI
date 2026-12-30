"""Clean & convert Dataset_1.csv (+ optional healthy baseline rows from 2024 vitals CSV)
into Omega AI's canonical NEWS2-labeled training CSV.

Drops leaky/metadata columns (`eventtime`, `next_event`, `hrs_to_firstevent`,
`prev_event`, `admittime`, `dischtime`) and filters physiologically impossible values.

NOTE: Both source Kaggle CSVs are non-clinical/synthetic datasets. Keep
`clinically_validated: false` on any model trained from this output.
"""

from __future__ import annotations

import argparse
import csv
import random
from collections import Counter
from pathlib import Path
from typing import Tuple

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DATASET_1 = REPO_ROOT / "ml" / "data" / "raw" / "Dataset_1.csv"
DEFAULT_VITALS_2024 = REPO_ROOT / "ml" / "data" / "raw" / "human_vital_signs_dataset_2024.csv"
DEFAULT_OUTPUT = REPO_ROOT / "ml" / "data" / "processed" / "vitals_news2_v1.csv"

CANONICAL_COLUMNS = [
    "subject_id",
    "heart_rate",
    "respiratory_rate",
    "body_temperature",
    "spo2",
    "severity_label",
    "adversity_score",
    "news2_score",
    "label_source",
]


def compute_news2(
    hr: float,
    rr: float,
    sbp: float | None,
    temp: float,
    spo2: float,
    avpu: int = 1,
    supplemental_o2: int = 0,
) -> Tuple[int, bool]:
    """Compute Royal College of Physicians NEWS2 aggregate score and single-3 flag."""
    total = 0
    any_three = False

    def add(points: int) -> None:
        nonlocal total, any_three
        total += points
        if points == 3:
            any_three = True

    # Respiration rate (breaths/min)
    if rr <= 8 or rr >= 25:
        add(3)
    elif 21 <= rr <= 24:
        add(2)
    elif 9 <= rr <= 11:
        add(1)

    # SpO2 Scale 1 (%)
    if spo2 <= 91:
        add(3)
    elif 92 <= spo2 <= 93:
        add(2)
    elif 94 <= spo2 <= 95:
        add(1)

    # Supplemental oxygen (air=0, oxygen=2)
    if supplemental_o2 == 1:
        add(2)

    # Systolic BP (mmHg) when measured
    if sbp is not None:
        if sbp <= 90 or sbp >= 220:
            add(3)
        elif 91 <= sbp <= 100:
            add(2)
        elif 101 <= sbp <= 110:
            add(1)

    # Pulse / Heart Rate (BPM)
    if hr <= 40 or hr >= 131:
        add(3)
    elif 111 <= hr <= 130:
        add(2)
    elif 41 <= hr <= 50 or 91 <= hr <= 110:
        add(1)

    # Temperature (°C)
    if temp <= 35.0:
        add(3)
    elif temp >= 39.1:
        add(2)
    elif 35.1 <= temp <= 36.0 or 38.1 <= temp <= 39.0:
        add(1)

    # Consciousness (ACVPU: 1=Alert, !=1=CVPU)
    if avpu != 1:
        add(3)

    return total, any_three


def news2_to_targets(score: int, any_three: bool) -> Tuple[int, float]:
    """Map NEWS2 aggregate score to (severity_label, adversity_score 0-100)."""
    if score >= 7:
        label = 2  # Severe -> "Urgent need"
    elif score >= 5 or any_three:
        label = 1  # Doubtful -> "May need doctor"
    else:
        label = 0  # Normal -> None
    adversity = round(min(100.0, (score / 20.0) * 100.0), 2)
    return label, adversity


def valid_vitals(hr: float, rr: float, sbp: float | None, temp: float, spo2: float) -> bool:
    if not (30.0 <= hr <= 220.0):
        return False
    if not (4.0 <= rr <= 60.0):
        return False
    if not (32.0 <= temp <= 43.0):
        return False
    if not (50.0 <= spo2 <= 100.0):
        return False
    if sbp is not None and not (40.0 <= sbp <= 300.0):
        return False
    return True


def build_canonical_csv(
    dataset1_path: Path = DEFAULT_DATASET_1,
    vitals2024_path: Path = DEFAULT_VITALS_2024,
    output_path: Path = DEFAULT_OUTPUT,
    supplement_normal: int = 0,
    seed: int = 42,
) -> dict:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    out_rows = []
    dropped = 0
    class_counts: Counter[int] = Counter()

    with dataset1_path.open(newline="", encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            try:
                hr = float(row["HR"])
                rr = float(row["RR"])
                sbp = float(row["SBP"])
                temp = float(row["TEMP"])
                spo2 = float(row["SPO2"])
                avpu = int(row.get("avpu", 1) or 1)
                mask = int(row.get("masktype", 0) or 0)
            except (KeyError, ValueError):
                dropped += 1
                continue

            if not valid_vitals(hr, rr, sbp, temp, spo2):
                dropped += 1
                continue

            # Derive label strictly from the 4 Omega-monitored vitals? Keep full 7-param NEWS2
            # and explicitly document label_source as NEWS2_7param_derived.
            score, any_three = compute_news2(hr, rr, sbp, temp, spo2, avpu, mask)
            label, adversity = news2_to_targets(score, any_three)
            class_counts[label] += 1
            out_rows.append(
                {
                    "subject_id": f"d1_{row['hadm_id']}",
                    "heart_rate": round(hr, 2),
                    "respiratory_rate": round(rr, 2),
                    "body_temperature": round(temp, 2),
                    "spo2": round(spo2, 2),
                    "severity_label": label,
                    "adversity_score": adversity,
                    "news2_score": score,
                    "label_source": "NEWS2_7param_derived_dataset1",
                }
            )

    added_2024 = 0
    if supplement_normal > 0 and vitals2024_path.exists():
        # Relabel strictly with NEWS2 (DO NOT reuse the dataset's BMI/HR>90 "High Risk" label!)
        candidates = []
        with vitals2024_path.open(newline="", encoding="utf-8-sig") as f:
            for row in csv.DictReader(f):
                try:
                    hr = float(row["Heart Rate"])
                    rr = float(row["Respiratory Rate"])
                    sbp = float(row["Systolic Blood Pressure"])
                    temp = float(row["Body Temperature"])
                    spo2 = float(row["Oxygen Saturation"])
                except (KeyError, ValueError):
                    continue
                if not valid_vitals(hr, rr, sbp, temp, spo2):
                    continue
                score, any_three = compute_news2(hr, rr, sbp, temp, spo2, avpu=1, supplemental_o2=0)
                if score == 0 and not any_three:
                    candidates.append(
                        {
                            "subject_id": f"v24_{row['Patient ID']}",
                            "heart_rate": round(hr, 2),
                            "respiratory_rate": round(rr, 2),
                            "body_temperature": round(temp, 2),
                            "spo2": round(spo2, 2),
                            "severity_label": 0,
                            "adversity_score": 0.0,
                            "news2_score": 0,
                            "label_source": "NEWS2_vitals_only_2024_normal",
                        }
                    )
        rng = random.Random(seed)
        rng.shuffle(candidates)
        picked = candidates[:supplement_normal]
        out_rows.extend(picked)
        added_2024 = len(picked)
        class_counts[0] += added_2024

    with output_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=CANONICAL_COLUMNS)
        writer.writeheader()
        writer.writerows(out_rows)

    return {
        "output": str(output_path),
        "dataset1_kept": len(out_rows) - added_2024,
        "dataset1_dropped_invalid": dropped,
        "vitals2024_normal_added": added_2024,
        "total_rows": len(out_rows),
        "class_counts": {str(k): int(v) for k, v in sorted(class_counts.items())},
        "unique_subjects": len({r["subject_id"] for r in out_rows}),
    }


if __name__ == "__main__":
    import json

    parser = argparse.ArgumentParser(description="Clean and label Kaggle vitals CSVs with NEWS2.")
    parser.add_argument("--dataset1", type=Path, default=DEFAULT_DATASET_1)
    parser.add_argument("--vitals2024", type=Path, default=DEFAULT_VITALS_2024)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--supplement-normal", type=int, default=0)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    summary = build_canonical_csv(
        dataset1_path=args.dataset1,
        vitals2024_path=args.vitals2024,
        output_path=args.output,
        supplement_normal=args.supplement_normal,
        seed=args.seed,
    )
    print(json.dumps(summary, indent=2))
