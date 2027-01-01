import { useEffect, useState } from 'react';
import { AlertTriangle, Gauge, HeartPulse, RefreshCw, User } from 'lucide-react';
import { Link } from 'react-router-dom';
import { fetchDashboard, type DashboardData } from '../services/api';

interface DashboardProps {
  refreshSignal: number;
}

const stateBadge: Record<string, string> = {
  GOOD: 'bg-[#e3f7f2] text-[#00414d] border-[#0d6876]/40',
  CONCERNING: 'bg-[#ffdbc8] text-[#8a3f0c] border-[#f28c45]/50',
  CRITICAL: 'bg-[#ffdad6] text-[#9e1f1f] border-[#dc4545]/50',
  UNCERTAIN: 'bg-[#e3f0f4] text-[#4d6065] border-[#70797b]/30',
};

export default function Dashboard({ refreshSignal }: DashboardProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
            Caretaker <span className="text-primary">Dashboard</span>
          </h1>
          <p className="text-text-dim mt-1 font-mono text-sm">
            All your activities, alerts, and linked patients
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
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {[
              { label: 'Patient Dashboard', to: '/patient-dashboard', tone: 'bg-primary text-white border-primary' },
              { label: 'Messages', to: '/messages', tone: 'bg-[#a2ebfb]/45 border-[#0d6876]/35 text-[#00414d]' },
              { label: 'SOS Alerts', to: '/sos', tone: 'bg-[#ffdad6] border-[#dc4545]/50 text-[#9e1f1f]' },
              { label: 'Live Camera', to: '/camera', tone: 'bg-[#e3f0f4] border-[#0e5a68]/30 text-[#0e5a68]' },
              { label: 'Medical Reports', to: '/reports', tone: 'bg-[#ffdbc8]/80 border-[#f28c45]/45 text-[#8a3f0c]' },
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
