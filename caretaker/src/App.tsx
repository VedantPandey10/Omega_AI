import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import MobileNav from './components/MobileNav';
import Dashboard from './pages/Dashboard';
import PatientDetail from './pages/PatientDetail';
import Patients from './pages/Patients';
import Alerts from './pages/Alerts';
import Settings from './pages/Settings';
import Login from './pages/Login';
import {
  clearAuth,
  fetchAlerts,
  fetchMe,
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
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const refreshAlertCount = useCallback(async () => {
    try {
      const list = await fetchAlerts();
      const open = list.filter((a) =>
        ['triggered', 'confirmed', 'escalated'].includes(a.status),
      ).length;
      setPendingAlerts(open);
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
    refreshAlertCount();
    caretakerSocket.connect(user.id, getToken());
    const unsub = caretakerSocket.onEvent((ev) => {
      if (ev.type === '_connected') setWsOnline(true);
      if (ev.type === '_disconnected') setWsOnline(false);
      if (
        ev.type === 'health_alert' ||
        ev.type === 'alert_updated' ||
        ev.type === 'patient_activity' ||
        ev.type === 'patient_message'
      ) {
        setRefreshSignal((s) => s + 1);
        refreshAlertCount();
        if (ev.type === 'health_alert') {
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
        }
      }
    });
    return () => {
      unsub();
      caretakerSocket.disconnect();
    };
  }, [user, refreshAlertCount]);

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
                path="/alerts"
                element={
                  <Alerts
                    refreshSignal={refreshSignal}
                    onAlertsChanged={refreshAlertCount}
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
        <MobileNav />
      </div>
    </BrowserRouter>
  );
}

export default App;
