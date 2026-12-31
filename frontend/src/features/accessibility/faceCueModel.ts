/**
 * Pure client-side inference for Omega AI's trained RAF-DB face-cue MLP (`omega-face-cue-v1.0.0`).
 * Zero Gemini / OpenAI / backend calls — runs in < 0.1 ms per frame inside the browser.
 *
 * Feature ordering matches `ml/face/features.py` (37 normalized geometric ratios) 1-to-1.
 */

import modelJson from "./omegaFaceCueModel.json";

export type FaceCueClass = "Calm" | "Uneasy" | "Discomfort";

interface MlpLayer {
  weights: number[][]; // shape: [in_dim, out_dim]
  biases: number[];    // shape: [out_dim]
}

interface ExportedMlp {
  classes: FaceCueClass[];
  scaler_mean: number[];
  scaler_scale: number[];
  layers: MlpLayer[];
}

const MODEL = modelJson as ExportedMlp;

type Keypoint = { x: number; y: number };

const dist = (a: Keypoint, b: Keypoint) => Math.hypot(a.x - b.x, a.y - b.y);

export function extractFaceFeatures(kp: Keypoint[]): number[] {
  const forehead = kp[10];
  const chin = kp[152];
  const lCheekEdge = kp[234];
  const rCheekEdge = kp[454];
  const noseTip = kp[4];
  const noseBase = kp[2];

  const fh = Math.max(1e-5, dist(forehead, chin));
  const fw = Math.max(1e-5, dist(lCheekEdge, rCheekEdge));

  // Eyes
  const lEyeTop = kp[159], lEyeBot = kp[145];
  const rEyeTop = kp[386], rEyeBot = kp[374];
  const lEyeIn = kp[133], lEyeOut = kp[33];
  const rEyeIn = kp[362], rEyeOut = kp[263];

  const lEyeH = dist(lEyeTop, lEyeBot);
  const rEyeH = dist(rEyeTop, rEyeBot);
  const lEyeW = Math.max(1e-5, dist(lEyeIn, lEyeOut));
  const rEyeW = Math.max(1e-5, dist(rEyeIn, rEyeOut));
  const lEyeOpen = lEyeH / fh;
  const rEyeOpen = rEyeH / fh;

  // Brows
  const lBrowIn = kp[107], rBrowIn = kp[336];
  const lBrowMid = kp[70], rBrowMid = kp[300];
  const lBrowOut = kp[46], rBrowOut = kp[276];

  const browInnerGap = dist(lBrowIn, rBrowIn) / fw;
  const lBrowEye = dist(lBrowMid, lEyeTop) / fh;
  const rBrowEye = dist(rBrowMid, rEyeTop) / fh;
  const lBrowInH = dist(lBrowIn, lEyeIn) / fh;
  const rBrowInH = dist(rBrowIn, rEyeIn) / fh;
  const lBrowOutH = dist(lBrowOut, lEyeOut) / fh;
  const rBrowOutH = dist(rBrowOut, rEyeOut) / fh;
  const lBrowSlope = (lBrowIn.y - lBrowOut.y) / fh;
  const rBrowSlope = (rBrowIn.y - rBrowOut.y) / fh;

  // Mouth & lips
  const lipInTop = kp[13], lipInBot = kp[14];
  const lipOutTop = kp[0], lipOutBot = kp[17];
  const lCorner = kp[61], rCorner = kp[291];
  const mouthCenterY = (lipInTop.y + lipInBot.y) * 0.5;

  const mouthInOpen = dist(lipInTop, lipInBot) / fh;
  const mouthOutOpen = dist(lipOutTop, lipOutBot) / fh;
  const mouthW = Math.max(1e-5, dist(lCorner, rCorner));
  const mouthWNorm = mouthW / fw;
  const mouthAr = dist(lipInTop, lipInBot) / mouthW;

  const lDrop = (lCorner.y - mouthCenterY) / fh;
  const rDrop = (rCorner.y - mouthCenterY) / fh;
  const upperLipNose = dist(lipOutTop, noseBase) / fh;
  const lowerLipChin = dist(lipOutBot, chin) / fh;

  // Nose, cheeks, jaw
  const nostrilW = dist(kp[98], kp[327]) / fw;
  const lCheekEye = dist(kp[50], lEyeBot) / fh;
  const rCheekEye = dist(kp[280], rEyeBot) / fh;
  const jawW = dist(kp[172], kp[397]) / fw;

  // Pose proxies
  const cheekMidX = (lCheekEdge.x + rCheekEdge.x) * 0.5;
  const cheekMidY = (lCheekEdge.y + rCheekEdge.y) * 0.5;
  const yawProxy = (noseTip.x - cheekMidX) / fw;
  const pitchProxy = (noseTip.y - cheekMidY) / fh;
  const eyeTilt = (rEyeOut.y - lEyeOut.y) / fw;

  return [
    lEyeOpen,
    rEyeOpen,
    (lEyeOpen + rEyeOpen) * 0.5,
    Math.abs(lEyeOpen - rEyeOpen),
    lEyeW / fw,
    rEyeW / fw,
    lEyeH / lEyeW,
    rEyeH / rEyeW,
    browInnerGap,
    lBrowEye,
    rBrowEye,
    (lBrowEye + rBrowEye) * 0.5,
    Math.abs(lBrowEye - rBrowEye),
    lBrowInH,
    rBrowInH,
    lBrowOutH,
    rBrowOutH,
    (lBrowSlope + rBrowSlope) * 0.5,
    mouthInOpen,
    mouthOutOpen,
    mouthWNorm,
    mouthAr,
    lDrop,
    rDrop,
    (lDrop + rDrop) * 0.5,
    Math.abs(lDrop - rDrop),
    upperLipNose,
    lowerLipChin,
    nostrilW,
    lCheekEye,
    rCheekEye,
    (lCheekEye + rCheekEye) * 0.5,
    jawW,
    fw / fh,
    yawProxy,
    pitchProxy,
    eyeTilt,
  ];
}

