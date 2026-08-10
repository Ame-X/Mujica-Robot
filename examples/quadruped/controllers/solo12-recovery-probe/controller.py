from __future__ import annotations

import numpy as np


SIDE = np.asarray([1.0, -1.0, 1.0, -1.0])
FRONT = np.asarray([1.0, 1.0, -1.0, -1.0])


def orientation_state(
    quaternion: np.ndarray,
) -> tuple[float, float, float, float, float]:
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
    return (
        float(roll),
        float(pitch),
        float(tilt),
        float(body_up_x),
        float(body_up_y),
    )


class Solo12RecoveryProbe:
    """A bounded mechanism probe, not a capability Controller."""

    def __init__(self, config):
        self.config = config
        self.home = np.asarray(
            config["homeTarget"],
            dtype=np.float64,
        ).reshape(4, 3)
        self.kp = np.asarray(config["kp"], dtype=np.float64)
        self.kd = np.asarray(config["kd"], dtype=np.float64)
        self.reset(0)

    def reset(self, seed: int) -> None:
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
        self.side_stand_started_at = None
        self.side_stand_target = None
        self.last_telemetry = {
            "phase": self.phase,
            "fallenPose": None,
            "supportFeet": 0,
            "recoveryTargetSatisfied": False,
            "cycle": 0,
        }

    def classify(
        self,
        orientation: np.ndarray,
    ) -> tuple[str, float, float, float]:
        roll, pitch, tilt, body_up_x, body_up_y = orientation_state(
            orientation,
        )
        if tilt <= self.config["uprightTiltRad"]:
            return "upright", roll, pitch, tilt
        if abs(body_up_x) >= abs(body_up_y):
            pose = "front" if body_up_x >= 0.0 else "back"
        else:
            pose = "right" if body_up_y >= 0.0 else "left"
        return pose, roll, pitch, tilt

    def phase_target(
        self,
        pose: str,
        phase: str,
    ) -> np.ndarray:
        target = self.home.copy()
        if phase == "tuck":
            target[:, 1] = 0.25 * FRONT
            if pose in ("front", "back"):
                active_end = (
                    FRONT > 0.0 if pose == "front" else FRONT < 0.0
                )
                target[:, 0] = 0.0
                target[active_end, 0] = (
                    self.config["sagittalClearanceAbductionRad"]
                    * SIDE[active_end]
                )
                # Preserve the open home knee during the sagittal pre-cock.
                # A MuJoCo configuration scan shows that folding past about
                # 2.4 rad removes the collision-free hip-sweep corridor.
                target[:, 2] = (
                    -self.config["sagittalKneeRad"] * FRONT
                )
            else:
                target[:, 0] = 0.0
                target[:, 2] = -2.45 * FRONT
            return target
        if pose in ("front", "back"):
            direction = 1.0 if pose == "front" else -1.0
            if phase == "impulse":
                active_end = (
                    FRONT > 0.0 if pose == "front" else FRONT < 0.0
                )
                target[:, 0] = 0.0
                target[active_end, 0] = (
                    self.config["sagittalClearanceAbductionRad"]
                    * SIDE[active_end]
                )
                target[:, 1] = (
                    self.config["sagittalImpulseHipRad"] * direction
                )
                target[:, 2] = (
                    -self.config["sagittalKneeRad"] * FRONT
                )
            elif phase == "brace":
                target[:, 0] = 0.3 * SIDE
                target[:, 1] = -0.55 * direction + 0.35 * FRONT
                target[:, 2] = -1.35 * FRONT
            return target

        direction = 1.0 if pose == "right" else -1.0
        if phase == "impulse":
            target[:, 0] = 1.1 * direction
            target[:, 1] = 0.45 * FRONT
            target[:, 2] = -1.1 * FRONT
        elif phase == "brace":
            target[:, 0] = -0.55 * direction + 0.2 * SIDE
            target[:, 1] = 0.5 * FRONT
            target[:, 2] = -1.35 * FRONT
        return target

    def target(
        self,
        pose: str,
        tilt: float,
        time_seconds: float,
    ) -> np.ndarray:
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
        return self.phase_target(pose, self.phase)

    def act(self, observation, time_seconds: float):
        orientation = np.asarray(
            observation["base-orientation"],
            dtype=np.float64,
        )
        pose, _, _, tilt = self.classify(orientation)
        if self.started_at is None:
            self.started_at = time_seconds
            self.pose = pose
        q = np.asarray(
            observation["joint-position"],
            dtype=np.float64,
        ).reshape(4, 3)
        qd = np.asarray(
            observation["joint-velocity"],
            dtype=np.float64,
        ).reshape(4, 3)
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
            self.capture_target = q.copy()
            if self.pose in ("front", "back"):
                direction = 1.0 if self.pose == "front" else -1.0
                # Start braking at capture instead of using the moving joint
                # state as the first rise target. The body can retain its roll
                # momentum while the hips stay inside the scanned corridor.
                active_end = (
                    FRONT > 0.0
                    if self.pose == "front"
                    else FRONT < 0.0
                )
                self.capture_target[:, 0] = 0.0
                self.capture_target[active_end, 0] = (
                    self.config["sagittalClearanceAbductionRad"]
                    * SIDE[active_end]
                )
                self.capture_target[:, 1] = (
                    self.config["sagittalBrakeHipRad"] * direction
                )
                self.capture_target[:, 2] = (
                    -self.config["sagittalKneeRad"] * FRONT
                )
            else:
                self.side_plant_target = q.copy()
                fallen_left = self.pose == "left"
                grounded = SIDE < 0.0 if fallen_left else SIDE > 0.0
                plant_sign = 1.0 if fallen_left else -1.0
                # The grounded side is opposite the fallen-pose label in the
                # observation convention. Drive only those two feet inward to
                # load the rocker pivot; keep the airborne pair outboard so
                # the opposing upper legs never sweep through each other.
                self.side_plant_target[:, 0] = np.where(
                    grounded,
                    plant_sign * self.config["sidePlantAbductionRad"],
                    plant_sign * self.config["sideAirAbductionRad"],
                )
                self.side_landing_target = self.side_plant_target.copy()
                self.side_landing_target[~grounded, :] = self.home[
                    ~grounded,
                    :,
                ]
                self.side_landing_target[~grounded, 0] = (
                    plant_sign * self.config["sideAirAbductionRad"]
                )
                self.side_landing_target[~grounded, 1] = (
                    self.config["sideLandingHipRad"]
                    * FRONT[~grounded]
                )
                self.side_landing_target[~grounded, 2] = (
                    -self.config["sideLandingKneeRad"]
                    * FRONT[~grounded]
                )
        support_candidate = (
            self.side_landing_target is not None
            and self.side_support_started_at is None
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
            and (
                time_seconds - self.side_support_candidate_at
                >= self.config["sideSupportCaptureSeconds"]
            )
        ):
            self.side_support_started_at = time_seconds
            self.side_support_target = q.copy()
            fallen_left = self.pose == "left"
            grounded = SIDE < 0.0 if fallen_left else SIDE > 0.0
            plant_sign = 1.0 if fallen_left else -1.0
            self.side_support_target[grounded, 0] = (
                plant_sign * self.config["sideSupportAbductionRad"]
            )
        if (
            self.side_support_started_at is not None
            and self.side_stand_started_at is None
            and support_feet >= 3
            and tilt <= self.config["sideStandCaptureTiltRad"]
        ):
            self.side_stand_started_at = time_seconds
            self.side_stand_target = q.copy()
        if self.capture_started_at is not None:
            capture_elapsed = max(
                0.0,
                time_seconds - self.capture_started_at,
            )
            if self.side_plant_target is not None:
                if self.side_support_started_at is not None:
                    if self.side_stand_started_at is None:
                        self.phase = "support-balance"
                        target = self.side_support_target
                    else:
                        alpha = min(
                            1.0,
                            max(
                                0.0,
                                time_seconds - self.side_stand_started_at,
                            )
                            / self.config["sideSupportRiseSeconds"],
                        )
                        self.phase = (
                            "stand"
                            if alpha >= 1.0
                            else "support-rise"
                        )
                        target = (
                            (1.0 - alpha) * self.side_stand_target
                            + alpha * self.home
                        )
                else:
                    deploy_seconds = self.config["sidePlantDeploySeconds"]
                    hold_end = (
                        deploy_seconds
                        + self.config["sidePlantHoldSeconds"]
                    )
                    landing_deploy_end = (
                        hold_end
                        + self.config["sideLandingDeploySeconds"]
                    )
                    landing_hold_end = (
                        landing_deploy_end
                        + self.config["sideLandingHoldSeconds"]
                    )
                    if capture_elapsed < deploy_seconds:
                        alpha = capture_elapsed / deploy_seconds
                        self.phase = "plant"
                        target = (
                            (1.0 - alpha) * self.capture_target
                            + alpha * self.side_plant_target
                        )
                    elif capture_elapsed < hold_end:
                        self.phase = "plant-hold"
                        target = self.side_plant_target
                    elif capture_elapsed < landing_deploy_end:
                        alpha = (
                            (capture_elapsed - hold_end)
                            / self.config["sideLandingDeploySeconds"]
                        )
                        self.phase = "landing"
                        target = (
                            (1.0 - alpha) * self.side_plant_target
                            + alpha * self.side_landing_target
                        )
                    elif capture_elapsed < landing_hold_end:
                        self.phase = "landing-hold"
                        target = self.side_landing_target
                    else:
                        alpha = min(
                            1.0,
                            (capture_elapsed - landing_hold_end)
                            / self.config["riseSeconds"],
                        )
                        self.phase = "stand" if alpha >= 1.0 else "rise"
                        target = (
                            (1.0 - alpha) * self.side_landing_target
                            + alpha * self.home
                        )
            else:
                alpha = min(
                    1.0,
                    capture_elapsed / self.config["riseSeconds"],
                )
                self.phase = "stand" if alpha >= 1.0 else "rise"
                target = (
                    (1.0 - alpha) * self.capture_target
                    + alpha * self.home
                )
        else:
            target = self.target(self.pose, tilt, time_seconds)
        damping = self.kd.copy()
        if (
            self.capture_started_at is not None
            and self.pose in ("front", "back")
        ):
            damping[1] = self.config["sagittalCaptureHipDamping"]
        action = self.kp * (target - q) - damping * qd
        maximum_torque = self.config["maximumTorqueNm"]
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
        }
        return np.clip(
            action.reshape(-1),
            -maximum_torque,
            maximum_torque,
        )

    def telemetry(self):
        return self.last_telemetry


def create_controller(config):
    return Solo12RecoveryProbe(config)
