"""Normalized geometric facial landmark features compatible with FaceTracker.tsx (478 MediaPipe pts).

All distances are normalized by face height (#10 forehead to #152 chin) or face width
(#234 left cheek to #454 right cheek) so features are scale- and position-invariant.
"""

from __future__ import annotations

import math
from typing import Sequence, Tuple

FEATURE_NAMES = [
    # Eyes (EAR & blink/squint cues — AU43/AU7)
    "left_eye_open",
    "right_eye_open",
    "eye_open_avg",
    "eye_open_asym",
    "left_eye_width",
    "right_eye_width",
    "left_eye_ear",
    "right_eye_ear",
    # Brows (furrow/raise/lower — AU1/AU2/AU4)
    "brow_inner_gap",
    "left_brow_eye_gap",
    "right_brow_eye_gap",
    "brow_eye_gap_avg",
    "brow_eye_gap_asym",
    "left_brow_inner_height",
    "right_brow_inner_height",
    "left_brow_outer_height",
    "right_brow_outer_height",
    "brow_slope_avg",
    # Mouth & lips (open/smile/frown/grimace — AU12/AU15/AU20/AU25/AU26)
    "mouth_inner_open",
    "mouth_outer_open",
    "mouth_width",
    "mouth_aspect_ratio",
    "mouth_corner_drop_left",
    "mouth_corner_drop_right",
    "mouth_corner_drop_avg",
    "mouth_corner_asym",
    "upper_lip_to_nose",
    "lower_lip_to_chin",
    # Nose / cheek / jaw (AU6/AU9/AU10)
    "nostril_width",
    "left_cheek_eye_dist",
    "right_cheek_eye_dist",
    "cheek_eye_dist_avg",
    "jaw_width_ratio",
    "face_aspect_ratio",
    # Pose proxies (yaw/pitch/roll)
    "yaw_proxy",
    "pitch_proxy",
    "eye_tilt",
]


def _pt(lm: Sequence, idx: int) -> Tuple[float, float]:
    p = lm[idx]
    if hasattr(p, "x"):
        return float(p.x), float(p.y)
    return float(p[0]), float(p[1])


def _dist(a: Tuple[float, float], b: Tuple[float, float]) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


