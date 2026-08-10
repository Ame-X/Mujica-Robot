from __future__ import annotations

import numpy as np

from .controller import (
    Solo12CommandCrawlController,
    quaternion_yaw,
)


def smoothstep(value: float) -> float:
    clipped = float(np.clip(value, 0.0, 1.0))
    return clipped * clipped * (3.0 - 2.0 * clipped)


class Solo12ContactSynchronizedCrawlController(
    Solo12CommandCrawlController
):
    """Mechanism-first crawl with explicit unload and load-transfer phases.

    The inherited controller assumes that a time-selected swing foot has left
    the floor. This candidate first shifts the body away from that foot, then
    uses measured contact to witness unload and touchdown before advancing the
    step. A deliberately large Cartesian foot clearance and placement make the
    mechanism observable; the accepted model-aware contact solve and torque
    authority remain unchanged.
    """

    PHASES = ("shift", "unload", "swing", "lower", "transfer")

    def __init__(self, config, runtime_context):
        super().__init__(config, runtime_context)
        mechanism = config["contactSynchronizedCrawl"]
        self.step_sequence = (0, 3, 1, 2)
        self.shift_longitudinal = float(
            mechanism["shiftLongitudinalM"]
        )
        self.shift_lateral = float(mechanism["shiftLateralM"])
        self.forward_step = float(mechanism["forwardStepM"])
        self.lateral_step = float(mechanism["lateralStepM"])
        self.yaw_step = float(mechanism["yawStepM"])
        self.mechanism_clearance = float(mechanism["clearanceM"])
        self.shift_seconds = float(mechanism["shiftSeconds"])
        self.unload_seconds = float(mechanism["unloadSeconds"])
        self.maximum_unload_seconds = float(
            mechanism["maximumUnloadSeconds"]
        )
        self.swing_seconds = float(mechanism["swingSeconds"])
        self.lower_seconds = float(mechanism["lowerSeconds"])
        self.maximum_lower_seconds = float(
            mechanism["maximumLowerSeconds"]
        )
        self.transfer_seconds = float(mechanism["transferSeconds"])
        self.contact_dwell_seconds = float(
            mechanism["contactDwellSeconds"]
        )

    def reset(self, seed: int) -> None:
        super().reset(seed)
        self.step_index = 0
        self.step_phase = "shift"
        self.step_phase_elapsed = 0.0
        self.contact_dwell = 0.0
        self.unload_timeout_count = 0
        self.touchdown_timeout_count = 0
        self.completed_step_count = 0
        self.last_actual_contacts = np.ones(4, dtype=bool)

    def telemetry(self):
        telemetry = super().telemetry()
        telemetry.update(
            {
                "gait": "contact-synchronized-quasi-static-crawl",
                "mechanismPhase": self.step_phase,
                "mechanismPhaseElapsedSeconds": (
                    self.step_phase_elapsed
                ),
                "plannedStepLeg": self.leg_names[
                    self.step_sequence[self.step_index]
                ],
                "actualContacts": self.last_actual_contacts.tolist(),
                "completedStepCount": self.completed_step_count,
                "unloadTimeoutCount": self.unload_timeout_count,
                "touchdownTimeoutCount": self.touchdown_timeout_count,
            }
        )
        return telemetry

    def _enter_phase(self, phase: str) -> None:
        self.step_phase = phase
        self.step_phase_elapsed = 0.0
        self.contact_dwell = 0.0

    def _advance_mechanism(
        self,
        delta_seconds: float,
        actual_contacts: np.ndarray,
    ) -> None:
        self.step_phase_elapsed += delta_seconds
        swing_leg = self.step_sequence[self.step_index]
        if self.step_phase == "shift":
            if self.step_phase_elapsed >= self.shift_seconds:
                self._enter_phase("unload")
            return
        if self.step_phase == "unload":
            if not actual_contacts[swing_leg]:
                self.contact_dwell += delta_seconds
            else:
                self.contact_dwell = 0.0
            if (
                self.step_phase_elapsed >= self.unload_seconds
                and self.contact_dwell >= self.contact_dwell_seconds
            ):
                self._enter_phase("swing")
            elif (
                self.step_phase_elapsed >= self.maximum_unload_seconds
            ):
                self.unload_timeout_count += 1
                self._enter_phase("swing")
            return
        if self.step_phase == "swing":
            if self.step_phase_elapsed >= self.swing_seconds:
                self._enter_phase("lower")
            return
        if self.step_phase == "lower":
            if actual_contacts[swing_leg]:
                self.contact_dwell += delta_seconds
            else:
                self.contact_dwell = 0.0
            if (
                self.step_phase_elapsed >= self.lower_seconds
                and self.contact_dwell >= self.contact_dwell_seconds
            ):
                self._enter_phase("transfer")
            elif self.step_phase_elapsed >= self.maximum_lower_seconds:
                self.touchdown_timeout_count += 1
                self._enter_phase("transfer")
            return
        if self.step_phase_elapsed >= self.transfer_seconds:
            self.completed_step_count += 1
            self.step_index = (self.step_index + 1) % len(
                self.step_sequence
            )
            self._enter_phase("shift")

    def _phase_progress(self) -> float:
        duration = {
            "shift": self.shift_seconds,
            "unload": self.unload_seconds,
            "swing": self.swing_seconds,
            "lower": self.lower_seconds,
            "transfer": self.transfer_seconds,
        }[self.step_phase]
        return float(
            np.clip(self.step_phase_elapsed / duration, 0.0, 1.0)
        )

    def _reset_mechanism_cycle(self) -> None:
        self.step_index = 0
        self.step_phase = "shift"
        self.step_phase_elapsed = 0.0
        self.contact_dwell = 0.0

    def act(self, observation, time_seconds: float):
        position = np.asarray(
            observation["joint-position"], dtype=np.float64
        ).reshape(4, 3)
        velocity = np.asarray(
            observation["joint-velocity"], dtype=np.float64
        ).reshape(4, 3)
        command = np.asarray(
            observation["motion-command"], dtype=np.float64
        )
        orientation = np.asarray(
            observation["base-orientation"], dtype=np.float64
        )
        base_height = float(
            np.asarray(observation["base-height"], dtype=np.float64)[0]
        )
        base_velocity = np.asarray(
            observation["base-velocity"], dtype=np.float64
        )
        contact_force = np.asarray(
            observation["foot-contact-force"], dtype=np.float64
        )
        actual_contacts = contact_force >= self.contact_threshold
        self.last_actual_contacts = actual_contacts.copy()

        yaw = quaternion_yaw(orientation)
        world_to_body = np.asarray(
            [
                [np.cos(yaw), np.sin(yaw)],
                [-np.sin(yaw), np.cos(yaw)],
            ],
            dtype=np.float64,
        )
        body_planar_command = world_to_body @ command[:2]
        requested_drive = np.asarray(
            [
                body_planar_command[0] / self.nominal_command[0],
                body_planar_command[1] / self.nominal_command[1],
                command[2] / self.nominal_command[2],
            ],
            dtype=np.float64,
        )
        requested_drive[
            np.abs(requested_drive) < self.command_deadband
        ] = 0.0
        self.requested_drive = np.clip(
            requested_drive, -1.0, 1.0
        )

        delta_seconds = (
            0.0
            if self.last_time is None
            else max(0.0, float(time_seconds) - self.last_time)
        )
        maximum_delta = self.command_ramp * delta_seconds
        self.filtered_drive += np.clip(
            self.requested_drive - self.filtered_drive,
            -maximum_delta,
            maximum_delta,
        )
        self.last_time = float(time_seconds)
        forward, lateral, yaw_drive = self.filtered_drive
        activity = float(np.max(np.abs(self.filtered_drive)))
        dominant_axis = int(np.argmax(np.abs(self.filtered_drive)))
        if activity <= 1e-6:
            basis = "stand"
        elif dominant_axis == 0:
            basis = "longitudinal"
        elif dominant_axis == 1:
            basis = "lateral"
        else:
            basis = "yaw"

        target = self.home.copy()
        foot_targets = self.home_feet.copy()
        planned_contacts = np.ones(4, dtype=bool)
        swing_legs: list[str] = []
        if activity <= 1e-6:
            self._reset_mechanism_cycle()
            self.phase = 0.0
        else:
            self._advance_mechanism(
                delta_seconds,
                actual_contacts,
            )
            swing_leg = self.step_sequence[self.step_index]
            progress = self._phase_progress()
            phase_index = self.PHASES.index(self.step_phase)
            self.phase = float(
                2.0
                * np.pi
                * (
                    self.step_index
                    + (phase_index + progress) / len(self.PHASES)
                )
                / len(self.step_sequence)
            )

            if self.step_phase == "shift":
                support_shift_scale = smoothstep(progress)
            elif self.step_phase == "transfer":
                support_shift_scale = 1.0 - smoothstep(progress)
            else:
                support_shift_scale = 1.0
            support_shift = activity * np.asarray(
                [
                    self.front_sign[swing_leg]
                    * self.shift_longitudinal,
                    self.side_sign[swing_leg] * self.shift_lateral,
                ],
                dtype=np.float64,
            )
            foot_targets[:, :2] += (
                support_shift_scale * support_shift
            )

            hip_x, hip_y = self.hip_mounts[swing_leg, :2]
            hip_radius = max(float(np.hypot(hip_x, hip_y)), 1e-9)
            placement = np.asarray(
                [
                    self.forward_step * forward,
                    self.lateral_step * lateral,
                ],
                dtype=np.float64,
            )
            placement += (
                self.yaw_step
                * yaw_drive
                * np.asarray([-hip_y, hip_x], dtype=np.float64)
                / hip_radius
            )

            if self.step_phase == "unload":
                lift_scale = smoothstep(progress)
                placement_scale = 0.0
            elif self.step_phase == "swing":
                lift_scale = 1.0
                placement_scale = smoothstep(progress)
            elif self.step_phase == "lower":
                lift_scale = 1.0 - smoothstep(progress)
                placement_scale = 1.0
            elif self.step_phase == "transfer":
                lift_scale = 0.0
                placement_scale = 1.0 - smoothstep(progress)
            else:
                lift_scale = 0.0
                placement_scale = 0.0

            if self.step_phase in ("unload", "swing", "lower"):
                planned_contacts[swing_leg] = False
                swing_legs.append(self.leg_names[swing_leg])
            foot_targets[swing_leg, :2] += (
                placement_scale * placement
            )
            foot_targets[swing_leg, 2] += (
                activity * lift_scale * self.mechanism_clearance
            )
            for leg in range(4):
                target[leg] = self.inverse_kinematics(
                    leg, foot_targets[leg]
                )

        predicted_position = (
            position + self.prediction_seconds * velocity
        )
        kp = self.kp.copy()
        kd = self.kd.copy()
        kp[0] = self.kp_abduction_spatial
        kd[0] = self.kd_abduction_spatial
        target_velocity = np.zeros_like(target)
        if delta_seconds > 0.0:
            target_velocity = np.clip(
                (target - self.last_joint_target) / delta_seconds,
                -self.maximum_target_joint_speed,
                self.maximum_target_joint_speed,
            )
        pd_torque = (
            kp * (target - predicted_position)
            + kd * (target_velocity - velocity)
        )
        inverse_dynamics_torque = self._inverse_dynamics_action(
            position,
            velocity,
            orientation,
            base_height,
            base_velocity,
            command[:2],
            float(command[2]),
            target,
            target_velocity,
            planned_contacts,
        ).reshape(4, 3)
        torque = (
            pd_torque
            + self.inverse_dynamics_blend * inverse_dynamics_torque
        )

        self.last_inverse_dynamics_torque = (
            inverse_dynamics_torque.reshape(-1)
        )
        self.last_contacts = actual_contacts
        self.last_swing_legs = swing_legs
        self.last_foot_targets = foot_targets
        self.last_basis = basis
        self.last_joint_target = target.copy()
        self.last_planned_contacts = planned_contacts
        return np.clip(
            torque.reshape(-1),
            -self.maximum_torque,
            self.maximum_torque,
        )


def create_controller(config, runtime_context):
    return Solo12ContactSynchronizedCrawlController(
        config, runtime_context
    )
