import { useEffect, useState } from "react";
import {
  getHealthReadings,
  getHealthSummary,
  getMLModelInfo,
  HealthReadingItem,
  HealthSummary,
  MLAssessment,
  MLModelInfo,
  predictHealthSeverity,
} from "../services/api";

interface HealthGuardPanelProps {
  userId: string;
}

function MiniSparkline({
  values,
  color,
  label,
  unit,
}: {
  values: number[];
  color: string;
  label: string;
  unit: string;
}) {
  if (values.length < 2) {
    return (
      <div className="spark-card">
        <div className="spark-label">{label}</div>
        <div className="muted-text">Record 2+ readings for trend</div>
      </div>
    );
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * 100;
      const y = 38 - ((v - min) / span) * 32;
      return `${x},${y}`;
    })
    .join(" ");

  return (
    <div className="spark-card">
      <div className="spark-header">
        <span>{label}</span>
        <strong style={{ color }}>
          {values[values.length - 1]}
          {unit}
        </strong>
      </div>
      <svg viewBox="0 0 100 42" className="spark-svg" preserveAspectRatio="none">
        <polyline fill="none" stroke={color} strokeWidth="2.4" points={pts} />
      </svg>
    </div>
  );
}

const ML_CLASS_COLORS: Record<string, string> = {
  Normal: "#6f8d42",
  Doubtful: "#d4891a",
  Severe: "#d94646",
};

