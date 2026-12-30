"""Bulk-download PhysioNet/CinC Challenge 2019 ICU vitals via anonymous S3.

Streams pipe-delimited `.psv` files straight into memory and writes ONE merged CSV
plus ONE canonical NEWS2-labeled CSV so OneDrive is never flooded with 40,000 tiny files.

For generalized ICU health monitoring, `SepsisLabel` is intentionally excluded from all outputs.

Source: https://physionet.org/content/challenge-2019/1.0.0/
S3 bucket: https://physionet-open.s3.amazonaws.com/ (open access, no credentials needed)

NOTE: Public ICU data is for engineering/research benchmarking only. Keep
`clinically_validated: false` on any model trained from this dataset.

Usage:
    backend\\.venv\\Scripts\\python.exe -m ml.training.download_physionet_sepsis --max-patients 0 --workers 40
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import random
import threading
import time
import xml.etree.ElementTree as ET
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from ml.training.vitals_events_adapter import compute_news2, news2_to_targets, valid_vitals

S3_BASE = "https://physionet-open.s3.amazonaws.com"
REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_RAW_OUT = REPO_ROOT / "ml" / "data" / "raw" / "physionet_2019_merged.csv"
DEFAULT_PROCESSED_OUT = REPO_ROOT / "ml" / "data" / "processed" / "vitals_news2_physionet2019.csv"
DEFAULT_SUMMARY_OUT = REPO_ROOT / "ml" / "data" / "processed" / "physionet_2019_summary.json"

RAW_COLUMNS = [
    "subject_id",
    "source_set",
    "ICULOS",
    "HR",
    "O2Sat",
    "Temp",
    "Resp",
    "SBP",
    "MAP",
    "DBP",
    "Age",
    "Gender",
]

PROCESSED_COLUMNS = [
    "subject_id",
    "heart_rate",
    "respiratory_rate",
    "body_temperature",
    "spo2",
    "sbp",
    "severity_label",
    "adversity_score",
    "news2_score",
    "news2_5vital_score",
    "label_source",
]

_thread_local = threading.local()


def _make_session(pool_size: int = 32) -> requests.Session:
    session = requests.Session()
    retry = Retry(
        total=4,
        backoff_factor=0.4,
        status_forcelist=(429, 500, 502, 503, 504),
        allowed_methods=("GET",),
    )
    adapter = HTTPAdapter(max_retries=retry, pool_connections=pool_size, pool_maxsize=pool_size)
    session.mount("https://", adapter)
    session.mount("http://", adapter)
    session.headers.update({"User-Agent": "OmegaAI-ML-Downloader/1.0"})
    return session


def _get_thread_session(pool_size: int) -> requests.Session:
    sess = getattr(_thread_local, "session", None)
    if sess is None:
        sess = _make_session(pool_size=pool_size)
        _thread_local.session = sess
    return sess


def _strip_ns(tag: str) -> str:
    return tag.split("}", 1)[1] if "}" in tag else tag


def list_psv_keys(set_name: str, session: requests.Session) -> List[Tuple[str, str]]:
    """List all `.psv` object keys under a Challenge 2019 training set prefix."""
    prefix = f"challenge-2019/1.0.0/training/{set_name}/"
    keys: List[Tuple[str, str]] = []
    continuation_token: Optional[str] = None

    while True:
        params: Dict[str, str] = {
            "list-type": "2",
            "prefix": prefix,
            "max-keys": "1000",
        }
        if continuation_token:
            params["continuation-token"] = continuation_token

        resp = session.get(f"{S3_BASE}/", params=params, timeout=30)
        resp.raise_for_status()
        root = ET.fromstring(resp.content)

        is_truncated = False
        next_token: Optional[str] = None

        for child in root:
            name = _strip_ns(child.tag)
            if name == "Contents":
                key_text = ""
                for sub in child:
                    if _strip_ns(sub.tag) == "Key" and sub.text:
                        key_text = sub.text.strip()
                        break
                if key_text.endswith(".psv"):
                    keys.append((set_name, key_text))
            elif name == "IsTruncated" and child.text:
                is_truncated = child.text.strip().lower() == "true"
            elif name == "NextContinuationToken" and child.text:
                next_token = child.text.strip()

        if not is_truncated or not next_token:
            break
        continuation_token = next_token

    return keys


def _parse_float(val: str) -> Optional[float]:
    if not val:
        return None
    s = val.strip()
    if not s or s.lower() == "nan":
        return None
    try:
        num = float(s)
    except ValueError:
        return None
    return num if math.isfinite(num) else None


def fetch_and_parse_psv(
    item: Tuple[str, str],
    workers: int,
    label_mode: str,
) -> Tuple[List[dict], List[dict], Optional[str]]:
    """Fetch a single `.psv` file from S3 and return (raw_rows, processed_rows, error)."""
    set_name, key = item
    subject_id = Path(key).stem  # e.g. p000001
    url = f"{S3_BASE}/{key}"
    session = _get_thread_session(pool_size=max(4, workers))

    try:
        resp = session.get(url, timeout=25)
        resp.raise_for_status()
        lines = resp.text.splitlines()
        if len(lines) < 2:
            return [], [], None

        headers = lines[0].split("|")
        idx = {h.strip(): i for i, h in enumerate(headers)}
        raw_rows: List[dict] = []
        proc_rows: List[dict] = []

        for line in lines[1:]:
            if not line:
                continue
            parts = line.split("|")
            if len(parts) < len(headers):
                continue

            hr = _parse_float(parts[idx["HR"]])
            spo2 = _parse_float(parts[idx["O2Sat"]])
            temp = _parse_float(parts[idx["Temp"]])
            rr = _parse_float(parts[idx["Resp"]])
            sbp = _parse_float(parts[idx["SBP"]])
            map_val = _parse_float(parts[idx["MAP"]]) if "MAP" in idx else None
            dbp = _parse_float(parts[idx["DBP"]]) if "DBP" in idx else None
            age = _parse_float(parts[idx["Age"]]) if "Age" in idx else None
            gender = _parse_float(parts[idx["Gender"]]) if "Gender" in idx else None
            iculos = _parse_float(parts[idx["ICULOS"]]) if "ICULOS" in idx else None

            # Keep raw row whenever at least one core vital is present
            if hr is None and spo2 is None and temp is None and rr is None:
                continue

            raw_rows.append(
                {
                    "subject_id": subject_id,
                    "source_set": set_name,
                    "ICULOS": int(iculos) if iculos is not None else "",
                    "HR": hr if hr is not None else "",
                    "O2Sat": spo2 if spo2 is not None else "",
                    "Temp": temp if temp is not None else "",
                    "Resp": rr if rr is not None else "",
                    "SBP": sbp if sbp is not None else "",
                    "MAP": map_val if map_val is not None else "",
                    "DBP": dbp if dbp is not None else "",
                    "Age": age if age is not None else "",
                    "Gender": int(gender) if gender is not None else "",
                }
            )

            # Canonical processed row requires ALL 4 Omega vitals present & physically valid
            # (never fabricate missing Temp/SpO2/RR/HR!)
            if hr is None or spo2 is None or temp is None or rr is None:
                continue
            sbp_valid = sbp if (sbp is not None and 40.0 <= sbp <= 300.0) else None
            if not valid_vitals(hr, rr, sbp_valid, temp, spo2):
                continue

            score_4, any3_4 = compute_news2(hr, rr, None, temp, spo2, avpu=1, supplemental_o2=0)
            score_5, any3_5 = compute_news2(hr, rr, sbp_valid, temp, spo2, avpu=1, supplemental_o2=0)

            if label_mode == "5vital" and sbp_valid is not None:
                label, adversity = news2_to_targets(score_5, any3_5)
                label_source = "NEWS2_5vital_physionet2019"
                used_score = score_5
            else:
                label, adversity = news2_to_targets(score_4, any3_4)
                label_source = "NEWS2_4vital_physionet2019"
                used_score = score_4

            proc_rows.append(
                {
                    "subject_id": subject_id,
                    "heart_rate": round(hr, 2),
                    "respiratory_rate": round(rr, 2),
                    "body_temperature": round(temp, 2),
                    "spo2": round(spo2, 2),
                    "sbp": round(sbp_valid, 2) if sbp_valid is not None else "",
                    "severity_label": label,
                    "adversity_score": adversity,
                    "news2_score": used_score,
                    "news2_5vital_score": score_5,
                    "label_source": label_source,
                }
            )

        return raw_rows, proc_rows, None
    except Exception as exc:  # noqa: BLE001
        return [], [], f"{key}: {type(exc).__name__}: {exc}"


def download_and_merge(
    sets: List[str],
    max_patients: int,
    workers: int,
    raw_output: Path,
    processed_output: Path,
    summary_output: Path,
    label_mode: str,
    seed: int,
    save_raw: bool,
) -> dict:
    t0 = time.time()
    list_session = _make_session(pool_size=8)
    all_keys: List[Tuple[str, str]] = []
    per_set_available: Dict[str, int] = {}

    for set_name in sets:
        print(f"[S3] Listing {set_name}...", flush=True)
        found = list_psv_keys(set_name, list_session)
        per_set_available[set_name] = len(found)
        print(f"[S3] Found {len(found)} .psv files in {set_name}", flush=True)
        all_keys.extend(found)

    rng = random.Random(seed)
    if max_patients > 0 and len(all_keys) > max_patients:
        # Stratified sample proportional across requested sets
        rng.shuffle(all_keys)
        all_keys = all_keys[:max_patients]

    total_patients = len(all_keys)
    print(
        f"[DL] Streaming {total_patients} patient files with {workers} workers "
        f"(label_mode={label_mode}, save_raw={save_raw})...",
        flush=True,
    )

    processed_output.parent.mkdir(parents=True, exist_ok=True)
    if save_raw:
        raw_output.parent.mkdir(parents=True, exist_ok=True)

    raw_rows_count = 0
    proc_rows_count = 0
    patients_with_complete_vitals = 0
    failed = 0
    sample_errors: List[str] = []
    class_counts: Counter[int] = Counter()
    ranges: Dict[str, List[float]] = {
        "heart_rate": [math.inf, -math.inf],
        "respiratory_rate": [math.inf, -math.inf],
        "body_temperature": [math.inf, -math.inf],
        "spo2": [math.inf, -math.inf],
    }

    raw_f = raw_output.open("w", newline="", encoding="utf-8") if save_raw else None
    raw_writer = csv.DictWriter(raw_f, fieldnames=RAW_COLUMNS) if raw_f is not None else None
    if raw_writer is not None:
        raw_writer.writeheader()

    try:
        with processed_output.open("w", newline="", encoding="utf-8") as proc_f:
            proc_writer = csv.DictWriter(proc_f, fieldnames=PROCESSED_COLUMNS)
            proc_writer.writeheader()

            with ThreadPoolExecutor(max_workers=workers) as ex:
                futures = [
                    ex.submit(fetch_and_parse_psv, item, workers, label_mode)
                    for item in all_keys
                ]
                done = 0
                for fut in as_completed(futures):
                    done += 1
                    raw_rows, proc_rows, err = fut.result()
                    if err:
                        failed += 1
                        if len(sample_errors) < 10:
                            sample_errors.append(err)
                    else:
                        if raw_writer is not None and raw_rows:
                            raw_writer.writerows(raw_rows)
                            raw_rows_count += len(raw_rows)
                        if proc_rows:
                            proc_writer.writerows(proc_rows)
                            proc_rows_count += len(proc_rows)
                            patients_with_complete_vitals += 1
                            for r in proc_rows:
                                cls = int(r["severity_label"])
                                class_counts[cls] += 1
                                for col in ranges:
                                    val = float(r[col])
                                    if val < ranges[col][0]:
                                        ranges[col][0] = val
                                    if val > ranges[col][1]:
                                        ranges[col][1] = val

                    if done % 500 == 0 or done == total_patients:
                        elapsed = time.time() - t0
                        rate = done / max(elapsed, 0.001)
                        print(
                            f"[DL] {done}/{total_patients} patients ({rate:.1f}/s) | "
                            f"complete_rows={proc_rows_count} | errors={failed} | "
                            f"classes={dict(sorted(class_counts.items()))}",
                            flush=True,
                        )
    finally:
        if raw_f is not None:
            raw_f.close()

    elapsed_total = round(time.time() - t0, 2)
    summary = {
        "source": "PhysioNet/CinC Challenge 2019 (generalized ICU vitals; SepsisLabel removed)",
        "source_url": "https://physionet.org/content/challenge-2019/1.0.0/",
        "s3_bucket": S3_BASE,
        "sets_requested": sets,
        "available_patients_per_set": per_set_available,
        "patients_downloaded": total_patients - failed,
        "patients_failed": failed,
        "patients_with_complete_4vitals": patients_with_complete_vitals,
        "raw_rows_written": raw_rows_count if save_raw else None,
        "processed_complete_rows": proc_rows_count,
        "label_mode": label_mode,
        "class_counts": {
            "Normal (0)": int(class_counts[0]),
            "Doubtful (1)": int(class_counts[1]),
            "Severe (2)": int(class_counts[2]),
        },
        "vital_ranges": {
            k: [round(v[0], 2), round(v[1], 2)] if math.isfinite(v[0]) else None
            for k, v in ranges.items()
        },
        "raw_output": str(raw_output) if save_raw else None,
        "processed_output": str(processed_output),
        "elapsed_seconds": elapsed_total,
        "sample_errors": sample_errors,
    }
    summary_output.parent.mkdir(parents=True, exist_ok=True)
    summary_output.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Bulk-download PhysioNet Challenge 2019 ICU vitals via S3 into merged CSVs."
    )
    parser.add_argument(
        "--sets",
        nargs="+",
        default=["training_setA", "training_setB"],
        choices=["training_setA", "training_setB"],
    )
    parser.add_argument(
        "--max-patients",
        type=int,
        default=0,
        help="Max patient files to stream (0 = download all ~40,336 patients).",
    )
    parser.add_argument("--workers", type=int, default=40)
    parser.add_argument(
        "--label-mode",
        choices=["4vital", "5vital"],
        default="4vital",
        help="4vital matches Omega's 4 monitored inputs; 5vital includes SBP in NEWS2 target.",
    )
    parser.add_argument("--raw-output", type=Path, default=DEFAULT_RAW_OUT)
    parser.add_argument("--processed-output", type=Path, default=DEFAULT_PROCESSED_OUT)
    parser.add_argument("--summary-output", type=Path, default=DEFAULT_SUMMARY_OUT)
    parser.add_argument("--no-raw", action="store_true", help="Skip writing raw merged CSV.")
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    result = download_and_merge(
        sets=args.sets,
        max_patients=args.max_patients,
        workers=args.workers,
        raw_output=args.raw_output,
        processed_output=args.processed_output,
        summary_output=args.summary_output,
        label_mode=args.label_mode,
        seed=args.seed,
        save_raw=not args.no_raw,
    )
    print(json.dumps(result, indent=2))
