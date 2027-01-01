import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import MobileNav from './components/MobileNav';
import ConditionAlertOverlay, {
  type ActiveSevereAlarm,
  type ActiveYellowWarning,
} from './components/ConditionAlertOverlay';
import Dashboard from './pages/Dashboard';
import PatientDashboard from './pages/PatientDashboard';
import PatientDetail from './pages/PatientDetail';
import Patients from './pages/Patients';
import Alerts from './pages/Alerts';
import LiveCamera from './pages/LiveCamera';
import MedicalReports from './pages/MedicalReports';
import Messages from './pages/Messages';
import Notifications from './pages/Notifications';
import Settings from './pages/Settings';
import SosAlerts from './pages/SosAlerts';
import Login from './pages/Login';
import {
  actOnAlert,
  actOnSos,
  clearAuth,
  fetchAlerts,
  fetchMe,
  fetchSosAlerts,
  fetchUnreadCounts,
  getStoredUser,
  getToken,
  saveUser,
  type CaretakerUser,
  type TokenResponse,
} from './services/api';
import { caretakerSocket } from './services/websocket';

function App() {
  const [user, setUser] = useState<CaretakerUser | null>(getStoredUser());
  const [ready, setReady] = useState(false);
  const [wsOnline, setWsOnline] = useState(false);
  const [pendingAlerts, setPendingAlerts] = useState(0);
  const [activeSosCount, setActiveSosCount] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [yellowWarning, setYellowWarning] = useState<ActiveYellowWarning | null>(null);
  const [severeAlarm, setSevereAlarm] = useState<ActiveSevereAlarm | null>(null);

  const refreshCounts = useCallback(async () => {
    try {
      const [list, sosList, unread] = await Promise.all([
        fetchAlerts(),
        fetchSosAlerts(),
        fetchUnreadCounts(),
      ]);
      const openAlerts = list.filter((a) =>
        ['triggered', 'confirmed', 'escalated'].includes(a.status),
      );
      const openSos = sosList.filter((s) => s.status === 'active' || s.status === 'escalated');
      setPendingAlerts(openAlerts.length);
      setActiveSosCount(openSos.length);
      setUnreadMessages(unread.total_unread_messages || 0);
      setUnreadNotifications(unread.unread_notifications || 0);

      // Hydrate global alarm / yellow warning from open server state
      if (openSos.length > 0) {
        const s = openSos[0];
        setSevereAlarm((prev) =>
          prev?.id === s.id
            ? prev
            : {
                id: s.id,
                kind: 'sos',
                patientId: s.patient_id,
                patientName: s.patient_name || 'Patient',
                patientPhone: s.patient_phone,
                title: `SOS (${s.event_code})`,
                message: s.message || 'Immediate assistance requested by patient.',
                sourceLabel: `SOS • ${s.event_code}`,
                timestamp: s.created_at,
              },
        );
      } else {
        const redAlert = openAlerts.find((a) => a.level === 'red');
        if (redAlert) {
          setSevereAlarm((prev) =>
            prev?.id === redAlert.id
              ? prev
              : {
                  id: redAlert.id,
                  kind: 'health_alert',
                  patientId: redAlert.patient_id,
                  patientName: redAlert.patient_name || 'Patient',
                  title: redAlert.title,
                  message: redAlert.message,
                  riskScore: redAlert.risk_score ?? null,
                  sourceLabel: 'Severe Condition Alert',
                  timestamp: redAlert.created_at,
                },
          );
        }
      }

      const yellowAlert = openAlerts.find((a) => a.level === 'yellow');
      if (yellowAlert) {
        setYellowWarning((prev) =>
          prev?.id === yellowAlert.id
            ? prev
            : {
                id: yellowAlert.id,
                kind: 'health_alert',
                patientId: yellowAlert.patient_id,
                patientName: yellowAlert.patient_name || 'Patient',
                title: yellowAlert.title,
                message: yellowAlert.message,
                timestamp: yellowAlert.created_at,
              },
        );
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setReady(true);
      return;
    }
    fetchMe()
      .then((u) => setUser(u))
      .catch(() => {
        clearAuth();
        setUser(null);
      })
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!user) {
      caretakerSocket.disconnect();
      setWsOnline(false);
      return;
    }
    refreshCounts();
    caretakerSocket.connect(user.id, getToken());
    const unsub = caretakerSocket.onEvent((ev) => {
      if (ev.type === '_connected') setWsOnline(true);
      if (ev.type === '_disconnected') setWsOnline(false);
      if (ev.type === 'face_cues') {
        const pid = String(ev.patient_id || '');
        const state = String(ev.condition_state || 'UNCERTAIN');
        const mlCue = ev.ml_cue ? String(ev.ml_cue) : null;
        const mlConf = Number(ev.ml_confidence || 0);
        const signals = Array.isArray(ev.signals) ? (ev.signals as string[]) : [];
        if (state === 'CRITICAL') {
          setSevereAlarm((prev) =>
            prev?.kind === 'sos'
              ? prev
              : {
                  id: `live-crit-${pid}`,
                  kind: 'live_cue',
                  patientId: pid,
                  patientName: String(ev.patient_name || 'Monitored Patient'),
                  title: 'URGENT CARE NEEDED',
                  message:
                    signals[0] ||
                    `Sustained physical distress cue detected (${mlCue || 'Discomfort'}${mlConf ? ` ${Math.round(mlConf * 100)}%` : ''}).`,
                  sourceLabel: 'Live Physical-Cue Model',
                  timestamp: String(ev.updated_at || new Date().toISOString()),
                },
          );
        } else if (state === 'CONCERNING') {
          setYellowWarning((prev) =>
            prev?.kind === 'health_alert'
              ? prev
              : {
                  id: `live-warn-${pid}`,
                  kind: 'live_cue',
                  patientId: pid,
                  patientName: String(ev.patient_name || 'Monitored Patient'),
                  title: 'Potential Emergency',
                  message:
                    signals[0] ||
                    `Abnormal physical cue observed (${mlCue || 'Uneasy'}). Please check on the patient.`,
                  timestamp: String(ev.updated_at || new Date().toISOString()),
                },
          );
        } else if (state === 'GOOD') {
          setYellowWarning((prev) => (prev?.kind === 'live_cue' && prev.patientId === pid ? null : prev));
        }
      }
      if (
        ev.type === 'health_alert' ||
        ev.type === 'alert_updated' ||
        ev.type === 'patient_activity' ||
        ev.type === 'patient_message' ||
        ev.type === 'sos_alert' ||
        ev.type === 'sos_updated' ||
        ev.type === 'report_uploaded' ||
        ev.type === 'camera_status'
      ) {
        setRefreshSignal((s) => s + 1);
        refreshCounts();
        if (ev.type === 'sos_alert') {
          const s = ev.sos as
            | {
                id?: string;
                patient_id?: string;
                patient_name?: string;
                patient_phone?: string | null;
                event_code?: string;
                message?: string;
                created_at?: string;
              }
            | undefined;
          setSevereAlarm({
            id: s?.id || `sos-${Date.now()}`,
            kind: 'sos',
            patientId: s?.patient_id || '',
            patientName: s?.patient_name || 'Patient',
            patientPhone: s?.patient_phone,
            title: `SOS (${s?.event_code || 'URGENT'})`,
            message: s?.message || 'Immediate help needed!',
            sourceLabel: `SOS • ${s?.event_code || 'URGENT'}`,
            timestamp: s?.created_at || new Date().toISOString(),
          });
        } else if (ev.type === 'health_alert') {
          const alertObj = ev.alert as
            | {
                id?: string;
                patient_id?: string;
                patient_name?: string;
                title?: string;
                message?: string;
                level?: string;
                risk_score?: number | null;
                created_at?: string;
              }
            | undefined;
          if (alertObj?.level === 'red') {
            setSevereAlarm({
              id: alertObj.id || `alert-${Date.now()}`,
              kind: 'health_alert',
              patientId: alertObj.patient_id || '',
              patientName: alertObj.patient_name || 'Patient',
              title: alertObj.title || 'Severe Condition Detected',
              message: alertObj.message || 'Immediate caretaker review needed.',
              riskScore: alertObj.risk_score ?? null,
              sourceLabel: 'Severe Condition Alert',
              timestamp: alertObj.created_at || new Date().toISOString(),
            });
          } else if (alertObj?.level === 'yellow') {
            setYellowWarning({
              id: alertObj.id || `warn-${Date.now()}`,
              kind: 'health_alert',
              patientId: alertObj.patient_id || '',
              patientName: alertObj.patient_name || 'Patient',
              title: alertObj.title || 'Potential Emergency',
              message: alertObj.message || 'Abnormal condition observed — may need doctor.',
              timestamp: alertObj.created_at || new Date().toISOString(),
            });
          }
        } else if (ev.type === 'patient_message') {
          const sender = String(ev.patient_name || 'Patient');
          const msgText = String(ev.text || '');
          setToast(`📣 MESSAGE FROM ${sender.toUpperCase()}: "${msgText}"`);
          setTimeout(() => setToast(null), 8000);
        } else if (ev.type === 'report_uploaded') {
          setToast(`📄 New medical report uploaded: ${String(ev.title || 'Report')}`);
          setTimeout(() => setToast(null), 6000);
        }
      }
    });
    return () => {
      unsub();
      caretakerSocket.disconnect();
    };
  }, [user, refreshCounts]);

  const handleAuth = (data: TokenResponse) => {
    setUser(data.user);
  };

  const handleLogout = () => {
    clearAuth();
    caretakerSocket.disconnect();
    setUser(null);
  };

  if (!ready) {
    return (
      <div className="min-h-[100dvh] w-full bg-bg-deep text-text-dim font-mono flex items-center justify-center p-4 text-center">
        Initializing Omega Caretaker...
      </div>
    );
  }

  if (!user) {
    return <Login onAuthenticated={handleAuth} />;
  }

  return (
    <BrowserRouter>
      <div className="flex h-[100dvh] w-full max-w-full bg-bg-deep text-text-main overflow-hidden">
        <Sidebar
          user={user}
          pendingAlerts={pendingAlerts}
          activeSosCount={activeSosCount}
          unreadMessages={unreadMessages}
          unreadNotifications={unreadNotifications}
          wsOnline={wsOnline}
          onLogout={handleLogout}
        />
        <main className="flex-1 min-w-0 min-h-0 overflow-y-auto overflow-x-hidden pb-20 md:pb-0 flex flex-col">
          <ConditionAlertOverlay
            yellowWarning={yellowWarning}
            severeAlarm={severeAlarm}
            onAcknowledgeYellow={async () => {
              const w = yellowWarning;
              setYellowWarning(null);
              if (w && w.kind === 'health_alert') {
                await actOnAlert(w.id, 'acknowledge', 'Acknowledged from yellow alert banner').catch(() => {});
                refreshCounts();
              }
            }}
            onAcknowledgeSevere={async () => {
              const a = severeAlarm;
              setSevereAlarm(null);
              if (!a) return;
              if (a.kind === 'sos') {
                await actOnSos(a.id, 'acknowledge', 'Acknowledged from urgent pop-up alarm').catch(() => {});
              } else if (a.kind === 'health_alert') {
                await actOnAlert(a.id, 'acknowledge', 'Acknowledged from urgent pop-up alarm').catch(() => {});
              }
              refreshCounts();
            }}
          />
          {toast && (
            <div className="bg-[#fdecec] border-b border-[#d94646]/40 text-[#9e2424] px-4 py-2 text-xs font-mono font-semibold text-center">
              {toast}
            </div>
          )}
          <div className="flex-1">
            <Routes>
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<Dashboard refreshSignal={refreshSignal} />} />
              <Route
                path="/patient-dashboard"
                element={<PatientDashboard refreshSignal={refreshSignal} />}
              />
              <Route path="/patients" element={<Patients refreshSignal={refreshSignal} />} />
              <Route
                path="/messages"
                element={<Messages refreshSignal={refreshSignal} onUnreadChanged={refreshCounts} />}
              />
              <Route
                path="/sos"
                element={<SosAlerts refreshSignal={refreshSignal} onAlertsChanged={refreshCounts} />}
              />
              <Route path="/camera" element={<LiveCamera refreshSignal={refreshSignal} />} />
              <Route path="/reports" element={<MedicalReports refreshSignal={refreshSignal} />} />
              <Route
                path="/notifications"
                element={<Notifications refreshSignal={refreshSignal} onChanged={refreshCounts} />}
              />
              <Route
                path="/alerts"
                element={
                  <Alerts
                    refreshSignal={refreshSignal}
                    onAlertsChanged={refreshCounts}
                  />
                }
              />
              <Route
                path="/settings"
                element={
                  <Settings
                    user={user}
                    wsOnline={wsOnline}
                    onUserUpdated={(updated) => {
                      saveUser(updated);
                      setUser(updated);
                    }}
                  />
                }
              />
              <Route
                path="/patient/:id"
                element={<PatientDetail refreshSignal={refreshSignal} />}
              />
            </Routes>
          </div>
        </main>
        <MobileNav activeSosCount={activeSosCount} unreadMessages={unreadMessages} />
      </div>
    </BrowserRouter>
  );
}

export default App;
