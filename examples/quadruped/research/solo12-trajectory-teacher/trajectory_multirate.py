from __future__ import annotations

import numpy as np

from .trajectory_trot import Solo12TrajectoryTrotController


class Solo12MultiRateCommandController:
    """Deterministic multi-rate locomotion with a real state estimator.

    Runtime owns the stage clock.  This implementation keeps command intent
    and contact evidence exact while low-pass filtering continuously measured
    kinematic state before the 500 Hz whole-body controller consumes it.
    """

    filtered_channels = (
        "joint-position",
        "joint-velocity",
        "base-height",
        "base-velocity",
        "imu-angular-velocity",
    )

    def __init__(self, config, runtime_context):
        self.inner = Solo12TrajectoryTrotController(
            config, runtime_context
        )
        self.action_size = int(
            runtime_context["actionContract"]["size"]
        )
        self.estimator_cutoff_hz = float(
            config["trajectoryTrot"]["stateEstimatorCutoffHz"]
        )
        if not 1.0 <= self.estimator_cutoff_hz <= 500.0:
            raise RuntimeError(
                "stateEstimatorCutoffHz must be within [1, 500]"
            )

    def reset(self, seed: int) -> None:
        self.inner.reset(seed)
        self.estimated_observation = None
        self.planned_command = np.zeros(3, dtype=np.float64)
        self.cached_action = None
        self.last_estimator_step = -1
        self.last_estimator_time = None
        self.last_planner_step = -1
        self.last_wbc_step = -1

    @staticmethod
    def _aligned_quaternion(
        previous: np.ndarray, measured: np.ndarray
    ) -> np.ndarray:
        return (
            -measured
            if float(np.dot(previous, measured)) < 0.0
            else measured
        )

    def _update_estimate(
        self, observation, time_seconds: float
    ) -> None:
        measured = {
            name: np.asarray(values, dtype=np.float64).copy()
            for name, values in observation.items()
        }
        if self.estimated_observation is None:
            self.estimated_observation = measured
            self.last_estimator_time = float(time_seconds)
            return
        delta_seconds = max(
            0.0,
            float(time_seconds)
            - float(self.last_estimator_time),
        )
        alpha = float(
            1.0
            - np.exp(
                -2.0
                * np.pi
                * self.estimator_cutoff_hz
                * delta_seconds
            )
        )
        for name in self.filtered_channels:
            previous = self.estimated_observation[name]
            self.estimated_observation[name] = (
                previous + alpha * (measured[name] - previous)
            )
        previous_orientation = self.estimated_observation[
            "base-orientation"
        ]
        measured_orientation = self._aligned_quaternion(
            previous_orientation,
            measured["base-orientation"],
        )
        orientation = (
            previous_orientation
            + alpha
            * (measured_orientation - previous_orientation)
        )
        orientation_norm = float(np.linalg.norm(orientation))
        if orientation_norm <= 1e-12:
            raise RuntimeError(
                "State estimator produced a zero-norm quaternion"
            )
        self.estimated_observation["base-orientation"] = (
            orientation / orientation_norm
        )
        # These are already discrete intent/contact channels. Filtering them
        # would delay task transitions or fabricate support evidence.
        self.estimated_observation["motion-command"] = measured[
            "motion-command"
        ]
        self.estimated_observation["foot-contact-force"] = measured[
            "foot-contact-force"
        ]
        self.last_estimator_time = float(time_seconds)

    def update_stage(
        self,
        stage_id: str,
        observation,
        time_seconds: float,
        tick,
    ) -> None:
        if stage_id == "state-estimator":
            self._update_estimate(observation, time_seconds)
            self.last_estimator_step = int(tick["step"])
            return
        if self.estimated_observation is None:
            raise RuntimeError(
                "Solo12 state estimator has not initialized"
            )
        if stage_id == "command-planner":
            self.planned_command = self.estimated_observation[
                "motion-command"
            ].copy()
            self.last_planner_step = int(tick["step"])
            return
        if stage_id == "whole-body-control":
            wbc_observation = {
                name: values.copy()
                for name, values in self.estimated_observation.items()
            }
            wbc_observation["motion-command"] = (
                self.planned_command.copy()
            )
            self.cached_action = np.asarray(
                self.inner.act(wbc_observation, time_seconds),
                dtype=np.float64,
            ).copy()
            if self.cached_action.shape != (self.action_size,):
                raise RuntimeError(
                    "Solo12 WBC produced the wrong Action shape"
                )
            self.last_wbc_step = int(tick["step"])
            return
        raise RuntimeError(
            f"Unsupported Solo12 multi-rate stage '{stage_id}'"
        )

    def act(self, observation, time_seconds: float):
        if self.cached_action is None:
            raise RuntimeError(
                "Solo12 WBC did not initialize before the actuator head"
            )
        return self.cached_action.copy()

    def telemetry(self):
        return {
            **self.inner.telemetry(),
            "executionArchitecture": "runtime-multi-rate-filtered-wbc",
            "stateEstimatorCutoffHz": self.estimator_cutoff_hz,
            "lastEstimatorStep": self.last_estimator_step,
            "lastPlannerStep": self.last_planner_step,
            "lastWholeBodyControlStep": self.last_wbc_step,
            "plannedMotionCommand": self.planned_command.tolist(),
        }


def create_controller(config, runtime_context):
    return Solo12MultiRateCommandController(config, runtime_context)
