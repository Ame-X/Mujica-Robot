from mujica_runtime.training import PPOTrainer


def create_trainer():
    return PPOTrainer(
        hidden_sizes=[32, 32],
        initial_log_std=-2.0,
        action_transform={
            "kind": "program-controller-parameter-residual",
            "parameters": [
                {
                    "name": "capture-sagittal-gain-delta-seconds",
                    "unit": "s",
                    "scale": 0.03,
                    "minimum": -0.08,
                    "maximum": 0.04,
                },
                {
                    "name": "capture-lateral-scale-delta",
                    "unit": "1",
                    "scale": 0.2,
                    "minimum": -0.5,
                    "maximum": 0.5,
                },
            ],
            "residualGate": {
                "kind": "prior-telemetry-mode",
                "allowedModes": ["stand"],
                "requiredRuntimeState": {
                    "recoveryTargetSatisfied": 0
                },
                "entryRampSeconds": 0.04,
            },
        },
    )
