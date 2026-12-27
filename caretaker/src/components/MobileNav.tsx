import { Activity, Bell, Settings, Users } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { alerts } from '../data/mockData';

export default function MobileNav() {
  const pendingAlerts = alerts.filter((a) => !a.acknowledged).length;

  const items = [
    { to: '/dashboard', label: 'Overview', icon: Activity },
    { to: '/patients', label: 'Patients', icon: Users },
    { to: '/alerts', label: 'Alerts', icon: Bell, badge: pendingAlerts },
    { to: '/settings', label: 'Settings', icon: Settings },
  ];

  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 border-t border-primary/20 bg-bg-panel/95 backdrop-blur px-2 py-2 z-40">
      <div className="grid grid-cols-4 gap-1">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              `relative rounded-md py-2 flex flex-col items-center gap-1 text-[10px] font-mono ${
                isActive ? 'text-primary bg-primary/10' : 'text-text-dim'
              }`
            }
          >
            <item.icon size={14} />
            {item.label}
            {item.badge ? (
              <span className="absolute top-0.5 right-2 text-[9px] px-1.5 rounded-full border border-[#ff4b4b]/40 bg-[#ff4b4b]/10 text-[#ff9a9a]">
                {item.badge}
              </span>
            ) : null}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
