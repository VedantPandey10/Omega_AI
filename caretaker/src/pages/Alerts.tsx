import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Bell, CircleCheckBig, ArrowUpCircle } from 'lucide-react';
import { actOnAlert, fetchAlerts, type LiveAlert } from '../services/api';

interface AlertsProps {
  refreshSignal: number;
  onAlertsChanged: () => void;
}

const levelStyles: Record<string, string> = {
  red: 'border-[#d94646]/50 bg-[#fdecec] text-[#a12727]',
  yellow: 'border-[#d4891a]/50 bg-[#fef6df] text-[#7a4f00]',
  green: 'border-[#0d6876]/40 bg-[#e3f7f2] text-[#00414d]',
};

export default function Alerts({ refreshSignal, onAlertsChanged }: AlertsProps) {
  const [alerts, setAlerts] = useState<LiveAlert[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const data = await fetchAlerts();
      setAlerts(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load alerts');
    }
  };

  useEffect(() => {
    load();
  }, [refreshSignal]);

  const handleAction = async (id: string, action: 'acknowledge' | 'escalate' | 'resolve') => {
    await actOnAlert(id, action);
    await load();
    onAlertsChanged();
  };

  const openCount = alerts.filter((a) =>
    ['triggered', 'confirmed', 'escalated'].includes(a.status),
  ).length;

  return (
    <div className="p-6 md:p-8 h-full flex flex-col gap-6">
      <header className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-bold font-mono tracking-wide text-text-main">
            Alert <span className="text-primary">Center</span>
          </h1>
          <p className="text-text-dim mt-1 font-mono text-sm">
            Real-time Green / Yellow / Red patient alerts and escalation workflow
          </p>
        </div>
        <div className="px-4 py-2 rounded-full bg-[#fdecec] border border-[#d94646]/40 text-[#a12727] font-mono font-bold text-xs">
          OPEN ALERTS: {openCount}
        </div>
      </header>

      <div className="p-3 rounded-xl border border-[#d94646]/40 bg-[#fdecec] text-[#9e2424] text-xs font-semibold">
        CRITICAL EVENT NOTICE: Do not wait for an app response before contacting emergency medical services.
      </div>

      {error && (
        <div className="p-3 rounded border border-[#ff4b4b]/50 bg-[#ff4b4b]/10 text-[#ff9a9a] text-sm">
          {error}
        </div>
      )}

      {alerts.length === 0 ? (
        <div className="bg-bg-panel border border-primary/20 rounded-lg p-6 text-sm text-text-dim">
          No alerts yet. Trigger an abnormal reading or emergency alert from the Patient App to test real-time escalation.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 overflow-y-auto pr-1">
          {alerts.map((alert) => (
            <div
              key={alert.id}
              className={`border rounded-lg p-5 bg-bg-panel ${
                alert.level === 'red' ? 'border-[#ff4b4b]/60' : 'border-primary/20'
              }`}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-2">
                  {alert.level === 'red' ? (
                    <AlertTriangle size={18} className="text-[#ff4b4b]" />
                  ) : (
                    <Bell size={18} className="text-primary" />
                  )}
                  <h3 className="text-base font-semibold text-text-main">{alert.title}</h3>
                </div>
                <span className={`text-[10px] px-2 py-1 rounded border font-mono ${levelStyles[alert.level] || levelStyles.yellow}`}>
                  {alert.level.toUpperCase()} • {alert.status.toUpperCase()}
                </span>
              </div>

              <p className="mt-2 text-sm text-text-dim">{alert.message}</p>

              {alert.detected_conditions && alert.detected_conditions.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {alert.detected_conditions.map((c, i) => (
                    <span key={i} className="text-[10px] font-mono px-2 py-0.5 rounded bg-bg-deep border border-primary/20">
                      {c}
                    </span>
                  ))}
                </div>
              )}

              <div className="mt-4 flex items-center justify-between text-xs font-mono text-text-dim">
                <Link to={`/patient/${alert.patient_id}`} className="text-primary hover:underline">
                  {alert.patient_name || 'View Patient'}
                </Link>
                <span>
                  Tier {alert.escalation_level || 1} • {new Date(alert.created_at).toLocaleString()}
                </span>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {alert.status === 'resolved' || alert.status === 'cancelled' ? (
                  <span className="inline-flex items-center gap-2 text-[#4e6b27] text-xs font-mono font-bold">
                    <CircleCheckBig size={14} /> {alert.status.toUpperCase()}
                  </span>
                ) : (
                  <>
                    {alert.status !== 'acknowledged' && (
                      <button
                        type="button"
                        onClick={() => handleAction(alert.id, 'acknowledge')}
                        className="text-xs px-3 py-1.5 rounded border border-primary text-primary hover:bg-primary hover:text-white transition font-mono"
                      >
                        Acknowledge
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleAction(alert.id, 'escalate')}
                      className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-full border border-[#f28c45]/50 bg-[#ffdbc8]/70 text-[#8a3f0c] hover:bg-[#f28c45] hover:text-white font-mono"
                    >
                      <ArrowUpCircle size={13} /> Escalate
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAction(alert.id, 'resolve')}
                      className="text-xs px-3 py-1.5 rounded-full border border-[#0d6876]/45 bg-[#e3f7f2] text-[#00414d] hover:bg-[#0d6876] hover:text-white font-mono"
                    >
                      Resolve
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
