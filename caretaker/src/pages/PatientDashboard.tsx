import { useEffect, useState } from 'react';
import { ArrowRight, HeartPulse, Search, ShieldCheck, User } from 'lucide-react';
import { fetchPatients, linkPatientByCode, type LivePatient } from '../services/api';
import PatientDetail from './PatientDetail';

interface PatientDashboardProps {
  refreshSignal: number;
}

export default function PatientDashboard({ refreshSignal }: PatientDashboardProps) {
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);
  const [patientIdInput, setPatientIdInput] = useState('');
  const [linkedPatients, setLinkedPatients] = useState<LivePatient[]>([]);
  const [loadingPatients, setLoadingPatients] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLinked = async () => {
    try {
      const list = await fetchPatients();
      setLinkedPatients(list);
    } catch {
      // Non-blocking: caretaker can still submit a Patient ID directly
    } finally {
      setLoadingPatients(false);
    }
  };

  useEffect(() => {
    loadLinked();
  }, [refreshSignal]);

  const handleEnterPatientId = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = patientIdInput.trim().toUpperCase();
    if (!code) return;
    setError(null);

    // Match already-linked patients immediately
    const existing = linkedPatients.find(
      (p) => (p.user_code || '').toUpperCase() === code || p.username.toUpperCase() === code,
    );
    if (existing) {
      setPatientIdInput('');
      setSelectedPatientId(existing.id);
      return;
    }

    // Otherwise link/fetch via backend using PAT-xxxxYYYY code
    setSubmitting(true);
    try {
      const res = await linkPatientByCode(code, 'primary');
      setPatientIdInput('');
      await loadLinked();
      setSelectedPatientId(res.patient_id);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : `Patient ID "${code}" could not be found.`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (selectedPatientId) {
    return (
      <PatientDetail
        patientId={selectedPatientId}
        refreshSignal={refreshSignal}
        onSwitchPatient={() => {
          setSelectedPatientId(null);
          setError(null);
        }}
      />
    );
  }

  return (
    <div className="p-6 md:p-8 min-h-full flex flex-col gap-6">
      <header>
        <h1 className="text-3xl font-bold font-mono tracking-wide text-text-main">
          Patient <span className="text-primary">Dashboard</span>
        </h1>
        <p className="text-text-dim mt-1 font-mono text-sm">
          Enter a Patient ID to open that patient&apos;s vitals, ML evaluation, live cues, notes, and logs
        </p>
      </header>

      <div className="w-full max-w-xl bg-bg-panel border-2 border-primary/30 rounded-2xl p-6 sm:p-8 shadow-sm space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
            <HeartPulse size={22} />
          </div>
          <div>
            <h2 className="font-mono font-bold text-lg text-text-main">Enter Patient ID</h2>
            <p className="text-xs text-text-dim font-mono">
              Format: PAT-xxxxYYYY (example: PAT-00012027)
            </p>
          </div>
        </div>

        <form onSubmit={handleEnterPatientId} className="space-y-4">
          <label className="block">
            <span className="text-xs font-mono text-text-dim uppercase tracking-wider">
              Patient ID
            </span>
            <div className="relative mt-1.5">
              <Search
                size={16}
                className="text-text-dim absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                type="text"
                required
                autoFocus
                value={patientIdInput}
                onChange={(e) => {
                  setPatientIdInput(e.target.value);
                  setError(null);
                }}
                placeholder="PAT-00012027"
                className="w-full bg-bg-deep border border-primary/25 rounded-xl pl-10 pr-4 py-3 text-sm font-mono uppercase focus:border-primary focus:outline-none"
              />
            </div>
          </label>

          {error && (
            <div className="p-3 rounded-xl border border-[#d94646]/45 bg-[#fdecec] text-[#a12727] text-xs font-mono">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !patientIdInput.trim()}
            className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-primary text-white font-mono font-bold text-sm hover:opacity-95 disabled:opacity-50"
          >
            {submitting ? 'LOADING PATIENT...' : 'OPEN PATIENT DASHBOARD'}
            {!submitting && <ArrowRight size={16} />}
          </button>
        </form>

        <p className="flex items-center gap-2 text-[11px] font-mono text-text-dim">
          <ShieldCheck size={14} className="text-primary shrink-0" />
          Entering a valid Patient ID links the patient to your account if not already linked.
        </p>
      </div>

      {!loadingPatients && linkedPatients.length > 0 && (
        <section className="space-y-3 max-w-4xl">
          <h3 className="font-mono text-xs uppercase tracking-widest text-primary">
            Or select one of your linked patients
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {linkedPatients.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedPatientId(p.id)}
                className="text-left bg-bg-panel border border-primary/20 hover:border-primary rounded-xl p-4 transition flex items-start gap-3"
              >
                <div className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <User size={16} />
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-text-main truncate">{p.name}</div>
                  <div className="font-mono text-[11px] font-bold text-primary mt-0.5">
                    {p.user_code || `@${p.username}`}
                  </div>
                  <div className="font-mono text-[10px] text-text-dim mt-0.5">
                    {p.condition} • Room {p.room}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
