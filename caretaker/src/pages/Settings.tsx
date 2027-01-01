import { useEffect, useState } from 'react';
import { Lock, Save, ShieldCheck, Wifi } from 'lucide-react';
import { updateMyProfile, type CaretakerUser } from '../services/api';

interface SettingsProps {
  user: CaretakerUser;
  wsOnline: boolean;
  onUserUpdated: (updated: CaretakerUser) => void;
}

export default function Settings({ user, wsOnline, onUserUpdated }: SettingsProps) {
  const [fullName, setFullName] = useState(user.full_name || '');
  const [phone, setPhone] = useState(user.phone || '');
  const [email, setEmail] = useState(user.email || '');
  const [address, setAddress] = useState(user.address || '');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setFullName(user.full_name || '');
    setPhone(user.phone || '');
    setEmail(user.email || '');
    setAddress(user.address || '');
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    setError(null);
    try {
      const updated = await updateMyProfile({
        full_name: fullName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        address: address.trim(),
      });
      onUserUpdated(updated);
      setFeedback('Profile updated and saved to database.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-6 md:p-8 h-full flex flex-col gap-6">
      <header>
        <h1 className="text-3xl font-bold font-mono tracking-wide text-text-main">
          Caretaker <span className="text-primary">Settings</span>
        </h1>
        <p className="text-text-dim mt-1 font-mono text-sm">
          Edit profile details, review your immutable Caretaker ID, and check live connectivity
        </p>
      </header>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="border border-primary/20 bg-bg-panel rounded-lg p-5 space-y-4">
          <h2 className="font-mono text-sm text-primary uppercase tracking-widest flex items-center gap-2">
            <ShieldCheck size={16} /> Edit Profile Details
          </h2>

          {/* Read-only auto-generated Caretaker ID & identity */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs font-mono">
            <div className="rounded-lg border border-primary/25 bg-primary/5 p-3">
              <div className="text-text-dim flex items-center gap-1 text-[10px] uppercase">
                <Lock size={11} /> Caretaker ID (Fixed)
              </div>
              <div className="mt-1 font-bold text-primary">
                {user.user_code || 'Pending'}
              </div>
            </div>
            <div className="rounded-lg border border-primary/15 bg-bg-deep p-3">
              <div className="text-text-dim text-[10px] uppercase">Username / Role</div>
              <div className="mt-1 font-semibold text-text-main">
                @{user.username} • <span className="uppercase">{user.role}</span>
              </div>
            </div>
          </div>

          <form onSubmit={handleSave} className="space-y-3 text-sm">
            <label className="block">
              <span className="text-xs font-mono text-text-dim">Full Name</span>
              <input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                className="mt-1 w-full bg-bg-deep border border-primary/25 rounded px-3 py-2 text-sm focus:border-primary focus:outline-none"
                placeholder="Full name"
              />
            </label>
            <label className="block">
              <span className="text-xs font-mono text-text-dim">Mobile Number</span>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-1 w-full bg-bg-deep border border-primary/25 rounded px-3 py-2 text-sm focus:border-primary focus:outline-none"
                placeholder="e.g. +91 9876543210"
              />
            </label>
            <label className="block">
              <span className="text-xs font-mono text-text-dim">Email ID</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full bg-bg-deep border border-primary/25 rounded px-3 py-2 text-sm focus:border-primary focus:outline-none"
                placeholder="e.g. caretaker@example.com"
              />
            </label>
            <label className="block">
              <span className="text-xs font-mono text-text-dim">Address</span>
              <textarea
                rows={2}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="mt-1 w-full bg-bg-deep border border-primary/25 rounded px-3 py-2 text-sm focus:border-primary focus:outline-none"
                placeholder="Full residential address"
              />
            </label>

            {feedback && (
              <div className="p-2.5 rounded-lg border border-[#0d6876]/40 bg-[#e3f7f2] text-[#00414d] text-xs font-mono font-semibold">
                {feedback}
              </div>
            )}
            {error && (
              <div className="p-2.5 rounded-lg border border-[#d94646]/45 bg-[#fdecec] text-[#a12727] text-xs font-mono">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-primary text-white font-mono font-bold text-xs disabled:opacity-50"
            >
              <Save size={14} /> {saving ? 'Saving...' : 'Save Profile'}
            </button>
          </form>
        </section>

        <section className="border border-primary/20 bg-bg-panel rounded-lg p-5 space-y-3 h-fit">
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
