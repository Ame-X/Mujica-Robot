from mujica_runtime.training import PPOTrainer


def create_trainer():
    parameters = []
    for leg in ("fl", "fr", "rl", "rr"):
        parameters.append(
            {
                "name": f"impact-local-sagittal-{leg}-m",
                "unit": "m",
                "scale": 0.003,
                "minimum": -0.012,
                "maximum": 0.012,
                "maximumRatePerSecond": 0.06,
            }
        )
    for leg in ("fl", "fr", "rl", "rr"):
        parameters.append(
            {
                "name": f"impact-local-extension-{leg}-m",
                "unit": "m",
                "scale": 0.003,
                "minimum": -0.006,
                "maximum": 0.010,
                "maximumRatePerSecond": 0.06,
            }
        )
    return PPOTrainer(
        hidden_sizes=[64, 64],
        initial_log_std=-2.5,
        program_features=[
            {
                "name": "planned-support-mask",
                "telemetryField": (
                    "locomotionSupportAwareImpactPlannedContacts"
                ),
                "size": 4,
                "minimum": 0,
                "maximum": 1,
                "default": [0, 0, 0, 0],
                "sampleAgeSteps": 1,
                "normalization": "identity",
            }
        ],
        action_transform={
            "kind": "program-controller-parameter-residual",
            "parameters": parameters,
            "residualGate": {
                "kind": "prior-telemetry-mode",
                "allowedModes": ["locomotion"],
                "requiredRuntimeState": {
                    "missionDisturbanceActive": 1
                },
                "minimumTelemetry": {
                    "locomotionStabilityOverride": 0.03
                },
                "maximumTelemetry": {
                    "locomotionBrakingActivation": 0.01
                },
                "additionalRoutes": [
                    {
                        "allowedModes": ["locomotion"],
                        "requiredRuntimeState": {
                            "missionRecoveryActive": 1
                        },
                        "minimumTelemetry": {
                            "locomotionStabilityOverride": 0.03
                        },
                        "maximumTelemetry": {
                            "locomotionBrakingActivation": 0.01
                        }
                    }
                ],
                "entryRampSeconds": 0.04
            }
        }
    )
