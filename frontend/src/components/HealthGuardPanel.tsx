import { useEffect, useState } from "react";
import {
  getHealthReadings,
  getHealthSummary,
  getMLModelInfo,
  HealthReadingItem,
  HealthSummary,
  ingestHealthReading,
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
  const [submitting, setSubmitting] = useState(false);
  const [predicting, setPredicting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [hr, setHr] = useState("76");
  const [spo2, setSpo2] = useState("98");
  const [temp, setTemp] = useState("36.8");
  const [rr, setRr] = useState("16");
  const [eda, setEda] = useState("32");
  const [movement, setMovement] = useState<"normal" | "restless" | "minimal" | "immobile">("normal");
  const [fallDetected, setFallDetected] = useState(false);
  const [sourceType, setSourceType] = useState<"manual" | "sensor" | "simulated">("manual");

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
    setPredicting(true);
    setFeedback(null);
    try {
      const res = await predictHealthSeverity({
        heart_rate: hr ? Number(hr) : undefined,
        spo2: spo2 ? Number(spo2) : undefined,
        body_temperature: temp ? Number(temp) : undefined,
        respiratory_rate: rr ? Number(rr) : undefined,
        eda_level: eda ? Number(eda) : undefined,
        movement_status: movement,
        fall_detected: fallDetected,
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await ingestHealthReading({
        heart_rate: hr ? Number(hr) : undefined,
        spo2: spo2 ? Number(spo2) : undefined,
        body_temperature: temp ? Number(temp) : undefined,
        respiratory_rate: rr ? Number(rr) : undefined,
        eda_level: eda ? Number(eda) : undefined,
        movement_status: movement,
        fall_detected: fallDetected,
        source_type: sourceType,
      });
      if (res.data.ml_assessment) {
        setMlResult(res.data.ml_assessment);
      }
      const mlTag = res.data.ml_assessment?.available
        ? ` | Local ML: ${res.data.ml_assessment.classification}` +
          (res.data.ml_assessment.prediction ? ` (${res.data.ml_assessment.prediction})` : "")
        : "";
      setFeedback(
        `Reading saved (${res.data.source_type.toUpperCase()}). Rule state: ${res.data.condition_state}${mlTag}` +
          (res.data.rule_level !== "green" || res.data.ml_assessment?.classification === "Severe"
            ? " — Caretaker alerted."
            : " — Normal."),
      );
      setFallDetected(false);
      await loadData();
    } catch {
      setFeedback("Failed to submit reading. Check values are within valid sensor bounds.");
    } finally {
      setSubmitting(false);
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

          <form onSubmit={handleSubmit} className="reading-form">
            <h3>Test / Record Measurement</h3>
            <div className="reading-inputs">
              <label>
                <span>Heart Rate (BPM)</span>
                <input type="number" step="1" value={hr} onChange={(e) => setHr(e.target.value)} />
              </label>
              <label>
                <span>SpO2 (%)</span>
                <input
                  type="number"
                  step="0.1"
                  value={spo2}
                  onChange={(e) => setSpo2(e.target.value)}
                />
              </label>
              <label>
                <span>Temp (°C)</span>
                <input
                  type="number"
                  step="0.1"
                  value={temp}
                  onChange={(e) => setTemp(e.target.value)}
                />
              </label>
              <label>
                <span>Resp. Rate (/min)</span>
                <input type="number" step="1" value={rr} onChange={(e) => setRr(e.target.value)} />
              </label>
              <label>
                <span>EDA / Sweat (0–100)</span>
                <input
                  type="number"
                  step="1"
                  min="0"
                  max="100"
                  value={eda}
                  onChange={(e) => setEda(e.target.value)}
                />
              </label>
              <label>
                <span>Movement</span>
                <select
                  value={movement}
                  onChange={(e) => setMovement(e.target.value as typeof movement)}
                >
                  <option value="normal">Normal</option>
                  <option value="restless">Restless</option>
                  <option value="minimal">Minimal</option>
                  <option value="immobile">Immobile</option>
                </select>
              </label>
              <label>
                <span>Data Source</span>
                <select
                  value={sourceType}
                  onChange={(e) => setSourceType(e.target.value as typeof sourceType)}
                >
                  <option value="manual">Manual Measurement</option>
                  <option value="sensor">Connected Sensor</option>
                  <option value="simulated">Simulated Test</option>
                </select>
              </label>
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={fallDetected}
                  onChange={(e) => setFallDetected(e.target.checked)}
                />
                <span>Fall Detected</span>
              </label>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  setHr("74");
                  setSpo2("98");
                  setTemp("36.7");
                  setRr("15");
                  setEda("28");
                  setMovement("normal");
                  setFallDetected(false);
                }}
              >
                Preset: Normal
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  setHr("106");
                  setSpo2("93");
                  setTemp("37.8");
                  setRr("22");
                  setEda("62");
                  setMovement("restless");
                  setFallDetected(false);
                }}
              >
                Preset: Doubtful
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  setHr("132");
                  setSpo2("88");
                  setTemp("39.1");
                  setRr("30");
                  setEda("86");
                  setMovement("restless");
                  setFallDetected(false);
                }}
              >
                Preset: Severe
              </button>
            </div>
            {feedback && <div className="status-banner">{feedback}</div>}
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                className="secondary-btn"
                onClick={handleRunLocalML}
                disabled={predicting}
              >
                {predicting ? "PREDICTING..." : "🧠 RUN LOCAL ML ONLY"}
              </button>
              <button type="submit" className="neural-button" disabled={submitting}>
                {submitting ? "ANALYZING..." : "SUBMIT & ANALYZE READING"}
              </button>
            </div>
          </form>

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
