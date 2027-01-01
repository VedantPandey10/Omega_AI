import { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize2, ShieldCheck, Video, VideoOff } from 'lucide-react';
import {
  fetchCameraLogs,
  fetchCameraStatus,
  fetchIceConfig,
  fetchPatients,
  setMonitoringControl,
  startViewingCamera,
  stopPatientCamera,
  stopViewingCamera,
  type CameraLogItem,
  type CameraStatusItem,
  type FaceCuesSnapshot,
  type LivePatient,
} from '../services/api';
import { caretakerSocket } from '../services/websocket';

interface LiveCameraProps {
  refreshSignal: number;
}

export default function LiveCamera({ refreshSignal }: LiveCameraProps) {
  const [patients, setPatients] = useState<LivePatient[]>([]);
  const [selectedPatient, setSelectedPatient] = useState('');
  const [status, setStatus] = useState<CameraStatusItem | null>(null);
  const [logs, setLogs] = useState<CameraLogItem[]>([]);
  const [streamState, setStreamState] = useState<'idle' | 'connecting' | 'connected' | 'disconnected'>('idle');
  const [faceCues, setFaceCues] = useState<FaceCuesSnapshot | null>(null);
  const [togglingMonitor, setTogglingMonitor] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetchPatients()
      .then((list) => {
        setPatients(list);
        if (!selectedPatient && list.length > 0) setSelectedPatient(list[0].id);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load patients'));
  }, [selectedPatient]);

  const loadMeta = useCallback(async () => {
    if (!selectedPatient) return;
    try {
      const [st, lg] = await Promise.all([
        fetchCameraStatus(selectedPatient),
        fetchCameraLogs(selectedPatient),
      ]);
      setStatus(st);
      if (st.face_cues) setFaceCues(st.face_cues);
      setLogs(lg);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load camera status');
    }
  }, [selectedPatient]);

  useEffect(() => {
    loadMeta();
  }, [selectedPatient, refreshSignal, loadMeta]);

  const cleanupPc = useCallback(() => {
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStreamState('idle');
  }, []);

  useEffect(() => {
    const unsub = caretakerSocket.onEvent(async (ev) => {
      if (ev.type === 'camera_status' && ev.patient_id === selectedPatient) {
        loadMeta();
        if (ev.status === 'stopped') cleanupPc();
      }
      if (ev.type === 'face_cues' && ev.patient_id === selectedPatient) {
        setFaceCues({
          sweat_cue: Number(ev.sweat_cue || 0),
          uneasiness_cue: Number(ev.uneasiness_cue || 0),
          discomfort_cue: Number(ev.discomfort_cue || 0),
          condition_state: (ev.condition_state as FaceCuesSnapshot['condition_state']) || 'UNCERTAIN',
          signals: Array.isArray(ev.signals) ? (ev.signals as string[]) : [],
          updated_at: String(ev.updated_at || new Date().toISOString()),
        });
      }
      if (ev.type === 'webrtc_offer' && ev.from_id === selectedPatient && ev.sdp) {
        try {
          cleanupPc();
          const { iceServers } = await fetchIceConfig();
          const pc = new RTCPeerConnection({ iceServers });
          pcRef.current = pc;

          pc.ontrack = (event) => {
            if (videoRef.current && event.streams[0]) {
              videoRef.current.srcObject = event.streams[0];
              setStreamState('connected');
            }
          };
          pc.onicecandidate = (event) => {
            if (event.candidate) {
              caretakerSocket.sendSignal('webrtc_ice', selectedPatient, {
                candidate: event.candidate.toJSON(),
              });
            }
          };
          pc.onconnectionstatechange = () => {
            if (pc.connectionState === 'connected') setStreamState('connected');
            else if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
              setStreamState('disconnected');
            }
          };

          await pc.setRemoteDescription(new RTCSessionDescription(ev.sdp as RTCSessionDescriptionInit));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          caretakerSocket.sendSignal('webrtc_answer', selectedPatient, { sdp: answer });
        } catch (err) {
          setError(err instanceof Error ? err.message : 'WebRTC handshake failed');
          setStreamState('disconnected');
        }
      }
      if (ev.type === 'webrtc_ice' && ev.from_id === selectedPatient && ev.candidate && pcRef.current) {
        try {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(ev.candidate as RTCIceCandidateInit));
        } catch {
          // ignore late ICE candidate
        }
      }
    });
    return () => {
      unsub();
    };
  }, [selectedPatient, loadMeta, cleanupPc]);

  useEffect(() => () => cleanupPc(), [cleanupPc]);

  const handleStartView = async () => {
    if (!selectedPatient) return;
    setError(null);
    setStreamState('connecting');
    try {
      await startViewingCamera(selectedPatient);
      await loadMeta();
    } catch (err) {
      setStreamState('idle');
      setError(err instanceof Error ? err.message : 'Cannot start viewing camera');
    }
  };

  const handleStopView = async () => {
    if (!selectedPatient) return;
    cleanupPc();
    await stopViewingCamera(selectedPatient).catch(() => {});
    await loadMeta();
  };

  const handleForceStopPatientCam = async () => {
    if (!selectedPatient) return;
    cleanupPc();
    await stopPatientCamera(selectedPatient).catch(() => {});
    await loadMeta();
  };

  const handleToggleMonitoring = async () => {
    if (!selectedPatient) return;
    const next = !(status?.consent_monitoring ?? true);
    setTogglingMonitor(true);
    setError(null);
    try {
      await setMonitoringControl(selectedPatient, next);
      await loadMeta();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update live monitoring switch');
    } finally {
      setTogglingMonitor(false);
    }
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      containerRef.current.requestFullscreen?.().catch(() => {});
    }
  };

  return (
    <div className="p-6 md:p-8 flex flex-col gap-5">
      <header className="flex items-end justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold font-mono tracking-wide text-text-main">
            Live Patient <span className="text-primary">Camera</span>
          </h1>
          <p className="text-text-dim mt-1 font-mono text-sm">
            Consent-gated WebRTC peer-to-peer monitoring • No recording by default • Full access audit trail
          </p>
        </div>
        <select
          value={selectedPatient}
          onChange={(e) => {
            cleanupPc();
            setSelectedPatient(e.target.value);
          }}
          className="bg-bg-panel border border-primary/25 rounded-full px-4 py-2 text-xs font-mono"
        >
          {patients.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </header>

      <div className="p-3 rounded-xl border border-[#0d6876]/40 bg-[#e3f7f2] text-[#00414d] text-xs inline-flex items-center gap-2">
        <ShieldCheck size={15} />
        Live monitoring analyzes visible sweat/sheen, uneasiness, and discomfort cues only (SpO2 &amp; HR are fed manually by you). Patient consent and a visible active indicator remain required.
      </div>

      {/* Caretaker Live Monitoring Switch & Physical Cues */}
      <div className="bg-bg-panel border border-primary/20 rounded-2xl p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <div className="text-xs font-mono font-bold uppercase text-primary">
              Live Physical-Cue Monitoring Switch
            </div>
            <div className="text-xs text-text-dim">
              Toggle facial-cue monitoring for this patient (honors patient camera consent).
            </div>
          </div>
          <button
            type="button"
            disabled={togglingMonitor || !selectedPatient}
            onClick={handleToggleMonitoring}
            className={`px-4 py-2 rounded-full font-mono text-xs font-bold transition ${
              status?.consent_monitoring ?? true
                ? 'bg-[#6f8d42] text-white'
                : 'bg-bg-deep border border-primary/30 text-text-main'
            }`}
          >
            {togglingMonitor
              ? 'Updating...'
              : (status?.consent_monitoring ?? true)
                ? '● Monitoring: ON (Click to Pause)'
                : '○ Monitoring: OFF (Click to Enable)'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs">
          {[
            { label: 'Sweat / Facial Sheen', value: faceCues?.sweat_cue ?? 0 },
            { label: 'Uneasiness', value: faceCues?.uneasiness_cue ?? 0 },
            { label: 'Discomfort / Tension', value: faceCues?.discomfort_cue ?? 0 },
          ].map((m) => {
            const color = m.value >= 75 ? '#d94646' : m.value >= 55 ? '#d4891a' : '#6f8d42';
            return (
              <div key={m.label} className="rounded-lg bg-bg-deep border border-primary/15 p-3 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-text-dim">{m.label}</span>
                  <strong style={{ color }}>{m.value}%</strong>
                </div>
                <div className="h-2 rounded-full bg-white overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${Math.min(100, m.value)}%`, background: color }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl border border-[#d94646]/40 bg-[#fdecec] text-[#9e2424] text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Video Viewport */}
        <div className="lg:col-span-2 bg-bg-panel border border-primary/20 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between text-xs font-mono flex-wrap gap-2">
            <div>
              Status:{' '}
              <strong className={status?.status === 'active' ? 'text-[#00414d]' : 'text-text-dim'}>
                {status?.status?.toUpperCase() || 'STOPPED'}
              </strong>{' '}
              • Consent: <strong>{status?.consent_confirmed ? 'GRANTED' : 'REQUIRED'}</strong>
            </div>
            <div className="px-2.5 py-0.5 rounded-full border border-primary/20 bg-bg-deep uppercase">
              Stream: {streamState}
            </div>
          </div>

          <div
            ref={containerRef}
            className="relative w-full aspect-video rounded-xl overflow-hidden bg-[#111d20] flex items-center justify-center"
          >
            <video ref={videoRef} autoPlay playsInline className="w-full h-full object-cover" />
            {streamState !== 'connected' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-white/80 font-mono text-xs gap-2 p-4 text-center">
                <VideoOff size={28} />
                <div>
                  {streamState === 'connecting'
                    ? 'Waiting for patient WebRTC stream handshake...'
                    : status?.status === 'active'
                      ? 'Patient camera is live with consent. Click Start Viewing to connect.'
                      : 'Patient camera is currently off. Ask patient to enable Live Sharing in Omega AI.'}
                </div>
              </div>
            )}
            {streamState === 'connected' && (
              <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[#d94646] text-white text-[10px] font-mono font-bold">
                ● LIVE (NO RECORDING)
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {streamState === 'idle' || streamState === 'disconnected' ? (
              <button
                type="button"
                disabled={status?.status !== 'active'}
                onClick={handleStartView}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-primary text-white text-xs font-mono font-bold hover:bg-primary-container disabled:opacity-40"
              >
                <Video size={14} /> Start Viewing
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStopView}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#111d20] text-white text-xs font-mono font-bold"
              >
                <VideoOff size={14} /> Stop Viewing
              </button>
            )}
            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-primary/30 text-xs font-mono font-bold"
            >
              <Maximize2 size={13} /> Full Screen
            </button>
            {status?.status === 'active' && (
              <button
                type="button"
                onClick={handleForceStopPatientCam}
                className="px-4 py-2 rounded-full border border-[#d94646]/50 text-[#a12727] text-xs font-mono font-bold"
              >
                End Camera Session
              </button>
            )}
          </div>
        </div>

        {/* Access Audit Log */}
        <div className="bg-bg-panel border border-primary/20 rounded-2xl p-5 space-y-3">
          <div className="text-xs font-mono font-bold uppercase text-primary">
            Camera Access Audit Log
          </div>
          <div className="space-y-2 max-h-[360px] overflow-y-auto text-xs font-mono">
            {logs.length === 0 ? (
              <div className="text-text-dim py-6 text-center">No camera events recorded yet.</div>
            ) : (
              logs.map((l) => (
                <div key={l.id} className="p-2.5 rounded-lg bg-bg-deep border border-primary/15">
                  <div className="flex justify-between gap-2">
                    <strong className="uppercase">{l.action.replace(/_/g, ' ')}</strong>
                    <span className="text-[10px] text-text-dim">
                      {new Date(l.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <div className="text-[11px] text-text-dim">{l.actor_name}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
