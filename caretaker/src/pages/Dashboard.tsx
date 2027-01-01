import { useEffect, useState } from 'react';
import { AlertTriangle, Gauge, HeartPulse, RefreshCw, Search, User } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { fetchDashboard, linkPatientByCode, type DashboardData } from '../services/api';

interface DashboardProps {
  refreshSignal: number;
}

const stateBadge: Record<string, string> = {
  GOOD: 'bg-[#edf2e4] text-[#3f5222] border-[#8aa362]/50',
  CONCERNING: 'bg-[#fef6df] text-[#7a4f00] border-[#d4891a]/45',
  CRITICAL: 'bg-[#fdecec] text-[#a12727] border-[#d94646]/50',
  UNCERTAIN: 'bg-[#eef1e7] text-[#4b5246] border-[#d5dcc7]',
};

export default function Dashboard({ refreshSignal }: DashboardProps) {
  const navigate = useNavigate();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [patientIdInput, setPatientIdInput] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const handleOpenByPatientId = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = patientIdInput.trim().toUpperCase();
    if (!code) return;
    setLookupError(null);
    // 1. Check already-linked patients first for instant navigation
    const match = data?.patients.find(
      (p) => (p.user_code || '').toUpperCase() === code || p.username.toUpperCase() === code,
    );
    if (match) {
      setPatientIdInput('');
      navigate(`/patient/${match.id}`);
      return;
    }
    // 2. Otherwise link via Supabase backend by PAT-xxxxYear code & open logs immediately
    setLookupBusy(true);
    try {
      const res = await linkPatientByCode(code, 'primary');
      setPatientIdInput('');
      await load();
      navigate(`/patient/${res.patient_id}`);
    } catch (err) {
      setLookupError(
        err instanceof Error ? err.message : `Patient ID "${code}" not found.`,
      );
    } finally {
      setLookupBusy(false);
    }
  };

  const load = async () => {
    try {
      const res = await fetchDashboard();
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [refreshSignal]);

  return (
    <div className="p-6 md:p-8 h-full flex flex-col gap-6">
      <header className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-bold font-mono tracking-wide text-text-main">
            System <span className="text-primary">Overview</span>
          </h1>
          <p className="text-text-dim mt-1 font-mono text-sm">
            Live HealthGuard & assistive communication monitoring
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-2 px-3 py-2 border border-primary/40 rounded text-primary hover:bg-primary/10 font-mono text-xs"
        >
          <RefreshCw size={14} /> Refresh
        </button>
      </header>

      {error && (
        <div className="p-3 rounded border border-[#d94646]/45 bg-[#fdecec] text-[#9e2424] text-sm">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="text-text-dim font-mono text-sm">Loading live patient dashboard...</div>
      ) : (
        <>
          {/* Quick Patient ID Entry (shown immediately after login for multi-patient caretakers) */}
          <form
            onSubmit={handleOpenByPatientId}
            className="bg-bg-panel border-2 border-primary/30 rounded-2xl p-4 flex flex-col gap-2 shadow-sm"
          >
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2 text-primary font-mono text-xs font-bold uppercase tracking-wider">
                <Search size={15} />
                Enter Patient ID
              </div>
              <input
                value={patientIdInput}
                onChange={(e) => {
                  setPatientIdInput(e.target.value);
                  setLookupError(null);
                }}
                placeholder="e.g. PAT-00012027"
                className="flex-1 min-w-[200px] bg-bg-deep border border-primary/25 rounded-full px-4 py-2 text-sm font-mono uppercase focus:border-primary focus:outline-none"
              />
              <button
                type="submit"
                disabled={lookupBusy || !patientIdInput.trim()}
                className="px-5 py-2 rounded-full bg-primary text-white font-mono font-bold text-xs disabled:opacity-50"
              >
                {lookupBusy ? 'Loading...' : 'Open Patient Logs'}
              </button>
            </div>
            {lookupError && (
              <div className="text-xs font-mono text-[#a12727] px-1">{lookupError}</div>
            )}
          </form>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {[
              { label: 'Messages', to: '/messages', tone: 'bg-[#edf2e4] border-[#8aa362]/40 text-[#3f5222]' },
              { label: 'SOS Alerts', to: '/sos', tone: 'bg-[#fdecec] border-[#d94646]/50 text-[#a12727]' },
              { label: 'Live Camera', to: '/camera', tone: 'bg-[#f4f1fc] border-[#b794ec]/50 text-[#523484]' },
              { label: 'Medical Reports', to: '/reports', tone: 'bg-[#fef6df] border-[#d4891a]/45 text-[#7a4f00]' },
              { label: 'Health History', to: '/alerts', tone: 'bg-bg-panel border-primary/25 text-text-main' },
              { label: 'Patients', to: '/patients', tone: 'bg-bg-panel border-primary/25 text-text-main' },
            ].map((tile) => (
              <Link
                key={tile.to}
                to={tile.to}
                className={`border rounded-xl px-3 py-3 text-center font-mono text-xs font-bold hover:opacity-90 transition ${tile.tone}`}
              >
                {tile.label}
              </Link>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-bg-panel border border-primary/20 rounded-lg p-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-text-dim uppercase">Linked Patients</span>
                <User size={15} className="text-primary" />
              </div>
              <div className="mt-3 text-2xl font-bold">{data?.kpis.total_patients ?? 0}</div>
              <div className="text-xs text-text-dim font-mono mt-1">
                {data?.kpis.active_patients ?? 0} online now
              </div>
            </div>

            <div className="bg-bg-panel border border-[#ff4b4b]/35 rounded-lg p-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-text-dim uppercase">Critical (Red) Alerts</span>
                <AlertTriangle size={15} className="text-[#ff4b4b]" />
              </div>
              <div className="mt-3 text-2xl font-bold text-[#b83232]">
                {data?.kpis.critical_alerts ?? 0}
              </div>
            </div>

            <div className="bg-bg-panel border border-amber-400/35 rounded-lg p-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-text-dim uppercase">Warnings (Yellow)</span>
                <HeartPulse size={15} className="text-[#b87314]" />
              </div>
              <div className="mt-3 text-2xl font-bold text-[#8a5700]">
                {data?.kpis.warning_alerts ?? 0}
              </div>
            </div>

            <div className="bg-bg-panel border border-primary/20 rounded-lg p-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-text-dim uppercase">Avg Est. Risk</span>
                <Gauge size={15} className="text-primary" />
              </div>
              <div className="mt-3 text-2xl font-bold">
                {data?.kpis.avg_risk_score ?? '--'}
              </div>
            </div>
          </div>

          {/* Patients Grid */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-mono text-sm uppercase tracking-widest text-primary">Connected Patients</h2>
              <Link to="/patients" className="text-xs font-mono text-primary hover:underline">
                Manage / Link Patient →
              </Link>
            </div>

            {data?.patients.length === 0 ? (
              <div className="bg-bg-panel border border-primary/20 rounded-lg p-6 text-sm text-text-dim">
                No patients linked yet. Go to <Link to="/patients" className="text-primary underline">Patients</Link> and link a registered patient by username.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {data?.patients.map((p) => (
                  <Link to={`/patient/${p.id}`} key={p.id} className="block group">
                    <div className="bg-bg-panel border border-primary/20 rounded-lg p-5 hover:border-primary/60 transition-all h-full relative overflow-hidden">
                      <div
                        className="absolute top-0 left-0 w-1 h-full"
                        style={{
                          backgroundColor:
                            p.rule_level === 'red'
                              ? '#ff4b4b'
                              : p.rule_level === 'yellow'
                                ? '#ffbe3d'
                                : p.status === 'online'
                                  ? '#00f0ff'
                                  : '#4a5568',
                        }}
                      />
                      <div className="flex justify-between items-start mb-4">
                        <div>
                          <h3 className="font-bold text-lg">{p.name}</h3>
                          {p.user_code && (
                            <span className="inline-block my-0.5 px-2 py-0.5 rounded bg-primary/10 border border-primary/25 text-primary font-mono text-[10px] font-bold">
                              {p.user_code}
                            </span>
                          )}
                          <p className="text-xs text-text-dim font-mono">
                            {p.condition} • Room {p.room}
                          </p>
                        </div>
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${stateBadge[p.condition_state] || stateBadge.UNCERTAIN}`}>
                          {p.condition_state === 'GOOD'
                            ? 'NORMAL'
                            : p.condition_state === 'CONCERNING'
                              ? 'POTENTIAL EMERGENCY'
                              : p.condition_state === 'CRITICAL'
                                ? 'URGENT CARE'
                                : p.condition_state}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 font-mono text-xs">
                        <div className="rounded border border-primary/20 p-2">
                          <div className="text-text-dim">HR</div>
                          <div className="text-text-main">{p.heart_rate ?? '--'} BPM</div>
                        </div>
                        <div className="rounded border border-primary/20 p-2">
                          <div className="text-text-dim">SpO2</div>
                          <div className="text-text-main">{p.spo2 ?? '--'}%</div>
                        </div>
                        <div className="rounded border border-primary/20 p-2">
                          <div className="text-text-dim">Temp</div>
                          <div className="text-text-main">{p.body_temperature ?? '--'}°C</div>
                        </div>
                      </div>
                      <div className="mt-3 flex justify-between text-[11px] font-mono text-text-dim">
                        <span>{p.status === 'online' ? '● Online' : '○ Offline'}</span>
                        <span>Open Alerts: {p.open_alerts}</span>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {/* Recent Alerts */}
          <section className="bg-bg-panel border border-primary/20 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-mono text-sm uppercase tracking-widest text-primary">Recent Alert Activity</h2>
              <Link to="/alerts" className="text-xs font-mono text-primary hover:underline">
                Open Alert Center →
              </Link>
            </div>
            {data?.recent_alerts.length === 0 ? (
              <p className="text-sm text-text-dim">No alerts recorded.</p>
            ) : (
              <div className="space-y-2">
                {data?.recent_alerts.slice(0, 6).map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-4 border border-primary/15 rounded p-3 text-sm"
                  >
                    <div>
                      <span
                        className={`inline-block w-2 h-2 rounded-full mr-2 ${
                          a.level === 'red'
                            ? 'bg-[#ff4b4b]'
                            : a.level === 'yellow'
                              ? 'bg-amber-400'
                              : 'bg-emerald-400'
                        }`}
                      />
                      <strong>{a.patient_name}</strong> — {a.title}
                      <span className="ml-2 text-xs font-mono text-text-dim">
                        [{a.status.toUpperCase()}]
                      </span>
                    </div>
                    <span className="text-xs font-mono text-text-dim whitespace-nowrap">
                      {new Date(a.created_at).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
