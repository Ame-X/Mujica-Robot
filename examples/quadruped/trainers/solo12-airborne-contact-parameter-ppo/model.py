"""Frozen architecture declaration for the airborne contact-timing actor."""

HIDDEN_SIZES = [64, 64]
ACTIVATION = "tanh"
ACTION_TRANSFORM = "program-controller-parameter-residual"
ACTION_PARAMETERS = [
    "running-launch-stance-fraction-delta",
    "running-landing-clearance-delta-m",
    "braking-sagittal-capture-gain-delta-seconds",
    "braking-lateral-capture-gain-seconds",
]
