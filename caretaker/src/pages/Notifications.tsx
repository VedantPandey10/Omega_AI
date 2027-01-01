import { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from '../services/api';

interface NotificationsProps {
  refreshSignal: number;
  onChanged: () => void;
}

export default function Notifications({ refreshSignal, onChanged }: NotificationsProps) {
  const [items, setItems] = useState<NotificationItem[]>([]);

  const load = useCallback(async () => {
    try {
      const data = await fetchNotifications();
      setItems(data);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    load();
  }, [refreshSignal, load]);

  const handleRead = async (id: string) => {
    await markNotificationRead(id);
    await load();
    onChanged();
  };

  const handleReadAll = async () => {
    await markAllNotificationsRead();
    await load();
    onChanged();
  };

  return (
    <div className="p-6 md:p-8 flex flex-col gap-5">
      <header className="flex items-end justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-3xl font-bold font-mono tracking-wide text-text-main">
            Notification <span className="text-primary">Center</span>
          </h1>
          <p className="text-text-dim mt-1 font-mono text-sm">
            Privacy-safe log of SOS events, patient messages, report uploads, and HealthGuard alerts
          </p>
        </div>
        <button
          type="button"
          onClick={handleReadAll}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[#0d6876]/40 bg-[#e3f7f2] text-[#00414d] text-xs font-mono font-bold"
        >
          <CheckCheck size={14} /> Mark All Read
        </button>
      </header>

      <div className="space-y-2.5">
        {items.length === 0 ? (
          <div className="bg-bg-panel border border-primary/20 rounded-xl p-8 text-center text-sm text-text-dim">
            No notifications yet.
          </div>
        ) : (
          items.map((n) => (
            <div
              key={n.id}
              className={`rounded-xl p-4 border flex items-start justify-between gap-4 ${
                n.is_read
                  ? 'bg-bg-panel border-primary/15 opacity-75'
                  : n.priority === 'critical'
                    ? 'bg-[#fdecec] border-[#d94646]/60'
                    : 'bg-white border-[#0d6876]/35'
              }`}
            >
              <div className="flex gap-3">
                <Bell size={16} className={n.priority === 'critical' ? 'text-[#d94646] mt-0.5' : 'text-primary mt-0.5'} />
                <div>
                  <div className="text-sm font-bold text-text-main">{n.title}</div>
                  <div className="text-xs text-text-dim mt-0.5">{n.body}</div>
                  <div className="text-[10px] font-mono text-text-dim mt-1 uppercase">
                    {n.category} • {new Date(n.created_at).toLocaleString()}
                  </div>
                </div>
              </div>
              {!n.is_read && (
                <button
                  type="button"
                  onClick={() => handleRead(n.id)}
                  className="text-[11px] font-mono font-bold px-3 py-1 rounded-full border border-primary/30 shrink-0"
                >
                  Mark Read
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
