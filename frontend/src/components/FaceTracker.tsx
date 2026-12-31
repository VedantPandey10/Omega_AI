import { useRef, useEffect, useState } from "react";
import * as faceLandmarksDetection from "@tensorflow-models/face-landmarks-detection";
import * as handPoseDetection from "@tensorflow-models/hand-pose-detection";
import * as tf from "@tensorflow/tfjs-core";
import "@tensorflow/tfjs-backend-webgl";
import "@tensorflow/tfjs-backend-cpu";
import "@tensorflow/tfjs-converter";
import {
  classifyHandGesture,
  HAND_CONNECTIONS,
  HandGestureName,
} from "../features/accessibility/handGestureClassifier";
import { FaceCueClass, predictFaceCue } from "../features/accessibility/faceCueModel";

export interface LiveTelemetry {
  faceDetected: boolean;
  trackingConfidence: number; // 0-1
  mlCue?: FaceCueClass | null; // trained RAF-DB MLP output (Calm | Uneasy | Discomfort)
  mlCueConfidence?: number; // 0-1
  sweatCue: number; // 0-100 visual skin-sheen / gloss cue (non-diagnostic)
  uneasinessCue: number; // 0-100 restless motion + blink cue (non-diagnostic)
  discomfortCue: number; // 0-100 brow-furrow / squint / grimace cue (non-diagnostic)
  mouthOpenRatio: number; // 0-100 visual score
  breathMotion: number; // 0-100 vertical motion energy
  stressCue: number; // 0-100 brow-furrow / tension cue (non-diagnostic)
  blinkRate: number; // blinks/min
  eyeClosureSec: number;
  conditionState: "GOOD" | "CONCERNING" | "CRITICAL" | "UNCERTAIN";
  detectedCue: string | null;
  signals: string[];
  handDetected?: boolean;
  handGesture?: HandGestureName | null;
  handGestureLabel?: string | null;
  handHoldPct?: number;
  handModelStatus?: "loading" | "ready" | "error";
  handModelError?: string | null;
}

export interface AutoSosPayload {
  triggerType: string;
  message: string;
  signals: string[];
  metrics: Record<string, number | string>;
}

