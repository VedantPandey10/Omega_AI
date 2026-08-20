import { useRef, useEffect, useState } from "react";
import * as faceLandmarksDetection from "@tensorflow-models/face-landmarks-detection";
import * as tf from "@tensorflow/tfjs-core";
import "@tensorflow/tfjs-backend-webgl";
import "@tensorflow/tfjs-backend-cpu";
import "@tensorflow/tfjs-converter";

interface FaceTrackerProps {
    onCoords: (x: number, y: number) => void;
    onBlink: () => void;
    active: boolean;
}

export default function FaceTracker({ onCoords, onBlink, active }: FaceTrackerProps) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [detector, setDetector] = useState<faceLandmarksDetection.FaceLandmarksDetector | null>(null);
    const [error, setError] = useState<string | null>(null);

    const lastBlinkTime = useRef<number>(0);
    const onCoordsRef = useRef(onCoords);
    const onBlinkRef = useRef(onBlink);

    useEffect(() => {
        onCoordsRef.current = onCoords;
        onBlinkRef.current = onBlink;
    }, [onCoords, onBlink]);

    useEffect(() => {
        if (!active) return;
        const init = async () => {
            try {
                console.log("Initializing AI...");
                try {
                    await tf.setBackend('webgl');
                } catch (e) {
                    console.warn("WebGL not available, falling back to CPU");
                    await tf.setBackend('cpu');
                }
                await tf.ready();
                console.log("TFJS ready, loading model...");

                const model = faceLandmarksDetection.SupportedModels.MediaPipeFaceMesh;
                const detectorConfig = {
                    runtime: 'tfjs' as const,
                    refineLandmarks: true
                };

                const newDetector = await faceLandmarksDetection.createDetector(model, detectorConfig);
                setDetector(newDetector);
                console.log("AI Detector initialized.");
            } catch (e: any) {
                console.error("Init Error:", e);
                setError(`Failed to start AI: ${e.message || "Unknown error"}`);
            }
        };
        init();
    }, [active]);

    useEffect(() => {
        if (!detector || !active) return;

        let animationId: number;
        let stream: MediaStream | null = null;

        const setupCamera = async () => {
            if (!videoRef.current) return;
            try {
                if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                    throw new Error("Camera API not available. Ensure you are using HTTPS or localhost.");
                }

                console.log("Requesting camera access...");
                stream = await navigator.mediaDevices.getUserMedia({
                    video: {
                        facingMode: "user",
                        width: { ideal: 640 },
                        height: { ideal: 480 }
                    },
                    audio: false,
                });
                console.log("Camera stream obtained.");
                videoRef.current.srcObject = stream;
                await new Promise((resolve) => {
                    if (!videoRef.current) return;
                    videoRef.current.onloadedmetadata = () => {
                        console.log("Camera metadata loaded.");
                        resolve(true);
                    };
                });
                await videoRef.current.play();
                console.log("Camera playing.");
            } catch (e: any) {
                console.error("Camera Error:", e);
                setError(`CAMERA_ERROR: ${e.message || "ACCESS_DENIED"}. Please check permissions and ensure you are on localhost/HTTPS.`);
            }
        };

        const detect = async () => {
            if (!videoRef.current || !canvasRef.current || !detector) return;
            if (videoRef.current.readyState < 2) {
                animationId = requestAnimationFrame(detect);
                return;
            }

            try {
                // Use flipHorizontal: false because we flip the entire container via CSS or individual elements
                // Actually, let's keep it false and handle mirroring in CSS/Canvas for consistency
                const faces = await detector.estimateFaces(videoRef.current, { flipHorizontal: false });
                const ctx = canvasRef.current.getContext("2d");
                if (!ctx) return;

                ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);

                if (faces.length > 0) {
                    const face = faces[0];
                    const nose = face.keypoints[4];

                    const vw = videoRef.current.videoWidth;
                    const vh = videoRef.current.videoHeight;

                    if (vw > 0 && vh > 0) {
                        const normX = nose.x / vw;
                        const normY = nose.y / vh;

                        // Mirrored X for cursor control because video is mirrored
                        const mirroredX = 1 - normX;

                        const ergonomicY = (normY - 0.5) * 1.5 + 0.5 + 0.2;
                        const finalY = Math.max(0, Math.min(1, ergonomicY));

                        onCoordsRef.current(mirroredX, finalY);
                    }

                    const leftUpper = face.keypoints[159];
                    const leftLower = face.keypoints[145];
                    const rightUpper = face.keypoints[386];
                    const rightLower = face.keypoints[374];

                    const leftDist = Math.sqrt(Math.pow(leftUpper.x - leftLower.x, 2) + Math.pow(leftUpper.y - leftLower.y, 2));
                    const rightDist = Math.sqrt(Math.pow(rightUpper.x - rightLower.x, 2) + Math.pow(rightUpper.y - rightLower.y, 2));

                    if (leftDist < 6 || rightDist < 6) {
                        const now = Date.now();
                        if (now - lastBlinkTime.current > 600) {
                            onBlinkRef.current();
                            lastBlinkTime.current = now;
                        }
                    }

                    // Modern Futuristic Cyan & Blue Face Mesh
                    ctx.fillStyle = "rgba(6, 182, 212, 0.85)";
                    face.keypoints.forEach((kp, idx) => {
                        if (idx % 3 === 0) { 
                            ctx.beginPath();
                            ctx.arc(kp.x, kp.y, 1.4, 0, 2 * Math.PI);
                            ctx.fill();
                        }
                    });

                    // Highlight nose pointer source
                    ctx.fillStyle = "#2563eb";
                    ctx.beginPath();
                    ctx.arc(nose.x, nose.y, 4.5, 0, 2 * Math.PI);
                    ctx.fill();
                }
            } catch (e) {
                console.error("Frame detection failed", e);
            }
            animationId = requestAnimationFrame(detect);
        };

        setupCamera().then(() => detect());

        return () => {
            cancelAnimationFrame(animationId);
            if (stream) {
                stream.getTracks().forEach(track => track.stop());
            }
        };
    }, [detector, active]);

    return (
        <>
            {!detector && active && !error && <div className="loading" style={{ position: "absolute", color: "#00f0ff", fontSize: "0.8rem" }}>LOADING AI MODULES...</div>}
            {error && <div className="error" style={{ color: "#ff4b4b", padding: "20px", fontSize: "0.8rem", textAlign: "center" }}>{error}</div>}
            <video
                ref={videoRef}
                style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                    transform: "scaleX(-1)",
                    opacity: active ? 1.0 : 0,
                    transition: "opacity 0.5s ease"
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
                    pointerEvents: "none"
                }}
            />
        </>
    );
}
