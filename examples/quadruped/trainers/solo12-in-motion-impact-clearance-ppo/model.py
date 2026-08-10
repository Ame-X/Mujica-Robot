"""Frozen architecture declaration for the per-leg clearance actor."""

HIDDEN_SIZES = [64, 64]
ACTIVATION = "tanh"
ACTION_TRANSFORM = "program-controller-parameter-residual"
ACTION_PARAMETERS = [
    "impact-foot-extension-fl-m",
    "impact-foot-extension-fr-m",
    "impact-foot-extension-rl-m",
    "impact-foot-extension-rr-m",
]
