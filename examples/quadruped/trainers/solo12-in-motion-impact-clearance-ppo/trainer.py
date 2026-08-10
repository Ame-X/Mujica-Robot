from mujica_runtime.training import PPOTrainer


def create_trainer():
    return PPOTrainer(
        hidden_sizes=[64, 64],
        initial_log_std=-2.5,
        action_transform={
            "kind": "program-controller-parameter-residual",
            "parameters": [
                {
                    "name": f"impact-foot-extension-{leg}-m",
                    "unit": "m",
                    "scale": 0.003,
                    "minimum": -0.008,
                    "maximum": 0.012,
                    "maximumRatePerSecond": 0.08,
                }
                for leg in ("fl", "fr", "rl", "rr")
            ],
            "residualGate": {
                "kind": "prior-telemetry-mode",
                "allowedModes": ["locomotion"],
                "requiredRuntimeState": {
                    "missionDisturbanceActive": 1
                },
                "minimumTelemetry": {
                    "locomotionStabilityOverride": 0.05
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
                            "locomotionStabilityOverride": 0.05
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
