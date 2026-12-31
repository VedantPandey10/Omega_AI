# Omega AI — Model Evaluation Results & Confusion Matrices

Complete held-out (subject-independent `70 / 15 / 15`) evaluation results, per-class metrics, confusion matrices, regression scores, and per-source breakdowns for all Omega AI health models.

> **Important:** All models below have `clinically_validated: false`. They are trained on public/synthetic datasets for engineering and research benchmarking and are **not** medical diagnostic devices.

---

## 1. Latest Model Overview — `omega-health-ml-v4.0.0`

- **Trained at:** `2026-12-30T07:51:31Z`
- **Features (`4`):** `heart_rate`, `spo2`, `body_temperature`, `respiratory_rate`
- **Algorithms:** `RandomForestClassifier` (severity class) + `GradientBoostingRegressor` (`adversity_score` `0–100`)
- **Dataset:** `685,853` total rows (`239,894` unique subjects; zero `SepsisLabel`) — see [DATA_SUMMARY.md](./DATA_SUMMARY.md)
- **Held-out test set:** **`104,076` rows** across **`35,985` unseen subjects**
- **Prediction mapping:** `Normal` → `null` · `Doubtful` → `"May need doctor"` · `Severe` → `"Urgent need"`
- **Raw metrics file:** [metrics.json](../ml/models/omega-health-ml-v4.0.0/metrics.json)

### Overall Classification & Regression Metrics

| Metric | Value |
| :--- | ---: |
| **Validation Accuracy** | `0.9995` (`99.95%`) |
| **Test Accuracy** | **`0.9996`** (`99.96%` — `104,039 / 104,076` correct) |
| **Test Macro-F1** | **`0.9966`** |
| **Test Weighted-F1** | **`0.9996`** |
| **Severe Recall (Sensitivity)** | **`0.9927`** (`819 / 825`) |
| **Critical Misses (`Severe → Normal`)** | **`0`** |
| **False Critical Alarms (`Normal → Severe`)** | **`0`** |
| **Regression MAE** (`adversity_score`, 0–100) | **`0.058`** |
| **Regression RMSE** (`adversity_score`, 0–100) | **`0.230`** |
| **Regression R²** | **`0.9992`** |

### Per-Class Metrics (`omega-health-ml-v4.0.0`)

| Class | Precision | Recall | F1-Score | Support |
| :--- | ---: | ---: | ---: | ---: |
| **Normal** | `1.0000` | `0.9998` | `0.9999` | `91,774` |
| **Doubtful** | `0.9976` | `0.9992` | `0.9984` | `11,477` |
| **Severe** | `0.9903` | `0.9927` | `0.9915` | `825` |

### Overall Confusion Matrix (`omega-health-ml-v4.0.0`)

Rows = **Actual**, Columns = **Predicted** (`37` total errors out of `104,076` rows; `0.0356%` error rate):

| Actual \ Predicted | Normal | Doubtful | Severe | Row Total |
| :--- | ---: | ---: | ---: | ---: |
| **Normal** | **`91,752`** | `22` | `0` | `91,774` |
| **Doubtful** | `1` | **`11,468`** | `8` | `11,477` |
| **Severe** | `0` | `6` | **`819`** | `825` |

---

## 2. Per-Source Held-Out Breakdown (`omega-health-ml-v4.0.0`)

Separating real ICU data from the healthy-only Kaggle 2024 dataset confirms performance isn't masked by easy normal rows.

| Source | Test Rows | Normal / Doubtful / Severe | Accuracy | Macro-F1 | Severe Recall | MAE | RMSE |
| :--- | ---: | :--- | ---: | ---: | ---: | ---: | ---: |
| **`NEWS2_4vital_physionet2019`** *(real ICU)* | `73,976` | `61,725 / 11,426 / 825` | **`0.9995`** | **`0.9966`** | **`0.9927`** | `0.071` | `0.184` |
| `NEWS2_4vital_kaggle_vitals2024` | `29,923` | `29,923 / 0 / 0` | `1.0000` | `1.0000` | `N/A` (`0` Severe)* | `0.025` | `0.312` |
| `NEWS2_4vital_kaggle_dataset1` | `177` | `126 / 51 / 0` | `0.9944` | `0.9932` | `N/A` (`0` Severe)* | `0.321` | `0.766` |

*\*`metrics.json` and `per_source_metrics.csv` record `0.0` for `severe_recall` on the two Kaggle splits because those held-out splits contain zero Severe rows (division-by-zero guarded to `0`), not because of missed Severe cases.*

### Per-Source Confusion Matrices

**`physionet_2019` (real ICU — `73,976` rows):**

| Actual \ Predicted | Normal | Doubtful | Severe |
| :--- | ---: | ---: | ---: |
| **Normal** | **`61,704`** | `21` | `0` |
| **Doubtful** | `1` | **`11,417`** | `8` |
| **Severe** | `0` | `6` | **`819`** |

**`kaggle_vitals_2024` (`29,923` rows):**

