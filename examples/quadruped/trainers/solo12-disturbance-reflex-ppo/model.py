"""Frozen architecture declaration for the Solo12 disturbance reflex actor."""

HIDDEN_SIZES = [64, 64]
ACTIVATION = "tanh"
ACTION_TRANSFORM = "program-controller-residual"
