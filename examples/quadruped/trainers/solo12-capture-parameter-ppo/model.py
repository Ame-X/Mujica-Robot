"""Frozen architecture declaration for the low-dimensional capture actor."""

HIDDEN_SIZES = [32, 32]
ACTIVATION = "tanh"
ACTION_TRANSFORM = "program-controller-parameter-residual"
ACTION_PARAMETERS = [
    "capture-sagittal-gain-delta-seconds",
    "capture-lateral-scale-delta",
]
