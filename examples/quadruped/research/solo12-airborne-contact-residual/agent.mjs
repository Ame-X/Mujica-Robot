import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(
  await new Response(Bun.stdin.stream()).text(),
);
if (request.lab?.id !== "solo12-airborne-contact-residual") {
  throw new Error(
    "This researcher only accepts the solo12-airborne-contact-residual Lab",
  );
}

const controllerRoot = resolve(
  request.workspace,
  "controllers/solo12-command-crawl",
);
const definitionPath = resolve(controllerRoot, "controller.json");
const definition = JSON.parse(await readFile(definitionPath, "utf8"));
definition.name = "Solo12 unified locomotion-governor teacher";
definition.config.locomotionEnvelope.name =
  "crawl-to-transfer-airborne-trot-state-residual-prior-v2";
definition.config.locomotionGovernor = {
  name: "phase-anticipating-speed-governor-state-residual-prior-v2",
  runningOnsetSpeedMps: 0.18,
  runningFullSpeedMps: 0.23,
  flightDutyFactor: 0.42,
  runningLaunchExtensionM: 0.0075,
  runningLaunchStanceFraction: 0.42,
  runningLaunchReleaseFractionOfSwing: 0.18,
  runningLaunchForceBalanceGain: 0,
  flightAuthorityEntryRatePerSecond: 4,
  flightAuthorityExitRatePerSecond: 8,
  brakingActivationRatePerSecond: 8,
  brakingDutyFactor: 0.64,
  brakingFrequencyScale: 0.85,
  brakingStrideScale: 0.88,
  brakingFootPlacementGainSeconds: 0.08,
  brakingMaximumFootShiftM: 0.014,
  stabilityTiltOnsetRad: 0.05,
  stabilityTiltFullRad: 0.12,
  stabilityYawRateOnsetRadPerSec: 0.15,
  stabilityYawRateFullRadPerSec: 0.55,
  yawCaptureGainSeconds: 0.45,
  yawCaptureMaximumRateRadPerSec: 0.35,
  policyDecelerationAuthoritySeconds: 2.5,
};
definition.config.trajectoryTrot.landingClearanceM = 0.015;
definition.config.trajectoryTrot.landingFractionOfStance = 0.3;
definition.config.trajectoryTrot.landingPreloadFractionOfSwing = 0.2;
definition.config.trajectoryTrot.kpKnee = 9.8;
definition.config.trajectoryTrot.maximumTargetJointSpeedRadPerSec = 8;
definition.config.trajectoryTrot.maximumTorqueSlewNmPerSec = 27.5;
await writeFile(
  definitionPath,
  `${JSON.stringify(definition, null, 2)}\n`,
);

