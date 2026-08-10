from __future__ import annotations

import numpy as np


SIDE = np.asarray([1.0, -1.0, 1.0, -1.0])
FRONT = np.asarray([1.0, 1.0, -1.0, -1.0])
LEG_JOINT_INDICES = np.asarray([0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12])
SPINE_ROLL_INDEX = 6


def orientation_state(quaternion):
    w, x, y, z = np.asarray(quaternion, dtype=np.float64)
    roll = np.arctan2(
        2.0 * (w * x + y * z),
        1.0 - 2.0 * (x * x + y * y),
    )
    pitch = np.arcsin(np.clip(
        2.0 * (w * y - z * x),
        -1.0,
        1.0,
    ))
    tilt = np.arccos(np.clip(
        1.0 - 2.0 * (x * x + y * y),
        -1.0,
        1.0,
    ))
    body_up_x = 2.0 * (x * z + w * y)
    body_up_y = 2.0 * (y * z - w * x)
    return roll, pitch, tilt, body_up_x, body_up_y


class Solo12ActiveSpineRecoveryProbe:
    """Readable leg mechanism plus one bounded active front/rear roll couple."""

    def __init__(self, config):
        self.config = config
        self.home = np.asarray(
            config["homeTarget"],
            dtype=np.float64,
        ).reshape(4, 3)
        self.kp = np.asarray(config["kp"], dtype=np.float64)
        self.kd = np.asarray(config["kd"], dtype=np.float64)
        self.reset(0)

    def reset(self, seed):
        self.seed = seed
        self.started_at = None
        self.pose = None
        self.phase = "uninitialized"
        self.cycle = 0
        self.capture_started_at = None
        self.capture_target = None
        self.side_plant_target = None
        self.side_landing_target = None
        self.side_support_candidate_at = None
        self.side_support_started_at = None
        self.side_support_target = None
        self.last_telemetry = {
            "phase": self.phase,
            "fallenPose": None,
            "supportFeet": 0,
            "recoveryTargetSatisfied": False,
            "cycle": 0,
            "spineRollRad": 0.0,
            "spineTargetRad": 0.0,
            "spineTorqueNm": 0.0,
        }

    def classify(self, quaternion):
        roll, pitch, tilt, body_up_x, body_up_y = orientation_state(
            quaternion,
        )
        if tilt <= self.config["uprightTiltRad"]:
            return "upright", roll, pitch, tilt
        if abs(body_up_x) >= abs(body_up_y):
            pose = "front" if body_up_x >= 0.0 else "back"
        else:
            pose = "right" if body_up_y >= 0.0 else "left"
        return pose, roll, pitch, tilt

    def cyclic_target(self, pose, tilt, time_seconds):
        if tilt <= self.config["uprightTiltRad"]:
            self.phase = "stand"
            return self.home
        elapsed = max(0.0, time_seconds - self.started_at)
        tuck_end = self.config["tuckSeconds"]
        impulse_end = tuck_end + self.config["impulseSeconds"]
        brace_end = impulse_end + self.config["braceSeconds"]
        cycle_seconds = brace_end + self.config["settleSeconds"]
        self.cycle = int(elapsed / cycle_seconds)
        cycle_time = elapsed % cycle_seconds
        if cycle_time < tuck_end:
            self.phase = "tuck"
        elif cycle_time < impulse_end:
            self.phase = "impulse"
        elif cycle_time < brace_end:
            self.phase = "brace"
        else:
            self.phase = "settle"

        target = self.home.copy()
        if self.phase == "tuck":
            target[:, 1] = 0.25 * FRONT
            if pose in ("front", "back"):
                active_end = FRONT > 0.0 if pose == "front" else FRONT < 0.0
                target[:, 0] = 0.0
                target[active_end, 0] = (
                    self.config["sagittalClearanceAbductionRad"]
                    * SIDE[active_end]
                )
                target[:, 2] = -self.config["sagittalKneeRad"] * FRONT
            else:
                target[:, 0] = 0.0
                target[:, 2] = -2.45 * FRONT
            return target

        if pose in ("front", "back"):
            direction = 1.0 if pose == "front" else -1.0
            if self.phase == "impulse":
                active_end = FRONT > 0.0 if pose == "front" else FRONT < 0.0
                target[:, 0] = 0.0
                target[active_end, 0] = (
                    self.config["sagittalClearanceAbductionRad"]
                    * SIDE[active_end]
                )
                target[:, 1] = self.config["sagittalImpulseHipRad"] * direction
                target[:, 2] = -self.config["sagittalKneeRad"] * FRONT
            elif self.phase == "brace":
                target[:, 0] = 0.3 * SIDE
                target[:, 1] = -0.55 * direction + 0.35 * FRONT
                target[:, 2] = -1.35 * FRONT
            return target

        direction = 1.0 if pose == "right" else -1.0
        if self.phase == "impulse":
            target[:, 0] = 1.1 * direction
            target[:, 1] = 0.45 * FRONT
            target[:, 2] = -1.1 * FRONT
        elif self.phase == "brace":
            target[:, 0] = -0.55 * direction + 0.2 * SIDE
            target[:, 1] = 0.5 * FRONT
            target[:, 2] = -1.35 * FRONT
        return target

    def capture(self, q, pose):
        target = q.copy()
        if pose in ("front", "back"):
            direction = 1.0 if pose == "front" else -1.0
            active_end = FRONT > 0.0 if pose == "front" else FRONT < 0.0
            target[:, 0] = 0.0
            target[active_end, 0] = (
                self.config["sagittalClearanceAbductionRad"]
                * SIDE[active_end]
            )
            target[:, 1] = self.config["sagittalBrakeHipRad"] * direction
            target[:, 2] = -self.config["sagittalKneeRad"] * FRONT
            self.capture_target = target
            return

        fallen_left = pose == "left"
        grounded = SIDE < 0.0 if fallen_left else SIDE > 0.0
        plant_sign = 1.0 if fallen_left else -1.0
        self.capture_target = target
        self.side_plant_target = target.copy()
        self.side_plant_target[:, 0] = np.where(
            grounded,
            plant_sign * self.config["sidePlantAbductionRad"],
            plant_sign * self.config["sideAirAbductionRad"],
        )
        self.side_landing_target = self.side_plant_target.copy()
        self.side_landing_target[~grounded, :] = self.home[~grounded, :]
        self.side_landing_target[~grounded, 0] = (
            plant_sign * self.config["sideAirAbductionRad"]
        )
        self.side_landing_target[~grounded, 1] = (
            self.config["sideLandingHipRad"] * FRONT[~grounded]
        )
        self.side_landing_target[~grounded, 2] = (
            -self.config["sideLandingKneeRad"] * FRONT[~grounded]
        )

    def captured_target(self, q, tilt, support_feet, time_seconds):
        capture_elapsed = max(0.0, time_seconds - self.capture_started_at)
        if self.side_plant_target is None:
            alpha = min(1.0, capture_elapsed / self.config["riseSeconds"])
            self.phase = "stand" if alpha >= 1.0 else "rise"
            return (
                (1.0 - alpha) * self.capture_target
                + alpha * self.home
            )

        support_candidate = (
            self.side_support_started_at is None
            and support_feet >= 4
            and tilt <= self.config["sideSupportCaptureTiltRad"]
        )
        if support_candidate:
            if self.side_support_candidate_at is None:
                self.side_support_candidate_at = time_seconds
        elif self.side_support_started_at is None:
            self.side_support_candidate_at = None
        if (
            support_candidate
            and time_seconds - self.side_support_candidate_at
            >= self.config["sideSupportCaptureSeconds"]
        ):
            self.side_support_started_at = time_seconds
            self.side_support_target = q.copy()
            fallen_left = self.pose == "left"
            grounded = SIDE < 0.0 if fallen_left else SIDE > 0.0
            plant_sign = 1.0 if fallen_left else -1.0
            self.side_support_target[grounded, 0] = (
                plant_sign * self.config["sideSupportAbductionRad"]
            )
        if self.side_support_started_at is not None:
            self.phase = "support-balance"
            return self.side_support_target

        deploy_end = self.config["sidePlantDeploySeconds"]
        hold_end = deploy_end + self.config["sidePlantHoldSeconds"]
        landing_end = hold_end + self.config["sideLandingDeploySeconds"]
        landing_hold_end = landing_end + self.config["sideLandingHoldSeconds"]
        if capture_elapsed < deploy_end:
            alpha = capture_elapsed / deploy_end
            self.phase = "plant"
            return (
                (1.0 - alpha) * self.capture_target
                + alpha * self.side_plant_target
            )
        if capture_elapsed < hold_end:
            self.phase = "plant-hold"
            return self.side_plant_target
        if capture_elapsed < landing_end:
            alpha = (
                (capture_elapsed - hold_end)
                / self.config["sideLandingDeploySeconds"]
            )
            self.phase = "landing"
            return (
                (1.0 - alpha) * self.side_plant_target
                + alpha * self.side_landing_target
            )
        if capture_elapsed < landing_hold_end:
            self.phase = "landing-hold"
            return self.side_landing_target
        alpha = min(
            1.0,
            (capture_elapsed - landing_hold_end) / self.config["riseSeconds"],
        )
        self.phase = "stand" if alpha >= 1.0 else "rise"
        return (
            (1.0 - alpha) * self.side_landing_target
            + alpha * self.home
        )

    def act(self, observation, time_seconds):
        q_all = np.asarray(
            observation["joint-position"],
            dtype=np.float64,
        )
        qd_all = np.asarray(
            observation["joint-velocity"],
            dtype=np.float64,
        )
        q = q_all[LEG_JOINT_INDICES].reshape(4, 3)
        qd = qd_all[LEG_JOINT_INDICES].reshape(4, 3)
        pose, _, _, tilt = self.classify(observation["base-orientation"])
        if self.started_at is None:
            self.started_at = time_seconds
            self.pose = pose

        contacts = np.asarray(
            observation["foot-contact-force"],
            dtype=np.float64,
        )
        support_feet = int(np.count_nonzero(
            contacts >= self.config["contactThresholdNewton"],
        ))
        elapsed = max(0.0, time_seconds - self.started_at)
        capture_threshold = (
            self.config["captureTiltRadSagittal"]
            if self.pose in ("front", "back")
            else self.config["captureTiltRadSide"]
        )
        if (
            self.capture_started_at is None
            and elapsed >= self.config["captureMinimumSeconds"]
            and tilt <= capture_threshold
        ):
            self.capture_started_at = time_seconds
            self.capture(q, self.pose)

        if self.capture_started_at is None:
            target = self.cyclic_target(self.pose, tilt, time_seconds)
        else:
            target = self.captured_target(
                q,
                tilt,
                support_feet,
                time_seconds,
            )
        damping = self.kd.copy()
        if (
            self.capture_started_at is not None
            and self.pose in ("front", "back")
        ):
            damping[1] = self.config["sagittalCaptureHipDamping"]
        action = self.kp * (target - q) - damping * qd

        velocity = np.asarray(
            observation["base-velocity"],
            dtype=np.float64,
        )
        recovery_target_satisfied = bool(
            float(observation["base-height"][0]) >= 0.2
            and tilt <= self.config["uprightTiltRad"]
            and float(np.linalg.norm(velocity[:3])) <= 0.15
            and float(np.linalg.norm(velocity[3:])) <= 0.4
        )
        self.last_telemetry = {
            "phase": self.phase,
            "fallenPose": self.pose,
            "supportFeet": support_feet,
            "recoveryTargetSatisfied": recovery_target_satisfied,
            "cycle": self.cycle,
            "spineRollRad": float(q_all[SPINE_ROLL_INDEX]),
        }
        leg_action = np.clip(
            action.reshape(-1),
            -self.config["maximumTorqueNm"],
            self.config["maximumTorqueNm"],
        )
        side_sign = (
            1.0 if self.pose == "left"
            else -1.0 if self.pose == "right"
            else 0.0
        )
        spine_target = (
            side_sign * self.config["spineTargetRad"]
            if self.phase not in ("stand", "rise")
            else 0.0
        )
        spine_torque = float(np.clip(
            self.config["spineKp"]
            * (spine_target - q_all[SPINE_ROLL_INDEX])
            - self.config["spineKd"] * qd_all[SPINE_ROLL_INDEX],
            -self.config["maximumSpineTorqueNm"],
            self.config["maximumSpineTorqueNm"],
        ))
        self.last_telemetry["spineTargetRad"] = float(spine_target)
        self.last_telemetry["spineTorqueNm"] = spine_torque
        return np.concatenate((leg_action, [spine_torque]))

    def telemetry(self):
        return self.last_telemetry


def create_controller(config):
    return Solo12ActiveSpineRecoveryProbe(config)
