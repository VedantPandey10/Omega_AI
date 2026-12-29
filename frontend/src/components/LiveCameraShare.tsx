import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchIceConfig,
  startLiveCameraSession,
  stopLiveCameraSession,
} from "../services/api";
import { caretakerWs } from "../services/websocket";

/**
 * Consent-gated live camera sharing via WebRTC.
 * - Requires explicit patient consent checkbox before starting.
 * - Always displays a visible red LIVE indicator while active.
 * - Never records video by default.
 * - Can be stopped immediately at any time.
 */
export default function LiveCameraShare() {
  const [consent, setConsent] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [viewerName, setViewerName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const previewRef = useRef<HTMLVideoElement | null>(null);

  const stopAll = useCallback(async () => {
    peersRef.current.forEach((pc) => pc.close());
    peersRef.current.clear();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (previewRef.current) previewRef.current.srcObject = null;
    setSharing(false);
    setViewerName(null);
    await stopLiveCameraSession().catch(() => {});
  }, []);

  useEffect(() => {
    const unsub = caretakerWs.onEvent(async (ev) => {
      if (ev.type === "camera_stop") {
        stopAll();
        return;
      }
      if (ev.type === "webrtc_viewer_left") {
        const vid = String(ev.viewer_id || "");
        const pc = peersRef.current.get(vid);
        if (pc) {
          pc.close();
          peersRef.current.delete(vid);
        }
        setViewerName(null);
        return;
      }
      if (ev.type === "webrtc_request_offer" && streamRef.current) {
        const viewerId = String(ev.viewer_id || "");
        if (!viewerId) return;
        setViewerName(String(ev.viewer_name || "Authorized Caretaker"));
        try {
          const { data } = await fetchIceConfig();
          const pc = new RTCPeerConnection({ iceServers: data.iceServers });
          peersRef.current.set(viewerId, pc);
          streamRef.current.getTracks().forEach((track) => {
            pc.addTrack(track, streamRef.current!);
          });
          pc.onicecandidate = (event) => {
            if (event.candidate) {
              caretakerWs.sendSignal("webrtc_ice", viewerId, {
                candidate: event.candidate.toJSON(),
              });
            }
          };
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          caretakerWs.sendSignal("webrtc_offer", viewerId, { sdp: offer });
        } catch {
          setError("Could not negotiate live stream with caretaker.");
        }
      }
      if (ev.type === "webrtc_answer" && ev.from_id && ev.sdp) {
        const pc = peersRef.current.get(String(ev.from_id));
        if (pc) {
          try {
            await pc.setRemoteDescription(
              new RTCSessionDescription(ev.sdp as RTCSessionDescriptionInit),
            );
          } catch {
            // ignore
          }
        }
      }
      if (ev.type === "webrtc_ice" && ev.from_id && ev.candidate) {
        const pc = peersRef.current.get(String(ev.from_id));
        if (pc) {
          try {
            await pc.addIceCandidate(
              new RTCIceCandidate(ev.candidate as RTCIceCandidateInit),
            );
          } catch {
            // ignore
          }
        }
      }
    });
    return () => {
      unsub();
    };
  }, [stopAll]);

  useEffect(() => () => {
    peersRef.current.forEach((pc) => pc.close());
    peersRef.current.clear();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
    }
  }, []);

  const handleStart = async () => {
    if (!consent) {
      setError("Please check the consent box before sharing your camera.");
      return;
    }
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      streamRef.current = stream;
      await startLiveCameraSession(true);
      setSharing(true);
    } catch {
      await stopAll();
      setError("Camera permission was denied or unavailable.");
    }
  };

  // Attach MediaStream AFTER the <video> element mounts when sharing flips to true
  useEffect(() => {
    if (sharing && previewRef.current && streamRef.current) {
      previewRef.current.srcObject = streamRef.current;
      previewRef.current.play().catch(() => {});
    }
  }, [sharing]);

  return (
    <div style={{ borderTop: "1px solid rgba(30,35,28,0.12)", paddingTop: "10px", marginTop: "10px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.75rem", fontWeight: 700 }}>
        <span>LIVE SHARE TO CARETAKER</span>
        {sharing && (
          <span style={{ background: "#d94646", color: "#fff", borderRadius: "999px", padding: "2px 8px", fontSize: "0.65rem" }}>
            ● LIVE (NO REC)
          </span>
        )}
      </div>

      {!sharing ? (
        <div style={{ marginTop: "6px", display: "flex", flexDirection: "column", gap: "6px" }}>
          <label style={{ fontSize: "0.7rem", display: "flex", alignItems: "flex-start", gap: "6px", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            <span>I consent to sharing my live camera with authorized caretakers.</span>
          </label>
          <button
            type="button"
            disabled={!consent}
            onClick={handleStart}
            className="secondary-btn"
            style={{ width: "100%", fontSize: "0.72rem", padding: "6px 10px", opacity: consent ? 1 : 0.5 }}
          >
            Start Live Sharing
          </button>
        </div>
      ) : (
        <div style={{ marginTop: "6px", display: "flex", flexDirection: "column", gap: "8px" }}>
          <div
            style={{
              position: "relative",
              width: "100%",
              height: "152px",
              minHeight: "152px",
              borderRadius: "10px",
              overflow: "hidden",
              border: "2px solid #d94646",
              background: "#1e231c",
              flexShrink: 0,
            }}
          >
            <video
              ref={previewRef}
              autoPlay
              muted
              playsInline
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                transform: "scaleX(-1)",
                display: "block",
              }}
            />
          </div>
          {viewerName && (
            <div style={{ fontSize: "0.68rem", color: "#3f5222" }}>
              Viewing: <strong>{viewerName}</strong>
            </div>
          )}
          <button
            type="button"
            onClick={stopAll}
            style={{
              width: "100%",
              background: "#d94646",
              color: "#fff",
              border: "none",
              borderRadius: "999px",
              padding: "6px 10px",
              fontSize: "0.72rem",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            STOP SHARING CAMERA
          </button>
        </div>
      )}

      {error && (
        <div style={{ fontSize: "0.68rem", color: "#a12727", marginTop: "4px" }}>{error}</div>
      )}
    </div>
  );
}