const implementationPath = resolve(controllerRoot, "trajectory_trot.py");
const implementation = await readFile(implementationPath, "utf8");
let updatedImplementation = implementation
  .replace(
    `                float(teacher["kpSagittal"]),
                float(teacher["kpSagittal"]),`,
    `                float(teacher["kpSagittal"]),
                float(teacher.get("kpKnee", teacher["kpSagittal"])),`,
  )
  .replace(
    `        envelope = config["locomotionEnvelope"]`,
    `        governor = config["locomotionGovernor"]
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
        self.governor_policy_deceleration_authority_seconds = float(
            governor["policyDecelerationAuthoritySeconds"]
        )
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
        envelope = config["locomotionEnvelope"]`,
  )
  .replace(
    `        self.last_landing_torque_scales = np.ones(
            4, dtype=np.float64
        )`,
    `        self.last_landing_torque_scales = np.ones(
            4, dtype=np.float64
        )
        self.last_motion_profile = "stand"
        self.last_motion_profile_target_speed = 0.0
        self.last_motion_profile_speed_error = 0.0
        self.last_running_activation = 0.0
        self.last_stability_override = 0.0
        self.last_braking_activation = 0.0
        self.last_flight_authority = 0.0
        self.last_braking_foot_shift = 0.0
        self.locomotion_yaw_rate_correction = 0.0
        self.locomotion_sagittal_foot_shift = 0.0
        self.locomotion_lateral_foot_shift = 0.0
        self.last_governor_target_speed = 0.0
        self.policy_deceleration_authority_until_seconds = 0.0
        self.last_policy_deceleration_authority = 0.0`,
  )
  .replace(
    `    def _recovery_foot_placement(
        self,
        observation,
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray]:`,
    `    @staticmethod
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
        target_speed = float(
            np.max(
                np.abs(target_physical_drive)
                * self.envelope_equivalent_forward_scales
            )
        )
        if (
            target_speed > 1e-6
            and self.last_governor_target_speed - target_speed >= 0.05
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
        current_speed = float(
            np.max(
                np.abs(current_physical_drive)
                * self.envelope_equivalent_forward_scales
            )
        )
        speed_error = target_speed - current_speed
        if target_speed <= 1e-6 and current_speed <= 1e-6:
            profile = "stand"
        elif target_speed <= 1e-6:
            profile = "brake"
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
        governor_delta_seconds = (
            0.0
            if self.last_time is None
            else max(0.0, float(time_seconds) - self.last_time)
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
        braking_foot_shift = float(
            np.clip(
                (
                    self.governor_braking_foot_placement_gain
                    + self.policy_parameter_residual[
                        "braking-sagittal-capture-gain-delta-seconds"
                    ]
                    * policy_deceleration_authority
                )
                * body_planar_velocity[0]
                * braking_activation,
                -self.governor_braking_maximum_foot_shift,
                self.governor_braking_maximum_foot_shift,
            )
        )
        lateral_foot_shift = float(
            np.clip(
                self.policy_parameter_residual[
                    "braking-lateral-capture-gain-seconds"
                ]
                * body_planar_velocity[1]
                * policy_deceleration_authority,
                -self.governor_braking_maximum_foot_shift,
                self.governor_braking_maximum_foot_shift,
            )
        )
        yaw_correction = float(
            np.clip(
                -self.governor_yaw_capture_gain * base_velocity[5],
                -self.governor_yaw_capture_maximum_rate,
                self.governor_yaw_capture_maximum_rate,
            )
            * running_activation
        )
        self.last_motion_profile = profile
        self.last_motion_profile_target_speed = target_speed
        self.last_motion_profile_speed_error = speed_error
        self.last_running_activation = running_activation
        self.last_stability_override = stability_override
        self.last_braking_activation = braking_activation
        self.last_flight_authority = flight_authority
        self.last_braking_foot_shift = braking_foot_shift
        self.last_policy_deceleration_authority = (
            policy_deceleration_authority
        )
        self.locomotion_sagittal_foot_shift = braking_foot_shift
        self.locomotion_lateral_foot_shift = lateral_foot_shift
        self.locomotion_yaw_rate_correction = yaw_correction

    def _recovery_foot_placement(
        self,
        observation,
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray]:`,
  )
  .replace(
    `        self.duty_factor = float(
            np.interp(
                equivalent_speed,
                self.envelope_speed_knots,
                self.envelope_duty_factor,
            )
        )`,
    `        base_duty_factor = float(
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
        )`,
  )
  .replace(
    `        self.trajectory_clearance_activity = float(
            np.clip(
                equivalent_speed / self.envelope_clearance_full_speed,
                0.0,
                1.0,
            )
        )`,
    `        self.trajectory_clearance_activity = float(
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
        self.trajectory_velocity_scale *= (
            1.0
            + self.last_braking_activation
            * (self.governor_braking_stride_scale - 1.0)
        )`,
  )
  .replace(
    `        self._apply_locomotion_envelope()
        delta_seconds = (`,
    `        self._update_locomotion_governor(
            observation, time_seconds
        )
        self._apply_locomotion_envelope()
        delta_seconds = (`,
  )
  .replace(
    `        adjusted_home_feet = self.nominal_home_feet.copy()
        adjusted_home = self.home.copy()
        motion_command = np.asarray(`,
    `        adjusted_home_feet = self.nominal_home_feet.copy()
        adjusted_home = self.home.copy()
        measured_foot_forces = np.asarray(
            observation["foot-contact-force"], dtype=np.float64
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
        motion_command = np.asarray(`,
  )
  .replace(
    `                    adjusted_home_feet[leg, 2] += (
                        self.landing_clearance
                        * self._smoothstep(swing_progress)
                    )
        nominal_home = self.home`,
    `                    adjusted_home_feet[leg, 2] += (
                        self.landing_clearance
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
        nominal_home = self.home`,
  )
  .replace(
    `            "locomotionEnvelope": self.locomotion_envelope_name,`,
    `            "locomotionEnvelope": self.locomotion_envelope_name,
            "locomotionGovernor": self.locomotion_governor_name,
            "locomotionMotionProfile": self.last_motion_profile,
            "locomotionMotionProfileTargetSpeedMps": (
                self.last_motion_profile_target_speed
            ),
            "locomotionMotionProfileSpeedErrorMps": (
                self.last_motion_profile_speed_error
            ),
            "locomotionRunningActivation": self.last_running_activation,
            "locomotionStabilityOverride": self.last_stability_override,
            "locomotionBrakingActivation": self.last_braking_activation,
            "locomotionFlightAuthority": self.last_flight_authority,
            "locomotionBrakingFootShiftM": self.last_braking_foot_shift,
            "locomotionPolicyDecelerationAuthority": (
                self.last_policy_deceleration_authority
            ),
            "locomotionYawRateCorrectionRadPerSec": (
                self.locomotion_yaw_rate_correction
            ),`,
  );
