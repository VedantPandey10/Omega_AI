import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowUpCircle, CheckCircle2, PhoneCall, Siren } from 'lucide-react';
import { actOnSos, fetchSosAlerts, type SosAlertItem } from '../services/api';

interface SosAlertsProps {
  refreshSignal: number;
  onAlertsChanged: () => void;
}

const statusStyles: Record<string, string> = {
  active: 'bg-[#d94646] text-white',
  escalated: 'bg-[#a12727] text-white',
  acknowledged: 'bg-[#fef6df] text-[#7a4f00] border border-[#d4891a]/50',
  resolved: 'bg-[#e3f7f2] text-[#00414d] border border-[#0d6876]/40',
  cancelled: 'bg-bg-deep text-text-dim border border-primary/20',
};

export default function SosAlerts({ refreshSignal, onAlertsChanged }: SosAlertsProps) {
  const [items, setItems] = useState<SosAlertItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await fetchSosAlerts();
      setItems(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load SOS alerts');
    }
  }, []);

  useEffect(() => {
    load();
  }, [refreshSignal, load]);

  const handleAction = async (id: string, action: 'acknowledge' | 'escalate' | 'resolve') => {
    await actOnSos(id, action);
    await load();
    onAlertsChanged();
  };

  const activeCount = items.filter((i) => i.status === 'active' || i.status === 'escalated').length;

  return (
    <div className="p-6 md:p-8 h-full flex flex-col gap-5">
      <header className="flex items-end justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold font-mono tracking-wide text-text-main">
            SOS <span className="text-[#d94646]">Emergency Center</span>
          </h1>
          <p className="text-text-dim mt-1 font-mono text-sm">
            Zero-delay patient SOS alerts with instant call button, vitals snapshot &amp; Tier 2 escalation
          </p>
        </div>
        <div className="px-4 py-2 rounded-full bg-[#fdecec] border border-[#d94646]/50 text-[#a12727] font-mono font-bold text-xs inline-flex items-center gap-2">
          <Siren size={14} /> ACTIVE SOS: {activeCount}
        </div>
      </header>

      <div className="p-3.5 rounded-xl border border-[#d94646]/50 bg-[#fdecec] text-[#9e2424] text-xs font-semibold">
        CRITICAL EMERGENCY NOTICE: Do not wait for an app acknowledgement before contacting emergency medical services.
      </div>

      {error && (
        <div className="p-3 rounded-xl border border-[#d94646]/40 bg-[#fdecec] text-[#9e2424] text-sm">
          {error}
        </div>
      )}

      {items.length === 0 ? (
        <div className="bg-bg-panel border border-primary/20 rounded-xl p-8 text-center text-sm text-text-dim">
          No SOS events recorded. When a patient triggers SOS (button, gesture, blink, or voice), it appears here immediately without waiting for AI analysis.
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 overflow-y-auto pr-1">
          {items.map((sos) => {
            const snap = sos.latest_vitals_snapshot;
            const isOpen = sos.status === 'active' || sos.status === 'escalated' || sos.status === 'acknowledged';
            return (
              <div
                key={sos.id}
                className={`rounded-2xl p-5 border-2 bg-bg-panel shadow-sm ${
                  sos.status === 'active' || sos.status === 'escalated'
                    ? 'border-[#d94646]'
                    : 'border-primary/20'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 font-mono text-xs text-[#a12727] font-bold">
                      <AlertTriangle size={15} /> {sos.event_code}
                    </div>
                    <h3 className="text-lg font-bold text-text-main mt-1">
                      {sos.patient_name}
                    </h3>
                  </div>
                  <span className={`text-[10px] font-mono font-bold px-2.5 py-1 rounded-full uppercase ${statusStyles[sos.status] || statusStyles.active}`}>
                    {sos.status} • Tier {sos.escalation_level}
                  </span>
                </div>

                <p className="mt-2.5 text-sm font-semibold text-text-main">{sos.message}</p>
                <div className="mt-1 text-xs font-mono text-text-dim">
                  Source: {sos.trigger_source.replace(/_/g, ' ')} • {new Date(sos.created_at).toLocaleString()}
                </div>

                {snap && (
                  <div className="mt-3 p-3 rounded-xl bg-bg-deep border border-primary/15 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                    <div><span className="text-text-dim">HR:</span> <strong>{snap.heart_rate ?? '—'}</strong> bpm</div>
                    <div><span className="text-text-dim">SpO2:</span> <strong>{snap.spo2 ?? '—'}</strong>%</div>
                    <div><span className="text-text-dim">Temp:</span> <strong>{snap.body_temperature ?? '—'}</strong>°C</div>
                    <div><span className="text-text-dim">RR:</span> <strong>{snap.respiratory_rate ?? '—'}</strong>/m</div>
                  </div>
                )}

                <div className="mt-4 flex flex-wrap gap-2 items-center">
                  <Link
                    to={`/patient/${sos.patient_id}`}
                    className="text-xs font-mono font-bold px-3.5 py-2 rounded-full border border-primary/40 bg-bg-deep text-text-main hover:bg-[#e3f7f2]"
                  >
                    VIEW PATIENT
                  </Link>

                  {sos.patient_phone ? (
                    <a
                      href={`tel:${sos.patient_phone}`}
                      className="inline-flex items-center gap-1.5 text-xs font-mono font-bold px-4 py-2 rounded-full bg-[#d94646] text-white hover:opacity-90"
                    >
                      <PhoneCall size={13} /> CALL PATIENT
                    </a>
                  ) : (
                    <span className="text-[11px] font-mono text-text-dim px-2">
                      No phone on profile
                    </span>
                  )}

                  {isOpen ? (
                    <>
                      {sos.status !== 'acknowledged' && (
                        <button
                          type="button"
                          onClick={() => handleAction(sos.id, 'acknowledge')}
                          className="text-xs font-mono font-bold px-3.5 py-2 rounded-full bg-primary text-white hover:bg-primary-container"
                        >
                          ACKNOWLEDGE SOS
                        </button>
                      )}
                      {sos.escalation_level < 2 && (
                        <button
                          type="button"
                          onClick={() => handleAction(sos.id, 'escalate')}
                          className="inline-flex items-center gap-1 text-xs font-mono font-bold px-3 py-2 rounded-full border border-[#d4891a]/60 bg-[#fef6df] text-[#7a4f00]"
                        >
                          <ArrowUpCircle size={13} /> Escalate Tier 2
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleAction(sos.id, 'resolve')}
                        className="text-xs font-mono font-bold px-3 py-2 rounded-full border border-[#0d6876]/45 bg-[#e3f7f2] text-[#00414d]"
                      >
                        Resolve
                      </button>
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-[#00414d]">
                      <CheckCircle2 size={14} /> {sos.status.toUpperCase()}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
