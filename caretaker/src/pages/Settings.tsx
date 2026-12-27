import { ShieldCheck, Wifi } from 'lucide-react';
import type { CaretakerUser } from '../services/api';

interface SettingsProps {
  user: CaretakerUser;
  wsOnline: boolean;
}

export default function Settings({ user, wsOnline }: SettingsProps) {
  return (
    <div className="p-6 md:p-8 h-full flex flex-col gap-6">
      <header>
        <h1 className="text-3xl font-bold font-mono tracking-wide text-text-main">
          Caretaker <span className="text-primary">Settings</span>
        </h1>
        <p className="text-text-dim mt-1 font-mono text-sm">
          Account status, privacy controls, and live connection diagnostics
        </p>
      </header>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="border border-primary/20 bg-bg-panel rounded-lg p-5 space-y-3">
          <h2 className="font-mono text-sm text-primary uppercase tracking-widest flex items-center gap-2">
            <ShieldCheck size={16} /> Authenticated Profile
          </h2>
          <div className="text-sm space-y-2">
            <div className="flex justify-between border border-primary/15 rounded p-3">
              <span className="text-text-dim">Name</span>
              <span>{user.full_name || user.username}</span>
            </div>
            <div className="flex justify-between border border-primary/15 rounded p-3">
              <span className="text-text-dim">Username</span>
              <span className="font-mono">@{user.username}</span>
            </div>
            <div className="flex justify-between border border-primary/15 rounded p-3">
              <span className="text-text-dim">Role</span>
              <span className="uppercase font-mono text-primary">{user.role}</span>
            </div>
          </div>
        </section>

        <section className="border border-primary/20 bg-bg-panel rounded-lg p-5 space-y-3">
          <h2 className="font-mono text-sm text-primary uppercase tracking-widest flex items-center gap-2">
            <Wifi size={16} /> Live System Connectivity
          </h2>
          <div className="text-sm space-y-2">
            <div className="flex justify-between border border-primary/15 rounded p-3">
              <span>WebSocket Alert Stream</span>
              <span className={wsOnline ? 'text-[#4e6b27] font-mono font-bold' : 'text-[#8a5700] font-mono font-bold'}>
                {wsOnline ? 'Connected' : 'Reconnecting'}
              </span>
            </div>
            <div className="flex justify-between border border-primary/15 rounded p-3">
              <span>Privacy-Safe Push Payloads</span>
              <span className="text-[#4e6b27] font-mono font-bold">Enabled</span>
            </div>
            <div className="flex justify-between border border-primary/15 rounded p-3">
              <span>Emergency Escalation</span>
              <span className="text-primary font-mono">Tier 1 → Tier 2</span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
