export type HandGestureName =
  | "open_palm"
  | "thumbs_up"
  | "thumbs_down"
  | "index_finger"
  | "closed_fist"
  | "two_fingers";

export interface HandKeypoint {
  x: number;
  y: number;
  z?: number;
  name?: string;
}

export interface ClassifiedGesture {
  gesture: HandGestureName;
  confidence: number;
  label: string;
}

const GESTURE_LABELS: Record<HandGestureName, string> = {
  open_palm: "Open Palm",
  thumbs_up: "Thumbs Up",
  thumbs_down: "Thumbs Down",
  index_finger: "Index Finger",
  closed_fist: "Closed Fist",
  two_fingers: "Two Fingers",
};

// MediaPipe Hands bone connections for rendering the live skeleton overlay
export const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8],       // Index
  [0, 9], [9, 10], [10, 11], [11, 12],  // Middle
  [0, 13], [13, 14], [14, 15], [15, 16],// Ring
  [0, 17], [17, 18], [18, 19], [19, 20],// Pinky
  [5, 9], [9, 13], [13, 17],            // Palm arch
];

const dist2d = (a: HandKeypoint, b: HandKeypoint) =>
  Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Scale-invariant geometric classifier over the 21 MediaPipe Hands landmarks.
 * Works regardless of distance from camera or left/right hand orientation.
 */
export function classifyHandGesture(keypoints: HandKeypoint[]): ClassifiedGesture | null {
  if (!keypoints || keypoints.length < 21) return null;

  const wrist = keypoints[0];
  const indexMcp = keypoints[5];
  const middleMcp = keypoints[9];
  const pinkyMcp = keypoints[17];

  const palmSize = Math.max(10, dist2d(wrist, middleMcp));

  const isFingerExtended = (tipIdx: number, pipIdx: number, mcpIdx: number) => {
    const dTip = dist2d(keypoints[tipIdx], wrist);
    const dPip = dist2d(keypoints[pipIdx], wrist);
    const dMcp = dist2d(keypoints[mcpIdx], wrist);
    return dTip > dPip * 1.1 && dTip > dMcp * 1.25;
  };

  const isFingerCurled = (tipIdx: number, pipIdx: number) =>
    dist2d(keypoints[tipIdx], wrist) < dist2d(keypoints[pipIdx], wrist) * 1.06;

  const indexExt = isFingerExtended(8, 6, 5);
  const middleExt = isFingerExtended(12, 10, 9);
  const ringExt = isFingerExtended(16, 14, 13);
  const pinkyExt = isFingerExtended(20, 18, 17);

  const indexCurled = isFingerCurled(8, 6);
  const middleCurled = isFingerCurled(12, 10);
  const ringCurled = isFingerCurled(16, 14);
  const pinkyCurled = isFingerCurled(20, 18);

  const thumbTip = keypoints[4];
  const thumbIp = keypoints[3];
  const thumbMcp = keypoints[2];
  const thumbSpreadFromPalm = dist2d(thumbTip, indexMcp) > palmSize * 0.48;
  const thumbFarFromPinky = dist2d(thumbTip, pinkyMcp) > dist2d(thumbIp, pinkyMcp) * 1.04;
  const thumbExtended = thumbSpreadFromPalm && thumbFarFromPinky;

  const allFourCurled = indexCurled && middleCurled && ringCurled && pinkyCurled;

  // 1. Open Palm (all 4 fingers extended)
  if (indexExt && middleExt && ringExt && pinkyExt && thumbSpreadFromPalm) {
    return { gesture: "open_palm", confidence: 0.94, label: GESTURE_LABELS.open_palm };
  }

  // 2. Two Fingers / Peace (index + middle extended, ring + pinky curled)
  if (indexExt && middleExt && ringCurled && pinkyCurled) {
    return { gesture: "two_fingers", confidence: 0.92, label: GESTURE_LABELS.two_fingers };
  }

  // 3. Index Finger (only index extended)
  if (indexExt && middleCurled && ringCurled && pinkyCurled) {
    return { gesture: "index_finger", confidence: 0.92, label: GESTURE_LABELS.index_finger };
  }

  // 4. Thumbs Up / Thumbs Down (4 fingers curled, thumb clearly pointing vertically)
  if (allFourCurled) {
    const thumbDy = thumbTip.y - thumbMcp.y;
    const verticalOffset = Math.abs(thumbDy);
    if (verticalOffset > palmSize * 0.28 && thumbSpreadFromPalm) {
      if (thumbDy < 0) {
        return { gesture: "thumbs_up", confidence: 0.9, label: GESTURE_LABELS.thumbs_up };
      }
      return { gesture: "thumbs_down", confidence: 0.9, label: GESTURE_LABELS.thumbs_down };
    }
    // 5. Closed Fist (4 fingers curled and thumb tucked)
    if (!thumbExtended || verticalOffset <= palmSize * 0.28) {
      return { gesture: "closed_fist", confidence: 0.88, label: GESTURE_LABELS.closed_fist };
    }
  }

  return null;
}
