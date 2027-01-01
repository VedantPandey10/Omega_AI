import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { loginUser, registerUser, saveAuth, TokenResponse } from "../services/api";

interface AuthScreenProps {
  onAuthenticated: (data: TokenResponse) => void;
}

export default function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === "login"
          ? await loginUser(username.trim(), password)
          : await registerUser({
              username: username.trim(),
              password,
              full_name: fullName.trim() || undefined,
              phone: phone.trim() || undefined,
              email: email.trim() || undefined,
              address: address.trim() || undefined,
              role: "patient",
            });
      saveAuth(res.data);
      onAuthenticated(res.data);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        "Unable to connect to Omega AI backend. Please verify the server is running.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-backdrop">
      <div className="auth-card">
        <div className="auth-brand">
          <div className="auth-logo">Ω</div>
          <div>
            <h1>OMEGA AI</h1>
            <p>Assistive Communication & HealthGuard Platform</p>
          </div>
        </div>

        <div className="auth-tabs">
          <button
            type="button"
            className={mode === "login" ? "active" : ""}
            onClick={() => {
              setMode("login");
              setError(null);
            }}
          >
            Sign In
          </button>
          <button
            type="button"
            className={mode === "register" ? "active" : ""}
            onClick={() => {
              setMode("register");
              setError(null);
            }}
          >
            Create Patient Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          {mode === "register" && (
            <>
              <label>
                <span>Full Name</span>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Sarah K."
                />
              </label>
              <label>
                <span>Mobile Number</span>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. +91 9876543210"
                  autoComplete="tel"
                />
              </label>
              <label>
                <span>Email ID</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="e.g. patient@example.com"
                  autoComplete="email"
                />
              </label>
              <label>
                <span>Address</span>
                <input
                  type="text"
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Full residential address"
                  autoComplete="street-address"
                />
              </label>
            </>
          )}
          <label>
            <span>Username</span>
            <input
              type="text"
              required
              minLength={3}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter username"
              autoComplete="username"
            />
          </label>
          <label>
            <span>Password</span>
            <div className="password-field-wrap">
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={mode === "register" ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "register" ? "Minimum 8 characters" : "Enter password"}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
              />
              <button
                type="button"
                className="password-toggle-btn"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                title={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <Eye size={18} /> : <EyeOff size={18} />}
              </button>
            </div>
          </label>

          {error && <div className="auth-error">{error}</div>}

          <button type="submit" className="neural-button auth-submit" disabled={loading}>
            {loading ? "CONNECTING..." : mode === "login" ? "ENTER OMEGA AI" : "CREATE ACCOUNT"}
          </button>
        </form>

        <p className="auth-footnote">
          Omega AI provides assistive communication and monitoring support. It does not replace
          professional medical care or emergency services.
        </p>
      </div>
    </div>
  );
}
