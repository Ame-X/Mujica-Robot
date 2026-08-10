from __future__ import annotations

import numpy as np

from .motion_profile import MinimumJerkVelocityProfile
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
        profile = config["motionProfile"]
        self.motion_profile_name = str(profile["name"])
        self.command_acceleration_limit = np.asarray(
            config["commandAccelerationLimitPerSecond"],
            dtype=np.float64,
        )
        self.command_deceleration_limit = np.asarray(
            config["commandDecelerationLimitPerSecond"],
            dtype=np.float64,
        )
        self.disturbance_deceleration_limit = np.asarray(
            config["disturbanceDecelerationLimitPerSecond"],
            dtype=np.float64,
        )
        self.command_jerk_limit = np.asarray(
            profile["commandJerkLimitPerSecondSquared"],
            dtype=np.float64,
        )
        self.disturbance_jerk_limit = np.asarray(
            profile["disturbanceJerkLimitPerSecondSquared"],
            dtype=np.float64,
        )
        self.disturbance_braking_tilt_threshold = float(
            config["disturbanceBrakingTiltThresholdRad"]
        )
        self.disturbance_braking_planar_speed_threshold = float(
            profile["disturbanceBrakingPlanarSpeedThresholdMps"]
        )
        self.disturbance_braking_yaw_rate_threshold = float(
            profile["disturbanceBrakingYawRateThresholdRadPerSec"]
        )
        if (
            self.command_jerk_limit.shape != (3,)
            or self.disturbance_jerk_limit.shape != (3,)
            or np.any(self.command_jerk_limit <= 0.0)
            or np.any(
                self.disturbance_jerk_limit
                < self.command_jerk_limit
            )
            or self.disturbance_braking_planar_speed_threshold <= 0.0
            or self.disturbance_braking_yaw_rate_threshold <= 0.0
        ):
            raise RuntimeError(
                "Motion profile jerk limits must contain three positive "
                "rates with disturbance braking no slower than commands"
            )
        self.motion_profile = MinimumJerkVelocityProfile(
            3,
            float(profile["minimumDurationSeconds"]),
        )
        if not 1.0 <= self.estimator_cutoff_hz <= 500.0:
            raise RuntimeError(
                "stateEstimatorCutoffHz must be within [1, 500]"
            )

    def reset(self, seed: int) -> None:
        self.inner.reset(seed)
        self.estimated_observation = None
        self.planned_command = np.zeros(3, dtype=np.float64)
        self.motion_reference = np.zeros(3, dtype=np.float64)
        self.motion_reference_acceleration = np.zeros(
            3, dtype=np.float64
        )
        self.motion_reference_jerk = np.zeros(3, dtype=np.float64)
        self.motion_profile.reset()
        self.motion_profile_state = "stand"
        self.motion_profile_constraint = "command"
        self.motion_profile_constraint_reason = "none"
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
            next_command = self.estimated_observation[
                "motion-command"
            ].copy()
            current = self.motion_profile.sample(time_seconds)
            command_changed = not np.array_equal(
                next_command, self.planned_command
            )
            reversing = next_command * current < 0.0
            reducing = np.abs(next_command) < np.abs(current)
            braking = reversing | reducing
            stopping = bool(
                np.any(braking & (np.abs(next_command) <= 1e-9))
            )
            orientation = self.estimated_observation[
                "base-orientation"
            ]
            _, orientation_x, orientation_y, _ = orientation
            body_tilt = float(
                np.arccos(
                    np.clip(
                        1.0
                        - 2.0
                        * (
                            orientation_x * orientation_x
                            + orientation_y * orientation_y
                        ),
                        -1.0,
                        1.0,
                    )
                )
            )
            base_velocity = self.estimated_observation["base-velocity"]
            planar_speed = float(np.linalg.norm(base_velocity[:2]))
            yaw_rate = abs(float(base_velocity[5]))
            disturbance_reasons = []
            if body_tilt >= self.disturbance_braking_tilt_threshold:
                disturbance_reasons.append("body-tilt")
            if (
                planar_speed
                >= self.disturbance_braking_planar_speed_threshold
            ):
                disturbance_reasons.append("planar-speed")
            if yaw_rate >= self.disturbance_braking_yaw_rate_threshold:
                disturbance_reasons.append("yaw-rate")
            disturbance_braking = bool(
                stopping
                and (
                    disturbance_reasons
                    or (
                        self.motion_profile_constraint
                        == "disturbance-braking"
                        and self.motion_profile.active
                    )
                )
            )
            upgrade_to_disturbance = bool(
                disturbance_braking
                and self.motion_profile_constraint
                != "disturbance-braking"
            )
            if command_changed or upgrade_to_disturbance:
                acceleration_limit = np.where(
                    braking,
                    self.command_deceleration_limit,
                    self.command_acceleration_limit,
                )
                jerk_limit = self.command_jerk_limit
                if disturbance_braking:
                    acceleration_limit = np.where(
                        braking,
                        self.disturbance_deceleration_limit,
                        acceleration_limit,
                    )
                    jerk_limit = self.disturbance_jerk_limit
                    self.motion_profile_constraint = (
                        "disturbance-braking"
                    )
                    self.motion_profile_constraint_reason = (
                        "+".join(disturbance_reasons)
                        if disturbance_reasons
                        else "latched"
                    )
                else:
                    self.motion_profile_constraint = (
                        "braking" if np.any(braking) else "command"
                    )
                    self.motion_profile_constraint_reason = (
                        "command-transition"
                    )
                previous_speed = float(
                    np.linalg.norm(current[:2])
                )
                next_speed = float(
                    np.linalg.norm(next_command[:2])
                )
                if next_speed <= 1e-9:
                    state = "brake"
                elif previous_speed <= 1e-9:
                    state = "launch"
                elif next_speed > previous_speed + 1e-9:
                    state = "accelerate"
                elif next_speed < previous_speed - 1e-9:
                    state = "decelerate"
                else:
                    state = "redirect"
                self.planned_command = next_command
                self.motion_profile.plan(
                    next_command,
                    time_seconds,
                    acceleration_limit,
                    jerk_limit,
                )
                self.motion_profile_state = state
            self.last_planner_step = int(tick["step"])
            return
        if stage_id == "whole-body-control":
            self.motion_reference = self.motion_profile.sample(
                time_seconds
            )
            self.motion_reference_acceleration = (
                self.motion_profile.acceleration.copy()
            )
            self.motion_reference_jerk = (
                self.motion_profile.jerk.copy()
            )
            if not self.motion_profile.active:
                self.motion_profile_state = (
                    "stand"
                    if np.max(np.abs(self.motion_reference)) <= 1e-9
                    else "cruise"
                )
            wbc_observation = {
                name: values.copy()
                for name, values in self.estimated_observation.items()
            }
            wbc_observation["motion-command"] = (
                self.motion_reference.copy()
            )
            # Preserve planner semantics inside the composed controller.  The
            # public Observation contract still carries only numeric plant and
            # task channels; these private fields let the inner locomotion
            # controller distinguish an ordinary commanded deceleration from
            # a disturbance-triggered stop.  Treating both as the same gait
            # transition destabilizes the later resume even when the velocity
            # reference itself is identical.
            wbc_observation["_motion-profile-state"] = (
                self.motion_profile_state
            )
            wbc_observation["_motion-profile-constraint"] = (
                self.motion_profile_constraint
            )
            wbc_observation["_motion-profile-constraint-reason"] = (
                self.motion_profile_constraint_reason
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

    def set_policy_parameter_residual(self, residual) -> None:
        self.inner.set_policy_parameter_residual(residual)

    def set_runtime_state(self, state) -> None:
        self.inner.set_runtime_state(state)

    def telemetry(self):
        return {
            **self.inner.telemetry(),
            "executionArchitecture": "runtime-multi-rate-filtered-wbc",
            "stateEstimatorCutoffHz": self.estimator_cutoff_hz,
            "lastEstimatorStep": self.last_estimator_step,
            "lastPlannerStep": self.last_planner_step,
            "lastWholeBodyControlStep": self.last_wbc_step,
            "plannedMotionCommand": self.planned_command.tolist(),
            "motionIntentCommand": self.planned_command.tolist(),
            "governedMotionReference": self.motion_reference.tolist(),
            "governedMotionReferenceAcceleration": (
                self.motion_reference_acceleration.tolist()
            ),
            "governedMotionReferenceJerk": (
                self.motion_reference_jerk.tolist()
            ),
            "motionProfile": self.motion_profile_name,
            "motionProfileState": self.motion_profile_state,
            "motionProfileConstraint": self.motion_profile_constraint,
            "motionProfileConstraintReason": (
                self.motion_profile_constraint_reason
            ),
            "motionProfileActive": self.motion_profile.active,
            "motionProfileDurationSeconds": (
                self.motion_profile.duration_seconds
            ),
            "motionProfileProgress": self.motion_profile.progress(
                (
                    float(self.last_estimator_time)
                    if self.last_estimator_time is not None
                    else 0.0
                )
            ),
            "motionProfileCommandJerkLimitPerSecondSquared": (
                self.command_jerk_limit.tolist()
            ),
            "motionProfileDisturbanceJerkLimitPerSecondSquared": (
                self.disturbance_jerk_limit.tolist()
            ),
            "motionProfileDisturbancePlanarSpeedThresholdMps": (
                self.disturbance_braking_planar_speed_threshold
            ),
            "motionProfileDisturbanceYawRateThresholdRadPerSec": (
                self.disturbance_braking_yaw_rate_threshold
            ),
        }


def create_controller(config, runtime_context):
    return Solo12MultiRateCommandController(config, runtime_context)
