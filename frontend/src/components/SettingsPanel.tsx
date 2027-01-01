import { useEffect, useState } from "react";
import {
  AuthUser,
  createEmergencyContact,
  createMedicine,
  createReminder,
  deleteEmergencyContact,
  deleteMedicine,
  EmergencyContactItem,
  listEmergencyContacts,
  listMedicines,
  listReminders,
  MedicineItem,
  PatientProfileData,
  ReminderItem,
  updateMyProfile,
  UserSettings,
  completeReminder,
} from "../services/api";
import { tts } from "../features/accessibility/TTSEngine";

interface SettingsPanelProps {
  user: AuthUser;
  onUserUpdated: (updated: AuthUser) => void;
  settings: UserSettings;
  profile: PatientProfileData | null;
  onSaveSettings: (patch: Partial<UserSettings>) => Promise<void>;
  onSaveProfile: (patch: Partial<PatientProfileData>) => Promise<void>;
}

export default function SettingsPanel({
  user,
  onUserUpdated,
  settings,
  profile,
  onSaveSettings,
  onSaveProfile,
}: SettingsPanelProps) {
  const [acctName, setAcctName] = useState(user.full_name || "");
  const [acctPhone, setAcctPhone] = useState(user.phone || "");
  const [acctEmail, setAcctEmail] = useState(user.email || "");
  const [acctAddress, setAcctAddress] = useState(user.address || "");
  const [acctSaving, setAcctSaving] = useState(false);
  const [acctError, setAcctError] = useState<string | null>(null);

  useEffect(() => {
    setAcctName(user.full_name || "");
    setAcctPhone(user.phone || "");
    setAcctEmail(user.email || "");
    setAcctAddress(user.address || "");
  }, [user]);

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setAcctSaving(true);
    setAcctError(null);
    try {
      const res = await updateMyProfile({
        full_name: acctName.trim(),
        phone: acctPhone.trim(),
        email: acctEmail.trim(),
        address: acctAddress.trim(),
      });
      onUserUpdated(res.data);
      flashSaved();
    } catch {
      setAcctError("Failed to save profile details.");
    } finally {
      setAcctSaving(false);
    }
  };
  const [contacts, setContacts] = useState<EmergencyContactItem[]>([]);
  const [medicines, setMedicines] = useState<MedicineItem[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const [cName, setCName] = useState("");
  const [cPhone, setCPhone] = useState("");
  const [cRel, setCRel] = useState("");

  const [mName, setMName] = useState("");
  const [mDose, setMDose] = useState("");
  const [mFreq, setMFreq] = useState("");

  const [rTitle, setRTitle] = useState("");
  const [rTime, setRTime] = useState("");

  const loadLists = async () => {
    try {
      const [c, m, r] = await Promise.all([
        listEmergencyContacts(),
        listMedicines(),
        listReminders(),
      ]);
      setContacts(c.data);
      setMedicines(m.data);
      setReminders(r.data);
    } catch {
      // Ignore offline
    }
  };

  useEffect(() => {
    loadLists();
    setVoices(tts.getVoices());
  }, []);

  const flashSaved = () => {
    setSavedNotice("Settings saved");
    setTimeout(() => setSavedNotice(null), 2000);
  };

  const update = async (patch: Partial<UserSettings>) => {
    await onSaveSettings(patch);
    flashSaved();
  };

  return (
    <div className="module-panel">
      <div className="module-header">
        <div>
          <h2>Accessibility, Profile & Care Settings</h2>
          <p>Customize interaction speed, voice output, consent preferences, and emergency contacts.</p>
        </div>
        {savedNotice && <span className="tag-ok">{savedNotice}</span>}
      </div>

      <div className="settings-grid">
        <section className="settings-card">
          <h3>Edit Account Profile</h3>
          <form onSubmit={handleSaveAccount} style={{ display: "grid", gap: 10 }}>
            <label className="setting-row">
              <span>Patient ID (Fixed — cannot be changed)</span>
              <input
                type="text"
                value={user.user_code || "Pending"}
                readOnly
                disabled
                style={{ fontWeight: 700, opacity: 0.85, cursor: "not-allowed" }}
              />
            </label>
            <label className="setting-row">
              <span>Username (Fixed)</span>
              <input type="text" value={`@${user.username}`} readOnly disabled style={{ opacity: 0.75 }} />
            </label>
            <label className="setting-row">
              <span>Full Name</span>
              <input
                type="text"
                required
                value={acctName}
                onChange={(e) => setAcctName(e.target.value)}
                placeholder="Full name"
              />
            </label>
            <label className="setting-row">
              <span>Mobile Number</span>
              <input
                type="tel"
                value={acctPhone}
                onChange={(e) => setAcctPhone(e.target.value)}
                placeholder="e.g. +91 9876543210"
              />
            </label>
            <label className="setting-row">
              <span>Email ID</span>
              <input
                type="email"
                value={acctEmail}
                onChange={(e) => setAcctEmail(e.target.value)}
                placeholder="e.g. patient@example.com"
              />
            </label>
            <label className="setting-row">
              <span>Address</span>
              <input
                type="text"
                value={acctAddress}
                onChange={(e) => setAcctAddress(e.target.value)}
                placeholder="Full residential address"
              />
            </label>
            {acctError && <div className="auth-error">{acctError}</div>}
            <button type="submit" className="neural-button" disabled={acctSaving}>
              {acctSaving ? "SAVING..." : "SAVE ACCOUNT PROFILE"}
            </button>
          </form>
        </section>

        <section className="settings-card">
          <h3>Interaction & Display</h3>
          <label className="setting-row">
            <span>Dwell Click Time: {settings.dwell_time_ms}ms</span>
            <input
              type="range"
              min={400}
              max={2500}
              step={100}
              value={settings.dwell_time_ms}
              onChange={(e) => update({ dwell_time_ms: Number(e.target.value) })}
            />
          </label>
          <label className="setting-row">
            <span>Font Size: {settings.font_size}px</span>
            <input
              type="range"
              min={14}
              max={24}
              step={1}
              value={settings.font_size}
              onChange={(e) => update({ font_size: Number(e.target.value) })}
            />
          </label>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={settings.high_contrast}
              onChange={(e) => update({ high_contrast: e.target.checked })}
            />
            <span>High Contrast Mode</span>
          </label>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={settings.tts_enabled}
              onChange={(e) => update({ tts_enabled: e.target.checked })}
            />
            <span>Speak AI Responses Aloud (TTS)</span>
          </label>
          <label className="setting-row">
            <span>Speech Speed: {settings.speech_rate.toFixed(2)}x</span>
            <input
              type="range"
              min={0.6}
              max={1.6}
              step={0.05}
              value={settings.speech_rate}
              onChange={(e) => update({ speech_rate: Number(e.target.value) })}
            />
          </label>
          <label className="setting-row">
            <span>Voice</span>
            <select
              value={settings.preferred_voice}
              onChange={(e) => update({ preferred_voice: e.target.value })}
            >
              <option value="default">System Default</option>
              {voices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          </label>
        </section>

        <section className="settings-card">
          <h3>Patient Profile & Privacy Consent</h3>
          <label className="setting-row">
            <span>Condition (optional)</span>
            <input
              defaultValue={profile?.condition || ""}
              onBlur={(e) => onSaveProfile({ condition: e.target.value })}
              placeholder="e.g. ALS, Stroke recovery"
            />
          </label>
          <label className="setting-row">
            <span>Room / Location</span>
            <input
              defaultValue={profile?.room_number || ""}
              onBlur={(e) => onSaveProfile({ room_number: e.target.value })}
              placeholder="e.g. Home / A-203"
            />
          </label>
          <label className="setting-row">
            <span>Allergies</span>
            <input
              defaultValue={profile?.allergies || ""}
              onBlur={(e) => onSaveProfile({ allergies: e.target.value })}
              placeholder="List any allergies"
            />
          </label>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={profile?.consent_monitoring ?? true}
              onChange={(e) => onSaveProfile({ consent_monitoring: e.target.checked })}
            />
            <span>Consent to HealthGuard Monitoring</span>
          </label>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={profile?.consent_camera ?? false}
              onChange={(e) => onSaveProfile({ consent_camera: e.target.checked })}
            />
            <span>Consent to Camera-Based Accessibility</span>
          </label>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={profile?.consent_ai_memory ?? true}
              onChange={(e) => onSaveProfile({ consent_ai_memory: e.target.checked })}
            />
            <span>Allow AI Conversation Memory</span>
          </label>
        </section>

        <section className="settings-card">
          <h3>Emergency Contacts</h3>
          <div className="history-list">
            {contacts.map((c) => (
              <div key={c.id} className="history-row">
                <span>
                  <strong>{c.name}</strong> ({c.relationship_type || "Contact"}) • {c.phone || "No phone"}
                </span>
                <button
                  type="button"
                  className="danger-ghost"
                  onClick={async () => {
                    await deleteEmergencyContact(c.id);
                    await loadLists();
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <form
            className="inline-add-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!cName.trim()) return;
              await createEmergencyContact({
                name: cName.trim(),
                phone: cPhone.trim() || undefined,
                relationship_type: cRel.trim() || undefined,
                is_primary: contacts.length === 0,
              });
              setCName("");
              setCPhone("");
              setCRel("");
              await loadLists();
            }}
          >
            <input placeholder="Name" value={cName} onChange={(e) => setCName(e.target.value)} />
            <input placeholder="Phone" value={cPhone} onChange={(e) => setCPhone(e.target.value)} />
            <input placeholder="Relation" value={cRel} onChange={(e) => setCRel(e.target.value)} />
            <button type="submit" className="secondary-btn">Add</button>
          </form>
        </section>

        <section className="settings-card">
          <h3>Medicines & Reminders</h3>
          <div className="history-list">
            {medicines.map((m) => (
              <div key={m.id} className="history-row">
                <span>
                  💊 <strong>{m.name}</strong> {m.dosage ? `(${m.dosage})` : ""} {m.frequency || ""}
                </span>
                <button
                  type="button"
                  className="danger-ghost"
                  onClick={async () => {
                    await deleteMedicine(m.id);
                    await loadLists();
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <form
            className="inline-add-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!mName.trim()) return;
              await createMedicine({
                name: mName.trim(),
                dosage: mDose.trim() || undefined,
                frequency: mFreq.trim() || undefined,
              });
              setMName("");
              setMDose("");
              setMFreq("");
              await loadLists();
            }}
          >
            <input placeholder="Medicine" value={mName} onChange={(e) => setMName(e.target.value)} />
            <input placeholder="Dosage" value={mDose} onChange={(e) => setMDose(e.target.value)} />
            <input placeholder="Frequency" value={mFreq} onChange={(e) => setMFreq(e.target.value)} />
            <button type="submit" className="secondary-btn">Add</button>
          </form>

          <div className="history-list" style={{ marginTop: 12 }}>
            {reminders.map((r) => (
              <div key={r.id} className="history-row">
                <span>
                  {r.is_completed ? "✓" : "⏰"} {r.title} — {new Date(r.scheduled_time).toLocaleString()}
                </span>
                {!r.is_completed && (
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={async () => {
                      await completeReminder(r.id);
                      await loadLists();
                    }}
                  >
                    Done
                  </button>
                )}
              </div>
            ))}
          </div>
          <form
            className="inline-add-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!rTitle.trim() || !rTime) return;
              await createReminder({
                title: rTitle.trim(),
                scheduled_time: new Date(rTime).toISOString(),
              });
              setRTitle("");
              setRTime("");
              await loadLists();
            }}
          >
            <input placeholder="Reminder title" value={rTitle} onChange={(e) => setRTitle(e.target.value)} />
            <input type="datetime-local" value={rTime} onChange={(e) => setRTime(e.target.value)} />
            <button type="submit" className="secondary-btn">Add</button>
          </form>
        </section>
      </div>
    </div>
  );
}