| Actual \ Predicted | Normal | Doubtful | Severe |
| :--- | ---: | ---: | ---: |
| **Normal** | **`29,923`** | `0` | `0` |
| **Doubtful** | `0` | `0` | `0` |
| **Severe** | `0` | `0` | `0` |

**`kaggle_dataset_1` (`177` rows):**

| Actual \ Predicted | Normal | Doubtful | Severe |
| :--- | ---: | ---: | ---: |
| **Normal** | **`125`** | `1` | `0` |
| **Doubtful** | `0` | **`51`** | `0` |
| **Severe** | `0` | `0` | `0` |

---

## 3. Evaluation Plots (`omega-health-ml-v4.0.0`)

![Confusion Matrix](../ml/models/omega-health-ml-v4.0.0/eval_plots/confusion_matrix.png)

![Per-Class Precision, Recall & F1](../ml/models/omega-health-ml-v4.0.0/eval_plots/classification_metrics.png)

![Regression Diagnostics](../ml/models/omega-health-ml-v4.0.0/eval_plots/regression_diagnostics.png)

![Feature Importance](../ml/models/omega-health-ml-v4.0.0/eval_plots/feature_importance.png)

Saved CSV exports:
- [per_class_metrics.csv](../ml/models/omega-health-ml-v4.0.0/eval_plots/per_class_metrics.csv)
- [per_source_metrics.csv](../ml/models/omega-health-ml-v4.0.0/eval_plots/per_source_metrics.csv)

---

## 4. All Model Versions — Side-by-Side Comparison

| Model | Features | Train / Val / Test | Val Acc | Test Acc | Macro-F1 | Severe Recall | MAE | RMSE | R² |
| :--- | ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `omega-health-ml-v1.0.0` *(live backend)* | `10` | `3,360 / 720 / 720` | `0.9278` | `0.9292` | `0.9165` | — *(not logged)* | `2.308` | `3.281` | `0.9931` |
| `omega-health-ml-v2.0.0-d1` | `4` | `537 / 110 / 146` | `0.4000` | `0.5068` | `0.3925` | `0.5439` | `10.315` | `12.699` | `0.0531` |
| `omega-health-ml-v2.0.0` | `4` | `738 / 138 / 217` | `0.6812` | `0.6452` | `0.6575` | `0.6081` | `8.641` | `10.959` | `0.5814` |
| `omega-health-ml-v3.0.0` | `4` | `49,385 / 10,331 / 10,476` | `0.9976` | `0.9981` | `0.9816` | `0.9732` | `0.072` | `0.208` | `0.9994` |
| **`omega-health-ml-v4.0.0`** | **`4`** | **`477,777 / 104,000 / 104,076`** | **`0.9995`** | **`0.9996`** | **`0.9966`** | **`0.9927`** | **`0.058`** | **`0.230`** | **`0.9992`** |

---

## 5. Earlier Model Confusion Matrices & Per-Class Metrics

### `omega-health-ml-v3.0.0` (PhysioNet `6,000`-patient sample — `10,476` test rows)

| Class | Precision | Recall | F1 | Support |
| :--- | ---: | ---: | ---: | ---: |
| Normal | `0.9995` | `0.9994` | `0.9995` | `8,884` |
| Doubtful | `0.9946` | `0.9919` | `0.9932` | `1,480` |
| Severe | `0.9316` | `0.9732` | `0.9520` | `112` |

| Actual \ Predicted | Normal | Doubtful | Severe |
| :--- | ---: | ---: | ---: |
| **Normal** | `8,879` | `5` | `0` |
| **Doubtful** | `4` | `1,468` | `8` |
| **Severe** | `0` | `3` | `109` |

### `omega-health-ml-v2.0.0` (`Dataset_1` + 300 normal 2024 rows — `217` test rows)

| Class | Precision | Recall | F1 | Support |
| :--- | ---: | ---: | ---: | ---: |
| Normal | `0.8980` | `0.6769` | `0.7719` | `65` |
| Doubtful | `0.5484` | `0.6538` | `0.5965` | `78` |
| Severe | `0.6000` | `0.6081` | `0.6040` | `74` |

| Actual \ Predicted | Normal | Doubtful | Severe |
| :--- | ---: | ---: | ---: |
| **Normal** | `44` | `13` | `8` |
| **Doubtful** | `5` | `51` | `22` |
| **Severe** | `0` | `29` | `45` |

### `omega-health-ml-v2.0.0-d1` (`Dataset_1` only — `146` test rows)

| Class | Precision | Recall | F1 | Support |
| :--- | ---: | ---: | ---: | ---: |
| Normal | `0.0588` | `0.0714` | `0.0645` | `14` |
| Doubtful | `0.6176` | `0.5600` | `0.5874` | `75` |
| Severe | `0.5082` | `0.5439` | `0.5254` | `57` |

| Actual \ Predicted | Normal | Doubtful | Severe |
| :--- | ---: | ---: | ---: |
| **Normal** | `1` | `8` | `5` |
| **Doubtful** | `8` | `42` | `25` |
| **Severe** | `8` | `18` | `31` |

