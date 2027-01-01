import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Phone, Siren, User, Volume2, VolumeX } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export interface ActiveYellowWarning {
  id: string;
  kind: 'health_alert' | 'live_cue';
  patientId: string;
  patientName: string;
  title: string;
  message: string;
  timestamp: string;
}

export interface ActiveSevereAlarm {
  id: string;
  kind: 'sos' | 'health_alert' | 'live_cue';
  patientId: string;
  patientName: string;
  patientPhone?: string | null;
  title: string;
  message: string;
  riskScore?: number | null;
  sourceLabel: string;
  timestamp: string;
}

interface ConditionAlertOverlayProps {
  yellowWarning: ActiveYellowWarning | null;
  severeAlarm: ActiveSevereAlarm | null;
  onAcknowledgeYellow: () => void;
  onAcknowledgeSevere: () => void;
}

export default function ConditionAlertOverlay({
  yellowWarning,
  severeAlarm,
  onAcknowledgeYellow,
  onAcknowledgeSevere,
}: ConditionAlertOverlayProps) {
  const navigate = useNavigate();
  const [muted, setMuted] = useState(false);
  const timerRef = useRef<number | null>(null);

  // Repeating gentle-yet-urgent Web Audio alarm tone while a SEVERE pop-up is open
  useEffect(() => {
    if (!severeAlarm || muted) {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    let ctx: AudioContext | null = null;
    const beep = () => {
      try {
        const AudioCtx =
          window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        ctx = ctx || new AudioCtx();
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.setValueAtTime(660, ctx.currentTime + 0.16);
        gain.gain.setValueAtTime(0.08, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.36);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.38);
      } catch {
        // Ignore browser autoplay restrictions gracefully
      }
    };

    beep();
    timerRef.current = window.setInterval(beep, 2200);
    return () => {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (ctx) {
        ctx.close().catch(() => {});
      }
    };
  }, [severeAlarm, muted]);

  return (
    <>
      {/* ── YELLOW BANNER: Abnormal / Doubtful / Potential Emergency ── */}
      {yellowWarning && !severeAlarm && (
        <div
          role="alert"
          className="bg-[#fff6dc] border-b-2 border-[#d4891a] text-[#6b4200] px-4 py-3 flex items-center justify-between gap-3 flex-wrap shadow-sm"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle size={20} className="text-[#c97a00] shrink-0 mt-0.5" />
            <div className="text-xs font-mono leading-snug">
              <div className="font-bold uppercase tracking-wide text-[#9a5c00]">
                Potential Emergency — {yellowWarning.patientName}
              </div>
              <div className="mt-0.5">{yellowWarning.message}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate(`/patient/${yellowWarning.patientId}`)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#d4891a] text-white text-[11px] font-mono font-bold hover:opacity-90"
            >
              <User size={12} /> View Patient
            </button>
            <button
              type="button"
              onClick={onAcknowledgeYellow}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[#d4891a]/60 bg-white text-[#6b4200] text-[11px] font-mono font-bold hover:bg-[#ffefc2]"
            >
              <CheckCircle2 size={12} /> Acknowledge
            </button>
          </div>
        </div>
      )}

      {/* ── FULL-SCREEN POP-UP ALARM: Severe / Urgent Care Needed ── */}
      {severeAlarm && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="urgent-alarm-title"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-start justify-center overflow-y-auto overflow-x-hidden p-4"
        >
          <div className="w-full max-w-lg my-auto rounded-3xl bg-white border-4 border-[#d94646] shadow-2xl overflow-hidden">
            {/* Top red header */}
            <div className="bg-[#d94646] text-white px-6 py-5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center animate-pulse">
                  <Siren size={28} />
                </span>
                <div>
                  <div className="text-[11px] font-mono uppercase tracking-widest text-white/90">
                    {severeAlarm.sourceLabel}
                  </div>
                  <h2 id="urgent-alarm-title" className="text-2xl font-black font-mono tracking-wide">
                    URGENT CARE NEEDED
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                className="p-2 rounded-full bg-white/20 hover:bg-white/30 transition"
                title={muted ? 'Unmute alarm sound' : 'Mute alarm sound'}
              >
                {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <div className="text-xs font-mono text-text-dim uppercase">Patient</div>
                  <div className="text-xl font-bold text-text-main">{severeAlarm.patientName}</div>
                </div>
                <div className="text-right font-mono">
                  <div className="text-[11px] text-text-dim">
                    {new Date(severeAlarm.timestamp).toLocaleTimeString()}
                  </div>
                  {typeof severeAlarm.riskScore === 'number' && (
                    <span className="inline-block mt-1 px-2.5 py-0.5 rounded-full bg-[#fdecec] text-[#b42323] text-xs font-bold">
                      Adversity: {severeAlarm.riskScore}/100
                    </span>
                  )}
                </div>
              </div>

              <div className="rounded-xl bg-[#fdecec] border border-[#d94646]/35 p-4 text-sm text-[#7f1d1d] font-medium leading-relaxed">
                {severeAlarm.message}
              </div>

              <p className="text-[11px] font-mono text-text-dim">
                Do not wait for app updates before contacting emergency medical services if the patient is in immediate danger.
              </p>

              {/* Actions */}
              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                {severeAlarm.patientPhone && (
                  <a
                    href={`tel:${severeAlarm.patientPhone}`}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-full bg-[#d94646] text-white font-mono font-bold text-xs hover:opacity-95"
                  >
                    <Phone size={15} /> CALL PATIENT
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    navigate(`/patient/${severeAlarm.patientId}`);
                    onAcknowledgeSevere();
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-full bg-[#111d20] text-white font-mono font-bold text-xs hover:opacity-95"
                >
                  <User size={15} /> VIEW PATIENT
                </button>
              </div>
              <button
                type="button"
                onClick={onAcknowledgeSevere}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full border-2 border-[#d94646]/40 text-[#9e2424] font-mono font-bold text-xs hover:bg-[#fdecec]"
              >
                <CheckCircle2 size={15} /> ACKNOWLEDGE &amp; STOP ALARM
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
