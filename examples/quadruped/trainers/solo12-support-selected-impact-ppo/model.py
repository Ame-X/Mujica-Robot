"""Frozen architecture declaration for the Program-selected impact actor."""

HIDDEN_SIZES = [48, 48]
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
    "impact-support-selected-sagittal-m",
    "impact-support-selected-extension-m",
]
