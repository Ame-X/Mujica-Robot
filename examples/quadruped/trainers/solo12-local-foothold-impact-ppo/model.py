"""Frozen architecture declaration for the local foothold impact actor."""

HIDDEN_SIZES = [64, 64]
ACTIVATION = "tanh"
ACTION_TRANSFORM = "program-controller-parameter-residual"
POLICY_OBSERVATION = "compiled-plus-causal-program-features-v1"
PROGRAM_FEATURES = [
    {
        "name": "planned-support-mask",
        "telemetryField": "locomotionSupportAwareImpactPlannedContacts",
        "size": 4,
        "sampleAgeSteps": 1,
    }
]
ACTION_PARAMETERS = [
    *(
        f"impact-local-sagittal-{leg}-m"
        for leg in ("fl", "fr", "rl", "rr")
    ),
    *(
        f"impact-local-extension-{leg}-m"
        for leg in ("fl", "fr", "rl", "rr")
    ),
]
