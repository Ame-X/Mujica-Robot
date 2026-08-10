import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(
  await new Response(Bun.stdin.stream()).text(),
);
if (request.lab?.id !== "solo12-airborne-running") {
  throw new Error(
    "This researcher only accepts the solo12-airborne-running Lab",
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
  "crawl-to-transfer-airborne-trot-v29-short-measured-capture";
definition.config.locomotionGovernor = {
  name: "phase-anticipating-speed-governor-v29-short-measured-capture",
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
  decelerationCommandDropTriggerMps: 0.015,
  decelerationMeasuredErrorReleaseMps: 0.045,
  decelerationVelocityFilterSeconds: 0.1,
  decelerationMinimumHoldSeconds: 0.12,
  decelerationMaximumHoldSeconds: 0.3,
  stabilityTiltOnsetRad: 0.05,
  stabilityTiltFullRad: 0.12,
  stabilityYawRateOnsetRadPerSec: 0.15,
  stabilityYawRateFullRadPerSec: 0.55,
  yawCaptureGainSeconds: 0.45,
  yawCaptureMaximumRateRadPerSec: 0.35,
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
const updatedImplementation = implementation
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
        self.governor_deceleration_command_drop_trigger = float(
            governor["decelerationCommandDropTriggerMps"]
        )
        self.governor_deceleration_measured_error_release = float(
            governor["decelerationMeasuredErrorReleaseMps"]
        )
        self.governor_deceleration_velocity_filter_seconds = float(
            governor["decelerationVelocityFilterSeconds"]
        )
        self.governor_deceleration_minimum_hold_seconds = float(
            governor["decelerationMinimumHoldSeconds"]
        )
        self.governor_deceleration_maximum_hold_seconds = float(
            governor["decelerationMaximumHoldSeconds"]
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
            and 0.0
            <= self.governor_braking_foot_placement_gain
            <= 0.2
        ):
            raise RuntimeError(
                "Locomotion governor braking foot placement exceeds bounds"
            )
        if not (
            0.0
            < self.governor_deceleration_command_drop_trigger
            <= 0.1
            and 0.0
            < self.governor_deceleration_measured_error_release
            <= 0.1
            and 0.0
            < self.governor_deceleration_velocity_filter_seconds
            <= 1.0
            and 0.0
            <= self.governor_deceleration_minimum_hold_seconds
            <= self.governor_deceleration_maximum_hold_seconds
            <= 1.0
        ):
            raise RuntimeError(
                "Locomotion governor measured deceleration thresholds "
                "exceed bounds"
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
        self.last_governor_target_speed = 0.0
        self.deceleration_hold_active = False
        self.deceleration_hold_entered_at_seconds = None
        self.filtered_body_planar_velocity = np.zeros(
            2, dtype=np.float64
        )
        self.last_measured_planar_tracking_error = 0.0`,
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
        body_planar_velocity = world_to_body @ base_velocity[:2]
        measurement_delta_seconds = (
            0.0
            if self.last_time is None
            else max(0.0, float(time_seconds) - self.last_time)
        )
        measurement_alpha = (
            1.0
            - np.exp(
                -measurement_delta_seconds
                / self.governor_deceleration_velocity_filter_seconds
            )
        )
        self.filtered_body_planar_velocity += (
            measurement_alpha
            * (
                body_planar_velocity
                - self.filtered_body_planar_velocity
            )
        )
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
        current_speed = float(
            np.max(
                np.abs(current_physical_drive)
                * self.envelope_equivalent_forward_scales
            )
        )
        speed_error = target_speed - current_speed
        measured_planar_tracking_error = float(
            np.linalg.norm(
                self.filtered_body_planar_velocity - body_target
            )
        )
        command_speed_drop = (
            self.last_governor_target_speed - target_speed
        )
        if (
            command_speed_drop
            >= self.governor_deceleration_command_drop_trigger
        ):
            self.deceleration_hold_active = True
            self.deceleration_hold_entered_at_seconds = float(
                time_seconds
            )
        hold_elapsed_seconds = (
            0.0
            if self.deceleration_hold_entered_at_seconds is None
            else max(
                0.0,
                float(time_seconds)
                - self.deceleration_hold_entered_at_seconds,
            )
        )
        if (
            self.deceleration_hold_active
            and hold_elapsed_seconds
            >= self.governor_deceleration_minimum_hold_seconds
            and measured_planar_tracking_error
            <= self.governor_deceleration_measured_error_release
            and abs(speed_error) <= 0.01
        ):
            self.deceleration_hold_active = False
            self.deceleration_hold_entered_at_seconds = None
        elif (
            self.deceleration_hold_active
            and hold_elapsed_seconds
            >= self.governor_deceleration_maximum_hold_seconds
        ):
            self.deceleration_hold_active = False
            self.deceleration_hold_entered_at_seconds = None
        self.last_governor_target_speed = target_speed
        self.last_measured_planar_tracking_error = (
            measured_planar_tracking_error
        )
        if target_speed <= 1e-6 and current_speed <= 1e-6:
            profile = "stand"
        elif target_speed <= 1e-6:
            profile = "brake"
        elif self.deceleration_hold_active:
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
            1.0
            if (
                profile in ("decelerate", "brake")
                or self.deceleration_hold_active
            )
            else 0.0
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
        braking_foot_shift = float(
            np.clip(
                self.governor_braking_foot_placement_gain
                * body_planar_velocity[0]
                * braking_activation,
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
        self.locomotion_sagittal_foot_shift = braking_foot_shift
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
                    and self.governor_running_launch_stance_fraction > 0.0
                ):
                    launch_progress = np.clip(
                        (
                            stance_progress
                            - (
                                1.0
                                - self.governor_running_launch_stance_fraction
                            )
                        )
                        / self.governor_running_launch_stance_fraction,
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
            "locomotionMeasuredPlanarTrackingErrorMps": (
                self.last_measured_planar_tracking_error
            ),
            "locomotionDecelerationHoldActive": (
                self.deceleration_hold_active
            ),
            "locomotionYawRateCorrectionRadPerSec": (
                self.locomotion_yaw_rate_correction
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

process.stdout.write(JSON.stringify({
  strategy: "short-filtered-deceleration-hold-v29",
  hypothesis:
    "The 450 ms filtered capture pulse preserved loaded flight, progress, terminal tracking, smoothness, and stop but delayed first settling to 1.635 s. Shorten only the maximum pulse to 300 ms, below one gait cycle, while retaining the measured release and every high-speed parameter.",
  expectedEffect:
    "Bring loaded deceleration settling inside 1.5 s and preserve enough bounded capture to close the lateral terminal residual before strict screening reaches slippery transfer.",
}));
