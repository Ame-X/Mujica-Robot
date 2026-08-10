from __future__ import annotations

import numpy as np

from .controller import Solo12CommandCrawlController


class Solo12TrajectoryTrotController(Solo12CommandCrawlController):
    """Diagonal contact trajectory teacher on the compiled Solo12 plant.

    The inherited model-Cartesian planner already maps a commanded body twist
    to a constant-velocity stance sweep and a cleared swing return. This class
    changes the contact schedule from one-leg-at-a-time crawling to two
    alternating diagonal support pairs and makes the selected teacher
    parameters explicit in telemetry.
    """

    def __init__(self, config, runtime_context):
        super().__init__(config, runtime_context)
        teacher = config["trajectoryTrot"]
        self.planning_mode = "model-contact-inverse-dynamics"
        self.frequency_hz = float(teacher["frequencyHz"])
        self.duty_factor = float(teacher["dutyFactor"])
        self.swing_clearance = float(teacher["swingClearanceM"])
        self.kp[:] = np.asarray(
            [
                float(teacher["kpAbduction"]),
                float(teacher["kpSagittal"]),
                float(teacher["kpSagittal"]),
            ],
            dtype=np.float64,
        )
        self.kd[:] = np.asarray(
            [
                float(teacher["kdAbduction"]),
                float(teacher["kdSagittal"]),
                float(teacher["kdSagittal"]),
            ],
            dtype=np.float64,
        )
        self.kp_abduction_spatial = float(teacher["kpAbduction"])
        self.kd_abduction_spatial = float(teacher["kdAbduction"])
        self.maximum_target_joint_speed = float(
            teacher["maximumTargetJointSpeedRadPerSec"]
        )
        self.inverse_dynamics_blend = float(
            teacher["inverseDynamicsBlend"]
        )
        self.base_velocity_kp = float(teacher["baseVelocityKp"])
        self.base_tilt_kp = float(teacher["baseTiltKp"])
        self.base_tilt_kd = float(teacher["baseTiltKd"])
        self.landing_clearance = float(
            teacher.get("landingClearanceM", 0.0)
        )
        self.landing_fraction = float(
            teacher.get("landingFractionOfStance", 0.0)
        )
        self.maximum_torque_slew = float(
            teacher.get("maximumTorqueSlewNmPerSec", 0.0)
        )
        self.nominal_home_feet = self.home_feet.copy()
        # FL + RR and FR + RL are the two diagonal support pairs.
        self.phase_offsets = np.asarray(
            [0.0, np.pi, np.pi, 0.0],
            dtype=np.float64,
        )
        self.teacher_name = str(teacher["name"])
        if not 0.5 <= self.duty_factor <= 0.7:
            raise RuntimeError(
                "Trajectory trot dutyFactor must be within [0.5, 0.7]"
            )
        if not 1.0 <= self.frequency_hz <= 3.0:
            raise RuntimeError(
                "Trajectory trot frequencyHz must be within [1, 3]"
            )
        if not 0.0 <= self.landing_clearance <= 0.02:
            raise RuntimeError(
                "Trajectory trot landingClearanceM must be within [0, 0.02]"
            )
        if not 0.0 <= self.landing_fraction <= 0.4:
            raise RuntimeError(
                "Trajectory trot landingFractionOfStance must be within [0, 0.4]"
            )
        if not 0.0 <= self.maximum_torque_slew <= 2000.0:
            raise RuntimeError(
                "Trajectory trot maximumTorqueSlewNmPerSec must be within "
                "[0, 2000]"
            )

    def reset(self, seed: int) -> None:
        super().reset(seed)
        self.last_teacher_action = None

    @staticmethod
    def _smoothstep(value: float) -> float:
        clipped = float(np.clip(value, 0.0, 1.0))
        return clipped * clipped * (3.0 - 2.0 * clipped)

    def act(self, observation, time_seconds: float):
        """Ramp each diagonal pair into load instead of striking the floor."""

        delta_seconds = (
            0.0
            if self.last_time is None
            else max(0.0, float(time_seconds) - self.last_time)
        )
        predicted_phase = float(
            np.mod(
                self.phase
                + 2.0
                * np.pi
                * self.frequency_hz
                * delta_seconds,
                2.0 * np.pi,
            )
        )
        adjusted_home_feet = self.nominal_home_feet.copy()
        if self.landing_fraction > 0.0 and self.landing_clearance > 0.0:
            for leg in range(4):
                cycle_fraction = float(
                    np.mod(
                        predicted_phase + self.phase_offsets[leg],
                        2.0 * np.pi,
                    )
                    / (2.0 * np.pi)
                )
                if cycle_fraction < self.duty_factor:
                    stance_progress = (
                        cycle_fraction / self.duty_factor
                    )
                    if stance_progress < self.landing_fraction:
                        load_progress = (
                            stance_progress / self.landing_fraction
                        )
                        adjusted_home_feet[leg, 2] += (
                            self.landing_clearance
                            * (1.0 - self._smoothstep(load_progress))
                        )
                else:
                    # Finish swing at the same raised target where stance
                    # starts.  The previous one-sided stance ramp jumped from
                    # zero to landing_clearance at contact and created a
                    # target-position discontinuity.  Smoothstep has zero
                    # slope at both ends, so swing -> stance is continuous in
                    # both position and velocity before the foot is loaded.
                    swing_progress = (
                        cycle_fraction - self.duty_factor
                    ) / (1.0 - self.duty_factor)
                    adjusted_home_feet[leg, 2] += (
                        self.landing_clearance
                        * self._smoothstep(swing_progress)
                    )
        self.home_feet = adjusted_home_feet
        try:
            raw_action = super().act(observation, time_seconds)
        finally:
            self.home_feet = self.nominal_home_feet
        if (
            self.maximum_torque_slew > 0.0
            and self.last_teacher_action is not None
            and delta_seconds > 0.0
        ):
            maximum_delta = self.maximum_torque_slew * delta_seconds
            action = self.last_teacher_action + np.clip(
                raw_action - self.last_teacher_action,
                -maximum_delta,
                maximum_delta,
            )
        else:
            action = raw_action
        self.last_teacher_action = np.asarray(
            action, dtype=np.float64
        ).copy()
        return action

    def telemetry(self):
        return {
            **super().telemetry(),
            "gait": "diagonal-contact-trajectory-trot",
            "trajectoryTeacher": self.teacher_name,
            "trajectoryFrequencyHz": self.frequency_hz,
            "trajectoryDutyFactor": self.duty_factor,
            "trajectoryPhaseOffsetsRad": self.phase_offsets.tolist(),
            "trajectoryLandingClearanceM": self.landing_clearance,
            "trajectoryLandingFractionOfStance": self.landing_fraction,
            "trajectoryMaximumTorqueSlewNmPerSec": (
                self.maximum_torque_slew
            ),
        }
