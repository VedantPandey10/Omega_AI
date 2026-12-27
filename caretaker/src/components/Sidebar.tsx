import { NavLink } from 'react-router-dom';
import { Activity, Bell, LogOut, Settings, Users } from 'lucide-react';
import type { CaretakerUser } from '../services/api';

interface SidebarProps {
  user: CaretakerUser;
  pendingAlerts: number;
  wsOnline: boolean;
  onLogout: () => void;
}

export default function Sidebar({ user, pendingAlerts, wsOnline, onLogout }: SidebarProps) {
  const navItems = [
    { name: 'Dashboard', path: '/dashboard', icon: Activity },
    { name: 'Patients', path: '/patients', icon: Users },
    { name: 'Alerts', path: '/alerts', icon: Bell, badge: pendingAlerts },
    { name: 'Settings', path: '/settings', icon: Settings },
  ];

  return (
    <aside className="w-64 border-r border-primary/20 bg-bg-panel backdrop-blur-md flex-col h-full hidden md:flex">
      <div className="p-6 border-b border-primary/20 flex items-center gap-3">
        <div className="w-9 h-9 rounded-full bg-primary flex items-center justify-center text-bg-deep font-bold font-mono">
          Ω
        </div>
        <div>
          <div className="font-mono font-bold tracking-widest text-primary uppercase text-sm">
            Omega_Ctrl
          </div>
          <div className="flex items-center gap-1.5 text-[10px] font-mono text-text-dim mt-0.5">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: wsOnline ? '#00ffaa' : '#ffbe3d' }}
            />
            {wsOnline ? 'LIVE FEED' : 'RECONNECTING'}
          </div>
        </div>
      </div>

      <nav className="flex-1 p-4 space-y-2">
        {navItems.map((item) => (
          <NavLink
            key={item.name}
            to={item.path}
            className={({ isActive }) =>
              `flex items-center justify-between gap-3 px-4 py-3 rounded-md transition-all duration-200 font-mono text-sm ${
                isActive
                  ? 'bg-primary text-bg-deep shadow-[0_0_15px_rgba(0,240,255,0.4)] font-bold'
                  : 'text-text-dim hover:text-primary hover:bg-primary/10'
              }`
            }
          >
            <span className="flex items-center gap-3">
              <item.icon size={18} />
              {item.name}
            </span>
            {item.badge ? (
              <span className="text-[10px] px-2 py-0.5 rounded-full border border-[#d94646]/40 bg-[#fdecec] text-[#a12727] font-bold">
                {item.badge}
              </span>
            ) : null}
          </NavLink>
        ))}
      </nav>

      <div className="p-4 border-t border-primary/20 space-y-3">
        <div className="px-2 text-xs font-mono">
          <div className="text-text-main font-semibold truncate">{user.full_name || user.username}</div>
          <div className="text-text-dim uppercase text-[10px]">{user.role}</div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="flex items-center gap-3 px-4 py-2.5 w-full rounded-md text-text-dim hover:text-[#ff4b4b] hover:bg-[#ff4b4b]/10 transition-colors font-mono text-sm"
        >
          <LogOut size={18} />
          Sign Out
        </button>
      </div>
    </aside>
  );
}
