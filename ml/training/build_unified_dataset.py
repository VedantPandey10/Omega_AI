"""Build one unified generalized ICU/vitals dataset combining ALL valid datapoints from:
  1. PhysioNet Challenge 2019 (all 40,336 ICU patients, SepsisLabel removed)
  2. Kaggle Dataset_1.csv (all physically valid rows)
  3. Kaggle human_vital_signs_dataset_2024.csv (all physically valid rows)

Every single row is labeled consistently with 4-vital NEWS2 (heart_rate, spo2,
body_temperature, respiratory_rate) so there are zero hidden/unmeasured target
variables and zero sepsis-specific labels.

NOTE: Public/synthetic datasets are NOT clinically validated. Keep
`clinically_validated: false` on any model trained from this output.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
from collections import Counter
from pathlib import Path
from typing import Dict, List

from ml.training.vitals_events_adapter import compute_news2, news2_to_targets, valid_vitals

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_PHYSIONET = REPO_ROOT / "ml" / "data" / "processed" / "vitals_news2_physionet2019.csv"
DEFAULT_DATASET_1 = REPO_ROOT / "ml" / "data" / "raw" / "Dataset_1.csv"
DEFAULT_VITALS_2024 = REPO_ROOT / "ml" / "data" / "raw" / "human_vital_signs_dataset_2024.csv"
DEFAULT_OUTPUT = REPO_ROOT / "ml" / "data" / "processed" / "vitals_news2_all.csv"
DEFAULT_SUMMARY = REPO_ROOT / "ml" / "data" / "processed" / "vitals_news2_all_summary.json"

COLUMNS = [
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


def _update_ranges(ranges: Dict[str, List[float]], hr: float, rr: float, temp: float, spo2: float) -> None:
    for key, val in (
        ("heart_rate", hr),
        ("respiratory_rate", rr),
        ("body_temperature", temp),
        ("spo2", spo2),
    ):
        if val < ranges[key][0]:
            ranges[key][0] = val
        if val > ranges[key][1]:
            ranges[key][1] = val


def build_unified_dataset(
    physionet_csv: Path = DEFAULT_PHYSIONET,
    dataset1_csv: Path = DEFAULT_DATASET_1,
    vitals2024_csv: Path = DEFAULT_VITALS_2024,
    output_csv: Path = DEFAULT_OUTPUT,
    summary_json: Path = DEFAULT_SUMMARY,
) -> dict:
    output_csv.parent.mkdir(parents=True, exist_ok=True)
    summary_json.parent.mkdir(parents=True, exist_ok=True)

    counts_by_source: Counter[str] = Counter()
    dropped_by_source: Counter[str] = Counter()
    class_counts: Counter[int] = Counter()
    class_by_source: Dict[str, Counter[int]] = {}
    subjects = set()
    ranges: Dict[str, List[float]] = {
        "heart_rate": [math.inf, -math.inf],
        "respiratory_rate": [math.inf, -math.inf],
        "body_temperature": [math.inf, -math.inf],
        "spo2": [math.inf, -math.inf],
    }

    with output_csv.open("w", newline="", encoding="utf-8") as out_f:
        writer = csv.DictWriter(out_f, fieldnames=COLUMNS)
        writer.writeheader()

        # 1. All PhysioNet 2019 complete 4-vital rows (SepsisLabel intentionally excluded)
        if physionet_csv.exists():
            src = "physionet_2019"
            class_by_source[src] = Counter()
            with physionet_csv.open(newline="", encoding="utf-8-sig") as f:
                for row in csv.DictReader(f):
                    try:
                        hr = float(row["heart_rate"])
                        rr = float(row["respiratory_rate"])
                        temp = float(row["body_temperature"])
                        spo2 = float(row["spo2"])
                    except (KeyError, ValueError):
                        dropped_by_source[src] += 1
                        continue
                    if not valid_vitals(hr, rr, None, temp, spo2):
                        dropped_by_source[src] += 1
                        continue
                    score, any3 = compute_news2(hr, rr, None, temp, spo2, avpu=1, supplemental_o2=0)
                    label, adv = news2_to_targets(score, any3)
                    sid = f"pn_{row['subject_id']}"
                    writer.writerow(
                        {
                            "subject_id": sid,
                            "heart_rate": round(hr, 2),
                            "respiratory_rate": round(rr, 2),
                            "body_temperature": round(temp, 2),
                            "spo2": round(spo2, 2),
                            "severity_label": label,
                            "adversity_score": adv,
                            "news2_score": score,
                            "label_source": "NEWS2_4vital_physionet2019",
                        }
                    )
                    counts_by_source[src] += 1
                    class_counts[label] += 1
                    class_by_source[src][label] += 1
                    subjects.add(sid)
                    _update_ranges(ranges, hr, rr, temp, spo2)

        # 2. All physically valid rows from Kaggle Dataset_1.csv
        if dataset1_csv.exists():
            src = "kaggle_dataset_1"
            class_by_source[src] = Counter()
            with dataset1_csv.open(newline="", encoding="utf-8-sig") as f:
                for row in csv.DictReader(f):
                    try:
                        hr = float(row["HR"])
                        rr = float(row["RR"])
                        sbp = float(row["SBP"])
                        temp = float(row["TEMP"])
                        spo2 = float(row["SPO2"])
                    except (KeyError, ValueError):
                        dropped_by_source[src] += 1
                        continue
                    if not valid_vitals(hr, rr, sbp, temp, spo2):
                        dropped_by_source[src] += 1
                        continue
                    score, any3 = compute_news2(hr, rr, None, temp, spo2, avpu=1, supplemental_o2=0)
                    label, adv = news2_to_targets(score, any3)
                    sid = f"d1_{row['hadm_id']}"
                    writer.writerow(
                        {
                            "subject_id": sid,
                            "heart_rate": round(hr, 2),
                            "respiratory_rate": round(rr, 2),
                            "body_temperature": round(temp, 2),
                            "spo2": round(spo2, 2),
                            "severity_label": label,
                            "adversity_score": adv,
                            "news2_score": score,
                            "label_source": "NEWS2_4vital_kaggle_dataset1",
                        }
                    )
                    counts_by_source[src] += 1
                    class_counts[label] += 1
                    class_by_source[src][label] += 1
                    subjects.add(sid)
                    _update_ranges(ranges, hr, rr, temp, spo2)

        # 3. All physically valid rows from Kaggle human_vital_signs_dataset_2024.csv
        if vitals2024_csv.exists():
            src = "kaggle_vitals_2024"
            class_by_source[src] = Counter()
            with vitals2024_csv.open(newline="", encoding="utf-8-sig") as f:
                for row in csv.DictReader(f):
                    try:
                        hr = float(row["Heart Rate"])
                        rr = float(row["Respiratory Rate"])
                        sbp = float(row["Systolic Blood Pressure"])
                        temp = float(row["Body Temperature"])
                        spo2 = float(row["Oxygen Saturation"])
                    except (KeyError, ValueError):
                        dropped_by_source[src] += 1
                        continue
                    if not valid_vitals(hr, rr, sbp, temp, spo2):
                        dropped_by_source[src] += 1
                        continue
                    score, any3 = compute_news2(hr, rr, None, temp, spo2, avpu=1, supplemental_o2=0)
                    label, adv = news2_to_targets(score, any3)
                    sid = f"v24_{row['Patient ID']}"
                    writer.writerow(
                        {
                            "subject_id": sid,
                            "heart_rate": round(hr, 2),
                            "respiratory_rate": round(rr, 2),
                            "body_temperature": round(temp, 2),
                            "spo2": round(spo2, 2),
                            "severity_label": label,
                            "adversity_score": adv,
                            "news2_score": score,
                            "label_source": "NEWS2_4vital_kaggle_vitals2024",
                        }
                    )
                    counts_by_source[src] += 1
                    class_counts[label] += 1
                    class_by_source[src][label] += 1
                    subjects.add(sid)
                    _update_ranges(ranges, hr, rr, temp, spo2)

    total_rows = sum(counts_by_source.values())
    summary = {
        "output_csv": str(output_csv),
        "labeling": "NEWS2_4vital_unified_no_sepsis_label",
        "clinically_validated": False,
        "total_rows": int(total_rows),
        "unique_subjects": len(subjects),
        "rows_by_source": dict(counts_by_source),
        "dropped_invalid_by_source": dict(dropped_by_source),
        "class_counts_total": {
            "Normal (0)": int(class_counts[0]),
            "Doubtful (1)": int(class_counts[1]),
            "Severe (2)": int(class_counts[2]),
        },
        "class_counts_by_source": {
            src: {
                "Normal (0)": int(cnt[0]),
                "Doubtful (1)": int(cnt[1]),
                "Severe (2)": int(cnt[2]),
            }
            for src, cnt in class_by_source.items()
        },
        "vital_ranges": {
            k: [round(v[0], 2), round(v[1], 2)] if math.isfinite(v[0]) else None
            for k, v in ranges.items()
        },
    }
    summary_json.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Combine ALL PhysioNet + Kaggle valid rows.")
    parser.add_argument("--physionet", type=Path, default=DEFAULT_PHYSIONET)
    parser.add_argument("--dataset1", type=Path, default=DEFAULT_DATASET_1)
    parser.add_argument("--vitals2024", type=Path, default=DEFAULT_VITALS_2024)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--summary", type=Path, default=DEFAULT_SUMMARY)
    args = parser.parse_args()
    print(
        json.dumps(
            build_unified_dataset(
                physionet_csv=args.physionet,
                dataset1_csv=args.dataset1,
                vitals2024_csv=args.vitals2024,
                output_csv=args.output,
                summary_json=args.summary,
            ),
            indent=2,
        )
    )
