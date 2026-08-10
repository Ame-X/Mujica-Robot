from __future__ import annotations

import numpy as np

from .controller import Solo12CommandCrawlController


class Solo12MultiRateCommandController:
    """Runtime-scheduled state, command, WBC, and actuator-rate composition.

    The accepted source-grounded Controller remains the WBC implementation.
    Runtime refreshes measured state at 1 kHz, command intent at 50 Hz, and
    the complete model/contact solve at 500 Hz. The actuator head returns the
    most recent bounded torque on every 1 kHz control tick.
    """

    def __init__(self, config, runtime_context):
        self.inner = Solo12CommandCrawlController(config, runtime_context)
        self.action_size = int(
            runtime_context["actionContract"]["size"]
        )

    def reset(self, seed: int) -> None:
        self.inner.reset(seed)
        self.estimated_observation = None
        self.planned_command = np.zeros(3, dtype=np.float64)
        self.cached_action = None
        self.last_estimator_step = -1
        self.last_planner_step = -1
        self.last_wbc_step = -1

    def update_stage(
        self,
        stage_id: str,
        observation,
        time_seconds: float,
        tick,
    ) -> None:
        if stage_id == "state-estimator":
            self.estimated_observation = {
                name: np.asarray(values, dtype=np.float64).copy()
                for name, values in observation.items()
            }
            self.last_estimator_step = int(tick["step"])
            return
        if self.estimated_observation is None:
            raise RuntimeError(
                "Solo12 multi-rate state estimator has not initialized"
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
            "executionArchitecture": "runtime-multi-rate-wbc",
            "lastEstimatorStep": self.last_estimator_step,
            "lastPlannerStep": self.last_planner_step,
            "lastWholeBodyControlStep": self.last_wbc_step,
            "plannedMotionCommand": self.planned_command.tolist(),
        }


def create_controller(config, runtime_context):
    return Solo12MultiRateCommandController(config, runtime_context)