def extract_landmark_features(landmarks: Sequence) -> list[float]:
    """Return a 37-element normalized feature vector from MediaPipe 468/478 landmarks."""
    forehead = _pt(landmarks, 10)
    chin = _pt(landmarks, 152)
    l_cheek_edge = _pt(landmarks, 234)
    r_cheek_edge = _pt(landmarks, 454)
    nose_tip = _pt(landmarks, 4)
    nose_base = _pt(landmarks, 2)

    fh = max(1e-5, _dist(forehead, chin))
    fw = max(1e-5, _dist(l_cheek_edge, r_cheek_edge))

    # Eyes
    l_eye_top, l_eye_bot = _pt(landmarks, 159), _pt(landmarks, 145)
    r_eye_top, r_eye_bot = _pt(landmarks, 386), _pt(landmarks, 374)
    l_eye_in, l_eye_out = _pt(landmarks, 133), _pt(landmarks, 33)
    r_eye_in, r_eye_out = _pt(landmarks, 362), _pt(landmarks, 263)

    l_eye_h = _dist(l_eye_top, l_eye_bot)
    r_eye_h = _dist(r_eye_top, r_eye_bot)
    l_eye_w = max(1e-5, _dist(l_eye_in, l_eye_out))
    r_eye_w = max(1e-5, _dist(r_eye_in, r_eye_out))
    l_eye_open = l_eye_h / fh
    r_eye_open = r_eye_h / fh

    # Brows
    l_brow_in, r_brow_in = _pt(landmarks, 107), _pt(landmarks, 336)
    l_brow_mid, r_brow_mid = _pt(landmarks, 70), _pt(landmarks, 300)
    l_brow_out, r_brow_out = _pt(landmarks, 46), _pt(landmarks, 276)

    brow_inner_gap = _dist(l_brow_in, r_brow_in) / fw
    l_brow_eye = _dist(l_brow_mid, l_eye_top) / fh
    r_brow_eye = _dist(r_brow_mid, r_eye_top) / fh
    l_brow_in_h = _dist(l_brow_in, l_eye_in) / fh
    r_brow_in_h = _dist(r_brow_in, r_eye_in) / fh
    l_brow_out_h = _dist(l_brow_out, l_eye_out) / fh
    r_brow_out_h = _dist(r_brow_out, r_eye_out) / fh
    l_brow_slope = (l_brow_in[1] - l_brow_out[1]) / fh
    r_brow_slope = (r_brow_in[1] - r_brow_out[1]) / fh

    # Mouth & lips
    lip_in_top, lip_in_bot = _pt(landmarks, 13), _pt(landmarks, 14)
    lip_out_top, lip_out_bot = _pt(landmarks, 0), _pt(landmarks, 17)
    l_corner, r_corner = _pt(landmarks, 61), _pt(landmarks, 291)
    mouth_center_y = (lip_in_top[1] + lip_in_bot[1]) * 0.5

    mouth_in_open = _dist(lip_in_top, lip_in_bot) / fh
    mouth_out_open = _dist(lip_out_top, lip_out_bot) / fh
    mouth_w = max(1e-5, _dist(l_corner, r_corner))
    mouth_w_norm = mouth_w / fw
    mouth_ar = _dist(lip_in_top, lip_in_bot) / mouth_w

    # Positive = corners BELOW center (frown/discomfort); Negative = corners ABOVE (smile)
    l_drop = (l_corner[1] - mouth_center_y) / fh
    r_drop = (r_corner[1] - mouth_center_y) / fh

    upper_lip_nose = _dist(lip_out_top, nose_base) / fh
    lower_lip_chin = _dist(lip_out_bot, chin) / fh

    # Nose, cheeks, jaw
    nostril_w = _dist(_pt(landmarks, 98), _pt(landmarks, 327)) / fw
    l_cheek_eye = _dist(_pt(landmarks, 50), l_eye_bot) / fh
    r_cheek_eye = _dist(_pt(landmarks, 280), r_eye_bot) / fh
    jaw_w = _dist(_pt(landmarks, 172), _pt(landmarks, 397)) / fw

    # Pose proxies
    cheek_mid_x = (l_cheek_edge[0] + r_cheek_edge[0]) * 0.5
    cheek_mid_y = (l_cheek_edge[1] + r_cheek_edge[1]) * 0.5
    yaw_proxy = (nose_tip[0] - cheek_mid_x) / fw
    pitch_proxy = (nose_tip[1] - cheek_mid_y) / fh
    eye_tilt = (r_eye_out[1] - l_eye_out[1]) / fw

    return [
        l_eye_open,
        r_eye_open,
        (l_eye_open + r_eye_open) * 0.5,
        abs(l_eye_open - r_eye_open),
        l_eye_w / fw,
        r_eye_w / fw,
        l_eye_h / l_eye_w,
        r_eye_h / r_eye_w,
        brow_inner_gap,
        l_brow_eye,
        r_brow_eye,
        (l_brow_eye + r_brow_eye) * 0.5,
        abs(l_brow_eye - r_brow_eye),
        l_brow_in_h,
        r_brow_in_h,
        l_brow_out_h,
        r_brow_out_h,
        (l_brow_slope + r_brow_slope) * 0.5,
        mouth_in_open,
        mouth_out_open,
        mouth_w_norm,
        mouth_ar,
        l_drop,
        r_drop,
        (l_drop + r_drop) * 0.5,
        abs(l_drop - r_drop),
        upper_lip_nose,
        lower_lip_chin,
        nostril_w,
        l_cheek_eye,
        r_cheek_eye,
        (l_cheek_eye + r_cheek_eye) * 0.5,
        jaw_w,
        fw / fh,
        yaw_proxy,
        pitch_proxy,
        eye_tilt,
    ]
