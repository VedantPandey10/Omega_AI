# Omega AI — ML Structure & Training Guide

Standalone local ML models (no Gemini/OpenAI dependency):

- **Classification:** `Normal` (`0`) | `Doubtful` (`1` → `"May need doctor"`) | `Severe` (`2` → `"Urgent need"`)
- **Regression:** `adversity_score` (`0.0 – 100.0`)

> **Safety notice:** Public/synthetic datasets are for engineering evaluation only. Keep `"clinically_validated": false` in `config.json`. Omega AI must never claim to diagnose a disease.

---

## 1. Project Structure

Keep raw and processed datasets out of Git (add `ml/data/` to `.gitignore`):

```text
ml/
├── TRAINING_GUIDE.md
├── README.md
├── requirements.txt
│
├── data/                             # GITIGNORED — never commit datasets
│   ├── raw/
│   │   └── patient_vitals_events.csv # Raw Kaggle CSV
│   ├── processed/
│   │   ├── vitals_news2_v1.csv       # Cleaned canonical CSV
│   │   └── splits/                   # Saved train/val/test subject IDs (JSON)
│   └── adapters/
│       └── vitals_events_adapter.py  # Cleaning + NEWS2 labeling script
│
├── features/
├── preprocessing/
├── training/
│   └── train_health_models.py        # RF classifier + GB regressor
├── evaluation/
│   └── metrics.py
├── inference/
└── models/
    ├── omega-health-ml-v1.0.0/       # Current synthetic bootstrap (keep for rollback)
    └── omega-health-ml-v2.0.0/       # New CSV-trained model release
        ├── scaler.joblib
        ├── classifier.joblib
        ├── regressor.joblib
        ├── config.json
        ├── metrics.json
        └── MODEL_CARD.md
```

---

## 2. Canonical Training CSV Schema

```csv
subject_id,heart_rate,respiratory_rate,body_temperature,spo2,severity_label,adversity_score,label_source
0,60.23,19.7,36.39,97.05,0,5.0,NEWS2_derived
```

- `subject_id` — mapped from `hadm_id` so all rows from one stay stay in the same split.
- `severity_label` — `0` (`Normal`), `1` (`Doubtful`), `2` (`Severe`).
- `adversity_score` — `0.0 – 100.0` continuous regression target.
- `label_source` — documents how targets were derived (`"NEWS2_derived"`).

---

## 3. Filtering & Training Workflow (Latest Approach)

Source columns:
`hadm_id,HR,RR,SBP,TEMP,SPO2,avpu,masktype,admittime,dischtime,age,sex,eventtime,next_event,charttime,hrs_to_firstevent,prev_event`

### Data-Quality & Leakage Rules

- **Drop leaky/metadata columns:** `eventtime`, `next_event`, `hrs_to_firstevent`, `prev_event`, `admittime`, `dischtime` (`hrs_to_firstevent` goes negative and `prev_event` flips `0 → 1` *after* the event already occurred).
- **Filter physically impossible values:** drop rows where:
  - `SPO2 > 100` or `SPO2 < 50`
  - `SBP < 40` or `SBP > 300`
  - `HR < 30` or `HR > 220`
  - `RR < 4` or `RR > 60`
  - `TEMP < 32` or `TEMP > 43`
- **Known dataset limitation:** `HR` in this CSV stays roughly `45–75 BPM` (no tachycardia/fever coverage). Check class counts before replacing `v1.0.0`. For broader vital-sign ranges, also evaluate `https://www.kaggle.com/datasets/nasirayub2/human-vital-sign-dataset`.

### Step-by-Step

1. **Save raw CSV outside Git:**
   ```text
   ml/data/raw/patient_vitals_events.csv
   ```
   Ensure `ml/data/` is in `.gitignore`.

2. **Clean & label via adapter (`ml/data/adapters/vitals_events_adapter.py`):**
   - Rename `hadm_id → subject_id`, `HR → heart_rate`, `RR → respiratory_rate`, `TEMP → body_temperature`, `SPO2 → spo2`.
   - Apply the leakage drops and physiological range filters above.
   - Compute **NEWS2** from `(HR, RR, SBP, TEMP, SPO2, avpu, masktype)`:
     - `NEWS2 0–4` (no single parameter = 3) → `severity_label = 0` (`Normal`)
     - `NEWS2 5–6` (or any single parameter = 3) → `severity_label = 1` (`Doubtful` → `"May need doctor"`)
     - `NEWS2 7+` → `severity_label = 2` (`Severe` → `"Urgent need"`)
     - Scale NEWS2 (`0–20 → 0–100`) as `adversity_score`.
   - Save to `ml/data/processed/vitals_news2_v1.csv`.

3. **Train with subject-independent splits (`ml/training/train_health_models.py`):**
   > *Note:* `--csv` loading needs to be added to `train_health_models.py` (currently its CLI only accepts `--output-dir` and `--seed`).
   - Split **70% train / 15% val / 15% test** using `GroupShuffleSplit` by `subject_id` (zero overlap across splits).
   - Fit `SimpleImputer(strategy="median")` and `StandardScaler` on the **train split only**.
   - Train `RandomForestClassifier(class_weight="balanced")` + `GradientBoostingRegressor`.
   - Save artifacts into a new versioned folder:
     ```powershell
     backend\.venv\Scripts\python.exe -m ml.training.train_health_models `
       --csv ml/data/processed/vitals_news2_v1.csv `
       --output-dir ml/models/omega-health-ml-v2.0.0
     ```

4. **Evaluate before switching (`metrics.json`):**
   - Check zero `subject_id` leakage across splits.
   - Verify class counts, **`Severe` recall**, **macro-F1**, confusion matrix, and regression **MAE / RMSE / R²**.
   - Keep `"clinically_validated": false` in `config.json` and note limitations in `MODEL_CARD.md`.

5. **Integrate into backend (only after passing evaluation):**
   - Update `MODEL_VERSION` in `backend/services/health_ml_service.py` (line 25) and confirm `FEATURE_NAMES` matches `config.json["feature_names"]`.
   - Run tests:
     ```powershell
     backend\.venv\Scripts\python.exe -m pytest backend/tests ml/tests -v
     ```