export interface FaceCuePrediction {
  label: FaceCueClass;
  confidence: number;
  probabilities: Record<FaceCueClass, number>;
}

export function predictFaceCue(kp: Keypoint[]): FaceCuePrediction {
  const raw = extractFaceFeatures(kp);
  let act = raw.map((val, i) => (val - MODEL.scaler_mean[i]) / (MODEL.scaler_scale[i] || 1));

  for (let l = 0; l < MODEL.layers.length; l++) {
    const { weights, biases } = MODEL.layers[l];
    const outDim = biases.length;
    const next = new Array<number>(outDim);
    const isLast = l === MODEL.layers.length - 1;
    for (let j = 0; j < outDim; j++) {
      let sum = biases[j];
      for (let i = 0; i < act.length; i++) {
        sum += act[i] * weights[i][j];
      }
      next[j] = isLast ? sum : Math.max(0, sum); // ReLU hidden layers
    }
    act = next;
  }

  // Numerically stable softmax
  const maxLogit = Math.max(...act);
  const exps = act.map((v) => Math.exp(v - maxLogit));
  const denom = exps.reduce((a, b) => a + b, 0) || 1;
  const probs = exps.map((e) => e / denom);

  let bestIdx = 0;
  for (let i = 1; i < probs.length; i++) {
    if (probs[i] > probs[bestIdx]) bestIdx = i;
  }

  return {
    label: MODEL.classes[bestIdx],
    confidence: probs[bestIdx],
    probabilities: {
      Calm: probs[MODEL.classes.indexOf("Calm")] ?? 0,
      Uneasy: probs[MODEL.classes.indexOf("Uneasy")] ?? 0,
      Discomfort: probs[MODEL.classes.indexOf("Discomfort")] ?? 0,
    },
  };
}