interface FaceTrackerProps {
  onCoords: (x: number, y: number) => void;
  onBlink: () => void;
  onTelemetry?: (t: LiveTelemetry) => void;
  onAutoSosTrigger?: (payload: AutoSosPayload) => void;
  onHandGesture?: (gesture: HandGestureName, confidence: number) => void;
  onHeadSwipe?: (direction: "left" | "right") => void;
  active: boolean;
  autoSosEnabled?: boolean;
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

export default function FaceTracker({
  onCoords,
  onBlink,
  onTelemetry,
  onAutoSosTrigger,
  onHandGesture,
  onHeadSwipe,
  active,
  autoSosEnabled = true,
}: FaceTrackerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [detector, setDetector] = useState<faceLandmarksDetection.FaceLandmarksDetector | null>(null);
  const [handDetector, setHandDetector] = useState<handPoseDetection.HandDetector | null>(null);
  const [error, setError] = useState<string | null>(null);
  const handModelStatusRef = useRef<"loading" | "ready" | "error">("loading");
  const handModelErrorRef = useRef<string | null>(null);

  const onCoordsRef = useRef(onCoords);
  const onBlinkRef = useRef(onBlink);
  const onTelemetryRef = useRef(onTelemetry);
  const onAutoSosRef = useRef(onAutoSosTrigger);
  const onHandGestureRef = useRef(onHandGesture);
  const onHeadSwipeRef = useRef(onHeadSwipe);
  const autoSosEnabledRef = useRef(autoSosEnabled);
  const lastHeadSwipeRef = useRef<number>(0);

  useEffect(() => {
    onCoordsRef.current = onCoords;
    onBlinkRef.current = onBlink;
    onTelemetryRef.current = onTelemetry;
    onAutoSosRef.current = onAutoSosTrigger;
    onHandGestureRef.current = onHandGesture;
    onHeadSwipeRef.current = onHeadSwipe;
    autoSosEnabledRef.current = autoSosEnabled;
  }, [onCoords, onBlink, onTelemetry, onAutoSosTrigger, onHandGesture, onHeadSwipe, autoSosEnabled]);

  // Temporal tracking state refs (kept outside React renders for smooth FPS)
  const lastBlinkTimeRef = useRef(0);
  const blinkTimestampsRef = useRef<number[]>([]);
  const eyeClosedStartRef = useRef<number | null>(null);
  const prevNoseYRef = useRef<number | null>(null);
  const motionWindowRef = useRef<number[]>([]);
  const mouthWindowRef = useRef<number[]>([]);
  const stressWindowRef = useRef<number[]>([]);
  const sweatWindowRef = useRef<number[]>([]);
  const mlProbWindowRef = useRef<Array<{ Calm: number; Uneasy: number; Discomfort: number }>>([]);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastFaceSeenRef = useRef<number>(Date.now());
  const abnormalSinceRef = useRef<{ type: string; start: number } | null>(null);
  const lastAutoSosRef = useRef<number>(0);
  const lastTelemetryEmitRef = useRef<number>(0);
  const frameCountRef = useRef<number>(0);
  const lastHandResultRef = useRef<{
    detected: boolean;
    keypoints: Array<{ x: number; y: number }>;
    gesture: HandGestureName | null;
    label: string | null;
    confidence: number;
  }>({ detected: false, keypoints: [], gesture: null, label: null, confidence: 0 });
  const handHoldRef = useRef<{ gesture: HandGestureName; start: number } | null>(null);
  const lastHandFireRef = useRef<{ gesture: HandGestureName; time: number } | null>(null);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const init = async () => {
      try {
        try {
          await tf.setBackend("webgl");
        } catch {
          await tf.setBackend("cpu");
        }
        await tf.ready();
        const faceModel = faceLandmarksDetection.SupportedModels.MediaPipeFaceMesh;
        const handModel = handPoseDetection.SupportedModels.MediaPipeHands;

        handModelStatusRef.current = "loading";
        handModelErrorRef.current = null;

        // Load face + hand models in parallel (hand model uses 'full' for stronger backlit/partial detection)
        const facePromise = faceLandmarksDetection.createDetector(faceModel, {
          runtime: "tfjs" as const,
          refineLandmarks: true,
        });

        const handPromise = handPoseDetection
          .createDetector(handModel, {
            runtime: "tfjs" as const,
            modelType: "full" as const,
            maxHands: 1,
          })
          .then((hd) => {
            if (!cancelled) {
              console.log("[HandTracker] MediaPipeHands (tfjs/full) ready");
              handModelStatusRef.current = "ready";
              setHandDetector(hd);
            }
          })
          .catch((he: unknown) => {
            const msg = he instanceof Error ? he.message : String(he);
            console.error("[HandTracker] Failed to load hand model:", he);
            if (!cancelled) {
              handModelStatusRef.current = "error";
              handModelErrorRef.current = msg;
            }
          });

        const newFaceDetector = await facePromise;
        if (!cancelled) setDetector(newFaceDetector);
        await handPromise;
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : "Unknown error";
        if (!cancelled) setError(`Failed to start AI tracking: ${msg}`);
      }
    };
    init();
    return () => {
      cancelled = true;
    };
  }, [active]);

  const handDetectorRef = useRef<handPoseDetection.HandDetector | null>(null);
  useEffect(() => {
    handDetectorRef.current = handDetector;
  }, [handDetector]);

  useEffect(() => {
    if (!detector || !active) return;

    let animationId = 0;
    let stream: MediaStream | null = null;
    let stopped = false;

    const setupCamera = async () => {
      if (!videoRef.current) return;
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Camera API unavailable. Use localhost or HTTPS.");
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (stopped || !videoRef.current) return;
        videoRef.current.srcObject = stream;
        await new Promise((resolve) => {
          if (!videoRef.current) return resolve(true);
          videoRef.current.onloadedmetadata = () => resolve(true);
        });
        await videoRef.current.play();
        setError(null);
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : "ACCESS_DENIED";
        setError(`CAMERA_ERROR: ${msg}`);
      }
    };

    const pushWindow = (arr: number[], value: number, maxLen = 45) => {
      arr.push(value);
      if (arr.length > maxLen) arr.shift();
    };
    const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

    const detect = async () => {
      if (stopped || !videoRef.current || !canvasRef.current || !detector) return;
      if (videoRef.current.readyState < 2) {
        animationId = requestAnimationFrame(detect);
        return;
      }

      const now = Date.now();
      frameCountRef.current += 1;
      try {
        const faces = await detector.estimateFaces(videoRef.current, { flipHorizontal: false });

        // Run MediaPipe Hands every 2nd frame so both face + hand stay smooth
        if (handDetectorRef.current && frameCountRef.current % 2 === 0) {
          try {
            const hands = await handDetectorRef.current.estimateHands(videoRef.current, {
              flipHorizontal: false,
              staticImageMode: false,
            });
            if (hands.length > 0 && hands[0].keypoints?.length >= 21) {
              const classified = classifyHandGesture(hands[0].keypoints);
              lastHandResultRef.current = {
                detected: true,
                keypoints: hands[0].keypoints,
                gesture: classified?.gesture || null,
                label: classified?.label || null,
                confidence: classified?.confidence || 0,
              };
            } else {
              lastHandResultRef.current = {
                detected: false,
                keypoints: [],
                gesture: null,
                label: null,
                confidence: 0,
              };
            }
          } catch (he) {
            console.warn("[HandTracker] estimateHands error:", he);
          }
        }

        // Hold-to-confirm hand gesture debounce (700ms hold, 2.5s cooldown)
        const handState = lastHandResultRef.current;
        let handHoldPct = 0;
        if (handState.gesture) {
          if (!handHoldRef.current || handHoldRef.current.gesture !== handState.gesture) {
            handHoldRef.current = { gesture: handState.gesture, start: now };
          } else {
            const heldMs = now - handHoldRef.current.start;
            handHoldPct = Math.min(100, Math.round((heldMs / 700) * 100));
            const lastFire = lastHandFireRef.current;
            const cooledDown =
              !lastFire || lastFire.gesture !== handState.gesture || now - lastFire.time > 2500;
            if (heldMs >= 700 && cooledDown) {
              lastHandFireRef.current = { gesture: handState.gesture, time: now };
              onHandGestureRef.current?.(handState.gesture, handState.confidence);
            }
          }
        } else {
          handHoldRef.current = null;
        }

        const ctx = canvasRef.current.getContext("2d");
        if (ctx) {
          ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
          // Draw live hand skeleton in warm tangerine orange when hand is visible
          if (handState.detected && handState.keypoints.length >= 21) {
            ctx.strokeStyle = "#f28a49";
            ctx.lineWidth = 2.5;
            for (const [a, b] of HAND_CONNECTIONS) {
              const pa = handState.keypoints[a];
              const pb = handState.keypoints[b];
              ctx.beginPath();
              ctx.moveTo(pa.x, pa.y);
              ctx.lineTo(pb.x, pb.y);
              ctx.stroke();
            }
            ctx.fillStyle = "#ffffff";
            for (const pt of handState.keypoints) {
              ctx.beginPath();
              ctx.arc(pt.x, pt.y, 3, 0, 2 * Math.PI);
              ctx.fill();
            }
          }
        }

        if (faces.length > 0) {
          lastFaceSeenRef.current = now;
          const face = faces[0];
          const kp = face.keypoints;
          const nose = kp[4];
          const vw = videoRef.current.videoWidth;
          const vh = videoRef.current.videoHeight;

          // Normalized face scale (forehead #10 to chin #152)
          const faceHeight = Math.max(1, dist(kp[10], kp[152]));
          const faceWidth = Math.max(1, dist(kp[234], kp[454]));

          // Cursor control
          if (vw > 0 && vh > 0) {
            const normX = nose.x / vw;
            const normY = nose.y / vh;
            const mirroredX = 1 - normX;
            const ergonomicY = (normY - 0.5) * 1.5 + 0.5 + 0.15;
            onCoordsRef.current(mirroredX, Math.max(0, Math.min(1, ergonomicY)));
          }

          // Head yaw swipe left/right for scrolling auto-generated prompts (1.05s cooldown)
          const cheekMidX = (kp[234].x + kp[454].x) / 2;
          const yawOffset = (nose.x - cheekMidX) / faceWidth;
          if (Math.abs(yawOffset) > 0.2 && now - lastHeadSwipeRef.current > 1050) {
            lastHeadSwipeRef.current = now;
            // Mirrored camera: yawOffset > 0 looks toward user's LEFT on screen
            onHeadSwipeRef.current?.(yawOffset > 0 ? "left" : "right");
          }

          // Normalized eye openness (EAR-style)
          const leftEyeOpen = dist(kp[159], kp[145]) / faceHeight;
          const rightEyeOpen = dist(kp[386], kp[374]) / faceHeight;
          const eyeOpenAvg = (leftEyeOpen + rightEyeOpen) / 2;
          const isEyesClosed = eyeOpenAvg < 0.022;

          if (isEyesClosed) {
            if (eyeClosedStartRef.current === null) {
              eyeClosedStartRef.current = now;
            }
            if (now - lastBlinkTimeRef.current > 550) {
              onBlinkRef.current();
              lastBlinkTimeRef.current = now;
              blinkTimestampsRef.current.push(now);
            }
          } else {
            eyeClosedStartRef.current = null;
          }

          // Prune blink window to last 60s
          blinkTimestampsRef.current = blinkTimestampsRef.current.filter((t) => now - t < 60000);
          const blinkRate = blinkTimestampsRef.current.length;
          const eyeClosureSec = eyeClosedStartRef.current ? (now - eyeClosedStartRef.current) / 1000 : 0;

          // Mouth opening ratio (lip inner top #13 to inner bottom #14 / faceHeight)
          const mouthRatioRaw = dist(kp[13], kp[14]) / faceHeight;
          const mouthScore = Math.max(0, Math.min(100, (mouthRatioRaw / 0.14) * 100));
          pushWindow(mouthWindowRef.current, mouthScore, 35);
          const smoothMouth = avg(mouthWindowRef.current);

          // Vertical face/head breathing motion energy
          const normNoseY = nose.y / faceHeight;
          if (prevNoseYRef.current !== null) {
            const delta = Math.abs(normNoseY - prevNoseYRef.current);
            const motionScore = Math.max(0, Math.min(100, (delta / 0.045) * 100));
            pushWindow(motionWindowRef.current, motionScore, 40);
          }
          prevNoseYRef.current = normNoseY;
          const smoothMotion = avg(motionWindowRef.current);

          // Brow furrow / inner tension cue (inner brows #107/#336 gap normalized by faceWidth + brow-to-eye gap)
          const browGap = dist(kp[107], kp[336]) / faceWidth;
          const browEyeGap = ((dist(kp[70], kp[159]) + dist(kp[300], kp[386])) / 2) / faceHeight;
          const tensionRaw = Math.max(0, (0.24 - browGap) * 4.2 + (0.145 - browEyeGap) * 3.5);
          const stressScore = Math.max(0, Math.min(100, tensionRaw * 100));
          pushWindow(stressWindowRef.current, stressScore, 40);
          const smoothStress = avg(stressWindowRef.current);

          // Visual forehead/cheek specular sheen (sweat proxy) — strictly non-diagnostic
          let sweatInstant = 0;
          if (vw > 0 && vh > 0) {
            if (!sampleCanvasRef.current) {
              const off = document.createElement("canvas");
              off.width = 96;
              off.height = 72;
              sampleCanvasRef.current = off;
            }
            const sctx = sampleCanvasRef.current.getContext("2d", { willReadFrequently: true });
            if (sctx) {
              sctx.drawImage(videoRef.current, 0, 0, 96, 72);
              const sx = 96 / vw;
              const sy = 72 / vh;
              const rois = [
                { pt: kp[151], r: 6 }, // forehead center
                { pt: kp[108], r: 4 }, // forehead left
                { pt: kp[337], r: 4 }, // forehead right
                { pt: kp[50], r: 4 },  // left cheek
                { pt: kp[280], r: 4 }, // right cheek
              ];
              let lumSum = 0;
              let lumCount = 0;
              let glossyCount = 0;
              const samples: number[] = [];
              for (const roi of rois) {
                const cx = Math.max(0, Math.min(95, Math.round(roi.pt.x * sx)));
                const cy = Math.max(0, Math.min(71, Math.round(roi.pt.y * sy)));
                const x0 = Math.max(0, cx - roi.r);
                const y0 = Math.max(0, cy - roi.r);
                const rw = Math.min(96 - x0, roi.r * 2 + 1);
                const rh = Math.min(72 - y0, roi.r * 2 + 1);
                const img = sctx.getImageData(x0, y0, rw, rh).data;
                for (let p = 0; p < img.length; p += 4) {
                  const l = 0.299 * img[p] + 0.587 * img[p + 1] + 0.114 * img[p + 2];
                  samples.push(l);
                  lumSum += l;
                  lumCount += 1;
                }
              }
              if (lumCount > 0) {
                const meanLum = lumSum / lumCount;
                const hiThresh = Math.max(175, meanLum + 38);
                for (const l of samples) {
                  if (l >= hiThresh) glossyCount += 1;
                }
                const sheenRatio = glossyCount / lumCount;
                sweatInstant = Math.max(0, Math.min(100, (sheenRatio / 0.22) * 100));
              }
            }
          }
          pushWindow(sweatWindowRef.current, sweatInstant, 30);
          const smoothSweat = avg(sweatWindowRef.current);

          // Trained local RAF-DB face-cue MLP (100% browser-side, zero Gemini/OpenAI)
          let mlCue: FaceCueClass | null = null;
          let mlCueConfidence = 0;
          if (kp.length >= 455) {
            try {
              const pred = predictFaceCue(kp);
              mlProbWindowRef.current.push(pred.probabilities);
              if (mlProbWindowRef.current.length > 14) mlProbWindowRef.current.shift();
              const n = mlProbWindowRef.current.length;
              const avgCalm = mlProbWindowRef.current.reduce((s, p) => s + p.Calm, 0) / n;
              const avgUneasy = mlProbWindowRef.current.reduce((s, p) => s + p.Uneasy, 0) / n;
              const avgDisc = mlProbWindowRef.current.reduce((s, p) => s + p.Discomfort, 0) / n;
              if (avgDisc >= avgUneasy && avgDisc >= avgCalm && avgDisc >= 0.45) {
                mlCue = "Discomfort";
                mlCueConfidence = avgDisc;
              } else if (avgUneasy >= avgCalm && avgUneasy >= 0.45) {
                mlCue = "Uneasy";
                mlCueConfidence = avgUneasy;
              } else {
                mlCue = "Calm";
                mlCueConfidence = avgCalm;
              }
            } catch {
              // ignore transient landmark edge cases
            }
          }

          // Combined physical cues (no HR/SpO2 inferred from camera)
          const smoothUneasiness = Math.max(
            0,
            Math.min(100, smoothMotion * 0.72 + Math.min(100, (blinkRate / 35) * 100) * 0.28),
          );
          const smoothDiscomfort = Math.max(
            0,
            Math.min(100, smoothStress * 0.65 + smoothMouth * 0.35),
          );

          // Draw lightweight mesh
          if (ctx) {
            ctx.fillStyle = "rgba(0, 240, 255, 0.5)";
            for (let i = 0; i < kp.length; i += 4) {
              ctx.beginPath();
              ctx.arc(kp[i].x, kp[i].y, 1.2, 0, 2 * Math.PI);
              ctx.fill();
            }
            ctx.fillStyle = "#ff0055";
            ctx.beginPath();
            ctx.arc(nose.x, nose.y, 4, 0, 2 * Math.PI);
            ctx.fill();
          }

          // Classify non-diagnostic temporal signals
          const signals: string[] = [];
          let detectedCue: string | null = "neutral";
          let conditionState: LiveTelemetry["conditionState"] = "GOOD";
          let criticalType: string | null = null;
          let criticalMessage = "";

          if (smoothMouth > 58 && smoothMotion > 38) {
            signals.push("Sustained open-mouth & rapid breathing motion cue");
            detectedCue = "pain";
            conditionState = "CRITICAL";
            criticalType = "heavy_breathing_cue";
            criticalMessage = "Sustained heavy/labored breathing visual cue detected on camera.";
          } else if (smoothMouth > 65) {
            signals.push("Prolonged open-mouth / gasping cue");
            detectedCue = "pain";
            conditionState = "CONCERNING";
            if (smoothMouth > 78) {
              conditionState = "CRITICAL";
              criticalType = "heavy_breathing_cue";
              criticalMessage = "Strong prolonged open-mouth / gasping visual cue detected.";
            }
          }

          if (smoothStress > 62) {
            signals.push("Elevated facial tension / stress cue (non-diagnostic)");
            detectedCue = "fear";
            conditionState = smoothStress > 78 || smoothMotion > 48 ? "CRITICAL" : "CONCERNING";
            if (conditionState === "CRITICAL" && !criticalType) {
              criticalType = "distress_cue";
              criticalMessage = "Sustained high facial tension / distress cue detected on camera.";
            }
          } else if (smoothMotion > 68) {
            signals.push("High restless head/body movement energy");
            conditionState = conditionState === "CRITICAL" ? "CRITICAL" : "CONCERNING";
          }

          if (eyeClosureSec >= 3.5) {
            signals.push(`Eyes closed continuously for ${eyeClosureSec.toFixed(1)}s`);
            detectedCue = "tired";
            conditionState = eyeClosureSec >= 5.5 ? "CRITICAL" : "CONCERNING";
            if (eyeClosureSec >= 5.5 && !criticalType) {
              criticalType = "prolonged_eye_closure";
              criticalMessage = `Patient eyes remained continuously closed for ${eyeClosureSec.toFixed(1)} seconds.`;
            }
          } else if (blinkRate > 32) {
            signals.push(`Rapid blink rate (${blinkRate}/min)`);
            if (conditionState === "GOOD") conditionState = "CONCERNING";
          }

          if (mlCue === "Discomfort" && mlCueConfidence >= 0.58) {
            signals.push(`Local face model: Discomfort cue (${Math.round(mlCueConfidence * 100)}%)`);
            if (conditionState !== "CRITICAL") conditionState = "CONCERNING";
            if (mlCueConfidence >= 0.72) {
              conditionState = "CRITICAL";
              if (!criticalType) {
                criticalType = "facial_discomfort_ml";
                criticalMessage = "Sustained physical discomfort cue detected by local face monitoring model.";
              }
            }
          } else if (mlCue === "Uneasy" && mlCueConfidence >= 0.55 && conditionState === "GOOD") {
            signals.push(`Local face model: Uneasy cue (${Math.round(mlCueConfidence * 100)}%)`);
            conditionState = "CONCERNING";
          }

          // Instant Auto-SOS after ~2.5s of sustained critical cue (35s cooldown)
          if (criticalType && autoSosEnabledRef.current) {
            if (!abnormalSinceRef.current || abnormalSinceRef.current.type !== criticalType) {
              abnormalSinceRef.current = { type: criticalType, start: now };
            } else if (now - abnormalSinceRef.current.start >= 2500 && now - lastAutoSosRef.current >= 35000) {
              lastAutoSosRef.current = now;
              abnormalSinceRef.current = null;
              onAutoSosRef.current?.({
                triggerType: criticalType,
                message: criticalMessage,
                signals,
                metrics: {
                  mouth_open: Math.round(smoothMouth),
                  breath_motion: Math.round(smoothMotion),
                  stress_cue: Math.round(smoothStress),
                  blink_rate: blinkRate,
                  eye_closure_sec: Number(eyeClosureSec.toFixed(1)),
                },
              });
            }
          } else {
            abnormalSinceRef.current = null;
          }

          if (now - lastTelemetryEmitRef.current > 300) {
            lastTelemetryEmitRef.current = now;
            onTelemetryRef.current?.({
              faceDetected: true,
              trackingConfidence: 0.9,
              mlCue,
              mlCueConfidence: Number(mlCueConfidence.toFixed(3)),
              sweatCue: Math.round(smoothSweat),
              uneasinessCue: Math.round(smoothUneasiness),
              discomfortCue: Math.round(smoothDiscomfort),
              mouthOpenRatio: Math.round(smoothMouth),
              breathMotion: Math.round(smoothMotion),
              stressCue: Math.round(smoothStress),
              blinkRate,
              eyeClosureSec: Number(eyeClosureSec.toFixed(1)),
              conditionState,
              detectedCue,
              signals,
              handDetected: handState.detected,
              handGesture: handState.gesture,
              handGestureLabel: handState.label,
              handHoldPct,
              handModelStatus: handModelStatusRef.current,
              handModelError: handModelErrorRef.current,
            });
          }
        } else {
          // Missing face -> UNCERTAIN, NEVER trigger false SOS (hand gestures still work!)
          abnormalSinceRef.current = null;
          if (now - lastTelemetryEmitRef.current > 350) {
            lastTelemetryEmitRef.current = now;
            onTelemetryRef.current?.({
              faceDetected: false,
              trackingConfidence: 0,
              sweatCue: 0,
              uneasinessCue: 0,
              discomfortCue: 0,
              mouthOpenRatio: 0,
              breathMotion: 0,
              stressCue: 0,
              blinkRate: blinkTimestampsRef.current.length,
              eyeClosureSec: 0,
              conditionState: "UNCERTAIN",
              detectedCue: null,
              signals:
                now - lastFaceSeenRef.current > 2500
                  ? ["No face visible — status set to UNCERTAIN (no false alarm)"]
                  : [],
              handDetected: handState.detected,
              handGesture: handState.gesture,
              handGestureLabel: handState.label,
              handHoldPct,
              handModelStatus: handModelStatusRef.current,
              handModelError: handModelErrorRef.current,
            });
          }
        }
      } catch {
        // Keep tracking resilient on transient frame errors
      }
      animationId = requestAnimationFrame(detect);
    };

    setupCamera().then(() => {
      if (!stopped) detect();
    });

    return () => {
      stopped = true;
      cancelAnimationFrame(animationId);
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
    };
  }, [detector, active]);

  return (
    <>
      {!detector && active && !error && (
        <div className="loading-cam">Loading continuous vision model...</div>
      )}
      {error && <div className="error-cam">{error}</div>}
      <video
        ref={videoRef}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          transform: "scaleX(-1)",
          opacity: active ? 1 : 0,
        }}
        width="640"
        height="480"
        playsInline
        muted
      />
      <canvas
        ref={canvasRef}
        width="640"
        height="480"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: "100%",
          height: "100%",
          transform: "scaleX(-1)",
          opacity: active ? 1 : 0,
          pointerEvents: "none",
        }}
      />
    </>
  );
}
