import { Activity, FileText, HeartPulse, MessageSquare, Siren, Video } from 'lucide-react';
import { NavLink } from 'react-router-dom';

interface MobileNavProps {
  activeSosCount?: number;
  unreadMessages?: number;
}

export default function MobileNav({ activeSosCount = 0, unreadMessages = 0 }: MobileNavProps) {
  const items = [
    { to: '/dashboard', label: 'Home', icon: Activity },
    { to: '/patient-dashboard', label: 'Patient', icon: HeartPulse },
    { to: '/messages', label: 'Msgs', icon: MessageSquare, badge: unreadMessages },
    { to: '/sos', label: 'SOS', icon: Siren, badge: activeSosCount },
    { to: '/camera', label: 'Cam', icon: Video },
    { to: '/reports', label: 'Reports', icon: FileText },
  ];

  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 border-t border-primary/20 bg-bg-panel/95 backdrop-blur px-1.5 py-2 z-40">
      <div className="grid grid-cols-6 gap-1">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              `relative rounded-lg py-1.5 flex flex-col items-center gap-1 text-[10px] font-mono ${
                isActive ? 'text-primary bg-primary/10 font-bold' : 'text-text-dim'
              }`
            }
          >
            <item.icon size={15} />
            {item.label}
            {item.badge ? (
              <span className="absolute top-0 right-1.5 text-[9px] px-1.5 rounded-full bg-[#d94646] text-white font-bold">
                {item.badge}
              </span>
            ) : null}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