### `omega-health-ml-v1.0.0` (Synthetic bootstrap — `720` test rows, active in live backend)

| Actual \ Predicted | Normal | Doubtful | Severe |
| :--- | ---: | ---: | ---: |
| **Normal** | `305` | `14` | `0` |
| **Doubtful** | `0` | `144` | `0` |
| **Severe** | `0` | `37` | `220` |

---

## 6. Reproducing These Results & Key Caveat

- **One-click evaluation + interactive Matplotlib plots:** run [run_evaluation.py](../ml/evaluation/run_evaluation.py).
- **Important caveat:** `v3.0.0` and `v4.0.0` score near `1.0` because their `NEWS2_4vital` targets are computed deterministically from the exact same 4 input vitals. This validates clean, leak-free generalization across unseen patients, **not** independent clinical disease diagnosis.
- **`v2.0.0` / `v2.0.0-d1` lower scores:** Their `NEWS2_7param` labels included hidden unmeasured fields (`SBP`, `avpu`, `masktype`) while the models only received 4 vitals.

---

## 7. Face-Cue & Expression Models (RAF-DB — Zero External LLM)

Trained on the official **RAF-DB** split (`15,339` aligned RGB faces; `12,271` train / `3,068` test). No Gemini/OpenAI dependency; `clinically_validated: false`.

### Side-by-Side Comparison

| Model | Input | Device | 7-Class Acc | 7-Class Macro-F1 | **3-Class Acc** | **3-Class Macro-F1** |
| :--- | :--- | :--- | ---: | ---: | ---: | ---: |
| `omega-face-cue-v1.0.0` *(live browser)* | `37` MediaPipe landmarks | CPU | — | — | `0.7553` | `0.6651` |
| `omega-face-cue-v1.0.0` *(blendshapes)* | `89` (landmarks + blendshapes) | CPU | `0.6880` | `0.5847` | `0.7649` | `0.6806` |
| **`omega-face-cnn-v2.0.0`** | **Raw `160×160` RGB (`ResNet18`, FP16 AMP)** | **RTX 2050 GPU** | **`0.8592`** *(+17.1%)* | **`0.7851`** *(+20.0%)* | **`0.8885`** *(+12.4%)* | **`0.8472`** *(+16.7%)* |

### `omega-face-cnn-v2.0.0` — Per-Class 3-Class Care Cues (`3,068` test faces, Best Epoch `12`)

| Class | Precision | Recall | F1-Score | Support |
| :--- | ---: | ---: | ---: | ---: |
| **Calm** *(Happiness + Neutral)* | `0.9329` | `0.9324` | `0.9327` | `1,865` |
| **Uneasy** *(Surprise + Sadness)* | `0.8473` | `0.8525` | `0.8499` | `807` |
| **Discomfort** *(Fear + Disgust + Anger)* | `0.7628` | `0.7551` | `0.7589` | `396` |

**3-Class Confusion Matrix (`omega-face-cnn-v2.0.0`):**

| Actual \ Predicted | Calm | Uneasy | Discomfort |
| :--- | ---: | ---: | ---: |
| **Calm** | **`1,739`** | `79` | `47` |
| **Uneasy** | `73` | **`688`** | `46` |
| **Discomfort** | `52` | `45` | **`299`** |

### `omega-face-cnn-v2.0.0` — Per-Class 7-Class Expressions

| Class | Precision | Recall | F1-Score | Support |
| :--- | ---: | ---: | ---: | ---: |
| Surprise | `0.8611` | `0.8480` | `0.8545` | `329` |
| Fear | `0.6173` | `0.6757` | `0.6452` | `74` |
| Disgust | `0.6383` | `0.5625` | `0.5980` | `160` |
| Happiness | `0.9488` | `0.9376` | `0.9431` | `1,185` |
| Sadness | `0.8149` | `0.8473` | `0.8308` | `478` |
| Anger | `0.7937` | `0.7840` | `0.7888` | `162` |
| Neutral | `0.8271` | `0.8441` | `0.8355` | `680` |

### Face CNN Plots & Artifacts

![GPU Face CNN Training Curves](../ml/models/omega-face-cnn-v2.0.0/eval_plots/training_curves.png)

![GPU Face CNN 3-Class Confusion Matrix](../ml/models/omega-face-cnn-v2.0.0/eval_plots/confusion_matrix_3class.png)

![GPU Face CNN 7-Class Confusion Matrix](../ml/models/omega-face-cnn-v2.0.0/eval_plots/confusion_matrix_7class.png)

- Model weights: [best_model.pt](../ml/models/omega-face-cnn-v2.0.0/best_model.pt) (`42.72 MB`)
- Metrics JSON: [metrics.json](../ml/models/omega-face-cnn-v2.0.0/metrics.json)
- GPU trainer: [train_face_cnn_gpu.py](../ml/face/train_face_cnn_gpu.py)
- Landmark viewer: [run_face_evaluation.py](../ml/face/run_face_evaluation.py)
