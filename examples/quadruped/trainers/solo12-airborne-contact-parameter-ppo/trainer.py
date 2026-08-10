from mujica_runtime.training import PPOTrainer


def create_trainer():
    return PPOTrainer(
        hidden_sizes=[64, 64],
        initial_log_std=-2.5,
        action_transform={
            "kind": "program-controller-parameter-residual",
            "parameters": [
                {
                    "name": "running-launch-stance-fraction-delta",
                    "unit": "1",
                    "scale": 0.02,
                    "minimum": -0.06,
                    "maximum": 0.06,
                    "maximumRatePerSecond": 0.2,
                },
                {
                    "name": "running-landing-clearance-delta-m",
                    "unit": "m",
                    "scale": 0.001,
                    "minimum": -0.003,
                    "maximum": 0.003,
                    "maximumRatePerSecond": 0.01,
                },
                {
                    "name": (
                        "braking-sagittal-capture-gain-delta-seconds"
                    ),
                    "unit": "s",
                    "scale": 0.01,
                    "minimum": -0.03,
                    "maximum": 0.03,
                    "maximumRatePerSecond": 0.1,
                },
                {
                    "name": "braking-lateral-capture-gain-seconds",
                    "unit": "s",
                    "scale": 0.02,
                    "minimum": 0.0,
                    "maximum": 0.08,
                    "maximumRatePerSecond": 0.2,
                },
            ],
            "residualGate": {
                "kind": "prior-telemetry-mode",
                "allowedModes": ["locomotion"],
                "requiredTelemetry": {
                    "locomotionMotionProfile": "cruise",
                },
                "minimumTelemetry": {
                    "locomotionFlightAuthority": 0.8,
                },
                "maximumTelemetry": {
                    "locomotionStabilityOverride": 0.2,
                    "locomotionBrakingActivation": 0.01,
                },
                "additionalRoutes": [
                    {
                        "allowedModes": ["locomotion"],
                        "minimumTelemetry": {
                            "locomotionPolicyDecelerationAuthority": 0.5
                        },
                        "maximumTelemetry": {
                            "locomotionStabilityOverride": 0.2
                        },
                    }
                ],
                "entryRampSeconds": 0.08,
            },
        },
    )