export default function HealthGuardPanel({ userId }: HealthGuardPanelProps) {
  const [summary, setSummary] = useState<HealthSummary | null>(null);
  const [readings, setReadings] = useState<HealthReadingItem[]>([]);
  const [modelInfo, setModelInfo] = useState<MLModelInfo | null>(null);
  const [mlResult, setMlResult] = useState<MLAssessment | null>(null);
  const [loading, setLoading] = useState(true);
  const [predicting, setPredicting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const [sumRes, readRes, infoRes] = await Promise.all([
        getHealthSummary(userId),
        getHealthReadings(userId, 48),
        getMLModelInfo(),
      ]);
      setSummary(sumRes.data);
      setReadings(readRes.data);
      setModelInfo(infoRes.data);
      const latestMl = sumRes.data.latest_reading?.metadata_json?.ml_assessment;
      if (latestMl?.available && !mlResult) {
        setMlResult(latestMl);
      }
    } catch {
      // Keep previous state
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [userId]);

  const handleRunLocalML = async () => {
    const cur = summary?.latest_reading;
    if (!cur) {
      setFeedback("Waiting for your caretaker to log SpO2 & Heart Rate first.");
      return;
    }
    setPredicting(true);
    setFeedback(null);
    try {
      const res = await predictHealthSeverity({
        heart_rate: cur.heart_rate ?? undefined,
        spo2: cur.spo2 ?? undefined,
        body_temperature: cur.body_temperature ?? undefined,
        respiratory_rate: cur.respiratory_rate ?? undefined,
        eda_level: cur.eda_level ?? undefined,
        movement_status: (cur.movement_status as "normal" | "restless" | "minimal" | "immobile") || "normal",
        fall_detected: Boolean(cur.fall_detected),
      });
      setMlResult(res.data);
      setFeedback(
        res.data.available
          ? `Local ML (no Gemini/OpenAI): ${res.data.classification} • Adversity ${res.data.adversity_score}/100` +
            (res.data.prediction ? ` • Prediction: ${res.data.prediction}` : " • No prediction needed")
          : "Local ML model artifacts are not trained yet.",
      );
    } catch {
      setFeedback("Failed to run local ML prediction.");
    } finally {
      setPredicting(false);
    }
  };

  const latest = summary?.latest_reading;
  const levelClass = `level-badge level-badge--${latest?.rule_level || "green"}`;
  const activeClass = mlResult?.classification || "Normal";
  const mlColor = ML_CLASS_COLORS[activeClass] || "#656d60";

  return (
    <div className="module-panel">
      <div className="module-header">
        <div>
          <h2>Omega HealthGuard & Local ML</h2>
          <p>
            Standalone scikit-learn classification & adversity regression (zero Gemini/OpenAI
            dependency).
          </p>
        </div>
        <span className={levelClass}>{summary?.condition_state || "UNCERTAIN"}</span>
      </div>

      <div className="info-disclaimer">
        Local ML uses a <strong>RandomForestClassifier</strong> (<code>Normal</code> /{" "}
        <code>Doubtful</code> / <code>Severe</code>) and{" "}
        <strong>GradientBoostingRegressor</strong> (adversity <code>0–100</code>) trained on
        synthetic bootstrap data. <strong>Not</strong> clinically validated or a medical diagnosis.
      </div>

      {loading ? (
        <p className="muted-text">Loading HealthGuard data...</p>
      ) : (
        <>
          {/* Standalone Local ML Card */}
          <div className="ml-card">
            <div className="ml-card-top">
              <div>
                <div className="ml-eyebrow">STANDALONE LOCAL ML • NO GEMINI / OPENAI</div>
                <h3>Severity Classification & Adversity Prediction</h3>
              </div>
              {mlResult?.available ? (
                <span
                  className="ml-class-pill"
                  style={{
                    backgroundColor: `${mlColor}1f`,
                    color: mlColor,
                    borderColor: mlColor,
                  }}
                >
                  {mlResult.classification?.toUpperCase()}
                </span>
              ) : (
                <span className="tag-muted">Ready to predict</span>
              )}
            </div>

            {mlResult?.available ? (
              <div className="ml-body">
                <div className="ml-score-box">
                  <div className="ml-score-label">Adversity Score (Regression)</div>
                  <div className="ml-score-value" style={{ color: mlColor }}>
                    {mlResult.adversity_score}
                    <small> / 100</small>
                  </div>
                  <div className="dock-meter-track" style={{ height: 10 }}>
                    <div
                      className="dock-meter-fill"
                      style={{
                        width: `${Math.min(100, mlResult.adversity_score || 0)}%`,
                        background: mlColor,
                      }}
                    />
                  </div>
                  <div className="ml-prediction-line">
                    Prediction:{" "}
                    {mlResult.prediction ? (
                      <strong style={{ color: mlColor }}>{mlResult.prediction}</strong>
                    ) : (
                      <span className="muted-text">None (Normal condition)</span>
                    )}
                  </div>
                </div>

                <div className="ml-probs">
                  {(["Normal", "Doubtful", "Severe"] as const).map((cls) => {
                    const pct = Math.round((mlResult.probabilities?.[cls] || 0) * 100);
                    return (
                      <div key={cls} className="dock-meter">
                        <div className="dock-meter-row">
                          <span>{cls}</span>
                          <strong style={{ color: ML_CLASS_COLORS[cls] }}>{pct}%</strong>
                        </div>
                        <div className="dock-meter-track">
                          <div
                            className="dock-meter-fill"
                            style={{ width: `${pct}%`, background: ML_CLASS_COLORS[cls] }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <p className="muted-text">
                Enter vitals below and tap <strong>Run Local ML Only</strong> or{" "}
                <strong>Submit & Analyze</strong> to classify severity and predict adversity.
              </p>
            )}

            {modelInfo?.metrics && (
              <div className="ml-metrics-row">
                <span>
                  Test Acc:{" "}
                  <strong>
                    {Math.round((modelInfo.metrics.classification?.test_accuracy || 0) * 100)}%
                  </strong>
                </span>
                <span>
                  Macro F1:{" "}
                  <strong>{modelInfo.metrics.classification?.test_macro_f1 ?? "--"}</strong>
                </span>
                <span>
                  Reg MAE: <strong>{modelInfo.metrics.regression?.test_mae ?? "--"}</strong>
                </span>
                <span>
                  Reg R²: <strong>{modelInfo.metrics.regression?.test_r2 ?? "--"}</strong>
                </span>
              </div>
            )}
          </div>

          <div className="vitals-grid">
            <div className="vital-card">
              <span>Heart Rate</span>
              <strong>
                {latest?.heart_rate ?? "--"} <small>BPM</small>
              </strong>
            </div>
            <div className="vital-card">
              <span>SpO2</span>
              <strong>
                {latest?.spo2 ?? "--"} <small>%</small>
              </strong>
            </div>
            <div className="vital-card">
              <span>Temperature</span>
              <strong>
                {latest?.body_temperature ?? "--"} <small>°C</small>
              </strong>
            </div>
            <div className="vital-card">
              <span>Respiratory Rate</span>
              <strong>
                {latest?.respiratory_rate ?? "--"} <small>/min</small>
              </strong>
            </div>
            <div className="vital-card">
              <span>Sweating / EDA</span>
              <strong>
                {latest?.eda_level ?? "--"} <small>/100</small>
              </strong>
            </div>
            <div className="vital-card">
              <span>Movement / Fall</span>
              <strong>
                {latest?.fall_detected
                  ? "FALL ALERT"
                  : (latest?.movement_status || "--").toUpperCase()}
              </strong>
            </div>
          </div>

          <div className="spark-grid">
            <MiniSparkline
              label="Heart Rate Trend"
              unit=" BPM"
              color="#f28a49"
              values={readings
                .map((r) => r.heart_rate)
                .filter((v): v is number => typeof v === "number")}
            />
            <MiniSparkline
              label="SpO2 Trend"
              unit="%"
              color="#6f8d42"
              values={readings.map((r) => r.spo2).filter((v): v is number => typeof v === "number")}
            />
            <MiniSparkline
              label="Temperature Trend"
              unit="°C"
              color="#8d5fd3"
              values={readings
                .map((r) => r.body_temperature)
                .filter((v): v is number => typeof v === "number")}
            />
          </div>

          <div className="reading-form">
            <h3>Vitals Source &amp; Caretaker Control</h3>
            <p className="muted-text" style={{ margin: 0 }}>
              <strong>SpO2 (%)</strong> and <strong>Heart Rate (BPM)</strong> are measured and fed
              exclusively by your authorized caretaker through the <strong>Omega Caretaker App</strong>.
              Values shown above update automatically as soon as your caretaker logs a new reading.
            </p>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                className="secondary-btn"
                onClick={loadData}
              >
                ↻ REFRESH CARETAKER VITALS
              </button>
              <button
                type="button"
                className="neural-button"
                onClick={handleRunLocalML}
                disabled={predicting || !latest}
              >
                {predicting ? "ANALYZING..." : "🧠 RE-RUN LOCAL ML ON LATEST VITALS"}
              </button>
            </div>
            {feedback && <div className="status-banner">{feedback}</div>}
          </div>

          {summary && summary.recent_alerts.length > 0 && (
            <div className="sub-section">
              <h3>Recent HealthGuard Alerts</h3>
              <div className="history-list">
                {summary.recent_alerts.map((a) => (
                  <div key={a.id} className="history-row">
                    <span>
                      <span className={`dot-level dot-level--${a.level}`} />{" "}
                      <strong>{a.title}</strong> — {a.status.toUpperCase()}
                    </span>
                    <span className="muted-text">{new Date(a.created_at).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
