# Omega AI — ML Data Summary

Exact breakdown of the datasets, row counts, features, class distributions, and train/validation/test splits used across the Omega AI health models.

> **Important:** All models listed below have `clinically_validated: false`. They are trained on public/synthetic datasets for engineering and research benchmarking and are **not** medical diagnostic devices.

---

## 1. Raw Downloaded Datasets (`ml/data/raw/`)

| Dataset | Source | Raw Rows | Notes |
| :--- | :--- | ---: | :--- |
| **PhysioNet/CinC Challenge 2019** (`training_setA` + `training_setB`) | `physionet-open.s3.amazonaws.com` (`40,336` ICU patients) | `1,405,466` | Real hourly ICU vitals; `SepsisLabel` excluded from generalized outputs |
| **Kaggle Human Vital Signs 2024** (`human_vital_signs_dataset_2024.csv`) | Kaggle / Google Drive (`37.00 MB`) | `200,020` | Synthetic/healthy-only vitals; original BMI/`HR > 90` risk label ignored |
| **Kaggle Dataset_1** (`Dataset_1.csv`) | Kaggle / Google Drive (`0.11 MB`) | `1,000` | Synthetic noisy vitals; `207` physically invalid rows dropped |
| **Total Raw Rows** | **All 3 sources combined** | **`1,606,486`** | Before filtering missing vitals or physically impossible values |

---

## 2. Cleaned Unified Dataset (`omega-health-ml-v4.0.0`)

File: [vitals_news2_all.csv](file:///d:/OneDrive/Desktop/Omega/ml/data/processed/vitals_news2_all.csv) (`45.39 MB`, zero `SepsisLabel`, unified `NEWS2_4vital` labeling)

### Rows & Classes by Source

| Source | Rows Used | Dropped (Invalid) | Normal (`0`) | Doubtful (`1`) | Severe (`2`) |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `physionet_2019` *(39,844 patients w/ all 4 vitals)* | `485,040` | — *(incomplete rows excluded)* | `406,043` | `73,296` | `5,701` |
| `kaggle_vitals_2024` | `200,020` | `0` | `200,020` | `0` | `0` |
| `kaggle_dataset_1` | `793` | `207` | `546` | `246` | `1` |
| **Total** | **`685,853`** | **`207`** | **`606,609`** | **`73,542`** | **`5,702`** |

### Vital Sign Ranges (Cleaned Data)

| Feature | Unit | Min | Max |
| :--- | :--- | ---: | ---: |
| `heart_rate` | BPM | `30.0` | `219.0` |
| `spo2` | % | `50.0` | `100.0` |
| `body_temperature` | °C | `32.0` | `42.22` |
| `respiratory_rate` | breaths/min | `4.0` | `60.0` |

### Features & Total Feature Values

- **Features (`4`):** `heart_rate`, `spo2`, `body_temperature`, `respiratory_rate`
- **Total rows:** **`685,853`**
- **Total unique subjects:** **`239,894`**
- **Total feature values (`rows × 4`):** **`2,743,412`** (`1,911,108` in train)

---

## 3. Subject-Independent Split (`omega-health-ml-v4.0.0`)

Split strategy: `subject_independent_70_15_15` (no patient/subject ever appears in more than one partition).

| Partition | Rows | Subjects | Share |
| :--- | ---: | ---: | ---: |
| **Train** *(fitted on)* | `477,777` | `167,925` | `70%` |
| **Validation** | `104,000` | `35,984` | `15%` |
| **Held-Out Test** | `104,076` | `35,985` | `15%` |
| **Total** | **`685,853`** | **`239,894`** | **`100%`** |

### Held-Out Test Class Distribution

| Class | Action Mapping | Test Support | Precision | Recall | F1 |
| :--- | :--- | ---: | ---: | ---: | ---: |
| **Normal** | *(none)* | `91,774` | `1.0000` | `0.9998` | `0.9999` |
| **Doubtful** | `"May need doctor"` | `11,477` | `0.9976` | `0.9992` | `0.9984` |
| **Severe** | `"Urgent need"` | `825` | `0.9903` | `0.9927` | `0.9915` |

---

## 4. Comparison Across Model Versions

| Model | Dataset | Features | Total Rows | Train / Val / Test | Test Accuracy | Macro-F1 | Severe Recall | MAE | R² |
| :--- | :--- | ---: | ---: | :--- | ---: | ---: | ---: | ---: | ---: |
| `omega-health-ml-v1.0.0` *(live backend)* | Synthetic bootstrap | `10` | `4,800` | `3,360 / 720 / 720` | `0.9292` | `0.9165` | — | `2.308` | `0.9931` |
| `omega-health-ml-v2.0.0-d1` | `Dataset_1` only (`NEWS2_7param`) | `4` | `793` | `537 / 110 / 146` | `0.5068` | `0.3925` | `0.5439` | `10.315` | `0.0531` |
| `omega-health-ml-v2.0.0` | `Dataset_1` + 300 2024 normal | `4` | `1,093` | `738 / 138 / 217` | `0.6452` | `0.6575` | `0.6081` | `8.641` | `0.5814` |
| `omega-health-ml-v3.0.0` | PhysioNet `6,000`-patient sample (`NEWS2_4vital`) | `4` | `70,192` | `49,385 / 10,331 / 10,476` | `0.9981` | `0.9816` | `0.9732` | `0.072` | `0.9994` |
| **`omega-health-ml-v4.0.0`** | **All PhysioNet (`40,336`) + both Kaggle CSVs (`NEWS2_4vital`)** | **`4`** | **`685,853`** | **`477,777 / 104,000 / 104,076`** | **`0.9996`** | **`0.9966`** | **`0.9927`** | **`0.058`** | **`0.9992`** |

---

## 5. Key Notes & Limitations

- **`NEWS2_4vital` self-consistency:** `v3.0.0` and `v4.0.0` score near `1.0` because their labels are derived deterministically from the same 4 vital inputs using NEWS2 thresholds. This confirms clean generalization across unseen patients with zero leakage, **not** independent clinical disease diagnosis.
- **No `SepsisLabel` in generalized outputs:** All processed CSVs (`vitals_news2_physionet2019.csv`, `vitals_news2_all.csv`) exclude `SepsisLabel` so the models focus strictly on generalized patient severity scoring.
- **Raw file excluded from Git:** The local `ml/data/raw/physionet_2019_merged.csv` file is gitignored after corruption from being open during overwrite; both clean processed CSVs (`485,040` and `685,853` rows) are committed with zero corruption and zero `SepsisLabel`.
- **Evaluate visually anytime:** Run [run_evaluation.py](file:///d:/OneDrive/Desktop/Omega/ml/evaluation/run_evaluation.py) to print tables and open all 4 Matplotlib plots.
