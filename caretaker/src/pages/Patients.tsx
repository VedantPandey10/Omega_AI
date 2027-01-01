import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, User, UserPlus } from 'lucide-react';
import { fetchPatients, linkPatient, linkPatientByCode, type LivePatient } from '../services/api';

interface PatientsProps {
  refreshSignal: number;
}

export default function Patients({ refreshSignal }: PatientsProps) {
  const [patients, setPatients] = useState<LivePatient[]>([]);
  const [query, setQuery] = useState('');
  const [linkUsername, setLinkUsername] = useState('');
  const [linkRole, setLinkRole] = useState<'primary' | 'secondary' | 'doctor'>('primary');
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const data = await fetchPatients();
      setPatients(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load patients');
    }
  };

  useEffect(() => {
    load();
  }, [refreshSignal]);

  const handleLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = linkUsername.trim();
    if (!raw) return;
    setError(null);
    setStatus(null);
    try {
      const isCode = /^PAT-\d{4,}\d{4}$/i.test(raw) || raw.toUpperCase().startsWith('PAT-');
      const res = isCode
        ? await linkPatientByCode(raw.toUpperCase(), linkRole)
        : await linkPatient(raw, linkRole);
      setStatus(`Linked patient "${res.patient_name}" (${res.patient_code || raw}) successfully.`);
      setLinkUsername('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to link patient');
    }
  };

  const filtered = patients.filter(
    (p) =>
      p.name.toLowerCase().includes(query.toLowerCase()) ||
      (p.user_code || '').toLowerCase().includes(query.toLowerCase()) ||
      p.username.toLowerCase().includes(query.toLowerCase()) ||
      p.condition.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <div className="p-6 md:p-8 h-full flex flex-col gap-6">
      <header className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-bold font-mono tracking-wide text-text-main">
            Patient <span className="text-primary">Registry</span>
          </h1>
          <p className="text-text-dim mt-1 font-mono text-sm">
            Connected patients synchronized from Omega AI backend
          </p>
        </div>
        <div className="px-4 py-2 rounded border border-primary/30 text-primary font-mono text-xs">
          TOTAL: {patients.length}
        </div>
      </header>

      {/* Link Patient Form */}
      <form
        onSubmit={handleLink}
        className="bg-bg-panel border border-primary/25 rounded-lg p-4 flex flex-wrap items-center gap-3"
      >
        <UserPlus size={16} className="text-primary" />
        <input
          value={linkUsername}
          onChange={(e) => setLinkUsername(e.target.value)}
          placeholder="Enter Patient ID (e.g. PAT-00012027) or username to link..."
          className="flex-1 min-w-[200px] bg-bg-deep border border-primary/20 rounded px-3 py-2 text-sm font-mono focus:border-primary focus:outline-none"
        />
        <select
          value={linkRole}
          onChange={(e) => setLinkRole(e.target.value as typeof linkRole)}
          className="bg-bg-deep border border-primary/20 rounded px-3 py-2 text-sm"
        >
          <option value="primary">Primary Caretaker</option>
          <option value="secondary">Secondary Caretaker</option>
          <option value="doctor">Clinician / Doctor</option>
        </select>
        <button
          type="submit"
          className="px-4 py-2 rounded bg-primary text-white font-mono font-bold text-xs hover:bg-primary-container transition"
        >
          LINK PATIENT
        </button>
      </form>

      {status && (
        <div className="p-3 rounded-xl border border-[#0d6876]/40 bg-[#e3f7f2] text-[#00414d] text-xs font-mono font-semibold">
          {status}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl border border-[#d94646]/45 bg-[#fdecec] text-[#a12727] text-xs font-mono">
          {error}
        </div>
      )}

      <div className="bg-bg-panel border border-primary/20 rounded-lg p-3 flex items-center gap-3">
        <Search size={16} className="text-primary" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search patients by name, ID (PAT-...), username, or condition..."
          className="w-full bg-transparent text-sm focus:outline-none"
        />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 overflow-y-auto pr-1">
        {filtered.map((p) => (
          <Link
            key={p.id}
            to={`/patient/${p.id}`}
            className="border border-primary/20 bg-bg-panel rounded-lg p-5 hover:border-primary/60 transition-colors"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-primary/10 border border-primary/40 flex items-center justify-center text-primary">
                  <User size={18} />
                </div>
                <div>
                  <div className="text-lg font-semibold text-text-main flex items-center gap-2 flex-wrap">
                    <span>{p.name}</span>
                    {p.user_code && (
                      <span className="px-2 py-0.5 rounded bg-primary/10 border border-primary/25 text-primary font-mono text-[10px] font-bold">
                        {p.user_code}
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-xs text-text-dim">
                    @{p.username} • {p.condition} • Room {p.room}
                  </div>
                </div>
              </div>
              <div
                className={`px-2 py-1 text-[10px] rounded font-mono ${
                  p.status === 'online'
                    ? 'bg-primary/20 text-primary'
                    : 'bg-[#e3f0f4] text-[#4d6065]'
                }`}
              >
                {p.status.toUpperCase()}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-4 gap-2 text-xs font-mono">
              <div className="rounded border border-primary/20 p-2">
                <div className="text-text-dim">State</div>
                <div className="mt-1 font-semibold">
                  {p.condition_state === 'GOOD'
                    ? 'NORMAL'
                    : p.condition_state === 'CONCERNING'
                      ? 'POTENTIAL EMERGENCY'
                      : p.condition_state === 'CRITICAL'
                        ? 'URGENT CARE'
                        : p.condition_state}
                </div>
              </div>
              <div className="rounded border border-primary/20 p-2">
                <div className="text-text-dim">HR</div>
                <div className="mt-1">{p.heart_rate ?? '--'}</div>
              </div>
              <div className="rounded border border-primary/20 p-2">
                <div className="text-text-dim">SpO2</div>
                <div className="mt-1">{p.spo2 ?? '--'}%</div>
              </div>
              <div className="rounded border border-primary/20 p-2">
                <div className="text-text-dim">Alerts</div>
                <div className="mt-1">{p.open_alerts}</div>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
