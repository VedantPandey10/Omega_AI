import { useState } from 'react';
import { Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { loginCaretaker, registerCaretaker, saveAuth, type TokenResponse } from '../services/api';

interface LoginProps {
  onAuthenticated: (data: TokenResponse) => void;
}

export default function Login({ onAuthenticated }: LoginProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [role, setRole] = useState<'caregiver' | 'doctor'>('caregiver');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data =
        mode === 'login'
          ? await loginCaretaker(username.trim(), password)
          : await registerCaretaker({
              username: username.trim(),
              password,
              full_name: fullName.trim() || undefined,
              phone: phone.trim() || undefined,
              email: email.trim() || undefined,
              address: address.trim() || undefined,
              role,
            });
      saveAuth(data);
      onAuthenticated(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach Omega AI backend.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full bg-bg-deep text-text-main flex items-start justify-center overflow-x-hidden overflow-y-auto p-4 sm:p-6">
      <div className="w-full max-w-md my-auto bg-bg-panel border border-primary/30 rounded-xl p-6 sm:p-8 backdrop-blur-md shadow-lg">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-xl bg-primary text-white flex items-center justify-center font-mono font-bold text-xl">
            Ω
          </div>
          <div>
            <h1 className="font-mono font-bold text-xl text-primary tracking-wider">OMEGA CARETAKER</h1>
            <p className="text-xs text-text-dim">Patient Monitoring & Alert Center</p>
          </div>
        </div>

        <div className="flex gap-2 mb-5">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`flex-1 py-2 rounded font-mono text-xs border transition ${
              mode === 'login'
                ? 'bg-primary text-white border-primary font-bold'
                : 'border-primary/25 text-text-dim bg-surface-container/60'
            }`}
          >
            SIGN IN
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`flex-1 py-2 rounded font-mono text-xs border transition ${
              mode === 'register'
                ? 'bg-primary text-white border-primary font-bold'
                : 'border-primary/25 text-text-dim bg-surface-container/60'
            }`}
          >
            REGISTER
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <>
              <label className="block">
                <span className="text-xs font-mono text-text-dim">Full Name</span>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="mt-1 w-full bg-bg-deep border border-primary/25 rounded px-3 py-2 text-sm focus:border-primary focus:outline-none"
                  placeholder="Dr. / Caregiver Name"
                />
              </label>
              <label className="block">
                <span className="text-xs font-mono text-text-dim">Mobile Number</span>
                <input
                  required
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1 w-full bg-bg-deep border border-primary/25 rounded px-3 py-2 text-sm focus:border-primary focus:outline-none"
                  placeholder="e.g. +91 9876543210"
                  autoComplete="tel"
                />
              </label>
              <label className="block">
                <span className="text-xs font-mono text-text-dim">Email ID</span>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 w-full bg-bg-deep border border-primary/25 rounded px-3 py-2 text-sm focus:border-primary focus:outline-none"
                  placeholder="e.g. caretaker@example.com"
                  autoComplete="email"
                />
              </label>
              <label className="block">
                <span className="text-xs font-mono text-text-dim">Address</span>
                <input
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="mt-1 w-full bg-bg-deep border border-primary/25 rounded px-3 py-2 text-sm focus:border-primary focus:outline-none"
                  placeholder="Full residential address"
                  autoComplete="street-address"
                />
              </label>
              <label className="block">
                <span className="text-xs font-mono text-text-dim">Role</span>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as 'caregiver' | 'doctor')}
                  className="mt-1 w-full bg-bg-deep border border-primary/25 rounded px-3 py-2 text-sm focus:border-primary focus:outline-none"
                >
                  <option value="caregiver">Caretaker</option>
                  <option value="doctor">Clinician / Doctor</option>
                </select>
              </label>
            </>
          )}

          <label className="block">
            <span className="text-xs font-mono text-text-dim">Username</span>
            <input
              required
              minLength={3}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="mt-1 w-full bg-bg-deep border border-primary/25 rounded px-3 py-2 text-sm focus:border-primary focus:outline-none"
              placeholder="Enter username"
            />
          </label>

          <label className="block">
            <span className="text-xs font-mono text-text-dim">Password</span>
            <div className="relative mt-1">
              <input
                required
                type={showPassword ? 'text' : 'password'}
                minLength={mode === 'register' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-bg-deep border border-primary/25 rounded px-3 py-2 pr-10 text-sm focus:border-primary focus:outline-none"
                placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter password'}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                title={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-text-dim hover:text-primary transition-colors cursor-pointer"
              >
                {showPassword ? <Eye size={18} /> : <EyeOff size={18} />}
              </button>
            </div>
          </label>

          {error && (
            <div className="p-3 rounded-xl border border-[#d94646]/45 bg-[#fdecec] text-[#a12727] text-xs">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-lg bg-primary text-white font-mono font-bold text-sm hover:bg-primary-container transition disabled:opacity-50"
          >
            {loading ? 'CONNECTING...' : mode === 'login' ? 'OPEN COMMAND CENTER' : 'CREATE ACCOUNT'}
          </button>
        </form>

        <p className="mt-5 flex items-center justify-center gap-2 text-[11px] text-[#7a3f10] bg-tertiary-container/70 border border-tertiary/30 rounded-xl px-3 py-2.5 text-center">
          <ShieldCheck size={14} className="text-tertiary shrink-0" />
          Authenticated access required for patient health records.
        </p>
      </div>
    </div>
  );
}
