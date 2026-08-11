import { NavLink } from 'react-router-dom';
import { Activity, Users, Settings, LogOut, Bell } from 'lucide-react';

export default function Sidebar() {
  const navItems = [
    { name: 'Dashboard', path: '/dashboard', icon: Activity },
    { name: 'Patients', path: '/patients', icon: Users },
    { name: 'Alerts', path: '/alerts', icon: Bell },
    { name: 'Settings', path: '/settings', icon: Settings },
  ];

  return (
    <aside className="w-64 border-r border-primary/20 bg-bg-panel backdrop-blur-md flex flex-col h-full">
      <div className="p-6 border-b border-primary/20 flex items-center gap-3">
        <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-bg-deep font-bold font-mono">
          O
        </div>
        <div className="font-mono font-bold tracking-widest text-primary uppercase">
          Omega_Ctrl
        </div>
      </div>

      <nav className="flex-1 p-4 space-y-2">
        {navItems.map((item) => (
          <NavLink
            key={item.name}
            to={item.path}
            className={({ isActive }) =>
              `flex items-center gap-3 px-4 py-3 rounded-md transition-all duration-300 font-mono text-sm ${
                isActive
                  ? 'bg-primary text-bg-deep shadow-[0_0_15px_rgba(0,240,255,0.4)]'
                  : 'text-text-dim hover:text-primary hover:bg-primary/10'
              }`
            }
          >
            <item.icon size={18} />
            {item.name}
          </NavLink>
        ))}
      </nav>

      <div className="p-4 border-t border-primary/20">
        <button className="flex items-center gap-3 px-4 py-3 w-full rounded-md text-text-dim hover:text-[#ff4b4b] hover:bg-[#ff4b4b]/10 transition-colors font-mono text-sm">
          <LogOut size={18} />
          Disconnect
        </button>
      </div>
    </aside>
  );
}
