from mujica_runtime.training import PPOTrainer


def create_trainer():
    return PPOTrainer(
        hidden_sizes=[64, 64],
        initial_log_std=-2.5,
        action_transform={
            "kind": "program-controller-parameter-residual",
            "parameters": [
                {
                    "name": "impact-sagittal-capture-gain-seconds",
                    "unit": "s",
                    "scale": 0.02,
                    "minimum": 0.0,
                    "maximum": 0.08,
                    "maximumRatePerSecond": 0.2,
                },
                {
                    "name": "impact-lateral-capture-gain-seconds",
                    "unit": "s",
                    "scale": 0.02,
                    "minimum": 0.0,
                    "maximum": 0.08,
                    "maximumRatePerSecond": 0.2,
                },
                {
                    "name": "impact-yaw-capture-gain-delta-seconds",
                    "unit": "s",
                    "scale": 0.1,
                    "minimum": -0.2,
                    "maximum": 0.4,
                    "maximumRatePerSecond": 1.0,
                },
                {
                    "name": "impact-heading-hold-kp-delta-per-second",
                    "unit": "1/s",
                    "scale": 0.5,
                    "minimum": -0.5,
                    "maximum": 1.5,
                    "maximumRatePerSecond": 5.0,
                },
                {
                    "name": "impact-duty-factor-delta",
                    "unit": "1",
                    "scale": 0.025,
                    "minimum": -0.03,
                    "maximum": 0.08,
                    "maximumRatePerSecond": 0.4,
                },
                {
                    "name": "impact-frequency-scale-delta",
                    "unit": "1",
                    "scale": 0.05,
                    "minimum": -0.15,
                    "maximum": 0.1,
                    "maximumRatePerSecond": 0.5,
                },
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
                "entryRampSeconds": 0.04,
            },
        },
    )
