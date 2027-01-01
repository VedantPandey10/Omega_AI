import { useEffect, useState } from 'react';
import { Activity, ArrowLeft, FileText, Phone, User } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import {
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';
import {
  addPatientNote,
  fetchCameraStatus,
  fetchEmergencyContacts,
  fetchPatientConversations,
  fetchPatientNotes,
  fetchPatientReadings,
  fetchPatients,
  recordPatientReading,
  sendCaretakerReply,
  setMonitoringControl,
  type CameraStatusItem,
  type CaregiverNoteItem,
  type CaretakerMLAssessment,
  type ConversationEntry,
  type EmergencyContactItem,
  type FaceCuesSnapshot,
  type HealthReadingItem,
  type LivePatient,
} from '../services/api';
import { caretakerSocket } from '../services/websocket';

interface PatientDetailProps {
  refreshSignal: number;
  patientId?: string;
  onSwitchPatient?: () => void;
}

export default function PatientDetail({
  refreshSignal,
  patientId,
  onSwitchPatient,
}: PatientDetailProps) {
  const params = useParams();
  const id = patientId ?? params.id ?? '';
  const [patient, setPatient] = useState<LivePatient | null>(null);
  const [readings, setReadings] = useState<HealthReadingItem[]>([]);
  const [notes, setNotes] = useState<CaregiverNoteItem[]>([]);
  const [conversations, setConversations] = useState<ConversationEntry[]>([]);
  const [contacts, setContacts] = useState<EmergencyContactItem[]>([]);
  const [noteInput, setNoteInput] = useState('');
  const [replyInput, setReplyInput] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Caretaker-entered vitals (SpO2 & Heart Rate fed from caretaker app)
  const [hr, setHr] = useState('84');
  const [spo2, setSpo2] = useState('97');
  const [temp, setTemp] = useState('36.9');
  const [rr, setRr] = useState('17');
  const [savingReading, setSavingReading] = useState(false);
  const [readingFeedback, setReadingFeedback] = useState<string | null>(null);
  const [latestMl, setLatestMl] = useState<CaretakerMLAssessment | null>(null);
  const [camStatus, setCamStatus] = useState<CameraStatusItem | null>(null);
  const [faceCues, setFaceCues] = useState<FaceCuesSnapshot | null>(null);
  const [togglingMonitor, setTogglingMonitor] = useState(false);

  const loadAll = async () => {
    try {
      const [pts, rds, nts, convs, cts, cst] = await Promise.all([
        fetchPatients(),
        fetchPatientReadings(id, 72),
        fetchPatientNotes(id),
        fetchPatientConversations(id),
        fetchEmergencyContacts(id),
        fetchCameraStatus(id).catch(() => null),
      ]);
      setPatient(pts.find((p) => p.id === id) || null);
      setReadings(rds);
      const newestMl = rds.length > 0 ? rds[rds.length - 1].metadata_json?.ml_assessment : null;
      if (newestMl?.available) setLatestMl(newestMl);
      setNotes(nts);
      setConversations(convs);
      setContacts(cts);
      if (cst) {
        setCamStatus(cst);
        if (cst.face_cues) setFaceCues(cst.face_cues);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load patient details');
    }
  };

  useEffect(() => {
    if (id) loadAll();
  }, [id, refreshSignal]);

  useEffect(() => {
    const unsub = caretakerSocket.onEvent((ev) => {
      if (ev.type === 'face_cues' && ev.patient_id === id) {
        setFaceCues({
          sweat_cue: Number(ev.sweat_cue || 0),
          uneasiness_cue: Number(ev.uneasiness_cue || 0),
          discomfort_cue: Number(ev.discomfort_cue || 0),
          condition_state: (ev.condition_state as FaceCuesSnapshot['condition_state']) || 'UNCERTAIN',
          signals: Array.isArray(ev.signals) ? (ev.signals as string[]) : [],
          updated_at: String(ev.updated_at || new Date().toISOString()),
        });
      }
      if (ev.type === 'camera_status' && ev.patient_id === id && typeof ev.consent_monitoring === 'boolean') {
        setCamStatus((prev) => (prev ? { ...prev, consent_monitoring: ev.consent_monitoring as boolean } : prev));
      }
    });
    return () => unsub();
  }, [id]);

  const handleToggleMonitoring = async () => {
    if (!id) return;
    const next = !(camStatus?.consent_monitoring ?? true);
    setTogglingMonitor(true);
    try {
      const res = await setMonitoringControl(id, next);
      setCamStatus((prev) =>
        prev
          ? { ...prev, consent_monitoring: res.consent_monitoring, consent_camera: res.consent_camera }
          : prev,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to toggle live monitoring');
    } finally {
      setTogglingMonitor(false);
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteInput.trim()) return;
    await addPatientNote(id, noteInput.trim());
    setNoteInput('');
    await loadAll();
  };

  const handleRecordReading = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingReading(true);
    setReadingFeedback(null);
    try {
      const hrVal = Number(hr);
      const spo2Val = Number(spo2);
      if (!Number.isFinite(hrVal) || hrVal < 25 || hrVal > 250) {
        setReadingFeedback('Heart Rate must be between 25 and 250 BPM.');
        return;
      }
      if (!Number.isFinite(spo2Val) || spo2Val < 50 || spo2Val > 100) {
        setReadingFeedback('SpO2 must be between 50% and 100%.');
        return;
      }
      const saved = await recordPatientReading({
        patient_id: id,
        heart_rate: hrVal,
        spo2: spo2Val,
        body_temperature: temp ? Number(temp) : undefined,
        respiratory_rate: rr ? Number(rr) : undefined,
        source_type: 'manual',
      });
      if (saved.ml_assessment?.available) {
        setLatestMl(saved.ml_assessment);
      }
      const cat = saved.ml_assessment?.category || saved.ml_assessment?.classification || 'Saved';
      setReadingFeedback(`Saved: HR ${hrVal} BPM · SpO2 ${spo2Val}% • ML Evaluation: ${cat}`);
      await loadAll();
    } catch (err) {
      setReadingFeedback(err instanceof Error ? err.message : 'Failed to save vitals.');
    } finally {
      setSavingReading(false);
    }
  };

  const chartData = readings.map((r) => ({
    time: new Date(r.recorded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    hr: r.heart_rate,
    spo2: r.spo2,
    rr: r.respiratory_rate,
  }));

  return (
    <div className="p-6 md:p-8 h-full flex flex-col gap-6">
      <header>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <Link
            to="/dashboard"
            className="inline-flex items-center gap-2 text-primary hover:text-text-main font-mono text-sm"
          >
            <ArrowLeft size={16} /> Back to Caretaker Dashboard
          </Link>
          {onSwitchPatient && (
            <button
              type="button"
              onClick={onSwitchPatient}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-primary/40 bg-primary/10 text-primary hover:bg-primary hover:text-white font-mono text-xs font-bold transition"
            >
              Switch Patient ID
            </button>
          )}
        </div>
        <div className="flex items-end justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-3xl font-bold font-mono tracking-wide flex items-center gap-3">
              <User className="text-primary" size={28} />
              {patient?.name || 'Patient Profile'}
            </h1>
            {patient && (
              <p className="text-text-dim mt-1 font-mono text-sm">
                {patient.user_code && (
                  <span className="inline-block mr-2 px-2 py-0.5 rounded bg-primary/10 border border-primary/30 text-primary font-bold text-xs">
                    {patient.user_code}
                  </span>
                )}
                @{patient.username} • {patient.condition} • Room {patient.room} • Local ML:{' '}
                <strong className="text-primary">
                  {patient.ml_classification || patient.condition_state}
                </strong>
                {patient.ml_prediction ? ` (${patient.ml_prediction})` : ''}
              </p>
            )}
          </div>
        </div>
      </header>

      {error && (
        <div className="p-3 rounded-xl border border-[#d94646]/45 bg-[#fdecec] text-[#a12727] text-sm">
          {error}
        </div>
      )}

      {/* Vitals Snapshot */}
      <div className="bg-bg-panel border border-primary/20 rounded-lg p-5">
        <h3 className="font-mono text-sm text-primary uppercase tracking-widest mb-4 flex items-center gap-2">
          <Activity size={16} /> Latest Measured Vitals
        </h3>
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3 font-mono text-xs">
          <div className="rounded border border-primary/20 p-3">
            <div className="text-text-dim">Heart Rate</div>
            <div className="text-lg font-bold mt-1">{patient?.heart_rate ?? '--'} BPM</div>
          </div>
          <div className="rounded border border-primary/20 p-3">
            <div className="text-text-dim">SpO2</div>
            <div className="text-lg font-bold mt-1">{patient?.spo2 ?? '--'}%</div>
          </div>
          <div className="rounded border border-primary/20 p-3">
            <div className="text-text-dim">Temperature</div>
            <div className="text-lg font-bold mt-1">{patient?.body_temperature ?? '--'}°C</div>
          </div>
          <div className="rounded border border-primary/20 p-3">
            <div className="text-text-dim">Resp. Rate</div>
            <div className="text-lg font-bold mt-1">{patient?.respiratory_rate ?? '--'}/m</div>
          </div>
          <div className="rounded border border-primary/20 p-3">
            <div className="text-text-dim">EDA / Sweat</div>
            <div className="text-lg font-bold mt-1">{patient?.eda_level ?? '--'}</div>
          </div>
          <div className="rounded border border-primary/20 p-3">
            <div className="text-text-dim">Adversity</div>
            <div className="text-lg font-bold mt-1">
              {patient?.adversity_score ?? patient?.risk_score ?? '--'}
            </div>
          </div>
        </div>

        <form onSubmit={handleRecordReading} className="mt-4 pt-4 border-t border-primary/15 space-y-3">
          <div className="text-xs font-mono uppercase tracking-wider text-primary font-bold">
            Caretaker Entry — Feed SpO2 &amp; Heart Rate
          </div>
          <div className="flex flex-wrap gap-3 items-end text-xs">
            <label className="flex flex-col gap-1">
              <span className="text-text-main font-semibold">Heart Rate (BPM) *</span>
              <input
                type="number"
                required
                min={25}
                max={250}
                value={hr}
                onChange={(e) => setHr(e.target.value)}
                className="w-28 bg-bg-deep border border-primary/35 rounded px-2.5 py-2 font-mono font-bold"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-text-main font-semibold">SpO2 (%) *</span>
              <input
                type="number"
                required
                step="0.1"
                min={50}
                max={100}
                value={spo2}
                onChange={(e) => setSpo2(e.target.value)}
                className="w-28 bg-bg-deep border border-primary/35 rounded px-2.5 py-2 font-mono font-bold"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-text-dim">Temp (°C, opt)</span>
              <input
                type="number"
                step="0.1"
                value={temp}
                onChange={(e) => setTemp(e.target.value)}
                className="w-24 bg-bg-deep border border-primary/20 rounded px-2.5 py-2 font-mono"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-text-dim">Resp (/m, opt)</span>
              <input
                type="number"
                step="1"
                value={rr}
                onChange={(e) => setRr(e.target.value)}
                className="w-24 bg-bg-deep border border-primary/20 rounded px-2.5 py-2 font-mono"
              />
            </label>
            <button
              type="submit"
              disabled={savingReading}
              className="px-4 py-2 rounded-full bg-primary text-white font-mono font-bold hover:bg-primary-container transition"
            >
              {savingReading ? 'Saving...' : 'Save SpO2 & HR'}
            </button>
          </div>
          {readingFeedback && (
            <div className="text-xs font-mono text-primary">{readingFeedback}</div>
          )}
        </form>

        {/* Local ML 3-Category Evaluation: Normal / Abnormal / Critical */}
        {latestMl?.available && (() => {
          const category =
            latestMl.category ||
            (latestMl.classification === 'Severe'
              ? 'Critical'
              : latestMl.classification === 'Doubtful'
                ? 'Abnormal'
                : 'Normal');
          const styleMap = {
            Normal: {
              box: 'border-[#0d6876]/40 bg-[#e3f7f2]',
              badge: 'bg-[#6f8d42] text-white',
              text: 'text-[#00414d]',
              bar: '#6f8d42',
            },
            Abnormal: {
              box: 'border-[#d4891a]/60 bg-[#fff6dc]',
              badge: 'bg-[#d4891a] text-white',
              text: 'text-[#7a4b00]',
              bar: '#d4891a',
            },
            Critical: {
              box: 'border-[#d94646] bg-[#fdecec]',
              badge: 'bg-[#d94646] text-white',
              text: 'text-[#8b1d1d]',
              bar: '#d94646',
            },
          }[category];

          return (
            <div className={`mt-4 rounded-xl border-2 p-4 space-y-3 ${styleMap.box}`}>
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-widest opacity-80">
                    Local ML Evaluation • SpO2 &amp; Heart Rate
                  </div>
                  <div className={`text-sm font-bold ${styleMap.text}`}>
                    {latestMl.response_message ||
                      (category === 'Normal'
                        ? 'SpO2 and Heart Rate are within typical resting ranges.'
                        : category === 'Abnormal'
                          ? 'Potential emergency: abnormal readings observed — may need doctor.'
                          : 'Urgent care needed! Critical SpO2 / Heart Rate pattern detected.')}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {typeof latestMl.adversity_score === 'number' && (
                    <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-full bg-white/80 text-text-main">
                      Adversity {latestMl.adversity_score}/100
                    </span>
                  )}
                  <span className={`px-3 py-1 rounded-full text-xs font-mono font-black uppercase ${styleMap.badge}`}>
                    {category}
                  </span>
                </div>
              </div>

              {latestMl.vital_flags && latestMl.vital_flags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {latestMl.vital_flags.map((f) => (
                    <span
                      key={f}
                      className="px-2 py-0.5 rounded bg-white/85 border border-black/10 text-[11px] font-mono font-semibold"
                    >
                      {f}
                    </span>
                  ))}
                </div>
              )}

              {latestMl.probabilities && (
                <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
                  {[
                    { key: 'Normal', label: 'Normal', color: '#6f8d42' },
                    { key: 'Doubtful', label: 'Abnormal', color: '#d4891a' },
                    { key: 'Severe', label: 'Critical', color: '#d94646' },
                  ].map((c) => {
                    const pct = Math.round((latestMl.probabilities?.[c.key] || 0) * 100);
                    return (
                      <div key={c.key} className="bg-white/75 rounded-lg p-2 space-y-1">
                        <div className="flex justify-between">
                          <span>{c.label}</span>
                          <strong style={{ color: c.color }}>{pct}%</strong>
                        </div>
                        <div className="h-1.5 rounded-full bg-black/10 overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${pct}%`, background: c.color }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {latestMl.recommended_actions && latestMl.recommended_actions.length > 0 && category !== 'Critical' && (
                <div className="bg-white/75 rounded-lg p-3 text-xs space-y-1">
                  <div className="font-mono font-bold uppercase text-[10px] tracking-wider text-text-dim">
                    Recommended Actions
                  </div>
                  <ul className="list-disc pl-4 space-y-0.5 text-text-main">
                    {latestMl.recommended_actions.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ul>
                </div>
              )}

              {category === 'Critical' && latestMl.urgent_precautions && latestMl.urgent_precautions.length > 0 && (
                <div className="bg-white border-2 border-[#d94646]/50 rounded-xl p-3.5 text-xs space-y-1.5">
                  <div className="font-mono font-black uppercase text-[11px] tracking-wider text-[#b42323]">
                    ⚠ Urgent Precautions &amp; Immediate Steps
                  </div>
                  <ol className="list-decimal pl-5 space-y-1 text-[#6b1a1a] font-medium">
                    {latestMl.urgent_precautions.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* Caretaker Live Facial Monitoring Control Switch + Physical Cues */}
      <div className="bg-bg-panel border border-primary/20 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h3 className="font-mono text-sm text-primary uppercase tracking-widest">
              Live Facial Monitoring Control (Physical Cues Only)
            </h3>
            <p className="text-xs text-text-dim mt-0.5">
              Analyzes visible sweat/sheen, uneasiness, and facial discomfort only — never SpO2 or Heart Rate.
              Patient consent and a subtle camera-active indicator remain respected.
            </p>
          </div>
          <button
            type="button"
            disabled={togglingMonitor}
            onClick={handleToggleMonitoring}
            className={`px-4 py-2 rounded-full font-mono text-xs font-bold transition ${
              camStatus?.consent_monitoring ?? true
                ? 'bg-[#6f8d42] text-white'
                : 'bg-bg-deep border border-primary/30 text-text-main'
            }`}
          >
            {togglingMonitor
              ? 'Updating...'
              : (camStatus?.consent_monitoring ?? true)
                ? '● Monitoring: ON (Click to Pause)'
                : '○ Monitoring: OFF (Click to Enable)'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 font-mono text-xs">
          {[
            { label: 'Sweat / Facial Sheen Cue', value: faceCues?.sweat_cue ?? 0 },
            { label: 'Uneasiness / Restlessness', value: faceCues?.uneasiness_cue ?? 0 },
            { label: 'Facial Discomfort / Tension', value: faceCues?.discomfort_cue ?? 0 },
          ].map((m) => {
            const color = m.value >= 75 ? '#d94646' : m.value >= 55 ? '#d4891a' : '#6f8d42';
            return (
              <div key={m.label} className="rounded border border-primary/20 p-3 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-text-dim">{m.label}</span>
                  <strong style={{ color }}>{m.value}%</strong>
                </div>
                <div className="h-2 rounded-full bg-bg-deep overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${Math.min(100, m.value)}%`, background: color }}
                  />
                </div>
              </div>
            );
          })}
        </div>
        {faceCues?.updated_at && (
          <div className="text-[11px] font-mono text-text-dim">
            Last visual cue update: {new Date(faceCues.updated_at).toLocaleTimeString()} • State: {faceCues.condition_state}
          </div>
        )}
      </div>

      {/* Charts + Notes */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 bg-bg-panel border border-primary/20 rounded-lg p-5">
          <h3 className="font-mono text-sm text-primary uppercase tracking-widest mb-4">
            Physiological Trends
          </h3>
          {chartData.length < 2 ? (
            <p className="text-sm text-text-dim">Record at least 2 readings to plot trend lines.</p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(101,109,96,0.18)" />
                  <XAxis dataKey="time" stroke="#4d6065" fontSize={11} />
                  <YAxis stroke="#4d6065" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#dfe5d4',
                      borderRadius: '12px',
                      color: '#111d20',
                    }}
                  />
                  <Line type="monotone" dataKey="hr" name="Heart Rate" stroke="#f28c45" strokeWidth={2.5} />
                  <Line type="monotone" dataKey="spo2" name="SpO2" stroke="#6f8d42" strokeWidth={2.5} />
                  <Line type="monotone" dataKey="rr" name="Resp. Rate" stroke="#8d5fd3" strokeWidth={2.5} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-bg-panel border border-primary/20 rounded-lg p-5 flex flex-col gap-3">
          <h3 className="font-mono text-sm text-primary uppercase tracking-widest flex items-center gap-2">
            <Phone size={15} /> Emergency Contacts
          </h3>
          {contacts.length === 0 ? (
            <p className="text-xs text-text-dim">No emergency contacts registered yet.</p>
          ) : (
            contacts.map((c) => (
              <div key={c.id} className="border border-primary/15 rounded p-2.5 text-xs">
                <div className="font-semibold">{c.name}</div>
                <div className="text-text-dim font-mono">
                  {c.relationship_type || 'Contact'} • {c.phone || 'No phone'}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Conversations & Clinical Notes */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="bg-bg-panel border border-primary/20 rounded-lg p-5 flex flex-col gap-3">
          <h3 className="font-mono text-sm text-primary uppercase tracking-widest">
            Patient ↔ Caretaker Messages
          </h3>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!replyInput.trim()) return;
              setSendingReply(true);
              try {
                await sendCaretakerReply(id, replyInput.trim());
                setReplyInput('');
                await loadAll();
              } finally {
                setSendingReply(false);
              }
            }}
            className="flex gap-2"
          >
            <input
              value={replyInput}
              onChange={(e) => setReplyInput(e.target.value)}
              placeholder="Reply (spoken aloud to patient via TTS)..."
              className="flex-1 bg-bg-deep border border-primary/25 rounded px-3 py-2 text-sm focus:border-primary focus:outline-none"
            />
            <button
              type="submit"
              disabled={sendingReply}
              className="px-3 py-2 rounded bg-primary text-white font-mono font-bold text-xs hover:bg-primary-container transition"
            >
              {sendingReply ? 'Sending...' : 'Speak Reply'}
            </button>
          </form>
          <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
            {conversations.length === 0 ? (
              <p className="text-xs text-text-dim">No messages recorded yet.</p>
            ) : (
              conversations.map((c, idx) => (
                <div
                  key={idx}
                  className={`border-l-2 pl-3 text-sm ${
                    c.source === 'to_caretaker'
                      ? 'border-amber-400'
                      : c.role === 'caretaker'
                        ? 'border-emerald-400'
                        : 'border-primary/40'
                  }`}
                >
                  <div className="text-[10px] font-mono text-text-dim">
                    {c.source === 'to_caretaker'
                      ? '📣 PATIENT → CARETAKER'
                      : c.role === 'caretaker'
                        ? '✓ CARETAKER REPLY'
                        : c.role.toUpperCase()}{' '}
                    • {new Date(c.timestamp).toLocaleString()}
                  </div>
                  <div>{c.content}</div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-bg-panel border border-primary/20 rounded-lg p-5 flex flex-col gap-3">
          <h3 className="font-mono text-sm text-primary uppercase tracking-widest flex items-center gap-2">
            <FileText size={15} /> Clinical / Care Notes
          </h3>
          <form onSubmit={handleSaveNote} className="flex gap-2">
            <input
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="Add care observation note..."
              className="flex-1 bg-bg-deep border border-primary/20 rounded px-3 py-2 text-sm focus:border-primary focus:outline-none"
            />
            <button type="submit" className="px-3 py-2 rounded bg-primary text-white font-mono font-bold text-xs hover:bg-primary-container transition">
              Save
            </button>
          </form>
          <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
            {notes.map((n) => (
              <div key={n.id} className="border border-primary/15 rounded p-2.5 text-sm">
                <div className="text-[10px] font-mono text-text-dim mb-1">
                  {new Date(n.created_at).toLocaleString()}
                </div>
                {n.content}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
