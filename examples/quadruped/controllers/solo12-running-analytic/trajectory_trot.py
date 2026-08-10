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
                float(teacher.get("kpKnee", teacher["kpSagittal"])),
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
        governor = config["locomotionGovernor"]
        self.locomotion_governor_name = str(governor["name"])
        self.governor_running_onset_speed = float(
            governor["runningOnsetSpeedMps"]
        )
        self.governor_running_full_speed = float(
            governor["runningFullSpeedMps"]
        )
        self.governor_flight_duty_factor = float(
            governor["flightDutyFactor"]
        )
        self.governor_running_launch_extension = float(
            governor["runningLaunchExtensionM"]
        )
        self.governor_running_launch_stance_fraction = float(
            governor["runningLaunchStanceFraction"]
        )
        self.governor_running_launch_release_fraction = float(
            governor["runningLaunchReleaseFractionOfSwing"]
        )
        self.governor_running_launch_force_balance_gain = float(
            governor["runningLaunchForceBalanceGain"]
        )
        self.governor_touchdown_pair_sync_gain = float(
            governor.get("touchdownPairSyncGain", 0.0)
        )
        self.governor_touchdown_pair_sync_maximum_shift = float(
            governor.get("touchdownPairSyncMaximumShiftM", 0.0)
        )
        self.governor_touchdown_pair_sync_rate = float(
            governor.get("touchdownPairSyncRateMPerSecond", 0.0)
        )
        recovery_contact_wbc = governor.get(
            "recoveryMeasuredContactWbc", {}
        )
        self.recovery_contact_wbc_blend = float(
            recovery_contact_wbc.get("inverseDynamicsBlend", 0.0)
        )
        self.recovery_contact_wbc_onset = float(
            recovery_contact_wbc.get("contactOnsetNewton", 1.5)
        )
        self.recovery_contact_wbc_minimum_contacts = int(
            recovery_contact_wbc.get("minimumMeasuredContacts", 2)
        )
        self.recovery_contact_wbc_debounce_seconds = float(
            recovery_contact_wbc.get("contactDebounceSeconds", 0.0)
        )
        self.recovery_contact_wbc_minimum_active_seconds = float(
            recovery_contact_wbc.get("minimumActiveSeconds", 0.25)
        )
        self.recovery_contact_wbc_exit_tilt = float(
            recovery_contact_wbc.get("exitBodyTiltRad", 0.08)
        )
        self.recovery_contact_wbc_exit_rate = float(
            recovery_contact_wbc.get(
                "exitAngularRateRadPerSec", 2.0
            )
        )
        self.recovery_contact_wbc_entry_ramp_seconds = float(
            recovery_contact_wbc.get("entryRampSeconds", 0.0)
        )
        self.nominal_recovery_reflex_inverse_dynamics_blend = (
            self.recovery_reflex_inverse_dynamics_blend
        )
        self.governor_flight_authority_entry_rate = float(
            governor["flightAuthorityEntryRatePerSecond"]
        )
        self.governor_flight_authority_exit_rate = float(
            governor["flightAuthorityExitRatePerSecond"]
        )
        self.governor_braking_activation_rate = float(
            governor["brakingActivationRatePerSecond"]
        )
        self.governor_braking_duty_factor = float(
            governor["brakingDutyFactor"]
        )
        self.governor_braking_frequency_scale = float(
            governor["brakingFrequencyScale"]
        )
        self.governor_braking_stride_scale = float(
            governor["brakingStrideScale"]
        )
        self.governor_braking_foot_placement_gain = float(
            governor["brakingFootPlacementGainSeconds"]
        )
        self.governor_braking_maximum_foot_shift = float(
            governor["brakingMaximumFootShiftM"]
        )
        self.governor_stability_tilt_onset = float(
            governor["stabilityTiltOnsetRad"]
        )
        self.governor_stability_tilt_full = float(
            governor["stabilityTiltFullRad"]
        )
        self.governor_stability_yaw_rate_onset = float(
            governor["stabilityYawRateOnsetRadPerSec"]
        )
        self.governor_stability_yaw_rate_full = float(
            governor["stabilityYawRateFullRadPerSec"]
        )
        self.governor_yaw_capture_gain = float(
            governor["yawCaptureGainSeconds"]
        )
        self.governor_yaw_capture_maximum_rate = float(
            governor["yawCaptureMaximumRateRadPerSec"]
        )
        self.governor_heading_hold_kp = float(
            governor["headingHoldKpPerSecond"]
        )
        self.governor_policy_deceleration_authority_seconds = float(
            governor["policyDecelerationAuthoritySeconds"]
        )
        self.impact_direction_latch_velocity_error = float(
            governor.get(
                "impactDirectionLatchVelocityErrorMps", 0.15
            )
        )
        self.impact_sagittal_direction_latch_velocity_error = float(
            governor.get(
                "impactSagittalDirectionLatchVelocityErrorMps",
                self.impact_direction_latch_velocity_error,
            )
        )
        self.impact_tilted_lateral_direction_latch_velocity_error = float(
            governor.get(
                "impactTiltedLateralDirectionLatchVelocityErrorMps",
                self.impact_direction_latch_velocity_error,
            )
        )
        self.impact_tilted_lateral_threshold = float(
            governor.get("impactTiltedLateralThresholdRad", 0.04)
        )
        support_reflex = governor.get("supportAwareImpactReflex", {})
        self.support_aware_impact_contact_onset = float(
            support_reflex.get("contactOnsetNewton", 1.0)
        )
        self.support_aware_impact_contact_full = float(
            support_reflex.get("contactFullNewton", 8.0)
        )
        self.support_aware_fast_lateral_velocity_delta = float(
            support_reflex.get("fastLateralVelocityDeltaMps", 0.04)
        )
        self.support_aware_fast_latch_maximum_tilt = float(
            support_reflex.get("fastLatchMaximumBodyTiltRad", 0.03)
        )
        self.support_aware_fast_latch_minimum_support = float(
            support_reflex.get("fastLatchMinimumLoadedSupportNewton", 12.0)
        )
        self.support_aware_impact_extension = float(
            support_reflex.get("unloadedFootExtensionM", 0.0)
        )
        self.support_aware_impact_lateral_shift = float(
            support_reflex.get("unloadedFootLateralShiftM", 0.0)
        )
        self.support_aware_impact_entry_rate = float(
            support_reflex.get("entryRateMPerSecond", 0.0)
        )
        self.support_aware_impact_release_rate = float(
            support_reflex.get("releaseRateMPerSecond", 0.0)
        )
        impact_prior = governor.get("impactCapturePrior", {})
        self.impact_capture_prior = {
            "impact-sagittal-capture-gain-seconds": float(
                impact_prior.get("sagittalCaptureGainSeconds", 0.0)
            ),
            "impact-lateral-capture-gain-seconds": float(
                impact_prior.get("lateralCaptureGainSeconds", 0.0)
            ),
            "impact-yaw-capture-gain-delta-seconds": float(
                impact_prior.get("yawCaptureGainDeltaSeconds", 0.0)
            ),
            "impact-heading-hold-kp-delta-per-second": float(
                impact_prior.get("headingHoldKpDeltaPerSecond", 0.0)
            ),
            "impact-duty-factor-delta": float(
                impact_prior.get("dutyFactorDelta", 0.0)
            ),
            "impact-frequency-scale-delta": float(
                impact_prior.get("frequencyScaleDelta", 0.0)
            ),
        }
        sagittal_impact_prior = governor.get(
            "backwardImpactCapturePrior", {}
        )
        self.backward_impact_capture_prior = {
            "impact-sagittal-capture-gain-seconds": float(
                sagittal_impact_prior.get(
                    "sagittalCaptureGainSeconds", 0.0
                )
            ),
            "impact-lateral-capture-gain-seconds": float(
                sagittal_impact_prior.get(
                    "lateralCaptureGainSeconds", 0.0
                )
            ),
            "impact-yaw-capture-gain-delta-seconds": float(
                sagittal_impact_prior.get(
                    "yawCaptureGainDeltaSeconds", 0.0
                )
            ),
            "impact-heading-hold-kp-delta-per-second": float(
                sagittal_impact_prior.get(
                    "headingHoldKpDeltaPerSecond", 0.0
                )
            ),
            "impact-duty-factor-delta": float(
                sagittal_impact_prior.get("dutyFactorDelta", 0.0)
            ),
            "impact-frequency-scale-delta": float(
                sagittal_impact_prior.get("frequencyScaleDelta", 0.0)
            ),
        }
        if not (
            0.0
            < self.governor_running_onset_speed
            < self.governor_running_full_speed
            <= self.nominal_command[0]
        ):
            raise RuntimeError(
                "Locomotion governor running speeds must increase inside "
                "forward command authority"
            )
        if not 0.40 <= self.governor_flight_duty_factor < 0.5:
            raise RuntimeError(
                "Locomotion governor flightDutyFactor must be within [0.40, 0.5)"
            )
        if not 0.0 <= self.governor_running_launch_extension <= 0.015:
            raise RuntimeError(
                "Locomotion governor runningLaunchExtensionM must be within "
                "[0, 0.015]"
            )
        if not 0.0 <= self.governor_running_launch_force_balance_gain <= 1.0:
            raise RuntimeError(
                "Locomotion governor runningLaunchForceBalanceGain must be "
                "within [0, 1]"
            )
        if not 0.0 <= self.governor_touchdown_pair_sync_gain <= 2.0:
            raise RuntimeError(
                "Locomotion governor touchdownPairSyncGain must be within "
                "[0, 2]"
            )
        if not (
            0.0
            <= self.governor_touchdown_pair_sync_maximum_shift
            <= 0.01
        ):
            raise RuntimeError(
                "Locomotion governor touchdownPairSyncMaximumShiftM must "
                "be within [0, 0.01]"
            )
        if not 0.0 <= self.governor_touchdown_pair_sync_rate <= 0.5:
            raise RuntimeError(
                "Locomotion governor touchdownPairSyncRateMPerSecond must "
                "be within [0, 0.5]"
            )
        if not (
            0.0 < self.recovery_contact_wbc_blend <= 0.12
            and 0.25 <= self.recovery_contact_wbc_onset <= 10.0
            and 2 <= self.recovery_contact_wbc_minimum_contacts <= 4
            and 0.0 <= self.recovery_contact_wbc_debounce_seconds <= 0.1
            and 0.1
            <= self.recovery_contact_wbc_minimum_active_seconds
            <= 1.0
            and 0.02 <= self.recovery_contact_wbc_exit_tilt <= 0.2
            and 0.25 <= self.recovery_contact_wbc_exit_rate <= 4.0
            and 0.0
            <= self.recovery_contact_wbc_entry_ramp_seconds
            <= 1.0
        ):
            raise RuntimeError(
                "Locomotion governor recoveryMeasuredContactWbc "
                "parameters exceed bounded authority"
            )
        if not (
            0.0 < self.governor_flight_authority_entry_rate <= 100.0
            and 0.0 < self.governor_flight_authority_exit_rate <= 100.0
            and 0.0 < self.governor_braking_activation_rate <= 100.0
        ):
            raise RuntimeError(
                "Locomotion governor transition rates must be within (0, 100]"
            )
        if not (
            0.0
            < self.governor_braking_duty_factor
            <= 0.7
            and 0.5 <= self.governor_braking_frequency_scale <= 1.0
            and 0.5 <= self.governor_braking_stride_scale <= 1.0
        ):
            raise RuntimeError(
                "Locomotion governor braking gait parameters exceed bounds"
            )
        if not (
            0.0
            <= self.governor_braking_maximum_foot_shift
            <= 0.03
        ):
            raise RuntimeError(
                "Locomotion governor braking foot shift exceeds bounds"
            )
        if not (
            0.0
            <= self.governor_stability_tilt_onset
            < self.governor_stability_tilt_full
            <= 0.5
            and 0.0
            <= self.governor_stability_yaw_rate_onset
            < self.governor_stability_yaw_rate_full
            <= 2.0
        ):
            raise RuntimeError(
                "Locomotion governor stability thresholds must increase"
            )
        if not (
            0.0
            < self.governor_policy_deceleration_authority_seconds
            <= 5.0
        ):
            raise RuntimeError(
                "Policy deceleration authority must be within (0, 5] s"
            )
        if not 0.0 <= self.governor_heading_hold_kp <= 10.0:
            raise RuntimeError(
                "Locomotion governor headingHoldKpPerSecond must be "
                "within [0, 10]"
            )
        if not 0.01 <= self.impact_direction_latch_velocity_error <= 0.3:
            raise RuntimeError(
                "Impact direction latch velocity error must be within "
                "[0.01, 0.3] m/s"
            )
        if not (
            self.impact_direction_latch_velocity_error
            <= self.impact_sagittal_direction_latch_velocity_error
            <= 0.4
        ):
            raise RuntimeError(
                "Sagittal impact direction latch velocity error must be "
                "within [lateral threshold, 0.4] m/s"
            )
        if not (
            self.impact_direction_latch_velocity_error
            <= self.impact_tilted_lateral_direction_latch_velocity_error
            <= 0.3
            and 0.0 <= self.impact_tilted_lateral_threshold <= 0.2
        ):
            raise RuntimeError(
                "Tilt-conditioned lateral impact latch parameters exceed "
                "bounded authority"
            )
        if not (
            0.0
            <= self.support_aware_impact_contact_onset
            < self.support_aware_impact_contact_full
            <= 50.0
            and 0.01
            <= self.support_aware_fast_lateral_velocity_delta
            <= self.impact_direction_latch_velocity_error
            and 0.0
            <= self.support_aware_fast_latch_maximum_tilt
            <= 0.2
            and 0.0
            <= self.support_aware_fast_latch_minimum_support
            <= 100.0
            and 0.0 <= self.support_aware_impact_extension <= 0.015
            and 0.0 <= self.support_aware_impact_lateral_shift <= 0.015
            and 0.0 < self.support_aware_impact_entry_rate <= 1.0
            and 0.0 < self.support_aware_impact_release_rate <= 1.0
        ):
            raise RuntimeError(
                "Support-aware impact reflex contact, shift, and rate "
                "parameters exceed bounded authority"
            )
        impact_prior_bounds = {
            "impact-sagittal-capture-gain-seconds": (0.0, 0.08),
            "impact-lateral-capture-gain-seconds": (0.0, 0.08),
            "impact-yaw-capture-gain-delta-seconds": (-0.2, 0.4),
            "impact-heading-hold-kp-delta-per-second": (0.0, 4.0),
            "impact-duty-factor-delta": (-0.03, 0.08),
            "impact-frequency-scale-delta": (-0.15, 0.1),
        }
        for prior in (
            self.impact_capture_prior,
            self.backward_impact_capture_prior,
        ):
            for name, value in prior.items():
                lower, upper = impact_prior_bounds[name]
                if not np.isfinite(value) or not lower <= value <= upper:
                    raise RuntimeError(
                        "Locomotion impact capture prior "
                        f"'{name}' exceeds bounds"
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
            "running-launch-stance-fraction-delta": 0.0,
            "running-landing-clearance-delta-m": 0.0,
            "braking-sagittal-capture-gain-delta-seconds": 0.0,
            "braking-lateral-capture-gain-seconds": 0.0,
            "impact-sagittal-capture-gain-seconds": 0.0,
            "impact-lateral-capture-gain-seconds": 0.0,
            "impact-yaw-capture-gain-delta-seconds": 0.0,
            "impact-heading-hold-kp-delta-per-second": 0.0,
            "impact-duty-factor-delta": 0.0,
            "impact-frequency-scale-delta": 0.0,
            "impact-foot-extension-fl-m": 0.0,
            "impact-foot-extension-fr-m": 0.0,
            "impact-foot-extension-rl-m": 0.0,
            "impact-foot-extension-rr-m": 0.0,
            "impact-local-sagittal-fl-m": 0.0,
            "impact-local-sagittal-fr-m": 0.0,
            "impact-local-sagittal-rl-m": 0.0,
            "impact-local-sagittal-rr-m": 0.0,
            "impact-local-extension-fl-m": 0.0,
            "impact-local-extension-fr-m": 0.0,
            "impact-local-extension-rl-m": 0.0,
            "impact-local-extension-rr-m": 0.0,
            "impact-support-selected-sagittal-m": 0.0,
            "impact-support-selected-extension-m": 0.0,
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
        self.last_motion_profile = "stand"
        self.last_outer_motion_profile_state = "stand"
        self.last_outer_motion_profile_constraint = "command"
        self.last_motion_profile_target_speed = 0.0
        self.last_motion_profile_speed_error = 0.0
        self.last_running_activation = 0.0
        self.last_stability_override = 0.0
        self.impact_capture_prior_gate = 0.0
        self.impact_capture_prior_route = 0.0
        self.backward_impact_capture_prior_route = 0.0
        self.active_impact_capture_prior = {
            name: 0.0 for name in self.impact_capture_prior
        }
        self.impact_disturbance_axis = -1
        self.impact_disturbance_direction = 0.0
        self.impact_reference_body_velocity_error = None
        self.last_impact_body_velocity_error_delta = np.zeros(
            2, dtype=np.float64
        )
        self.last_support_aware_fast_latch = False
        self.support_aware_impact_fast_route = False
        self.support_aware_impact_activation = np.zeros(
            4, dtype=np.float64
        )
        self.support_aware_impact_shift = np.zeros(
            (4, 3), dtype=np.float64
        )
        self.support_aware_impact_leg = -1
        self.support_aware_impact_completed = False
        self.last_support_aware_contact_activation = np.zeros(
            4, dtype=np.float64
        )
        self.last_support_aware_planned_contacts = np.zeros(
            4, dtype=bool
        )
        self.last_local_foothold_activation = np.zeros(
            4, dtype=np.float64
        )
        self.last_local_foothold_shift = np.zeros(
            (4, 3), dtype=np.float64
        )
        self.last_braking_activation = 0.0
        self.last_flight_authority = 0.0
        self.touchdown_pair_sync_shift = np.zeros(
            4, dtype=np.float64
        )
        self.last_touchdown_pair_height_error = np.zeros(
            4, dtype=np.float64
        )
        self.recovery_contact_wbc_forces = np.zeros(
            4, dtype=np.float64
        )
        self.last_recovery_contact_wbc_active = False
        self.last_recovery_contact_wbc_contacts = np.zeros(
            4, dtype=bool
        )
        self.last_recovery_contact_wbc_source = "planned"
        self.recovery_contact_wbc_time = 0.0
        self.recovery_contact_wbc_was_recovery = False
        self.recovery_contact_wbc_entered_at = 0.0
        self.recovery_contact_wbc_latched_off = False
        self.recovery_contact_wbc_pending_contacts = np.zeros(
            4, dtype=bool
        )
        self.recovery_contact_wbc_pending_since = 0.0
        self.recovery_contact_wbc_latched_contacts = np.zeros(
            4, dtype=bool
        )
        self.last_recovery_contact_wbc_elapsed = 0.0
        self.last_braking_foot_shift = 0.0
        self.last_impact_sagittal_foot_shift = 0.0
        self.last_impact_lateral_foot_shift = 0.0
        self.locomotion_yaw_rate_correction = 0.0
        self.locomotion_sagittal_foot_shift = 0.0
        self.locomotion_lateral_foot_shift = 0.0
        self.last_governor_target_speed = 0.0
        self.last_governor_target_speed_rate = 0.0
        self.heading_reference_rad = None
        self.last_heading_error_rad = 0.0
        self.policy_deceleration_authority_until_seconds = 0.0
        self.last_policy_deceleration_authority = 0.0

    def set_policy_parameter_residual(self, residual) -> None:
        """Accept the exact bounded state-dependent locomotion surface."""
        running_surface = {
            "running-launch-stance-fraction-delta",
            "running-landing-clearance-delta-m",
            "braking-sagittal-capture-gain-delta-seconds",
            "braking-lateral-capture-gain-seconds",
        }
        legacy_impact_surface = {
            "impact-sagittal-capture-gain-seconds",
            "impact-lateral-capture-gain-seconds",
            "impact-yaw-capture-gain-delta-seconds",
            "impact-duty-factor-delta",
            "impact-frequency-scale-delta",
        }
        impact_surface = {
            *legacy_impact_surface,
            "impact-heading-hold-kp-delta-per-second",
        }
        clearance_surface = {
            "impact-foot-extension-fl-m",
            "impact-foot-extension-fr-m",
            "impact-foot-extension-rl-m",
            "impact-foot-extension-rr-m",
        }
        local_foothold_surface = {
            *(
                f"impact-local-sagittal-{leg}-m"
                for leg in self.leg_names
            ),
            *(
                f"impact-local-extension-{leg}-m"
                for leg in self.leg_names
            ),
        }
        support_selected_surface = {
            "impact-support-selected-sagittal-m",
            "impact-support-selected-extension-m",
        }
        if (
            not isinstance(residual, dict)
            or set(residual)
            not in (
                running_surface,
                legacy_impact_surface,
                impact_surface,
                clearance_surface,
                local_foothold_surface,
                support_selected_surface,
            )
        ):
            raise RuntimeError(
                "State-dependent locomotion residual must contain exactly "
                f"{sorted(running_surface)}, {sorted(impact_surface)}, "
                f"{sorted(clearance_surface)}, or "
                f"{sorted(local_foothold_surface)}, or "
                f"{sorted(support_selected_surface)}"
            )
        values = {
            name: float(residual[name])
            for name in residual
        }
        if not all(np.isfinite(value) for value in values.values()):
            raise RuntimeError(
                "State-dependent locomotion residual must be finite"
            )
        bounds = {
            "running-launch-stance-fraction-delta": (-0.06, 0.06),
            "running-landing-clearance-delta-m": (-0.003, 0.003),
            "braking-sagittal-capture-gain-delta-seconds": (
                -0.03, 0.03
            ),
            "braking-lateral-capture-gain-seconds": (0.0, 0.08),
            "impact-sagittal-capture-gain-seconds": (0.0, 0.08),
            "impact-lateral-capture-gain-seconds": (0.0, 0.08),
            "impact-yaw-capture-gain-delta-seconds": (-0.2, 0.4),
            "impact-heading-hold-kp-delta-per-second": (-0.5, 1.5),
            "impact-duty-factor-delta": (-0.03, 0.08),
            "impact-frequency-scale-delta": (-0.15, 0.1),
            "impact-foot-extension-fl-m": (-0.008, 0.012),
            "impact-foot-extension-fr-m": (-0.008, 0.012),
            "impact-foot-extension-rl-m": (-0.008, 0.012),
            "impact-foot-extension-rr-m": (-0.008, 0.012),
            **{
                f"impact-local-sagittal-{leg}-m": (-0.012, 0.012)
                for leg in self.leg_names
            },
            **{
                f"impact-local-extension-{leg}-m": (-0.006, 0.010)
                for leg in self.leg_names
            },
            "impact-support-selected-sagittal-m": (-0.012, 0.012),
            "impact-support-selected-extension-m": (-0.006, 0.010),
        }
        for name, value in values.items():
            lower, upper = bounds[name]
            if not lower <= value <= upper:
                raise RuntimeError(
                    f"State-dependent residual '{name}' exceeds bounds"
                )
        self.policy_parameter_residual.update(values)

    @staticmethod
    def _smoothstep(value: float) -> float:
        clipped = float(np.clip(value, 0.0, 1.0))
        return clipped * clipped * (3.0 - 2.0 * clipped)

    @staticmethod
    def _smootherstep(value: float) -> float:
        clipped = float(np.clip(value, 0.0, 1.0))
        return (
            clipped * clipped * clipped
            * (clipped * (clipped * 6.0 - 15.0) + 10.0)
        )

    def _update_locomotion_governor(
        self, observation, time_seconds: float
    ) -> None:
        command = np.asarray(
            observation["motion-command"], dtype=np.float64
        )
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
        body_target = world_to_body @ command[:2]
        target_physical_drive = np.asarray(
            [body_target[0], body_target[1], command[2]],
            dtype=np.float64,
        )
        current_physical_drive = (
            self.filtered_drive * self.nominal_command
        )
        target_speed = max(
            float(np.linalg.norm(command[:2])),
            abs(float(command[2]))
            * float(self.envelope_equivalent_forward_scales[2]),
        )
        governor_delta_seconds = (
            0.0
            if self.last_time is None
            else max(0.0, float(time_seconds) - self.last_time)
        )
        impact_prior_target_gate = float(
            self.runtime_state.get("missionDisturbanceActive", 0.0) >= 0.5
            or self.runtime_state.get("missionRecoveryActive", 0.0) >= 0.5
        )
        self.impact_capture_prior_gate = float(
            self.impact_capture_prior_gate
            + np.clip(
                impact_prior_target_gate - self.impact_capture_prior_gate,
                -25.0 * governor_delta_seconds,
                25.0 * governor_delta_seconds,
            )
        )
        target_speed_rate = (
            0.0
            if governor_delta_seconds <= 0.0
            else (
                target_speed - self.last_governor_target_speed
            )
            / governor_delta_seconds
        )
        outer_profile_state = str(
            observation.get("_motion-profile-state", "unknown")
        )
        outer_profile_constraint = str(
            observation.get("_motion-profile-constraint", "unknown")
        )
        disturbance_braking = (
            outer_profile_constraint == "disturbance-braking"
        )
        if (
            target_speed > 1e-6
            and target_speed_rate <= -0.05
            and not disturbance_braking
        ):
            self.policy_deceleration_authority_until_seconds = (
                float(time_seconds)
                + self.governor_policy_deceleration_authority_seconds
            )
        policy_deceleration_authority = float(
            float(time_seconds)
            < self.policy_deceleration_authority_until_seconds
        )
        self.last_governor_target_speed = target_speed
        self.last_governor_target_speed_rate = target_speed_rate
        current_speed = max(
            float(np.linalg.norm(current_physical_drive[:2])),
            abs(float(current_physical_drive[2]))
            * float(self.envelope_equivalent_forward_scales[2]),
        )
        speed_error = target_speed - current_speed
        if target_speed <= 1e-6 and current_speed <= 1e-6:
            profile = "stand"
        elif target_speed <= 1e-6:
            profile = "brake"
        elif target_speed_rate > 0.01:
            profile = "accelerate"
        elif target_speed_rate < -0.01 and not disturbance_braking:
            profile = "decelerate"
        elif speed_error > 0.005:
            profile = "accelerate"
        elif speed_error < -0.005:
            profile = "decelerate"
        else:
            profile = "cruise"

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
        tilt_override = self._threshold_activation(
            body_tilt,
            self.governor_stability_tilt_onset,
            self.governor_stability_tilt_full,
        )
        yaw_override = self._threshold_activation(
            abs(float(base_velocity[5])),
            self.governor_stability_yaw_rate_onset,
            self.governor_stability_yaw_rate_full,
        )
        stability_override = max(tilt_override, yaw_override)
        running_activation = self._smootherstep(
            (
                current_speed - self.governor_running_onset_speed
            )
            / (
                self.governor_running_full_speed
                - self.governor_running_onset_speed
            )
        )
        target_braking_activation = (
            1.0 if profile in ("decelerate", "brake") else 0.0
        )
        if self.heading_reference_rad is None:
            self.heading_reference_rad = yaw
        self.heading_reference_rad = float(
            self.heading_reference_rad
            + float(command[2]) * governor_delta_seconds
        )
        heading_error = float(
            np.arctan2(
                np.sin(self.heading_reference_rad - yaw),
                np.cos(self.heading_reference_rad - yaw),
            )
        )
        braking_activation = float(
            self.last_braking_activation
            + np.clip(
                target_braking_activation
                - self.last_braking_activation,
                -self.governor_braking_activation_rate
                * governor_delta_seconds,
                self.governor_braking_activation_rate
                * governor_delta_seconds,
            )
        )
        target_flight_authority = (
            running_activation
            * (1.0 - stability_override)
            * (1.0 - target_braking_activation)
        )
        flight_rate = (
            self.governor_flight_authority_entry_rate
            if target_flight_authority >= self.last_flight_authority
            else self.governor_flight_authority_exit_rate
        )
        flight_authority = float(
            self.last_flight_authority
            + np.clip(
                target_flight_authority
                - self.last_flight_authority,
                -flight_rate * governor_delta_seconds,
                flight_rate * governor_delta_seconds,
            )
        )
        body_planar_velocity = world_to_body @ base_velocity[:2]
        body_planar_velocity_error = (
            body_planar_velocity - target_physical_drive[:2]
        )
        mission_disturbance_active = (
            self.runtime_state.get("missionDisturbanceActive", 0.0) >= 0.5
        )
        mission_recovery_active = (
            self.runtime_state.get("missionRecoveryActive", 0.0) >= 0.5
        )
        if (
            mission_disturbance_active
            and self.impact_reference_body_velocity_error is None
        ):
            self.impact_reference_body_velocity_error = (
                body_planar_velocity_error.copy()
            )
        impact_velocity_error_delta = (
            np.zeros(2, dtype=np.float64)
            if self.impact_reference_body_velocity_error is None
            else (
                body_planar_velocity_error
                - self.impact_reference_body_velocity_error
            )
        )
        measured_support_force = float(
            np.sum(
                np.maximum(
                    np.asarray(
                        observation["foot-contact-force"],
                        dtype=np.float64,
                    ),
                    0.0,
                )
            )
        )
        fast_support_latch = bool(
            mission_disturbance_active
            and self.impact_disturbance_axis < 0
            and abs(float(impact_velocity_error_delta[1]))
            >= self.support_aware_fast_lateral_velocity_delta
            and abs(float(impact_velocity_error_delta[1]))
            > abs(float(impact_velocity_error_delta[0]))
            and body_tilt
            <= self.support_aware_fast_latch_maximum_tilt
            and measured_support_force
            >= self.support_aware_fast_latch_minimum_support
        )
        dominant_impact_axis = int(
            np.argmax(np.abs(impact_velocity_error_delta))
        )
        standard_direction_threshold = (
            self.impact_sagittal_direction_latch_velocity_error
            if dominant_impact_axis == 0
            else (
                self.impact_tilted_lateral_direction_latch_velocity_error
                if body_tilt >= self.impact_tilted_lateral_threshold
                else self.impact_direction_latch_velocity_error
            )
        )
        if (
            mission_disturbance_active
            and self.impact_disturbance_axis < 0
            and (
                fast_support_latch
                or abs(
                    float(
                        impact_velocity_error_delta[
                            dominant_impact_axis
                        ]
                    )
                )
                >= standard_direction_threshold
            )
        ):
            self.impact_disturbance_axis = dominant_impact_axis
            self.impact_disturbance_direction = float(
                np.sign(
                    impact_velocity_error_delta[
                        self.impact_disturbance_axis
                    ]
                )
            )
            self.support_aware_impact_fast_route = (
                fast_support_latch
            )
        elif not (
            mission_disturbance_active or mission_recovery_active
        ):
            self.impact_disturbance_axis = -1
            self.impact_disturbance_direction = 0.0
            self.impact_reference_body_velocity_error = None
            impact_velocity_error_delta[:] = 0.0
            self.support_aware_impact_fast_route = False
        self.last_support_aware_fast_latch = fast_support_latch
        self.last_impact_body_velocity_error_delta = (
            impact_velocity_error_delta
        )
        self.impact_capture_prior_route = float(
            self.impact_disturbance_axis == 1
            and self.impact_disturbance_direction < 0.0
        )
        self.backward_impact_capture_prior_route = float(
            self.impact_disturbance_axis == 0
            and self.impact_disturbance_direction < 0.0
        )
        self.active_impact_capture_prior = {
            name: (
                self.impact_capture_prior_route
                * self.impact_capture_prior[name]
                + self.backward_impact_capture_prior_route
                * self.backward_impact_capture_prior[name]
            )
            for name in self.impact_capture_prior
        }
        braking_foot_shift = float(
            np.clip(
                (
                    self.governor_braking_foot_placement_gain
                    + self.policy_parameter_residual[
                        "braking-sagittal-capture-gain-delta-seconds"
                    ]
                    * policy_deceleration_authority
                )
                * body_planar_velocity_error[0]
                * braking_activation,
                -self.governor_braking_maximum_foot_shift,
                self.governor_braking_maximum_foot_shift,
            )
        )
        impact_capture_activation = (
            stability_override * (1.0 - braking_activation)
        )
        impact_sagittal_shift = float(
            np.clip(
                (
                    self.active_impact_capture_prior[
                        "impact-sagittal-capture-gain-seconds"
                    ]
                    * self.impact_capture_prior_gate
                    + self.policy_parameter_residual[
                        "impact-sagittal-capture-gain-seconds"
                    ]
                )
                * body_planar_velocity_error[0]
                * impact_capture_activation,
                -self.governor_braking_maximum_foot_shift,
                self.governor_braking_maximum_foot_shift,
            )
        )
        lateral_foot_shift = float(
            np.clip(
                (
                    self.policy_parameter_residual[
                        "braking-lateral-capture-gain-seconds"
                    ]
                    * policy_deceleration_authority
                    + (
                        self.active_impact_capture_prior[
                            "impact-lateral-capture-gain-seconds"
                        ]
                        * self.impact_capture_prior_gate
                        + self.policy_parameter_residual[
                            "impact-lateral-capture-gain-seconds"
                        ]
                    )
                    * impact_capture_activation
                )
                * body_planar_velocity_error[1],
                -self.governor_braking_maximum_foot_shift,
                self.governor_braking_maximum_foot_shift,
            )
        )
        planar_heading_activity = self._smootherstep(
            target_speed / max(self.governor_running_onset_speed, 1e-9)
        )
        yaw_correction = float(
            np.clip(
                (
                    self.governor_heading_hold_kp
                    + self.active_impact_capture_prior[
                        "impact-heading-hold-kp-delta-per-second"
                    ]
                    * self.impact_capture_prior_gate
                    + self.policy_parameter_residual[
                        "impact-heading-hold-kp-delta-per-second"
                    ]
                )
                * heading_error
                - (
                    self.governor_yaw_capture_gain
                    + (
                        self.active_impact_capture_prior[
                            "impact-yaw-capture-gain-delta-seconds"
                        ]
                        * self.impact_capture_prior_gate
                        + self.policy_parameter_residual[
                            "impact-yaw-capture-gain-delta-seconds"
                        ]
                    )
                    * impact_capture_activation
                )
                * base_velocity[5],
                -self.governor_yaw_capture_maximum_rate,
                self.governor_yaw_capture_maximum_rate,
            )
            * planar_heading_activity
        )
        self.last_motion_profile = profile
        self.last_outer_motion_profile_state = outer_profile_state
        self.last_outer_motion_profile_constraint = (
            outer_profile_constraint
        )
        self.last_motion_profile_target_speed = target_speed
        self.last_motion_profile_speed_error = speed_error
        self.last_running_activation = running_activation
        self.last_stability_override = stability_override
        self.last_braking_activation = braking_activation
        self.last_flight_authority = flight_authority
        self.last_braking_foot_shift = braking_foot_shift
        self.last_impact_sagittal_foot_shift = impact_sagittal_shift
        self.last_impact_lateral_foot_shift = float(
            lateral_foot_shift
        )
        self.last_heading_error_rad = heading_error
        self.last_policy_deceleration_authority = (
            policy_deceleration_authority
        )
        self.locomotion_sagittal_foot_shift = float(
            np.clip(
                braking_foot_shift + impact_sagittal_shift,
                -self.governor_braking_maximum_foot_shift,
                self.governor_braking_maximum_foot_shift,
            )
        )
        self.locomotion_lateral_foot_shift = lateral_foot_shift
        self.locomotion_yaw_rate_correction = yaw_correction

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
        base_duty_factor = float(
            np.interp(
                equivalent_speed,
                self.envelope_speed_knots,
                self.envelope_duty_factor,
            )
        )
        self.duty_factor = float(
            base_duty_factor
            + self.last_flight_authority
            * (
                self.governor_flight_duty_factor
                - base_duty_factor
            )
        )
        self.duty_factor = float(
            self.duty_factor
            + self.last_braking_activation
            * (
                self.governor_braking_duty_factor
                - self.duty_factor
            )
        )
        self.duty_factor = float(
            np.clip(
                self.duty_factor
                + self.last_stability_override
                * (
                    self.active_impact_capture_prior[
                        "impact-duty-factor-delta"
                    ]
                    * self.impact_capture_prior_gate
                    + self.policy_parameter_residual[
                        "impact-duty-factor-delta"
                    ]
                ),
                0.5,
                0.7,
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
        self.frequency_hz *= (
            1.0
            + self.last_braking_activation
            * (self.governor_braking_frequency_scale - 1.0)
        )
        self.frequency_hz *= (
            1.0
            + self.last_stability_override
            * (
                self.active_impact_capture_prior[
                    "impact-frequency-scale-delta"
                ]
                * self.impact_capture_prior_gate
                + self.policy_parameter_residual[
                    "impact-frequency-scale-delta"
                ]
            )
        )
        self.trajectory_velocity_scale *= (
            1.0
            + self.last_braking_activation
            * (self.governor_braking_stride_scale - 1.0)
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

    def _recovery_reflex_acceleration(
        self,
        tilt: np.ndarray,
        angular_velocity: np.ndarray,
    ) -> np.ndarray:
        recovery_active = bool(
            self.runtime_state.get(
                "missionRecoveryActive", 0.0
            )
            >= 0.5
            and self.backward_impact_capture_prior_route >= 0.5
        )
        if recovery_active and not self.recovery_contact_wbc_was_recovery:
            self.recovery_contact_wbc_entered_at = (
                self.recovery_contact_wbc_time
            )
            self.recovery_contact_wbc_latched_off = False
            self.recovery_contact_wbc_pending_contacts[:] = False
            self.recovery_contact_wbc_latched_contacts[:] = False
            self.recovery_contact_wbc_pending_since = (
                self.recovery_contact_wbc_time
            )
        if not recovery_active:
            self.recovery_contact_wbc_latched_off = False
        elapsed = max(
            0.0,
            self.recovery_contact_wbc_time
            - self.recovery_contact_wbc_entered_at,
        )
        if (
            recovery_active
            and not self.recovery_contact_wbc_latched_off
            and elapsed
            >= self.recovery_contact_wbc_minimum_active_seconds
            and float(np.linalg.norm(tilt, ord=np.inf))
            <= self.recovery_contact_wbc_exit_tilt
            and float(
                np.linalg.norm(angular_velocity, ord=np.inf)
            )
            <= self.recovery_contact_wbc_exit_rate
        ):
            self.recovery_contact_wbc_latched_off = True
        capture_active = bool(
            recovery_active
            and not self.recovery_contact_wbc_latched_off
        )
        entry_activation = (
            1.0
            if self.recovery_contact_wbc_entry_ramp_seconds <= 0.0
            else self._smootherstep(
                elapsed
                / self.recovery_contact_wbc_entry_ramp_seconds
            )
        )
        self.recovery_reflex_inverse_dynamics_blend = (
            self.recovery_contact_wbc_blend * entry_activation
            if capture_active
            else self.nominal_recovery_reflex_inverse_dynamics_blend
        )
        self.recovery_contact_wbc_was_recovery = recovery_active
        self.last_recovery_contact_wbc_elapsed = elapsed
        return super()._recovery_reflex_acceleration(
            tilt, angular_velocity
        )

    def _inverse_dynamics_action(
        self,
        position: np.ndarray,
        velocity: np.ndarray,
        orientation: np.ndarray,
        base_height: float,
        base_velocity: np.ndarray,
        body_planar_command: np.ndarray,
        yaw_command: float,
        target: np.ndarray,
        target_velocity: np.ndarray,
        planned_contacts: np.ndarray,
    ) -> np.ndarray:
        recovery_active = bool(
            self.runtime_state.get(
                "missionRecoveryActive", 0.0
            )
            >= 0.5
            and self.backward_impact_capture_prior_route >= 0.5
        )
        measured_contacts = (
            self.recovery_contact_wbc_forces
            >= self.recovery_contact_wbc_onset
        )
        capture_active = bool(
            recovery_active
            and not self.recovery_contact_wbc_latched_off
        )
        measured_contacts_valid = bool(
            int(np.count_nonzero(measured_contacts))
            >= self.recovery_contact_wbc_minimum_contacts
        )
        if (
            capture_active
            and measured_contacts_valid
            and not np.array_equal(
                measured_contacts,
                self.recovery_contact_wbc_pending_contacts,
            )
        ):
            self.recovery_contact_wbc_pending_contacts = (
                measured_contacts.copy()
            )
            self.recovery_contact_wbc_pending_since = (
                self.recovery_contact_wbc_time
            )
        if (
            capture_active
            and measured_contacts_valid
            and (
                self.recovery_contact_wbc_time
                - self.recovery_contact_wbc_pending_since
            )
            >= self.recovery_contact_wbc_debounce_seconds
        ):
            self.recovery_contact_wbc_latched_contacts = (
                measured_contacts.copy()
            )
        use_measured_contacts = bool(
            capture_active
            and int(
                np.count_nonzero(
                    self.recovery_contact_wbc_latched_contacts
                )
            )
            >= self.recovery_contact_wbc_minimum_contacts
        )
        force_contacts = (
            self.recovery_contact_wbc_latched_contacts
            if use_measured_contacts
            else np.asarray(planned_contacts, dtype=bool)
        )
        self.last_recovery_contact_wbc_active = bool(
            capture_active and use_measured_contacts
        )
        self.last_recovery_contact_wbc_contacts = (
            force_contacts.copy()
        )
        self.last_recovery_contact_wbc_source = (
            "measured" if use_measured_contacts else "planned"
        )
        return super()._inverse_dynamics_action(
            position,
            velocity,
            orientation,
            base_height,
            base_velocity,
            body_planar_command,
            yaw_command,
            target,
            target_velocity,
            force_contacts,
        )

    def act(self, observation, time_seconds: float):
        """Ramp each diagonal pair into load instead of striking the floor."""

        self._update_locomotion_governor(
            observation, time_seconds
        )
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
        measured_foot_forces = np.asarray(
            observation["foot-contact-force"], dtype=np.float64
        )
        self.recovery_contact_wbc_forces = (
            measured_foot_forces.copy()
        )
        self.recovery_contact_wbc_time = float(time_seconds)
        base_velocity = np.asarray(
            observation["base-velocity"], dtype=np.float64
        )
        joint_position = np.asarray(
            observation["joint-position"], dtype=np.float64
        ).reshape(4, 3)
        orientation = np.asarray(
            observation["base-orientation"], dtype=np.float64
        )
        orientation_w, orientation_x, orientation_y, orientation_z = (
            orientation
        )
        body_to_world_vertical = np.asarray(
            [
                2.0
                * (
                    orientation_x * orientation_z
                    - orientation_w * orientation_y
                ),
                2.0
                * (
                    orientation_y * orientation_z
                    + orientation_w * orientation_x
                ),
                1.0
                - 2.0
                * (
                    orientation_x * orientation_x
                    + orientation_y * orientation_y
                ),
            ],
            dtype=np.float64,
        )
        relative_foot_positions = np.asarray(
            [
                self.forward_kinematics(leg, joint_position[leg])
                for leg in range(4)
            ],
            dtype=np.float64,
        )
        relative_foot_heights = (
            relative_foot_positions @ body_to_world_vertical
        )
        contact_activation = np.asarray(
            [
                self._smoothstep(
                    (
                        float(force)
                        - self.support_aware_impact_contact_onset
                    )
                    / (
                        self.support_aware_impact_contact_full
                        - self.support_aware_impact_contact_onset
                    )
                )
                for force in measured_foot_forces
            ],
            dtype=np.float64,
        )
        cycle_fractions = np.asarray(
            [
                float(
                    np.mod(
                        predicted_phase + self.phase_offsets[leg],
                        2.0 * np.pi,
                    )
                    / (2.0 * np.pi)
                )
                for leg in range(4)
            ],
            dtype=np.float64,
        )
        planned_contacts = cycle_fractions < self.duty_factor
        support_reflex_enabled = bool(
            self.impact_capture_prior_gate > 0.0
            and self.support_aware_impact_fast_route
            and self.impact_disturbance_axis == 1
            and self.impact_disturbance_direction != 0.0
            and (
                self.support_aware_impact_extension > 0.0
                or self.support_aware_impact_lateral_shift > 0.0
            )
        )
        if (
            support_reflex_enabled
            and self.support_aware_impact_leg < 0
        ):
            impacted_legs = np.flatnonzero(
                (
                    self.side_sign
                    * self.impact_disturbance_direction
                    > 0.5
                )
                & planned_contacts
            )
            if impacted_legs.size:
                self.support_aware_impact_leg = int(
                    impacted_legs[
                        np.argmin(
                            measured_foot_forces[impacted_legs]
                        )
                    ]
                )
        elif not (
            self.runtime_state.get(
                "missionDisturbanceActive", 0.0
            )
            >= 0.5
            or self.runtime_state.get(
                "missionRecoveryActive", 0.0
            )
            >= 0.5
        ):
            self.support_aware_impact_leg = -1
            self.support_aware_impact_completed = False
        if (
            self.support_aware_impact_leg >= 0
            and not self.support_aware_impact_completed
            and self.support_aware_impact_activation[
                self.support_aware_impact_leg
            ]
            >= 0.2
            and contact_activation[
                self.support_aware_impact_leg
            ]
            >= 0.8
        ):
            self.support_aware_impact_completed = True
        target_support_activation = np.zeros(4, dtype=np.float64)
        target_support_shift = np.zeros((4, 3), dtype=np.float64)
        if (
            support_reflex_enabled
            and self.support_aware_impact_leg >= 0
            and not self.support_aware_impact_completed
        ):
            target_support_activation[
                self.support_aware_impact_leg
            ] = (
                1.0
                - contact_activation[
                    self.support_aware_impact_leg
                ]
            ) * self.impact_capture_prior_gate
            target_support_shift[:, 1] = (
                self.impact_disturbance_direction
                * self.support_aware_impact_lateral_shift
                * target_support_activation
            )
            target_support_shift[:, 2] = (
                -self.support_aware_impact_extension
                * target_support_activation
            )
        if delta_seconds > 0.0:
            activation_rate = np.where(
                target_support_activation
                >= self.support_aware_impact_activation,
                self.support_aware_impact_entry_rate
                / max(
                    self.support_aware_impact_extension,
                    self.support_aware_impact_lateral_shift,
                    1e-9,
                ),
                self.support_aware_impact_release_rate
                / max(
                    self.support_aware_impact_extension,
                    self.support_aware_impact_lateral_shift,
                    1e-9,
                ),
            )
            self.support_aware_impact_activation += np.clip(
                target_support_activation
                - self.support_aware_impact_activation,
                -activation_rate * delta_seconds,
                activation_rate * delta_seconds,
            )
            support_shift_rate = np.where(
                np.abs(target_support_shift)
                >= np.abs(self.support_aware_impact_shift),
                self.support_aware_impact_entry_rate,
                self.support_aware_impact_release_rate,
            )
            self.support_aware_impact_shift += np.clip(
                target_support_shift - self.support_aware_impact_shift,
                -support_shift_rate * delta_seconds,
                support_shift_rate * delta_seconds,
            )
        else:
            self.support_aware_impact_activation = (
                target_support_activation.copy()
            )
            self.support_aware_impact_shift = (
                target_support_shift.copy()
            )
        adjusted_home_feet += self.support_aware_impact_shift
        self.last_support_aware_contact_activation = (
            contact_activation
        )
        self.last_support_aware_planned_contacts = planned_contacts
        late_swing_threshold = (
            self.duty_factor
            + (1.0 - self.duty_factor)
            * (1.0 - self.landing_preload_fraction)
        )
        local_foothold_phase_eligible = (
            planned_contacts
            | (cycle_fractions >= late_swing_threshold)
        )
        local_foothold_activation = (
            local_foothold_phase_eligible.astype(np.float64)
            * (1.0 - contact_activation)
        )
        local_sagittal_residual = np.asarray(
            [
                self.policy_parameter_residual[
                    f"impact-local-sagittal-{leg}-m"
                ]
                for leg in self.leg_names
            ],
            dtype=np.float64,
        ) + self.policy_parameter_residual[
            "impact-support-selected-sagittal-m"
        ]
        local_extension_residual = np.asarray(
            [
                self.policy_parameter_residual[
                    f"impact-local-extension-{leg}-m"
                ]
                for leg in self.leg_names
            ],
            dtype=np.float64,
        ) + self.policy_parameter_residual[
            "impact-support-selected-extension-m"
        ]
        local_foothold_shift = np.zeros((4, 3), dtype=np.float64)
        local_foothold_shift[:, 0] = (
            local_sagittal_residual * local_foothold_activation
        )
        local_foothold_shift[:, 2] = (
            -local_extension_residual * local_foothold_activation
        )
        adjusted_home_feet += local_foothold_shift
        self.last_local_foothold_activation = (
            local_foothold_activation
        )
        self.last_local_foothold_shift = local_foothold_shift
        touchdown_pair_sync_target = np.zeros(4, dtype=np.float64)
        touchdown_pair_height_error = np.zeros(4, dtype=np.float64)
        if (
            self.last_flight_authority > 0.0
            and self.governor_touchdown_pair_sync_gain > 0.0
            and self.governor_touchdown_pair_sync_maximum_shift > 0.0
        ):
            for pair in ((0, 3), (1, 2)):
                pair_cycle_fraction = float(
                    np.mod(
                        predicted_phase + self.phase_offsets[pair[0]],
                        2.0 * np.pi,
                    )
                    / (2.0 * np.pi)
                )
                touchdown_activation = 0.0
                if pair_cycle_fraction < self.duty_factor:
                    pair_stance_progress = (
                        pair_cycle_fraction / self.duty_factor
                    )
                    if (
                        self.landing_fraction > 0.0
                        and pair_stance_progress < self.landing_fraction
                    ):
                        touchdown_activation = (
                            1.0
                            - self._smootherstep(
                                pair_stance_progress
                                / self.landing_fraction
                            )
                        )
                elif self.landing_preload_fraction > 0.0:
                    pair_swing_progress = (
                        pair_cycle_fraction - self.duty_factor
                    ) / (1.0 - self.duty_factor)
                    if (
                        pair_swing_progress
                        > 1.0 - self.landing_preload_fraction
                    ):
                        touchdown_activation = self._smootherstep(
                            (
                                pair_swing_progress
                                - (
                                    1.0
                                    - self.landing_preload_fraction
                                )
                            )
                            / self.landing_preload_fraction
                        )
                pair_mean_height = float(
                    np.mean(relative_foot_heights[list(pair)])
                )
                for leg in pair:
                    height_error = (
                        pair_mean_height
                        - float(relative_foot_heights[leg])
                    )
                    touchdown_pair_height_error[leg] = height_error
                    touchdown_pair_sync_target[leg] = float(
                        np.clip(
                            self.governor_touchdown_pair_sync_gain
                            * height_error,
                            -self.governor_touchdown_pair_sync_maximum_shift,
                            self.governor_touchdown_pair_sync_maximum_shift,
                        )
                        * self.last_flight_authority
                        * touchdown_activation
                    )
        if (
            self.governor_touchdown_pair_sync_rate > 0.0
            and delta_seconds > 0.0
        ):
            maximum_sync_delta = (
                self.governor_touchdown_pair_sync_rate
                * delta_seconds
            )
            self.touchdown_pair_sync_shift += np.clip(
                touchdown_pair_sync_target
                - self.touchdown_pair_sync_shift,
                -maximum_sync_delta,
                maximum_sync_delta,
            )
        else:
            self.touchdown_pair_sync_shift = (
                touchdown_pair_sync_target.copy()
            )
        adjusted_home_feet[:, 2] += self.touchdown_pair_sync_shift
        impact_foot_extension = np.asarray(
            [
                self.policy_parameter_residual[
                    f"impact-foot-extension-{leg}-m"
                ]
                for leg in self.leg_names
            ],
            dtype=np.float64,
        )
        adjusted_home_feet[:, 2] -= (
            self.last_stability_override * impact_foot_extension
        )
        self.last_touchdown_pair_height_error = (
            touchdown_pair_height_error
        )
        running_launch_stance_fraction = float(
            np.clip(
                self.governor_running_launch_stance_fraction
                + self.policy_parameter_residual[
                    "running-launch-stance-fraction-delta"
                ]
                * self.last_flight_authority,
                0.36,
                0.48,
            )
        )
        effective_landing_clearance = float(
            np.clip(
                self.landing_clearance
                + self.policy_parameter_residual[
                    "running-landing-clearance-delta-m"
                ]
                * self.last_flight_authority,
                0.012,
                0.018,
            )
        )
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
        if (
            self.landing_fraction > 0.0
            and effective_landing_clearance > 0.0
        ):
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
                            effective_landing_clearance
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
                        effective_landing_clearance
                        * self._smoothstep(swing_progress)
                    )
                if (
                    self.last_flight_authority > 0.0
                    and cycle_fraction < self.duty_factor
                    and running_launch_stance_fraction > 0.0
                ):
                    launch_progress = np.clip(
                        (
                            stance_progress
                            - (
                                1.0
                                - running_launch_stance_fraction
                            )
                        )
                        / running_launch_stance_fraction,
                        0.0,
                        1.0,
                    )
                    adjusted_home_feet[leg, 2] -= (
                        self.governor_running_launch_extension
                        * self.last_flight_authority
                        * float(
                            np.clip(
                                1.0
                                + self.governor_running_launch_force_balance_gain
                                * (
                                    0.5
                                    * (
                                        measured_foot_forces[leg]
                                        + measured_foot_forces[3 - leg]
                                    )
                                    - measured_foot_forces[leg]
                                )
                                / max(
                                    0.5
                                    * (
                                        measured_foot_forces[leg]
                                        + measured_foot_forces[3 - leg]
                                    ),
                                    1.0,
                                ),
                                0.75,
                                1.25,
                            )
                        )
                        * self._smootherstep(float(launch_progress))
                    )
                elif (
                    self.last_flight_authority > 0.0
                    and cycle_fraction >= self.duty_factor
                    and self.governor_running_launch_release_fraction > 0.0
                    and swing_progress
                    < self.governor_running_launch_release_fraction
                ):
                    release_progress = (
                        swing_progress
                        / self.governor_running_launch_release_fraction
                    )
                    adjusted_home_feet[leg, 2] -= (
                        self.governor_running_launch_extension
                        * self.last_flight_authority
                        * (1.0 - self._smootherstep(release_progress))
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
            "locomotionGovernor": self.locomotion_governor_name,
            "locomotionMotionProfile": self.last_motion_profile,
            "locomotionOuterMotionProfileState": (
                self.last_outer_motion_profile_state
            ),
            "locomotionOuterMotionProfileConstraint": (
                self.last_outer_motion_profile_constraint
            ),
            "locomotionMotionProfileTargetSpeedMps": (
                self.last_motion_profile_target_speed
            ),
            "locomotionTargetSpeedRateMps2": (
                self.last_governor_target_speed_rate
            ),
            "locomotionMotionProfileSpeedErrorMps": (
                self.last_motion_profile_speed_error
            ),
            "locomotionRunningActivation": self.last_running_activation,
            "locomotionStabilityOverride": self.last_stability_override,
            "locomotionBrakingActivation": self.last_braking_activation,
            "locomotionFlightAuthority": self.last_flight_authority,
            "locomotionTouchdownPairHeightErrorM": (
                self.last_touchdown_pair_height_error.tolist()
            ),
            "locomotionRecoveryContactWbcActive": (
                self.last_recovery_contact_wbc_active
            ),
            "locomotionRecoveryContactWbcContacts": (
                self.last_recovery_contact_wbc_contacts.tolist()
            ),
            "locomotionRecoveryContactWbcSource": (
                self.last_recovery_contact_wbc_source
            ),
            "locomotionRecoveryContactWbcBlend": (
                self.recovery_contact_wbc_blend
            ),
            "locomotionRecoveryContactWbcLatchedOff": (
                self.recovery_contact_wbc_latched_off
            ),
            "locomotionRecoveryContactWbcElapsedSeconds": (
                self.last_recovery_contact_wbc_elapsed
            ),
            "locomotionRecoveryContactWbcDebounceSeconds": (
                self.recovery_contact_wbc_debounce_seconds
            ),
            "locomotionRecoveryContactWbcEntryRampSeconds": (
                self.recovery_contact_wbc_entry_ramp_seconds
            ),
            "locomotionRecoveryContactWbcRouteMatched": (
                self.backward_impact_capture_prior_route >= 0.5
            ),
            "locomotionTouchdownPairSyncShiftM": (
                self.touchdown_pair_sync_shift.tolist()
            ),
            "locomotionRunningLaunchStanceFractionResidual": (
                self.policy_parameter_residual[
                    "running-launch-stance-fraction-delta"
                ]
            ),
            "locomotionRunningLandingClearanceResidualM": (
                self.policy_parameter_residual[
                    "running-landing-clearance-delta-m"
                ]
            ),
            "locomotionBrakingSagittalCaptureResidualSeconds": (
                self.policy_parameter_residual[
                    "braking-sagittal-capture-gain-delta-seconds"
                ]
            ),
            "locomotionBrakingLateralCaptureResidualSeconds": (
                self.policy_parameter_residual[
                    "braking-lateral-capture-gain-seconds"
                ]
            ),
            "locomotionBrakingFootShiftM": self.last_braking_foot_shift,
            "locomotionImpactSagittalFootShiftM": (
                self.last_impact_sagittal_foot_shift
            ),
            "locomotionImpactLateralFootShiftM": (
                self.last_impact_lateral_foot_shift
            ),
            "locomotionImpactParameterResidual": {
                name: self.policy_parameter_residual[name]
                for name in (
                    "impact-sagittal-capture-gain-seconds",
                    "impact-lateral-capture-gain-seconds",
                    "impact-yaw-capture-gain-delta-seconds",
                    "impact-heading-hold-kp-delta-per-second",
                    "impact-duty-factor-delta",
                    "impact-frequency-scale-delta",
                )
            },
            "locomotionImpactCapturePrior": dict(
                self.impact_capture_prior
            ),
            "locomotionBackwardImpactCapturePrior": dict(
                self.backward_impact_capture_prior
            ),
            "locomotionActiveImpactCapturePrior": dict(
                self.active_impact_capture_prior
            ),
            "locomotionImpactCapturePriorGate": (
                self.impact_capture_prior_gate
            ),
            "locomotionImpactCapturePriorRoute": (
                self.impact_capture_prior_route
            ),
            "locomotionBackwardImpactCapturePriorRoute": (
                self.backward_impact_capture_prior_route
            ),
            "locomotionImpactDisturbanceAxis": (
                self.impact_disturbance_axis
            ),
            "locomotionImpactDisturbanceDirection": (
                self.impact_disturbance_direction
            ),
            "locomotionImpactDirectionLatchVelocityErrorMps": (
                self.impact_direction_latch_velocity_error
            ),
            "locomotionImpactSagittalDirectionLatchVelocityErrorMps": (
                self.impact_sagittal_direction_latch_velocity_error
            ),
            "locomotionImpactTiltedLateralDirectionLatchVelocityErrorMps": (
                self.impact_tilted_lateral_direction_latch_velocity_error
            ),
            "locomotionImpactTiltedLateralThresholdRad": (
                self.impact_tilted_lateral_threshold
            ),
            "locomotionImpactBodyVelocityErrorDeltaMps": (
                self.last_impact_body_velocity_error_delta.tolist()
            ),
            "locomotionSupportAwareImpactFastLatch": (
                self.last_support_aware_fast_latch
            ),
            "locomotionSupportAwareImpactFastRoute": (
                self.support_aware_impact_fast_route
            ),
            "locomotionSupportAwareImpactContactActivation": (
                self.last_support_aware_contact_activation.tolist()
            ),
            "locomotionSupportAwareImpactPlannedContacts": (
                self.last_support_aware_planned_contacts.tolist()
            ),
            "locomotionSupportAwareImpactActivation": (
                self.support_aware_impact_activation.tolist()
            ),
            "locomotionSupportAwareImpactLeg": (
                self.support_aware_impact_leg
            ),
            "locomotionSupportAwareImpactCompleted": (
                self.support_aware_impact_completed
            ),
            "locomotionSupportAwareImpactShiftM": (
                self.support_aware_impact_shift.tolist()
            ),
            "locomotionLocalFootholdActivation": (
                self.last_local_foothold_activation.tolist()
            ),
            "locomotionLocalFootholdSagittalResidualM": [
                self.policy_parameter_residual[
                    f"impact-local-sagittal-{leg}-m"
                ]
                for leg in self.leg_names
            ],
            "locomotionLocalFootholdExtensionResidualM": [
                self.policy_parameter_residual[
                    f"impact-local-extension-{leg}-m"
                ]
                for leg in self.leg_names
            ],
            "locomotionSupportSelectedFootholdResidualM": {
                "sagittal": self.policy_parameter_residual[
                    "impact-support-selected-sagittal-m"
                ],
                "extension": self.policy_parameter_residual[
                    "impact-support-selected-extension-m"
                ],
            },
            "locomotionLocalFootholdAppliedShiftM": (
                self.last_local_foothold_shift.tolist()
            ),
            "locomotionImpactFootExtensionResidualM": [
                self.policy_parameter_residual[
                    f"impact-foot-extension-{leg}-m"
                ]
                for leg in self.leg_names
            ],
            "locomotionPolicyDecelerationAuthority": (
                self.last_policy_deceleration_authority
            ),
            "locomotionYawRateCorrectionRadPerSec": (
                self.locomotion_yaw_rate_correction
            ),
            "locomotionHeadingReferenceRad": self.heading_reference_rad,
            "locomotionHeadingErrorRad": self.last_heading_error_rad,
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
