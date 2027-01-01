import { NavLink } from 'react-router-dom';
import {
  Activity,
  Bell,
  FileText,
  HeartPulse,
  LogOut,
  MessageSquare,
  Settings,
  Siren,
  Users,
  Video,
} from 'lucide-react';
import type { CaretakerUser } from '../services/api';

interface SidebarProps {
  user: CaretakerUser;
  pendingAlerts: number;
  activeSosCount: number;
  unreadMessages: number;
  unreadNotifications: number;
  wsOnline: boolean;
  onLogout: () => void;
}

export default function Sidebar({
  user,
  pendingAlerts,
  activeSosCount,
  unreadMessages,
  unreadNotifications,
  wsOnline,
  onLogout,
}: SidebarProps) {
  const navItems = [
    { name: 'Caretaker Dashboard', path: '/dashboard', icon: Activity },
    { name: 'Patient Dashboard', path: '/patient-dashboard', icon: HeartPulse },
    { name: 'Messages', path: '/messages', icon: MessageSquare, badge: unreadMessages },
    { name: 'SOS Alerts', path: '/sos', icon: Siren, badge: activeSosCount, urgent: true },
    { name: 'Live Camera', path: '/camera', icon: Video },
    { name: 'Medical Reports', path: '/reports', icon: FileText },
    { name: 'Health Alerts', path: '/alerts', icon: Bell, badge: pendingAlerts },
    { name: 'Patients', path: '/patients', icon: Users },
    { name: 'Notifications', path: '/notifications', icon: Bell, badge: unreadNotifications },
    { name: 'Settings', path: '/settings', icon: Settings },
  ];

  return (
    <aside className="w-64 shrink-0 border-r border-primary/20 bg-bg-panel backdrop-blur-md flex-col h-full min-h-0 hidden md:flex">
      <div className="p-6 border-b border-primary/20 flex items-center gap-3">
        <div className="w-9 h-9 rounded-full bg-primary flex items-center justify-center text-white font-bold font-mono">
          Ω
        </div>
        <div>
          <div className="font-mono font-bold tracking-widest text-primary uppercase text-sm">
            Omega Caretaker
          </div>
          <div className="flex items-center gap-1.5 text-[10px] font-mono text-text-dim mt-0.5">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: wsOnline ? '#6c913b' : '#d4891a' }}
            />
            {wsOnline ? 'LIVE FEED' : 'RECONNECTING'}
          </div>
        </div>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {navItems.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            className={({ isActive }) =>
              `flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl transition-all duration-150 font-mono text-xs ${
                isActive
                  ? item.urgent
                    ? 'bg-[#d94646] text-white font-bold'
                    : 'bg-primary text-white font-bold'
                  : 'text-text-dim hover:text-text-main hover:bg-primary/10'
              }`
            }
          >
            <span className="flex items-center gap-2.5">
              <item.icon size={16} />
              {item.name}
            </span>
            {item.badge ? (
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                  item.urgent
                    ? 'bg-[#d94646] text-white'
                    : 'border border-[#d94646]/40 bg-[#fdecec] text-[#a12727]'
                }`}
              >
                {item.badge}
              </span>
            ) : null}
          </NavLink>
        ))}
      </nav>

      <div className="p-4 border-t border-primary/20 space-y-3">
        <div className="px-2 text-xs font-mono space-y-0.5">
          <div className="text-text-main font-semibold truncate">{user.full_name || user.username}</div>
          <div className="text-text-dim uppercase text-[10px]">{user.role}</div>
          {user.user_code && (
            <div className="inline-block mt-1 px-2 py-0.5 rounded bg-primary/10 border border-primary/25 text-primary text-[10px] font-bold">
              {user.user_code}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="flex items-center gap-3 px-4 py-2 w-full rounded-xl text-text-dim hover:text-[#a12727] hover:bg-[#fdecec] transition-colors font-mono text-xs"
        >
          <LogOut size={16} />
          Sign Out
        </button>
      </div>
    </aside>
  );
}
