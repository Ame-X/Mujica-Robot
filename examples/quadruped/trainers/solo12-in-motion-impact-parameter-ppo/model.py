"""Frozen architecture declaration for the in-motion impact actor."""

HIDDEN_SIZES = [64, 64]
ACTIVATION = "tanh"
ACTION_TRANSFORM = "program-controller-parameter-residual"
ACTION_PARAMETERS = [
    "impact-sagittal-capture-gain-seconds",
    "impact-lateral-capture-gain-seconds",
    "impact-yaw-capture-gain-delta-seconds",
    "impact-heading-hold-kp-delta-per-second",
    "impact-duty-factor-delta",
    "impact-frequency-scale-delta",
]
