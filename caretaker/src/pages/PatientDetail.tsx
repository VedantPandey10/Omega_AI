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
  fetchEmergencyContacts,
  fetchPatientConversations,
  fetchPatientNotes,
  fetchPatientReadings,
  fetchPatients,
  recordPatientReading,
  sendCaretakerReply,
  type CaregiverNoteItem,
  type ConversationEntry,
  type EmergencyContactItem,
  type HealthReadingItem,
  type LivePatient,
} from '../services/api';

interface PatientDetailProps {
  refreshSignal: number;
}

export default function PatientDetail({ refreshSignal }: PatientDetailProps) {
  const { id = '' } = useParams();
  const [patient, setPatient] = useState<LivePatient | null>(null);
  const [readings, setReadings] = useState<HealthReadingItem[]>([]);
  const [notes, setNotes] = useState<CaregiverNoteItem[]>([]);
  const [conversations, setConversations] = useState<ConversationEntry[]>([]);
  const [contacts, setContacts] = useState<EmergencyContactItem[]>([]);
  const [noteInput, setNoteInput] = useState('');
  const [replyInput, setReplyInput] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Manual/simulated vitals test entry
  const [hr, setHr] = useState('84');
  const [spo2, setSpo2] = useState('97');
  const [temp, setTemp] = useState('36.9');
  const [rr, setRr] = useState('17');
  const [savingReading, setSavingReading] = useState(false);

  const loadAll = async () => {
    try {
      const [pts, rds, nts, convs, cts] = await Promise.all([
        fetchPatients(),
        fetchPatientReadings(id, 72),
        fetchPatientNotes(id),
        fetchPatientConversations(id),
        fetchEmergencyContacts(id),
      ]);
      setPatient(pts.find((p) => p.id === id) || null);
      setReadings(rds);
      setNotes(nts);
      setConversations(convs);
      setContacts(cts);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load patient details');
    }
  };

  useEffect(() => {
    if (id) loadAll();
  }, [id, refreshSignal]);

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
    try {
      await recordPatientReading({
        patient_id: id,
        heart_rate: Number(hr),
        spo2: Number(spo2),
        body_temperature: Number(temp),
        respiratory_rate: Number(rr),
        source_type: 'manual',
      });
      await loadAll();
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
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-2 text-primary hover:text-text-main font-mono text-sm mb-3"
        >
          <ArrowLeft size={16} /> Back to Dashboard
        </Link>
        <div className="flex items-end justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-3xl font-bold font-mono tracking-wide flex items-center gap-3">
              <User className="text-primary" size={28} />
              {patient?.name || 'Patient Profile'}
            </h1>
            {patient && (
              <p className="text-text-dim mt-1 font-mono text-sm">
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

        <form onSubmit={handleRecordReading} className="mt-4 flex flex-wrap gap-2 items-end text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-text-dim">HR</span>
            <input value={hr} onChange={(e) => setHr(e.target.value)} className="w-20 bg-bg-deep border border-primary/20 rounded px-2 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-text-dim">SpO2</span>
            <input value={spo2} onChange={(e) => setSpo2(e.target.value)} className="w-20 bg-bg-deep border border-primary/20 rounded px-2 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-text-dim">Temp</span>
            <input value={temp} onChange={(e) => setTemp(e.target.value)} className="w-20 bg-bg-deep border border-primary/20 rounded px-2 py-1.5" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-text-dim">Resp</span>
            <input value={rr} onChange={(e) => setRr(e.target.value)} className="w-20 bg-bg-deep border border-primary/20 rounded px-2 py-1.5" />
          </label>
          <button
            type="submit"
            disabled={savingReading}
            className="px-3 py-1.5 rounded bg-primary text-bg-deep font-mono font-bold"
          >
            {savingReading ? 'Saving...' : 'Log Reading'}
          </button>
        </form>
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
                  <XAxis dataKey="time" stroke="#656d60" fontSize={11} />
                  <YAxis stroke="#656d60" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#dfe5d4',
                      borderRadius: '12px',
                      color: '#1e231c',
                    }}
                  />
                  <Line type="monotone" dataKey="hr" name="Heart Rate" stroke="#f28a49" strokeWidth={2.5} />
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
              className="px-3 py-2 rounded bg-primary text-bg-deep font-mono font-bold text-xs"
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
            <button type="submit" className="px-3 py-2 rounded bg-primary text-bg-deep font-mono font-bold text-xs">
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