updatedImplementation = updatedImplementation
  .replace(
    `        self.policy_parameter_residual = {
            "capture-sagittal-gain-delta-seconds": 0.0,
            "capture-lateral-scale-delta": 0.0,
        }`,
    `        self.policy_parameter_residual = {
            "capture-sagittal-gain-delta-seconds": 0.0,
            "capture-lateral-scale-delta": 0.0,
            "running-launch-stance-fraction-delta": 0.0,
            "running-landing-clearance-delta-m": 0.0,
            "braking-sagittal-capture-gain-delta-seconds": 0.0,
            "braking-lateral-capture-gain-seconds": 0.0,
        }`,
  )
  .replace(
    `    def set_policy_parameter_residual(self, residual) -> None:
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
`,
    `    def set_policy_parameter_residual(self, residual) -> None:
        """Accept the exact bounded state-dependent locomotion surface."""
        expected = {
            "running-launch-stance-fraction-delta",
            "running-landing-clearance-delta-m",
            "braking-sagittal-capture-gain-delta-seconds",
            "braking-lateral-capture-gain-seconds",
        }
        if not isinstance(residual, dict) or set(residual) != expected:
            raise RuntimeError(
                "State-dependent locomotion residual must contain exactly "
                f"{sorted(expected)}"
            )
        values = {
            name: float(residual[name])
            for name in expected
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
        }
        for name, value in values.items():
            lower, upper = bounds[name]
            if not lower <= value <= upper:
                raise RuntimeError(
                    f"State-dependent residual '{name}' exceeds bounds"
                )
        self.policy_parameter_residual.update(values)
`,
  )
  .replace(
    `        if self.landing_fraction > 0.0 and self.landing_clearance > 0.0:`,
    `        if (
            self.landing_fraction > 0.0
            and effective_landing_clearance > 0.0
        ):`,
  )
  .replace(
    `                            self.landing_clearance
                            * (1.0 - self._smoothstep(load_progress))`,
    `                            effective_landing_clearance
                            * (1.0 - self._smoothstep(load_progress))`,
  )
  .replace(
    `                        self.landing_clearance
                        * self._smoothstep(swing_progress)`,
    `                        effective_landing_clearance
                        * self._smoothstep(swing_progress)`,
  )
  .replace(
    `            "locomotionFlightAuthority": self.last_flight_authority,`,
    `            "locomotionFlightAuthority": self.last_flight_authority,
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
            ),`,
  );
if (updatedImplementation === implementation) {
  throw new Error(
    "Could not install the unified locomotion governor",
  );
}
await writeFile(implementationPath, updatedImplementation);

const basePath = resolve(controllerRoot, "controller.py");
const baseImplementation = await readFile(basePath, "utf8");
const updatedBase = baseImplementation
  .replace(
    `        foot_targets = self.home_feet.copy()
        swing_legs: list[str] = []`,
    `        foot_targets = self.home_feet.copy()
        foot_targets[:, 0] += float(
            getattr(self, "locomotion_sagittal_foot_shift", 0.0)
        )
        foot_targets[:, 1] += float(
            getattr(self, "locomotion_lateral_foot_shift", 0.0)
        )
        swing_legs: list[str] = []`,
  )
  .replace(
    `        yaw_rate = (
            self.nominal_command[2]
            * yaw_drive
            * float(getattr(self, "trajectory_velocity_scale", 1.0))
        )`,
    `        yaw_rate = (
            self.nominal_command[2]
            * yaw_drive
            * float(getattr(self, "trajectory_velocity_scale", 1.0))
            + float(
                getattr(self, "locomotion_yaw_rate_correction", 0.0)
            )
        )
        governed_world_planar_command = (
            world_to_body.T @ linear_velocity
        )`,
  )
  .replace(
    `                command[:2],
                float(command[2]),`,
    `                governed_world_planar_command,
                yaw_rate,`,
  );
if (updatedBase === baseImplementation) {
  throw new Error(
    "Could not install locomotion-governor hooks in the base controller",
  );
}
await writeFile(basePath, updatedBase);

const policyControllerPath = resolve(
  request.workspace,
  "controllers/solo12-airborne-contact-residual-policy/controller.json",
);
const policyController = JSON.parse(
  await readFile(policyControllerPath, "utf8"),
);
policyController.execution = {
  kind: "deterministic-actor-hold-v1",
  periodSteps: 20,
  phaseSteps: 0,
  hold: "zero-order-hold",
};
await writeFile(
  policyControllerPath,
  `${JSON.stringify(policyController, null, 2)}\n`,
);

process.stdout.write(JSON.stringify({
  strategy: "state-dependent-running-capture-residual-v2",
  hypothesis:
    "The strongest readable Program passes loaded and lateral physical-running evidence but misses lateral deceleration by 3.2 mm/s. A 50 Hz actor can condition launch-window, touchdown-clearance, sagittal capture, and lateral capture parameters on measured state while the 1 kHz Program retains gait phase, WBC, torque, slew, stability, and stop authority.",
  expectedEffect:
    "Select a deterministic checkpoint that preserves loaded flight and motion quality, closes lateral deceleration terminal tracking, transfers to slippery ground, and passes every locked no-reset Mission and regression gate.",
}));
