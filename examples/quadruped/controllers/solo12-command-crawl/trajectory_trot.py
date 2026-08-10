from __future__ import annotations

import numpy as np

from .controller import Solo12CommandCrawlController, quaternion_yaw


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
        self.recovery_reflex_tilt_threshold = float(
            teacher.get("recoveryReflexTiltThresholdRad", 0.0)
        )
        self.recovery_reflex_full_tilt = float(
            teacher.get("recoveryReflexFullTiltRad", 0.0)
        )
        self.recovery_reflex_rate_threshold = float(
            teacher.get("recoveryReflexRateThresholdRadPerSec", 0.0)
        )
        self.recovery_reflex_full_rate = float(
            teacher.get("recoveryReflexFullRateRadPerSec", 0.0)
        )
        self.recovery_reflex_kp = float(
            teacher.get("recoveryReflexKp", 0.0)
        )
        self.recovery_reflex_kd = float(
            teacher.get("recoveryReflexKd", 0.0)
        )
        self.recovery_reflex_maximum_acceleration = float(
            teacher.get(
                "recoveryReflexMaximumAccelerationRadPerSec2",
                0.0,
            )
        )
        self.recovery_reflex_inverse_dynamics_blend = float(
            teacher.get(
                "recoveryReflexInverseDynamicsBlend",
                self.inverse_dynamics_blend,
            )
        )
        self.recovery_foot_placement_velocity_gain = float(
            teacher.get(
                "recoveryFootPlacementVelocityGainSeconds",
                0.0,
            )
        )
        self.recovery_foot_placement_velocity_threshold = float(
            teacher.get(
                "recoveryFootPlacementVelocityThresholdMps",
                0.0,
            )
        )
        self.recovery_foot_placement_full_velocity = float(
            teacher.get(
                "recoveryFootPlacementFullVelocityMps",
                self.recovery_foot_placement_velocity_threshold,
            )
        )
        self.recovery_foot_placement_maximum_shift = float(
            teacher.get(
                "recoveryFootPlacementMaximumShiftM",
                0.0,
            )
        )
        self.recovery_foot_placement_lateral_scale = float(
            teacher.get(
                "recoveryFootPlacementLateralScale",
                1.0,
            )
        )
        self.landing_clearance = float(
            teacher.get("landingClearanceM", 0.0)
        )
        self.landing_fraction = float(
            teacher.get("landingFractionOfStance", 0.0)
        )
        self.landing_minimum_torque_scale = float(
            teacher.get("landingMinimumTorqueScale", 1.0)
        )
        self.landing_preload_fraction = float(
            teacher.get("landingPreloadFractionOfSwing", 0.0)
        )
        self.maximum_torque_slew = float(
            teacher.get("maximumTorqueSlewNmPerSec", 0.0)
        )
        envelope = config["locomotionEnvelope"]
        self.locomotion_envelope_name = str(envelope["name"])
        self.envelope_equivalent_forward_scales = np.asarray(
            envelope["equivalentForwardScales"],
            dtype=np.float64,
        )
        self.envelope_speed_knots = np.asarray(
            envelope["speedKnotsMps"],
            dtype=np.float64,
        )
        self.envelope_frequency = np.asarray(
            envelope["frequencyHz"],
            dtype=np.float64,
        )
        self.envelope_duty_factor = np.asarray(
            envelope["dutyFactor"],
            dtype=np.float64,
        )
        self.envelope_swing_clearance = np.asarray(
            envelope["swingClearanceM"],
            dtype=np.float64,
        )
        self.envelope_stride_velocity_scale = np.asarray(
            envelope["strideVelocityScale"],
            dtype=np.float64,
        )
        self.envelope_walk_upper_speed = float(
            envelope["walkUpperSpeedMps"]
        )
        self.envelope_trot_upper_speed = float(
            envelope["trotUpperSpeedMps"]
        )
        self.envelope_clearance_full_speed = float(
            envelope["clearanceFullSpeedMps"]
        )
        envelope_sizes = {
            self.envelope_speed_knots.size,
            self.envelope_frequency.size,
            self.envelope_duty_factor.size,
            self.envelope_swing_clearance.size,
            self.envelope_stride_velocity_scale.size,
        }
        if envelope_sizes != {self.envelope_speed_knots.size}:
            raise RuntimeError(
                "Locomotion envelope arrays must have equal lengths"
            )
        if self.envelope_speed_knots.size < 2:
            raise RuntimeError(
                "Locomotion envelope requires at least two speed knots"
            )
        if (
            self.envelope_equivalent_forward_scales.shape != (3,)
            or np.any(self.envelope_equivalent_forward_scales <= 0.0)
        ):
            raise RuntimeError(
                "Locomotion equivalent-forward scales must be three positive values"
            )
        if (
            self.envelope_speed_knots[0] != 0.0
            or np.any(np.diff(self.envelope_speed_knots) <= 0.0)
            or self.envelope_speed_knots[-1]
            > self.nominal_command[0] + 1e-9
        ):
            raise RuntimeError(
                "Locomotion speed knots must increase from zero through "
                "the configured forward-speed envelope"
            )
        if (
            np.any(self.envelope_frequency < 0.5)
            or np.any(self.envelope_frequency > 3.0)
            or np.any(self.envelope_duty_factor < 0.5)
            or np.any(self.envelope_duty_factor > 0.75)
            or np.any(self.envelope_swing_clearance < 0.0)
            or np.any(self.envelope_swing_clearance > 0.1)
            or np.any(self.envelope_stride_velocity_scale < 0.5)
            or np.any(self.envelope_stride_velocity_scale > 2.0)
        ):
            raise RuntimeError(
                "Locomotion envelope gait parameters exceed safe authored bounds"
            )
        if not (
            0.0
            < self.envelope_walk_upper_speed
            < self.envelope_trot_upper_speed
            <= self.envelope_speed_knots[-1]
        ):
            raise RuntimeError(
                "Locomotion envelope regime thresholds must increase "
                "inside the speed envelope"
            )
        if not (
            0.0
            < self.envelope_clearance_full_speed
            <= self.envelope_speed_knots[-1]
        ):
            raise RuntimeError(
                "Locomotion clearance full speed must be positive and "
                "inside the speed envelope"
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
        if not 0.2 <= self.landing_minimum_torque_scale <= 1.0:
            raise RuntimeError(
                "Trajectory trot landingMinimumTorqueScale must be within "
                "[0.2, 1]"
            )
        if not 0.0 <= self.landing_preload_fraction <= 0.5:
            raise RuntimeError(
                "Trajectory trot landingPreloadFractionOfSwing must be within "
                "[0, 0.5]"
            )
        if not 0.0 <= self.maximum_torque_slew <= 2000.0:
            raise RuntimeError(
                "Trajectory trot maximumTorqueSlewNmPerSec must be within "
                "[0, 2000]"
            )
        if not 0.0 <= self.recovery_reflex_inverse_dynamics_blend <= 1.0:
            raise RuntimeError(
                "Trajectory trot recoveryReflexInverseDynamicsBlend must "
                "be within [0, 1]"
            )
        if not -0.2 <= self.recovery_foot_placement_velocity_gain <= 0.2:
            raise RuntimeError(
                "Trajectory trot recoveryFootPlacementVelocityGainSeconds "
                "must be within [-0.2, 0.2]"
            )
        if not 0.0 <= self.recovery_foot_placement_velocity_threshold <= 1.0:
            raise RuntimeError(
                "Trajectory trot recoveryFootPlacementVelocityThresholdMps "
                "must be within [0, 1]"
            )
        if not 0.0 <= self.recovery_foot_placement_full_velocity <= 1.0:
            raise RuntimeError(
                "Trajectory trot recoveryFootPlacementFullVelocityMps "
                "must be within [0, 1]"
            )
        if (
            self.recovery_foot_placement_full_velocity
            < self.recovery_foot_placement_velocity_threshold
        ):
            raise RuntimeError(
                "Trajectory trot recoveryFootPlacementFullVelocityMps "
                "must not be below the onset threshold"
            )
        if not 0.0 <= self.recovery_foot_placement_maximum_shift <= 0.05:
            raise RuntimeError(
                "Trajectory trot recoveryFootPlacementMaximumShiftM must "
                "be within [0, 0.05]"
            )
        if not -1.0 <= self.recovery_foot_placement_lateral_scale <= 1.0:
            raise RuntimeError(
                "Trajectory trot recoveryFootPlacementLateralScale must "
                "be within [-1, 1]"
            )
        if (
            self.recovery_reflex_full_tilt
            < self.recovery_reflex_tilt_threshold
            or self.recovery_reflex_full_rate
            < self.recovery_reflex_rate_threshold
        ):
            raise RuntimeError(
                "Trajectory trot recovery reflex full thresholds must not "
                "be below onset thresholds"
            )

    def reset(self, seed: int) -> None:
        super().reset(seed)
        self.last_teacher_action = None
        self.policy_parameter_residual = {
            "capture-sagittal-gain-delta-seconds": 0.0,
            "capture-lateral-scale-delta": 0.0,
        }
        self.last_recovery_body_planar_velocity = np.zeros(
            2, dtype=np.float64
        )
        self.last_recovery_foot_placement_activation = np.zeros(
            2, dtype=np.float64
        )
        self.last_recovery_foot_placement_shift = np.zeros(
            2, dtype=np.float64
        )
        self.last_envelope_speed = 0.0
        self.last_envelope_regime = "stand"
        self.last_envelope_frequency = float(
            self.envelope_frequency[0]
        )
        self.last_envelope_duty_factor = float(
            self.envelope_duty_factor[0]
        )
        self.last_envelope_swing_clearance = float(
            self.envelope_swing_clearance[0]
        )
        self.trajectory_velocity_scale = float(
            self.envelope_stride_velocity_scale[0]
        )
        self.last_envelope_stride_velocity_scale = (
            self.trajectory_velocity_scale
        )
        self.trajectory_clearance_activity = 0.0
        self.last_landing_torque_scales = np.ones(
            4, dtype=np.float64
        )

    def set_policy_parameter_residual(self, residual) -> None:
        """Accept only the two bounded capture-planner deltas we advertise."""
        expected = {
            "capture-sagittal-gain-delta-seconds",
            "capture-lateral-scale-delta",
        }
        if not isinstance(residual, dict) or set(residual) != expected:
            raise RuntimeError(
                "Trajectory teacher parameter residual must contain exactly "
                f"{sorted(expected)}"
            )
        values = {
            name: float(residual[name])
            for name in expected
        }
        if not all(np.isfinite(value) for value in values.values()):
            raise RuntimeError(
                "Trajectory teacher parameter residual must be finite"
            )
        if not -0.08 <= values[
            "capture-sagittal-gain-delta-seconds"
        ] <= 0.04:
            raise RuntimeError(
                "Capture sagittal gain delta must be within [-0.08, 0.04] s"
            )
        if not -0.5 <= values[
            "capture-lateral-scale-delta"
        ] <= 0.5:
            raise RuntimeError(
                "Capture lateral scale delta must be within [-0.5, 0.5]"
            )
        self.policy_parameter_residual = values

    @staticmethod
    def _smoothstep(value: float) -> float:
        clipped = float(np.clip(value, 0.0, 1.0))
        return clipped * clipped * (3.0 - 2.0 * clipped)

    def _recovery_foot_placement(
        self,
        observation,
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        orientation = np.asarray(
            observation["base-orientation"], dtype=np.float64
        )
        base_velocity = np.asarray(
            observation["base-velocity"], dtype=np.float64
        )
        yaw = quaternion_yaw(orientation)
        world_to_body = np.asarray(
            [
                [np.cos(yaw), np.sin(yaw)],
                [-np.sin(yaw), np.cos(yaw)],
            ],
            dtype=np.float64,
        )
        body_planar_velocity = world_to_body @ base_velocity[:2]
        activation = np.asarray(
            [
                self._threshold_activation(
                    abs(float(velocity)),
                    self.recovery_foot_placement_velocity_threshold,
                    self.recovery_foot_placement_full_velocity,
                )
                for velocity in body_planar_velocity
            ],
            dtype=np.float64,
        )
        sagittal_gain = (
            self.recovery_foot_placement_velocity_gain
            + self.policy_parameter_residual[
                "capture-sagittal-gain-delta-seconds"
            ]
        )
        lateral_scale = float(
            np.clip(
                self.recovery_foot_placement_lateral_scale
                + self.policy_parameter_residual[
                    "capture-lateral-scale-delta"
                ],
                0.0,
                1.0,
            )
        )
        shift = np.empty(2, dtype=np.float64)
        shift[0] = np.clip(
            sagittal_gain * body_planar_velocity[0] * activation[0],
            -self.recovery_foot_placement_maximum_shift,
            self.recovery_foot_placement_maximum_shift,
        )
        shift[1] = lateral_scale * np.clip(
            self.recovery_foot_placement_velocity_gain
            * body_planar_velocity[1]
            * activation[1],
            -self.recovery_foot_placement_maximum_shift,
            self.recovery_foot_placement_maximum_shift,
        )
        return body_planar_velocity, activation, shift

    def _apply_locomotion_envelope(self) -> None:
        physical_drive = np.abs(
            self.filtered_drive * self.nominal_command
        )
        equivalent_speed = float(
            np.max(
                physical_drive
                * self.envelope_equivalent_forward_scales
            )
        )
        equivalent_speed = float(
            np.clip(
                equivalent_speed,
                self.envelope_speed_knots[0],
                self.envelope_speed_knots[-1],
            )
        )
        self.frequency_hz = float(
            np.interp(
                equivalent_speed,
                self.envelope_speed_knots,
                self.envelope_frequency,
            )
        )
        self.duty_factor = float(
            np.interp(
                equivalent_speed,
                self.envelope_speed_knots,
                self.envelope_duty_factor,
            )
        )
        self.swing_clearance = float(
            np.interp(
                equivalent_speed,
                self.envelope_speed_knots,
                self.envelope_swing_clearance,
            )
        )
        self.trajectory_velocity_scale = float(
            np.interp(
                equivalent_speed,
                self.envelope_speed_knots,
                self.envelope_stride_velocity_scale,
            )
        )
        self.trajectory_clearance_activity = float(
            np.clip(
                equivalent_speed / self.envelope_clearance_full_speed,
                0.0,
                1.0,
            )
        )
        if equivalent_speed <= 1e-6:
            regime = "stand"
        elif equivalent_speed <= self.envelope_walk_upper_speed:
            regime = "walk"
        elif equivalent_speed <= self.envelope_trot_upper_speed:
            regime = "trot"
        else:
            regime = "fast-trot"
        self.last_envelope_speed = equivalent_speed
        self.last_envelope_regime = regime
        self.last_envelope_frequency = self.frequency_hz
        self.last_envelope_duty_factor = self.duty_factor
        self.last_envelope_swing_clearance = self.swing_clearance
        self.last_envelope_stride_velocity_scale = (
            self.trajectory_velocity_scale
        )

    def act(self, observation, time_seconds: float):
        """Ramp each diagonal pair into load instead of striking the floor."""

        self._apply_locomotion_envelope()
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
        adjusted_home = self.home.copy()
        motion_command = np.asarray(
            observation["motion-command"], dtype=np.float64
        )
        recovery_stand = (
            float(np.max(np.abs(motion_command))) <= 1e-6
            and float(np.max(np.abs(self.filtered_drive))) <= 1e-6
            and self.recovery_foot_placement_maximum_shift > 0.0
            and abs(self.recovery_foot_placement_velocity_gain) > 0.0
        )
        if recovery_stand:
            (
                body_planar_velocity,
                placement_activation,
                placement_shift,
            ) = self._recovery_foot_placement(observation)
            adjusted_home_feet[:, :2] += placement_shift
            for leg in range(4):
                adjusted_home[leg] = self.inverse_kinematics(
                    leg, adjusted_home_feet[leg]
                )
        else:
            body_planar_velocity = np.zeros(2, dtype=np.float64)
            placement_activation = np.zeros(2, dtype=np.float64)
            placement_shift = np.zeros(2, dtype=np.float64)
        landing_torque_scales = np.ones(4, dtype=np.float64)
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
                        landing_torque_scales[leg] = (
                            self.landing_minimum_torque_scale
                            + (
                                1.0
                                - self.landing_minimum_torque_scale
                            )
                            * self._smoothstep(load_progress)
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
                    if (
                        self.landing_preload_fraction > 0.0
                        and swing_progress
                        > 1.0 - self.landing_preload_fraction
                    ):
                        preload_progress = (
                            swing_progress
                            - (1.0 - self.landing_preload_fraction)
                        ) / self.landing_preload_fraction
                        landing_torque_scales[leg] = (
                            1.0
                            - (
                                1.0
                                - self.landing_minimum_torque_scale
                            )
                            * self._smoothstep(preload_progress)
                        )
                    adjusted_home_feet[leg, 2] += (
                        self.landing_clearance
                        * self._smoothstep(swing_progress)
                    )
        nominal_home = self.home
        self.home = adjusted_home
        self.home_feet = adjusted_home_feet
        try:
            raw_action = super().act(observation, time_seconds)
        finally:
            self.home = nominal_home
            self.home_feet = self.nominal_home_feet
        if self.last_envelope_speed > 1e-6:
            raw_action = (
                np.asarray(raw_action, dtype=np.float64).reshape(4, 3)
                * landing_torque_scales[:, None]
            ).reshape(-1)
        self.last_landing_torque_scales = landing_torque_scales
        self.last_recovery_body_planar_velocity = body_planar_velocity
        self.last_recovery_foot_placement_activation = (
            placement_activation
        )
        self.last_recovery_foot_placement_shift = placement_shift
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
            "trajectoryLandingMinimumTorqueScale": (
                self.landing_minimum_torque_scale
            ),
            "trajectoryLandingPreloadFractionOfSwing": (
                self.landing_preload_fraction
            ),
            "trajectoryLandingTorqueScales": (
                self.last_landing_torque_scales.tolist()
            ),
            "trajectoryMaximumTorqueSlewNmPerSec": (
                self.maximum_torque_slew
            ),
            "locomotionEnvelope": self.locomotion_envelope_name,
            "locomotionEnvelopeSpeedMps": self.last_envelope_speed,
            "locomotionRegime": self.last_envelope_regime,
            "locomotionEnvelopeFrequencyHz": (
                self.last_envelope_frequency
            ),
            "locomotionEnvelopeDutyFactor": (
                self.last_envelope_duty_factor
            ),
            "locomotionEnvelopeSwingClearanceM": (
                self.last_envelope_swing_clearance
            ),
            "locomotionEnvelopeStrideVelocityScale": (
                self.last_envelope_stride_velocity_scale
            ),
            "locomotionEnvelopeClearanceActivity": (
                self.trajectory_clearance_activity
            ),
            "recoveryBodyPlanarVelocityMps": (
                self.last_recovery_body_planar_velocity.tolist()
            ),
            "recoveryFootPlacementActivation": (
                self.last_recovery_foot_placement_activation.tolist()
            ),
            "recoveryFootPlacementShiftM": (
                self.last_recovery_foot_placement_shift.tolist()
            ),
            "recoveryFootPlacementVelocityGainSeconds": (
                self.recovery_foot_placement_velocity_gain
            ),
            "recoveryFootPlacementVelocityThresholdMps": (
                self.recovery_foot_placement_velocity_threshold
            ),
            "recoveryFootPlacementFullVelocityMps": (
                self.recovery_foot_placement_full_velocity
            ),
            "recoveryFootPlacementMaximumShiftM": (
                self.recovery_foot_placement_maximum_shift
            ),
            "recoveryFootPlacementLateralScale": (
                self.recovery_foot_placement_lateral_scale
            ),
            "policyParameterResidual": dict(
                self.policy_parameter_residual
            ),
            "effectiveRecoveryFootPlacementSagittalGainSeconds": (
                self.recovery_foot_placement_velocity_gain
                + self.policy_parameter_residual[
                    "capture-sagittal-gain-delta-seconds"
                ]
            ),
            "effectiveRecoveryFootPlacementLateralScale": float(
                np.clip(
                    self.recovery_foot_placement_lateral_scale
                    + self.policy_parameter_residual[
                        "capture-lateral-scale-delta"
                    ],
                    0.0,
                    1.0,
                )
            ),
        }
