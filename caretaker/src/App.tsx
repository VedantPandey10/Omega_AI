import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import MobileNav from './components/MobileNav';
import Dashboard from './pages/Dashboard';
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
  clearAuth,
  fetchAlerts,
  fetchMe,
  fetchSosAlerts,
  fetchUnreadCounts,
  getStoredUser,
  getToken,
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

  const refreshCounts = useCallback(async () => {
    try {
      const [list, sosList, unread] = await Promise.all([
        fetchAlerts(),
        fetchSosAlerts(),
        fetchUnreadCounts(),
      ]);
      const open = list.filter((a) =>
        ['triggered', 'confirmed', 'escalated'].includes(a.status),
      ).length;
      setPendingAlerts(open);
      setActiveSosCount(
        sosList.filter((s) => s.status === 'active' || s.status === 'escalated').length,
      );
      setUnreadMessages(unread.total_unread_messages || 0);
      setUnreadNotifications(unread.unread_notifications || 0);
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
          const s = ev.sos as { patient_name?: string; event_code?: string; message?: string } | undefined;
          setToast(`🚨 SOS ALERT (${s?.event_code || 'URGENT'}) — ${s?.patient_name || 'Patient'}: ${s?.message || 'Immediate help needed!'}`);
          setTimeout(() => setToast(null), 12000);
        } else if (ev.type === 'health_alert') {
          const alertObj = ev.alert as { title?: string; level?: string } | undefined;
          setToast(
            `${(alertObj?.level || 'alert').toUpperCase()}: ${alertObj?.title || 'New patient alert'}`,
          );
          setTimeout(() => setToast(null), 6000);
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
      <div className="min-h-screen bg-bg-deep text-text-dim font-mono flex items-center justify-center">
        Initializing Omega Caretaker...
      </div>
    );
  }

  if (!user) {
    return <Login onAuthenticated={handleAuth} />;
  }

  return (
    <BrowserRouter>
      <div className="flex h-screen bg-bg-deep text-text-main overflow-hidden">
        <Sidebar
          user={user}
          pendingAlerts={pendingAlerts}
          activeSosCount={activeSosCount}
          unreadMessages={unreadMessages}
          unreadNotifications={unreadNotifications}
          wsOnline={wsOnline}
          onLogout={handleLogout}
        />
        <main className="flex-1 overflow-y-auto pb-20 md:pb-0 flex flex-col">
          {toast && (
            <div className="bg-[#fdecec] border-b border-[#d94646]/40 text-[#9e2424] px-4 py-2 text-xs font-mono font-semibold text-center">
              {toast}
            </div>
          )}
          <div className="flex-1">
            <Routes>
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<Dashboard refreshSignal={refreshSignal} />} />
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
              <Route path="/settings" element={<Settings user={user} wsOnline={wsOnline} />} />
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
