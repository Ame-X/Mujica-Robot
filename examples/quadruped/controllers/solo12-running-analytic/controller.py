from __future__ import annotations

import hashlib
from pathlib import Path

import mujoco
import numpy as np


def quaternion_yaw(quaternion: np.ndarray) -> float:
    """Return MuJoCo wxyz yaw in radians."""

    w, x, y, z = quaternion
    return float(
        np.arctan2(
            2.0 * (w * z + x * y),
            1.0 - 2.0 * (y * y + z * z),
        )
    )


class Solo12CommandCrawlController:
    """Cartesian command basis on a readable four-beat support schedule.

    The source-grounded Solo12 leg has one HAA joint followed by a planar
    two-link HFE/KFE chain. During stance, each foot moves opposite the
    commanded body translation. Yaw adds the corresponding tangential foot
    velocity. During swing, that foot returns along the same horizontal path
    with explicit vertical clearance. Analytic inverse kinematics maps the
    inspectable foot target back to the twelve torque-controlled joints.
    """

    def __init__(self, config, runtime_context):
        if runtime_context.get("kind") != "compiled-mujoco-v1":
            raise RuntimeError(
                "Solo12 command controller requires compiled-mujoco-v1"
            )
        model_path = Path(runtime_context["modelPath"])
        model_hash = hashlib.sha256(model_path.read_bytes()).hexdigest()
        expected_model_hash = runtime_context["assembly"]["modelHash"]
        if model_hash != expected_model_hash:
            raise RuntimeError(
                "Controller Runtime context model hash differs from modelPath"
            )
        self.model_hash = model_hash
        self.plant_hash = runtime_context["assembly"]["plantHash"]
        self.model = mujoco.MjModel.from_xml_path(str(model_path))
        self.model_data = mujoco.MjData(self.model)
        self.leg_names = ("fl", "fr", "rl", "rr")
        self._derive_leg_geometry()
        self._derive_dynamics_indices(runtime_context)
        self.home = np.asarray(
            config["homeTarget"], dtype=np.float64
        ).reshape(4, 3)
        self.kp = np.asarray(
            [
                config["kpAbduction"],
                config["kpSagittal"],
                config["kpSagittal"],
            ],
            dtype=np.float64,
        )
        self.kd = np.asarray(
            [
                config["kdAbduction"],
                config["kdSagittal"],
                config["kdSagittal"],
            ],
            dtype=np.float64,
        )
        self.kp_abduction_spatial = float(
            config["kpAbductionSpatial"]
        )
        self.kd_abduction_spatial = float(
            config["kdAbductionSpatial"]
        )
        self.maximum_target_joint_speed = float(
            config["maximumTargetJointSpeedRadPerSec"]
        )
        self.maximum_torque = float(config["maximumTorqueNm"])
        self.frequency_hz = float(config["frequencyHz"])
        self.duty_factor = float(config["dutyFactor"])
        self.planning_mode = str(
            config.get(
                "planningMode",
                "legacy-joint-longitudinal",
            )
        )
        if self.planning_mode not in (
            "legacy-joint-longitudinal",
            "model-cartesian",
            "model-contact-inverse-dynamics",
            "legacy-contact-inverse-dynamics",
        ):
            raise RuntimeError(
                f"Unsupported planningMode '{self.planning_mode}'"
            )
        self.nominal_command = np.asarray(
            [
                config["nominalForwardSpeedMps"],
                config["nominalLateralSpeedMps"],
                config["nominalYawRateRadPerSec"],
            ],
            dtype=np.float64,
        )
        self.command_deadband = float(config["commandDeadband"])
        self.external_motion_profile = bool(
            config.get("externalMotionProfile", False)
        )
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
        self.disturbance_braking_tilt_threshold = float(
            config["disturbanceBrakingTiltThresholdRad"]
        )
        if (
            self.command_acceleration_limit.shape != (3,)
            or self.command_deceleration_limit.shape != (3,)
            or self.disturbance_deceleration_limit.shape != (3,)
            or np.any(self.command_acceleration_limit <= 0.0)
            or np.any(self.command_deceleration_limit <= 0.0)
            or np.any(self.disturbance_deceleration_limit <= 0.0)
            or np.any(
                self.command_deceleration_limit
                < self.command_acceleration_limit
            )
            or np.any(
                self.disturbance_deceleration_limit
                < self.command_deceleration_limit
            )
        ):
            raise RuntimeError(
                "Command acceleration/deceleration limits must contain "
                "three positive physical rates, with braking no slower "
                "than acceleration"
            )
        if not 0.0 < self.disturbance_braking_tilt_threshold < 0.5:
            raise RuntimeError(
                "disturbanceBrakingTiltThresholdRad must be inside (0, 0.5)"
            )
        self.side_sign = np.asarray([1.0, -1.0, 1.0, -1.0])
        self.front_sign = np.asarray([1.0, 1.0, -1.0, -1.0])
        self.hip_amplitude = float(config["hipAmplitudeRad"])
        self.reverse_hip_amplitude = float(
            config["reverseHipAmplitudeRad"]
        )
        self.knee_lift = float(config["kneeLiftRad"])
        self.reverse_hip_phase = float(config["reverseHipPhaseRad"])
        self.lateral_half_stroke = float(config["lateralHalfStrokeM"])
        self.lateral_frequency_scale = float(
            config["lateralFrequencyScale"]
        )
        self.yaw_half_stroke = float(config["yawTangentialHalfStrokeM"])
        self.swing_clearance = float(config["swingClearanceM"])
        self.prediction_seconds = float(config["statePredictionSeconds"])
        self.contact_threshold = float(config["contactThresholdNewton"])
        self.inverse_dynamics_blend = float(
            config.get("inverseDynamicsBlend", 0.0)
        )
        self.inverse_dynamics_composition = str(
            config.get("inverseDynamicsComposition", "convex")
        )
        if self.inverse_dynamics_composition not in (
            "convex",
            "additive",
        ):
            raise RuntimeError(
                "inverseDynamicsComposition must be convex or additive"
            )
        self.inverse_dynamics_joint_kp = float(
            config.get("inverseDynamicsJointKp", 80.0)
        )
        self.inverse_dynamics_joint_kd = float(
            config.get("inverseDynamicsJointKd", 8.0)
        )
        self.base_velocity_kp = float(
            config.get("baseVelocityKp", 12.0)
        )
        self.base_height_kp = float(config.get("baseHeightKp", 80.0))
        self.base_height_kd = float(config.get("baseHeightKd", 16.0))
        self.base_tilt_kp = float(config.get("baseTiltKp", 60.0))
        self.base_tilt_kd = float(config.get("baseTiltKd", 10.0))
        self.recovery_reflex_tilt_threshold = float(
            config.get("recoveryReflexTiltThresholdRad", 0.0)
        )
        self.recovery_reflex_full_tilt = float(
            config.get("recoveryReflexFullTiltRad", 0.0)
        )
        self.recovery_reflex_rate_threshold = float(
            config.get("recoveryReflexRateThresholdRadPerSec", 0.0)
        )
        self.recovery_reflex_full_rate = float(
            config.get("recoveryReflexFullRateRadPerSec", 0.0)
        )
        self.recovery_reflex_kp = float(
            config.get("recoveryReflexKp", 0.0)
        )
        self.recovery_reflex_kd = float(
            config.get("recoveryReflexKd", 0.0)
        )
        self.recovery_reflex_maximum_acceleration = float(
            config.get("recoveryReflexMaximumAccelerationRadPerSec2", 0.0)
        )
        self.recovery_reflex_inverse_dynamics_blend = float(
            config.get(
                "recoveryReflexInverseDynamicsBlend",
                self.inverse_dynamics_blend,
            )
        )
        self.yaw_rate_kp = float(config.get("yawRateKp", 10.0))
        self.contact_friction = float(
            config.get("contactFrictionCoefficient", 0.6)
        )
        self.maximum_contact_force = float(
            config.get("maximumContactForceNewton", 30.0)
        )
        self.contact_force_regularization = float(
            config.get("contactForceRegularization", 1e-4)
        )
        self.contact_force_iterations = int(
            config.get("contactForceIterations", 24)
        )
        if not 0.0 <= self.inverse_dynamics_blend <= 1.0:
            raise RuntimeError(
                "inverseDynamicsBlend must be between zero and one"
            )
        if not 0.0 <= self.recovery_reflex_inverse_dynamics_blend <= 1.0:
            raise RuntimeError(
                "recoveryReflexInverseDynamicsBlend must be between zero "
                "and one"
            )
        if (
            self.recovery_reflex_full_tilt
            < self.recovery_reflex_tilt_threshold
            or self.recovery_reflex_full_rate
            < self.recovery_reflex_rate_threshold
        ):
            raise RuntimeError(
                "Recovery reflex full-activation thresholds must not be "
                "below their onset thresholds"
            )
        if min(
            self.recovery_reflex_tilt_threshold,
            self.recovery_reflex_full_tilt,
            self.recovery_reflex_rate_threshold,
            self.recovery_reflex_full_rate,
            self.recovery_reflex_kp,
            self.recovery_reflex_kd,
            self.recovery_reflex_maximum_acceleration,
        ) < 0.0:
            raise RuntimeError("Recovery reflex parameters must be non-negative")
        # FL, RR, FR, RL swing in sequence, preserving a support triangle.
        self.phase_offsets = np.asarray(
            [1.5 * np.pi, 0.5 * np.pi, 0.0, np.pi]
        )
        self.knee_sign = np.sign(self.home[:, 2])
        self.home_feet = np.asarray(
            [
                self.forward_kinematics(leg, self.home[leg])
                for leg in range(4)
            ]
        )

    def _derive_dynamics_indices(self, runtime_context) -> None:
        base_body = runtime_context["morphology"]["baseBody"]
        self.base_body_id = self._model_id(
            mujoco.mjtObj.mjOBJ_BODY,
            base_body,
        )
        free_joints = [
            joint_id
            for joint_id in range(self.model.njnt)
            if self.model.jnt_type[joint_id] == mujoco.mjtJoint.mjJNT_FREE
        ]
        if len(free_joints) != 1:
            raise RuntimeError(
                "Contact inverse dynamics requires one free base joint"
            )
        self.free_joint_id = free_joints[0]
        self.free_qpos_address = int(
            self.model.jnt_qposadr[self.free_joint_id]
        )
        self.free_dof_address = int(
            self.model.jnt_dofadr[self.free_joint_id]
        )
        self.base_dofs = np.arange(
            self.free_dof_address,
            self.free_dof_address + 6,
            dtype=np.int64,
        )
        self.actuated_dofs = np.asarray(
            [
                int(
                    self.model.jnt_dofadr[
                        int(self.model.actuator_trnid[index, 0])
                    ]
                )
                for index in range(self.model.nu)
            ],
            dtype=np.int64,
        )
        if (
            self.model.nu != 12
            or len(set(self.actuated_dofs.tolist())) != self.model.nu
            or np.any(np.isin(self.actuated_dofs, self.base_dofs))
        ):
            raise RuntimeError(
                "Contact inverse dynamics requires twelve unique "
                "non-base joint actuators"
            )
        self.foot_site_ids = np.asarray(
            [
                self._model_id(
                    mujoco.mjtObj.mjOBJ_SITE,
                    f"foot-{leg}-site",
                )
                for leg in self.leg_names
            ],
            dtype=np.int64,
        )

    def _model_id(self, object_type, name: str) -> int:
        identifier = mujoco.mj_name2id(self.model, object_type, name)
        if identifier < 0:
            raise RuntimeError(
                f"Compiled model is missing Controller-required object '{name}'"
            )
        return identifier

    def _derive_leg_geometry(self) -> None:
        upper_lengths = []
        lower_lengths = []
        sagittal_origins_x = []
        sagittal_origins_y = []
        hip_mounts = []
        expected_axes = (
            ("abd", np.asarray([1.0, 0.0, 0.0])),
            ("hip", np.asarray([0.0, 1.0, 0.0])),
            ("knee", np.asarray([0.0, 1.0, 0.0])),
        )
        for leg in self.leg_names:
            haa_id = self._model_id(
                mujoco.mjtObj.mjOBJ_BODY,
                f"leg-{leg}-haa",
            )
            hfe_id = self._model_id(
                mujoco.mjtObj.mjOBJ_BODY,
                f"leg-{leg}-hfe",
            )
            kfe_id = self._model_id(
                mujoco.mjtObj.mjOBJ_BODY,
                f"leg-{leg}-kfe",
            )
            foot_id = self._model_id(
                mujoco.mjtObj.mjOBJ_SITE,
                f"foot-{leg}-site",
            )
            for joint_prefix, expected_axis in expected_axes:
                joint_id = self._model_id(
                    mujoco.mjtObj.mjOBJ_JOINT,
                    f"{joint_prefix}-{leg}",
                )
                if not np.allclose(
                    self.model.jnt_axis[joint_id],
                    expected_axis,
                    atol=1e-9,
                ):
                    raise RuntimeError(
                        f"Controller does not support axis of "
                        f"'{joint_prefix}-{leg}'"
                    )
            hfe_position = self.model.body_pos[hfe_id].copy()
            kfe_position = self.model.body_pos[kfe_id].copy()
            foot_position = self.model.site_pos[foot_id].copy()
            upper_lengths.append(float(abs(kfe_position[2])))
            lower_lengths.append(float(abs(foot_position[2])))
            sagittal_origins_x.append(float(hfe_position[0]))
            sagittal_origins_y.append(
                float(
                    hfe_position[1]
                    + kfe_position[1]
                    + foot_position[1]
                )
            )
            hip_mounts.append(self.model.body_pos[haa_id].copy())
        self.upper_length = np.asarray(upper_lengths, dtype=np.float64)
        self.lower_length = np.asarray(lower_lengths, dtype=np.float64)
        self.sagittal_origin_x = np.asarray(
            sagittal_origins_x,
            dtype=np.float64,
        )
        self.sagittal_origin_y = np.asarray(
            sagittal_origins_y,
            dtype=np.float64,
        )
        self.hip_mounts = np.asarray(hip_mounts, dtype=np.float64)
        if (
            np.min(self.upper_length) <= 0.0
            or np.min(self.lower_length) <= 0.0
        ):
            raise RuntimeError(
                "Compiled model produced non-positive leg link length"
            )

    def forward_kinematics(
        self, leg: int, joint_position: np.ndarray
    ) -> np.ndarray:
        abduction, hip, knee = joint_position
        x = (
            self.sagittal_origin_x[leg]
            - self.upper_length[leg] * np.sin(hip)
            - self.lower_length[leg] * np.sin(hip + knee)
        )
        y_before_abduction = self.sagittal_origin_y[leg]
        z_before_abduction = (
            -self.upper_length[leg] * np.cos(hip)
            - self.lower_length[leg] * np.cos(hip + knee)
        )
        cosine = np.cos(abduction)
        sine = np.sin(abduction)
        return np.asarray(
            [
                x,
                cosine * y_before_abduction
                - sine * z_before_abduction,
                sine * y_before_abduction
                + cosine * z_before_abduction,
            ],
            dtype=np.float64,
        )

    def inverse_kinematics(
        self, leg: int, foot: np.ndarray
    ) -> np.ndarray:
        x, y, z = foot
        lateral_origin = self.sagittal_origin_y[leg]
        radial_squared = max(
            y * y + z * z - lateral_origin * lateral_origin,
            1e-10,
        )
        z_before_abduction = -np.sqrt(radial_squared)
        abduction = (
            np.arctan2(z, y)
            - np.arctan2(z_before_abduction, lateral_origin)
        )

        sagittal_x = x - self.sagittal_origin_x[leg]
        reach_squared = sagittal_x * sagittal_x + z_before_abduction**2
        cosine_knee = np.clip(
            (
                reach_squared
                - self.upper_length[leg] ** 2
                - self.lower_length[leg] ** 2
            )
            / (
                2.0
                * self.upper_length[leg]
                * self.lower_length[leg]
            ),
            -1.0,
            1.0,
        )
        knee = self.knee_sign[leg] * np.arccos(cosine_knee)
        hip = np.arctan2(-sagittal_x, -z_before_abduction) - np.arctan2(
            self.lower_length[leg] * np.sin(knee),
            self.upper_length[leg]
            + self.lower_length[leg] * np.cos(knee),
        )
        return np.asarray([abduction, hip, knee], dtype=np.float64)

    def reset(self, seed: int) -> None:
        self.seed = seed
        self.filtered_drive = np.zeros(3, dtype=np.float64)
        self.requested_drive = np.zeros(3, dtype=np.float64)
        self.phase = 0.0
        self.last_time = None
        self.last_contacts = np.zeros(4, dtype=bool)
        self.last_swing_legs: list[str] = []
        self.last_foot_targets = self.home_feet.copy()
        self.last_basis = "stand"
        self.last_joint_target = self.home.copy()
        self.last_planned_contacts = np.ones(4, dtype=bool)
        self.last_contact_forces = np.zeros((4, 3), dtype=np.float64)
        self.last_inverse_dynamics_torque = np.zeros(12, dtype=np.float64)
        self.last_recovery_reflex_activation = 0.0
        self.last_recovery_reflex_acceleration = np.zeros(
            2, dtype=np.float64
        )
        self.last_effective_inverse_dynamics_blend = (
            self.inverse_dynamics_blend
        )
        self.last_disturbance_braking = False
        self.runtime_state: dict[str, float] = {}
        self.last_self_collision_margins = np.full(
            4, np.inf, dtype=np.float64
        )

    def set_runtime_state(self, state: dict[str, float]) -> None:
        """Receive causal Mission authority without changing Observation ABI."""

        self.runtime_state = {
            str(name): float(value)
            for name, value in state.items()
        }

    def telemetry(self):
        return {
            "mode": (
                "locomotion"
                if np.max(np.abs(self.filtered_drive)) > 1e-6
                else "stand"
            ),
            "gait": "four-beat-cartesian-crawl",
            "planningMode": self.planning_mode,
            "gaitPhaseRad": self.phase,
            "requestedDrive": self.requested_drive.tolist(),
            "filteredDrive": self.filtered_drive.tolist(),
            "filteredMotionCommand": (
                self.filtered_drive * self.nominal_command
            ).tolist(),
            "externalMotionProfile": self.external_motion_profile,
            "commandAccelerationLimitPerSecond": (
                self.command_acceleration_limit.tolist()
            ),
            "commandDecelerationLimitPerSecond": (
                self.command_deceleration_limit.tolist()
            ),
            "disturbanceDecelerationLimitPerSecond": (
                self.disturbance_deceleration_limit.tolist()
            ),
            "disturbanceBrakingTiltThresholdRad": (
                self.disturbance_braking_tilt_threshold
            ),
            "disturbanceBraking": self.last_disturbance_braking,
            "commandBasis": self.last_basis,
            "swingLegs": self.last_swing_legs,
            "supportFeet": int(np.count_nonzero(self.last_contacts)),
            "footTargetsM": self.last_foot_targets.tolist(),
            "modelHash": self.model_hash,
            "plantHash": self.plant_hash,
            "derivedUpperLegLengthM": self.upper_length.tolist(),
            "derivedLowerLegLengthM": self.lower_length.tolist(),
            "derivedHipMountsM": self.hip_mounts.tolist(),
            "derivedSagittalOriginsM": np.column_stack(
                (self.sagittal_origin_x, self.sagittal_origin_y)
            ).tolist(),
            "plannedContacts": self.last_planned_contacts.tolist(),
            "desiredContactForcesN": self.last_contact_forces.tolist(),
            "inverseDynamicsTorqueNm": (
                self.last_inverse_dynamics_torque.tolist()
            ),
            "inverseDynamicsBlend": self.inverse_dynamics_blend,
            "effectiveInverseDynamicsBlend": (
                self.last_effective_inverse_dynamics_blend
            ),
            "inverseDynamicsComposition": (
                self.inverse_dynamics_composition
            ),
            "recoveryReflexActivation": (
                self.last_recovery_reflex_activation
            ),
            "recoveryReflexAccelerationRadPerSec2": (
                self.last_recovery_reflex_acceleration.tolist()
            ),
            "jointTargetsRad": self.last_joint_target.tolist(),
            "selfCollisionMarginsM": (
                self.last_self_collision_margins.tolist()
            ),
        }

    @staticmethod
    def _threshold_activation(
        magnitude: float,
        onset: float,
        full: float,
    ) -> float:
        if full <= onset:
            return 1.0 if magnitude > onset else 0.0
        normalized = np.clip((magnitude - onset) / (full - onset), 0.0, 1.0)
        return float(normalized * normalized * (3.0 - 2.0 * normalized))

    def _recovery_reflex_acceleration(
        self,
        tilt: np.ndarray,
        angular_velocity: np.ndarray,
    ) -> np.ndarray:
        if self.recovery_reflex_maximum_acceleration <= 0.0:
            self.last_recovery_reflex_activation = 0.0
            self.last_recovery_reflex_acceleration[:] = 0.0
            return self.last_recovery_reflex_acceleration

        tilt_activation = self._threshold_activation(
            float(np.linalg.norm(tilt, ord=np.inf)),
            self.recovery_reflex_tilt_threshold,
            self.recovery_reflex_full_tilt,
        )
        rate_activation = self._threshold_activation(
            float(np.linalg.norm(angular_velocity, ord=np.inf)),
            self.recovery_reflex_rate_threshold,
            self.recovery_reflex_full_rate,
        )
        activation = max(tilt_activation, rate_activation)
        acceleration = activation * (
            -self.recovery_reflex_kp * tilt
            - self.recovery_reflex_kd * angular_velocity
        )
        acceleration = np.clip(
            acceleration,
            -self.recovery_reflex_maximum_acceleration,
            self.recovery_reflex_maximum_acceleration,
        )
        self.last_recovery_reflex_activation = activation
        self.last_recovery_reflex_acceleration = acceleration
        return acceleration

    def _refresh_model_state(
        self,
        position: np.ndarray,
        velocity: np.ndarray,
        orientation: np.ndarray,
        base_height: float,
        base_velocity: np.ndarray,
    ) -> None:
        data = self.model_data
        data.qpos[:] = 0.0
        data.qvel[:] = 0.0
        qpos_address = self.free_qpos_address
        data.qpos[qpos_address : qpos_address + 3] = (
            0.0,
            0.0,
            base_height,
        )
        data.qpos[qpos_address + 3 : qpos_address + 7] = orientation
        for actuator_index, dof_address in enumerate(self.actuated_dofs):
            joint_id = int(
                self.model.actuator_trnid[actuator_index, 0]
            )
            joint_qpos_address = int(self.model.jnt_qposadr[joint_id])
            data.qpos[joint_qpos_address] = position.reshape(-1)[
                actuator_index
            ]
            data.qvel[dof_address] = velocity.reshape(-1)[actuator_index]
        data.qvel[self.base_dofs] = base_velocity
        mujoco.mj_forward(self.model, data)

    def _project_contact_force(self, force: np.ndarray) -> np.ndarray:
        projected = force.copy()
        projected[2] = np.clip(
            projected[2],
            0.0,
            self.maximum_contact_force,
        )
        tangent_bound = self.contact_friction * projected[2]
        projected[0] = np.clip(
            projected[0],
            -tangent_bound,
            tangent_bound,
        )
        projected[1] = np.clip(
            projected[1],
            -tangent_bound,
            tangent_bound,
        )
        return projected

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
        self._refresh_model_state(
            position,
            velocity,
            orientation,
            base_height,
            base_velocity,
        )
        data = self.model_data
        desired_acceleration = np.zeros(self.model.nv, dtype=np.float64)
        desired_acceleration[self.actuated_dofs] = (
            self.inverse_dynamics_joint_kp
            * (target.reshape(-1) - position.reshape(-1))
            + self.inverse_dynamics_joint_kd
            * (target_velocity.reshape(-1) - velocity.reshape(-1))
        )
        desired_acceleration[self.base_dofs[:2]] = (
            self.base_velocity_kp
            * (body_planar_command - base_velocity[:2])
        )
        desired_acceleration[self.base_dofs[2]] = (
            self.base_height_kp * (0.235 - base_height)
            - self.base_height_kd * base_velocity[2]
        )
        w, x, y, z = orientation
        roll = np.arctan2(
            2.0 * (w * x + y * z),
            1.0 - 2.0 * (x * x + y * y),
        )
        pitch = np.arcsin(
            np.clip(2.0 * (w * y - z * x), -1.0, 1.0)
        )
        desired_acceleration[self.base_dofs[3]] = (
            -self.base_tilt_kp * roll
            - self.base_tilt_kd * base_velocity[3]
        )
        desired_acceleration[self.base_dofs[4]] = (
            -self.base_tilt_kp * pitch
            - self.base_tilt_kd * base_velocity[4]
        )
        desired_acceleration[self.base_dofs[3:5]] += (
            self._recovery_reflex_acceleration(
                np.asarray([roll, pitch], dtype=np.float64),
                np.asarray(base_velocity[3:5], dtype=np.float64),
            )
        )
        desired_acceleration[self.base_dofs[5]] = (
            self.yaw_rate_kp * (yaw_command - base_velocity[5])
        )

        mass_matrix = np.zeros(
            (self.model.nv, self.model.nv),
            dtype=np.float64,
        )
        mujoco.mj_fullM(self.model, data, mass_matrix)
        required_generalized_force = (
            mass_matrix @ desired_acceleration + data.qfrc_bias
        )
        active_legs = np.flatnonzero(planned_contacts)
        if active_legs.size == 0:
            self.last_contact_forces[:] = 0.0
            return required_generalized_force[self.actuated_dofs]

        jacobians = []
        for leg in active_legs:
            jacobian_position = np.zeros(
                (3, self.model.nv),
                dtype=np.float64,
            )
            jacobian_rotation = np.zeros_like(jacobian_position)
            mujoco.mj_jacSite(
                self.model,
                data,
                jacobian_position,
                jacobian_rotation,
                int(self.foot_site_ids[leg]),
            )
            jacobians.append(jacobian_position)
        base_force_map = np.concatenate(
            [
                jacobian[:, self.base_dofs].T
                for jacobian in jacobians
            ],
            axis=1,
        )
        target_base_force = required_generalized_force[self.base_dofs]
        force = np.zeros(3 * active_legs.size, dtype=np.float64)
        nominal_vertical_force = (
            float(np.sum(self.model.body_mass))
            * abs(float(self.model.opt.gravity[2]))
            / active_legs.size
        )
        force.reshape(-1, 3)[:, 2] = nominal_vertical_force
        hessian = (
            base_force_map.T @ base_force_map
            + self.contact_force_regularization * np.eye(force.size)
        )
        lipschitz = max(
            float(np.linalg.norm(hessian, ord=2)),
            1e-9,
        )
        for _ in range(self.contact_force_iterations):
            gradient = (
                base_force_map.T
                @ (base_force_map @ force - target_base_force)
            )
            force -= gradient / lipschitz
            for contact_index in range(active_legs.size):
                force[
                    3 * contact_index : 3 * contact_index + 3
                ] = self._project_contact_force(
                    force[
                        3 * contact_index : 3 * contact_index + 3
                    ]
                )

        generalized_contact_force = np.zeros(
            self.model.nv,
            dtype=np.float64,
        )
        self.last_contact_forces[:] = 0.0
        for contact_index, leg in enumerate(active_legs):
            contact_force = force[
                3 * contact_index : 3 * contact_index + 3
            ]
            generalized_contact_force += (
                jacobians[contact_index].T @ contact_force
            )
            self.last_contact_forces[leg] = contact_force
        return (
            required_generalized_force - generalized_contact_force
        )[self.actuated_dofs]

    def act(self, observation, time_seconds: float):
        self.last_self_collision_margins = np.asarray(
            observation["self-collision-margin"], dtype=np.float64
        ).reshape(4)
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
        yaw = quaternion_yaw(
            orientation
        )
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
        requested_drive[np.abs(requested_drive) < self.command_deadband] = 0.0
        self.requested_drive = np.clip(
            requested_drive, -1.0, 1.0
        )

        delta_seconds = (
            0.0
            if self.last_time is None
            else max(0.0, float(time_seconds) - self.last_time)
        )
        reversing = (
            self.requested_drive * self.filtered_drive < 0.0
        )
        reducing_magnitude = (
            np.abs(self.requested_drive)
            < np.abs(self.filtered_drive)
        )
        braking = reversing | reducing_magnitude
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
        stopping = np.abs(self.requested_drive) <= 1e-9
        disturbance_braking = (
            braking
            & stopping
            & (
                body_tilt
                >= self.disturbance_braking_tilt_threshold
            )
        )
        ramp_target = np.where(
            reversing,
            0.0,
            self.requested_drive,
        )
        physical_rate_limit = np.where(
            disturbance_braking,
            self.disturbance_deceleration_limit,
            np.where(
                braking,
                self.command_deceleration_limit,
                self.command_acceleration_limit,
            ),
        )
        self.last_disturbance_braking = bool(
            np.any(disturbance_braking)
        )
        maximum_delta = (
            physical_rate_limit
            / self.nominal_command
            * delta_seconds
        )
        if self.external_motion_profile:
            self.filtered_drive = self.requested_drive.copy()
        else:
            self.filtered_drive += np.clip(
                ramp_target - self.filtered_drive,
                -maximum_delta,
                maximum_delta,
            )
        self.last_time = float(time_seconds)
        forward, lateral, yaw_drive = self.filtered_drive
        activity = float(np.max(np.abs(self.filtered_drive)))
        clearance_activity = float(
            getattr(self, "trajectory_clearance_activity", activity)
        )
        dominant_axis = int(np.argmax(np.abs(self.filtered_drive)))
        if activity <= 1e-6:
            basis = "stand"
        elif dominant_axis == 0:
            basis = "longitudinal"
        elif dominant_axis == 1:
            basis = "lateral"
        else:
            basis = "yaw"
        frequency_scale = (
            self.lateral_frequency_scale
            if basis == "lateral"
            else 1.0
        )
        self.phase = float(
            np.mod(
                self.phase
                + 2.0
                * np.pi
                * self.frequency_hz
                * frequency_scale
                * delta_seconds,
                2.0 * np.pi,
            )
        )

        target = self.home.copy()
        foot_targets = self.home_feet.copy()
        foot_targets[:, 0] += float(
            getattr(self, "locomotion_sagittal_foot_shift", 0.0)
        )
        foot_targets[:, 1] += float(
            getattr(self, "locomotion_lateral_foot_shift", 0.0)
        )
        swing_legs: list[str] = []
        planned_contacts = np.ones(4, dtype=bool)
        stride_frequency_hz = self.frequency_hz * frequency_scale
        stance_half_duration = self.duty_factor / (
            2.0 * stride_frequency_hz
        )
        linear_velocity = np.asarray(
            [
                self.nominal_command[0] * forward,
                self.nominal_command[1] * lateral,
            ],
            dtype=np.float64,
        ) * float(getattr(self, "trajectory_velocity_scale", 1.0))
        yaw_rate = (
            self.nominal_command[2]
            * yaw_drive
            * float(getattr(self, "trajectory_velocity_scale", 1.0))
            + float(
                getattr(self, "locomotion_yaw_rate_correction", 0.0)
            )
        )
        governed_world_planar_command = (
            world_to_body.T @ linear_velocity
        )
        for leg in range(4):
            leg_phase = float(
                np.mod(
                    self.phase + self.phase_offsets[leg],
                    2.0 * np.pi,
                )
            )
            cycle_fraction = leg_phase / (2.0 * np.pi)
            stance = cycle_fraction < self.duty_factor
            if stance:
                stance_progress = cycle_fraction / self.duty_factor
                # All planted feet receive one constant relative velocity.
                # Phase-dependent cosine velocity would make the support feet
                # fight and slide against one another.
                stroke = 1.0 - 2.0 * stance_progress
                clearance = 0.0
            else:
                swing_progress = (
                    cycle_fraction - self.duty_factor
                ) / (1.0 - self.duty_factor)
                stroke = -np.cos(np.pi * swing_progress)
                clearance = (
                    clearance_activity
                    * self.swing_clearance
                    * np.sin(np.pi * swing_progress) ** 2
                )
                swing_legs.append(self.leg_names[leg])
                planned_contacts[leg] = False

            if self.planning_mode in (
                "model-cartesian",
                "model-contact-inverse-dynamics",
            ):
                hip_x, hip_y = self.hip_mounts[leg, :2]
                half_stride = stance_half_duration * (
                    linear_velocity
                    + yaw_rate * np.asarray([-hip_y, hip_x])
                )
                foot_targets[leg, :2] += half_stride * stroke
            else:
                foot_targets[leg, 0] += (
                    -self.yaw_half_stroke
                    * yaw_drive
                    * self.side_sign[leg]
                    * stroke
                )
                foot_targets[leg, 1] += (
                    self.lateral_half_stroke * lateral * stroke
                    + self.yaw_half_stroke
                    * yaw_drive
                    * self.front_sign[leg]
                    * stroke
                )
            foot_targets[leg, 2] += clearance
            if (
                self.planning_mode in (
                    "model-cartesian",
                    "model-contact-inverse-dynamics",
                )
                and activity > 1e-6
            ):
                target[leg] = self.inverse_kinematics(
                    leg, foot_targets[leg]
                )
            elif basis == "longitudinal":
                reverse_phase = (
                    self.reverse_hip_phase if forward < 0.0 else 0.0
                )
                target[leg, 1] += (
                    (
                        self.reverse_hip_amplitude
                        if forward < 0.0
                        else self.hip_amplitude
                    )
                    * abs(float(forward))
                    * np.sin(leg_phase + reverse_phase)
                )
                target[leg, 2] += (
                    clearance_activity
                    * self.knee_sign[leg]
                    * self.knee_lift
                    * (
                        np.sin(
                            np.pi
                            * (
                                (cycle_fraction - self.duty_factor)
                                / (1.0 - self.duty_factor)
                            )
                        )
                        ** 2
                        if not stance
                        else 0.0
                    )
                )
            elif basis in ("lateral", "yaw"):
                target[leg] = self.inverse_kinematics(
                    leg, foot_targets[leg]
                )
        if activity <= 1e-6:
            planned_contacts[:] = True

        predicted_position = (
            position + self.prediction_seconds * velocity
        )
        kp = self.kp.copy()
        kd = self.kd.copy()
        target_velocity = np.zeros_like(target)
        if (
            basis in ("lateral", "yaw")
            or (
                self.planning_mode == "model-cartesian"
                or self.planning_mode == "model-contact-inverse-dynamics"
            )
            and activity > 1e-6
        ):
            kp[0] = self.kp_abduction_spatial
            kd[0] = self.kd_abduction_spatial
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
        if self.planning_mode in (
            "model-contact-inverse-dynamics",
            "legacy-contact-inverse-dynamics",
        ):
            inverse_dynamics_torque = self._inverse_dynamics_action(
                position,
                velocity,
                orientation,
                base_height,
                base_velocity,
                governed_world_planar_command,
                yaw_rate,
                target,
                target_velocity,
                planned_contacts,
            ).reshape(4, 3)
            effective_inverse_dynamics_blend = (
                self.inverse_dynamics_blend
                + self.last_recovery_reflex_activation
                * (
                    self.recovery_reflex_inverse_dynamics_blend
                    - self.inverse_dynamics_blend
                )
            )
            self.last_effective_inverse_dynamics_blend = (
                effective_inverse_dynamics_blend
            )
            if self.inverse_dynamics_composition == "additive":
                torque = (
                    pd_torque
                    + effective_inverse_dynamics_blend
                    * inverse_dynamics_torque
                )
            else:
                torque = (
                    (1.0 - effective_inverse_dynamics_blend) * pd_torque
                    + effective_inverse_dynamics_blend
                    * inverse_dynamics_torque
                )
            self.last_inverse_dynamics_torque = (
                inverse_dynamics_torque.reshape(-1)
            )
        else:
            torque = pd_torque
            self.last_contact_forces[:] = 0.0
            self.last_inverse_dynamics_torque[:] = 0.0
            self.last_effective_inverse_dynamics_blend = (
                self.inverse_dynamics_blend
            )
        contacts = np.asarray(
            observation["foot-contact-force"], dtype=np.float64
        )
        self.last_contacts = contacts >= self.contact_threshold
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
    return Solo12CommandCrawlController(config, runtime_context)
