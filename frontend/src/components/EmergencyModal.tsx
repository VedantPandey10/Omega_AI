import { useState } from "react";
import { HealthAlertItem, triggerEmergencyAlert } from "../services/api";
import { tts } from "../features/accessibility/TTSEngine";

interface EmergencyModalProps {
  open: boolean;
  onClose: () => void;
  onTriggered: (alert: HealthAlertItem) => void;
  initialReason?: string;
}

export default function EmergencyModal({
  open,
  onClose,
  onTriggered,
  initialReason = "Patient requested immediate assistance.",
}: EmergencyModalProps) {
  const [reason, setReason] = useState(initialReason);
  const [step, setStep] = useState<"confirm" | "sent">("confirm");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentAlert, setSentAlert] = useState<HealthAlertItem | null>(null);

  if (!open) return null;

  const handleConfirm = async () => {
    setSending(true);
    setError(null);
    try {
      const res = await triggerEmergencyAlert({
        alert_type: "emergency_manual",
        message: reason.trim() || "Patient requested immediate assistance.",
        confirmed: true,
      });
      setSentAlert(res.data);
      setStep("sent");
      onTriggered(res.data);
      tts.speak("Emergency alert confirmed and sent to your caretaker.");
    } catch {
      setError("Could not confirm alert delivery to backend. Call emergency medical services directly if urgent.");
    } finally {
      setSending(false);
    }
  };

  const resetAndClose = () => {
    setStep("confirm");
    setError(null);
    setSentAlert(null);
    onClose();
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-card modal-card--emergency">
        {step === "confirm" ? (
          <>
            <h2>🚨 CONFIRM EMERGENCY ALERT</h2>
            <p className="emergency-notice">
              Confirming will immediately send a <strong>HIGH PRIORITY (RED)</strong> alert to
              your registered caretakers.
            </p>
            <div className="ems-warning">
              For life-threatening emergencies, do not wait for an app response before contacting
              emergency medical services directly.
            </div>
            <label className="modal-field">
              <span>Message for Caretaker</span>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Describe what you need..."
              />
            </label>
            {error && <div className="auth-error">{error}</div>}
            <div className="modal-actions">
              <button type="button" className="secondary-btn large-btn" onClick={resetAndClose}>
                CANCEL
              </button>
              <button
                type="button"
                className="emergency-confirm-btn large-btn"
                onClick={handleConfirm}
                disabled={sending}
              >
                {sending ? "SENDING ALERT..." : "YES, ALERT CARETAKER NOW"}
              </button>
            </div>
          </>
        ) : (
          <>
            <h2>✓ EMERGENCY ALERT CONFIRMED</h2>
            <p className="emergency-notice">
              Backend confirmed alert <strong>{sentAlert?.id.slice(0, 8)}</strong> at{" "}
              {sentAlert ? new Date(sentAlert.created_at).toLocaleTimeString() : "now"}.
              Status: <strong>{sentAlert?.status.toUpperCase()}</strong>.
            </p>
            <div className="ems-warning">
              If this is a medical emergency, contact emergency medical services immediately.
            </div>
            <div className="modal-actions">
              <button type="button" className="neural-button large-btn" onClick={resetAndClose}>
                RETURN TO DASHBOARD
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
