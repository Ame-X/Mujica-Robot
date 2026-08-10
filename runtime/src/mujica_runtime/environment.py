from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import mujoco
import numpy as np


@dataclass
class StepResult:
    observation: dict[str, np.ndarray]
    reward: float
    terminated: bool
    truncated: bool
    info: dict[str, Any]


def motion_command_vector(command: dict[str, Any]) -> np.ndarray:
    return np.asarray([*command["linearVelocityMps"], command["yawRateRadPerSec"]], dtype=np.float64)


def resolved_transient_measurement(
    task: dict[str, Any],
    objective: dict[str, Any] | None,
) -> dict[str, float | int]:
    """Resolve the shared Judge/Training command-transition measurement grid."""
    measurement = (objective or {}).get(
        "transientMeasurement",
        {
            "planarToleranceMps": 0.12,
            "yawRateToleranceRadPerSec": 0.25,
            "averagingSeconds": 0.2,
            "holdSeconds": 0.2,
        },
    )
    control_hz = float(task["controlHz"])
    hold_seconds = float(measurement["holdSeconds"])
    averaging_seconds = float(
        measurement.get("averagingSeconds", hold_seconds)
    )
    averaging_steps = max(
        1,
        int(np.ceil(averaging_seconds * control_hz - 1e-12)),
    )
    hold_steps = max(
        1,
        int(np.ceil(hold_seconds * control_hz - 1e-12)),
    )
    return {
        "planarToleranceMps": float(measurement["planarToleranceMps"]),
        "yawRateToleranceRadPerSec": float(
            measurement["yawRateToleranceRadPerSec"]
        ),
        "averagingSteps": averaging_steps,
        "holdSteps": hold_steps,
        "averagingSeconds": averaging_steps / control_hz,
        "holdSeconds": hold_steps / control_hz,
    }


def compile_motion_command_schedule(task: dict[str, Any]) -> list[dict[str, Any]]:
    if int(task["version"]) in (2, 4):
        return [{"atStep": 0, "atSeconds": 0.0, "command": motion_command_vector(task["motionCommand"])}]
    if int(task["version"]) not in (3, 5, 6, 7):
        raise RuntimeError(f"Unsupported Task version '{task['version']}'")
    control_hz = float(task["controlHz"])
    schedule: list[dict[str, Any]] = []
    for segment in task["motionCommandSchedule"]:
        raw_step = float(segment["atSeconds"]) * control_hz
        step = round(raw_step)
        if abs(raw_step - step) > 1e-9:
            raise RuntimeError(f"Motion command boundary {segment['atSeconds']} does not align to the control grid")
        schedule.append({"atStep": step, "atSeconds": float(segment["atSeconds"]), "command": motion_command_vector(segment["command"])})
    return schedule


def controller_motion_reference(
    telemetry: dict[str, Any] | None,
) -> np.ndarray | None:
    """Resolve the Program's governed reference without accepting loose shapes."""
    if telemetry is None or "governedMotionReference" not in telemetry:
        return None
    reference = np.asarray(
        telemetry["governedMotionReference"],
        dtype=np.float64,
    ).reshape(-1)
    if reference.shape != (3,) or not np.all(np.isfinite(reference)):
        raise RuntimeError(
            "Controller governedMotionReference must contain three finite values"
        )
    return reference


def active_mission_phase(task: dict[str, Any], time_seconds: float) -> dict[str, Any] | None:
    phases = task.get("missionPhases")
    if not phases:
        return None
    if int(task.get("version", 0)) == 8:
        raise RuntimeError("Task v8 Mission phase is state-derived; use RobotEnvironment.mission_phase()")
    active = phases[0]
    for phase in phases[1:]:
        if float(phase["atSeconds"]) > time_seconds + 1e-9:
            break
        active = phase
    return active


class RecoveryRelapseTracker:
    """Online form of the Task recovery-relapse contract used by training and judging."""

    def __init__(self, task: dict[str, Any]):
        self.contract = task.get("recoveryRelapse")
        self.hold_steps = (
            max(1, round(float(self.contract["holdSeconds"]) * float(task["controlHz"])))
            if self.contract is not None
            else 0
        )
        self.reset()

    def reset(self) -> None:
        self.self_righted_at: float | None = None
        self.entered_at: float | None = None
        self.breach_steps = 0
        self.latched = False
        self.breaches: set[str] = set()
        self.count = 0

    def mark_self_righted(self, time_seconds: float) -> None:
        if self.self_righted_at is None:
            self.self_righted_at = float(time_seconds)

    def observe(
        self,
        time_seconds: float,
        height: float,
        body_tilt: float,
        mission_stage: str | None = None,
    ) -> dict[str, Any] | None:
        if (
            self.contract is None
            or self.self_righted_at is None
            or float(time_seconds) <= self.self_righted_at + 1e-9
        ):
            return None
        current_breaches = {
            *({"base-height"} if height < float(self.contract["minimumBaseHeightM"]) else set()),
            *({"body-tilt"} if body_tilt > float(self.contract["maximumBodyTiltRad"]) else set()),
        }
        if not current_breaches:
            self.entered_at = None
            self.breach_steps = 0
            self.latched = False
            self.breaches.clear()
            return None
        if self.latched:
            return None
        if self.breach_steps == 0:
            self.entered_at = float(time_seconds)
        self.breach_steps += 1
        self.breaches.update(current_breaches)
        if self.breach_steps < self.hold_steps:
            return None
        self.latched = True
        self.count += 1
        return {
            "type": "robot.recovery-relapsed",
            "time": float(time_seconds),
            "enteredAt": self.entered_at,
            "stableRecoveryAt": self.self_righted_at,
            "timeSinceSelfRightSeconds": float(time_seconds) - self.self_righted_at,
            "height": float(height),
            "bodyTiltRad": float(body_tilt),
            "missionStage": mission_stage,
            "breaches": sorted(self.breaches),
            "failureEnvelope": self.contract,
        }


class RobotEnvironment:
    def __init__(
        self,
        model_path: Path,
        compiled: dict[str, Any],
        task: dict[str, Any],
        scenario: dict[str, Any],
        seed: int,
        domain_sample: dict[str, Any] | None = None,
        episode_end_seconds: float | None = None,
        episode_end_phase: str | None = None,
    ):
        self.model = mujoco.MjModel.from_xml_path(str(model_path))
        self.data = mujoco.MjData(self.model)
        self.compiled = compiled
        self.geometry_distance_sources: dict[
            str, list[tuple[int, int]]
        ] = {}
        self.geometry_distance_channels: dict[str, str] = {}
        self._compile_geometry_distance_sources()
        self.morphology = dict(compiled.get("morphology", {}))
        self.contact_points = list(self.morphology.get("contactPoints", []))
        self.base_body_name = str(self.morphology.get("baseBody", "torso"))
        self.task = task
        self.domain_sample = dict(domain_sample or {})
        self.scenario = dict(scenario)
        self.scenario["friction"] = float(scenario["friction"]) * float(scenario.get("frictionScale", 1.0)) * float(self.domain_sample.get("frictionScale", 1.0))
        self.scenario["observationNoiseStd"] = float(scenario["observationNoiseStd"]) + float(self.domain_sample.get("observationNoiseStd", 0.0))
        self.scenario["actuatorDelaySteps"] = max(0, int(scenario["actuatorDelaySteps"]) + int(self.domain_sample.get("actuatorDelayJitterSteps", 0)))
        self.body_mass_scale = float(scenario.get("bodyMassScale", 1.0)) * float(self.domain_sample.get("bodyMassScale", 1.0))
        self.joint_damping_scale = float(scenario.get("jointDampingScale", 1.0)) * float(self.domain_sample.get("jointDampingScale", 1.0))
        self.actuator_strength_scale = float(scenario.get("actuatorStrengthScale", 1.0)) * float(self.domain_sample.get("actuatorStrengthScale", 1.0))
        legacy_push = scenario.get("lateralPush")
        external_push = scenario.get("externalPush")
        if external_push is not None:
            direction = np.asarray(external_push["directionXY"], dtype=np.float64)
            force_newton = float(external_push["forceNewton"])
            push = dict(external_push)
        elif legacy_push is not None:
            force_newton = abs(float(legacy_push["forceNewton"]))
            direction = np.asarray(
                [0.0, 1.0 if float(legacy_push["forceNewton"]) >= 0.0 else -1.0],
                dtype=np.float64,
            )
            push = dict(legacy_push)
        else:
            force_newton = 0.0
            direction = np.asarray([0.0, 1.0], dtype=np.float64)
            push = None
        self.external_push: dict[str, Any] | None = None
        if push is not None:
            direction /= float(np.linalg.norm(direction))
            angle = float(self.domain_sample.get("pushDirectionJitterRad", 0.0))
            rotation = np.asarray(
                [[np.cos(angle), -np.sin(angle)], [np.sin(angle), np.cos(angle)]],
                dtype=np.float64,
            )
            direction = rotation @ direction
            authored_trigger = push.get("trigger")
            if authored_trigger is None:
                trigger = {
                    "kind": "time",
                    "timeSeconds": max(
                        0.0,
                        float(push["timeSeconds"])
                        + float(
                            self.domain_sample.get(
                                "pushTimeOffsetSeconds",
                                0.0,
                            )
                        ),
                    ),
                }
            else:
                trigger = dict(authored_trigger)
                if trigger["kind"] == "time":
                    trigger["timeSeconds"] = max(
                        0.0,
                        float(trigger["timeSeconds"])
                        + float(
                            self.domain_sample.get(
                                "pushTimeOffsetSeconds",
                                0.0,
                            )
                        ),
                    )
                elif trigger["kind"] == "measured-support":
                    trigger["notBeforeSeconds"] = max(
                        0.0,
                        float(trigger["notBeforeSeconds"])
                        + float(
                            self.domain_sample.get(
                                "pushTimeOffsetSeconds",
                                0.0,
                            )
                        ),
                    )
                    if (
                        not self.contact_points
                        or any(
                            "sensor" not in point
                            for point in self.contact_points
                        )
                    ):
                        raise RuntimeError(
                            "Measured-support external push requires "
                            "sensor-backed compiled contact points"
                        )
                    if int(trigger["minimumSupportingFeet"]) > len(
                        self.contact_points
                    ):
                        raise RuntimeError(
                            "Measured-support external push requires "
                            f"{trigger['minimumSupportingFeet']} supporting "
                            f"feet, but the Assembly declares only "
                            f"{len(self.contact_points)} contact points"
                        )
                else:
                    raise RuntimeError(
                        "Unsupported external push trigger "
                        f"'{trigger['kind']}'"
                    )
            self.external_push = {
                "trigger": trigger,
                "durationSeconds": float(push["durationSeconds"]),
                "forceNewton": force_newton
                * float(self.domain_sample.get("pushForceScale", 1.0)),
                "directionXY": direction.tolist(),
            }
            if trigger["kind"] == "time":
                # Keep this derived field while Runtime consumers migrate from
                # Scenario v2. It is never authoritative for state triggers.
                self.external_push["timeSeconds"] = float(
                    trigger["timeSeconds"]
                )
        self.rng = np.random.default_rng(seed)
        self.sensor_history_rng = np.random.default_rng(seed + 30_000_000)
        self.seed = seed
        self.control_dt = 1.0 / float(task["controlHz"])
        self.physics_steps = max(1, round(self.control_dt / self.model.opt.timestep))
        authored_duration = float(task["durationSeconds"])
        effective_duration = authored_duration if episode_end_seconds is None else float(episode_end_seconds)
        if effective_duration <= 0.0 or effective_duration > authored_duration:
            raise RuntimeError(
                f"Training episode end {effective_duration} must be within the authored Task duration {authored_duration}"
            )
        raw_max_steps = effective_duration * float(task["controlHz"])
        if abs(raw_max_steps - round(raw_max_steps)) > 1e-9:
            raise RuntimeError("Training episode end must align to the Task control grid")
        self.episode_end_seconds = effective_duration
        self.max_steps = round(raw_max_steps)
        self.episode_end_phase = episode_end_phase
        self.step_index = 0
        self.motion_command_schedule = [] if int(task["version"]) == 8 else compile_motion_command_schedule(task)
        self.motion_command_by_step = {int(segment["atStep"]): segment["command"] for segment in self.motion_command_schedule}
        self.mission_phase_index = 0
        self.mission_phase_entered_step = 0
        self.mission_completed = False
        self.mission_prefix_completed = False
        self.mission_recovery_stable_steps = 0
        self.recovery_stable_latched = False
        self.recovery_stable_at_seconds: float | None = None
        self.recovery_stable_since_seconds: float | None = None
        self.recovery_deadline_expired_latched = False
        self.recovery_deadline_expired_at_seconds: float | None = None
        self.mission_phase_timeout_count = 0
        self.push_started = False
        self.external_push_started_at_seconds: float | None = None
        self.external_push_trigger_qualifying_since_seconds: float | None = None
        self.external_push_trigger_timed_out = False
        self.external_push_trigger_state: dict[str, Any] | None = None
        if int(task["version"]) == 8 and episode_end_phase is not None:
            phase_ids = [str(phase["id"]) for phase in task["missionPhases"]]
            if episode_end_phase not in phase_ids:
                raise RuntimeError(f"Mission prefix names unknown phase '{episode_end_phase}'")
        self.previous_action = np.zeros(self.model.nu, dtype=np.float64)
        self.previous_joint_acceleration: np.ndarray | None = None
        self.previous_body_angular_acceleration: np.ndarray | None = None
        self.last_commanded_action = np.zeros(self.model.nu, dtype=np.float64)
        self.last_applied_action = np.zeros(self.model.nu, dtype=np.float64)
        self.command_history = deque([np.zeros(self.model.nu, dtype=np.float64) for _ in range(4)], maxlen=4)
        self.applied_history = deque([np.zeros(self.model.nu, dtype=np.float64) for _ in range(4)], maxlen=4)
        self.sensor_histories: dict[str, deque[np.ndarray]] = {}
        self.delay = deque([np.zeros(self.model.nu, dtype=np.float64) for _ in range(int(self.scenario["actuatorDelaySteps"]) + 1)], maxlen=int(self.scenario["actuatorDelaySteps"]) + 1)
        self.recovery_relapse_tracker = RecoveryRelapseTracker(task)
        self.recovery_evaluation_active = False
        self.recovery_triggered = False
        self.recovery_stable_steps = 0
        self.recovery_measurement_version = 0
        self.recovery_measurement_cache_version = -1
        self.recovery_measurement_cache: dict[str, Any] | None = None
        self.recovery_measurement_history = deque(
            maxlen=self._recovery_measurement_window_steps()
        )
        self.events: list[dict[str, Any]] = []
        self._configure_scenario()

    def _compile_geometry_distance_sources(self) -> None:
        prefix = "geometry-distance-list:"
        for channel in self.compiled["observationContract"]["channels"]:
            source = str(channel["source"])
            if not source.startswith(prefix):
                continue
            pairs: list[tuple[int, int]] = []
            pair_specs = source[len(prefix) :].split(",")
            if not pair_specs or any("|" not in spec for spec in pair_specs):
                raise RuntimeError(
                    f"Observation source '{source}' must contain "
                    "comma-separated 'geom-a|geom-b' pairs"
                )
            for pair_spec in pair_specs:
                first_name, second_name = pair_spec.split("|", 1)
                first_id = mujoco.mj_name2id(
                    self.model, mujoco.mjtObj.mjOBJ_GEOM, first_name
                )
                second_id = mujoco.mj_name2id(
                    self.model, mujoco.mjtObj.mjOBJ_GEOM, second_name
                )
                if first_id < 0 or second_id < 0:
                    missing = first_name if first_id < 0 else second_name
                    raise RuntimeError(
                        "Geometry-distance Observation references unknown "
                        f"geometry '{missing}'"
                    )
                pairs.append((first_id, second_id))
            if len(pairs) != int(channel["size"]):
                raise RuntimeError(
                    f"Observation '{channel['name']}' expected "
                    f"{channel['size']} geometry pairs, got {len(pairs)}"
                )
            self.geometry_distance_sources[source] = pairs
            self.geometry_distance_channels[str(channel["name"])] = source

    def geometry_distance_values(self, source: str) -> np.ndarray:
        pairs = self.geometry_distance_sources.get(source)
        if pairs is None:
            raise RuntimeError(
                f"Unknown compiled geometry-distance source '{source}'"
            )
        fromto = np.zeros(6, dtype=np.float64)
        return np.asarray(
            [
                mujoco.mj_geomDistance(
                    self.model,
                    self.data,
                    first_id,
                    second_id,
                    1.0,
                    fromto,
                )
                for first_id, second_id in pairs
            ],
            dtype=np.float64,
        )

    def exact_geometry_distance_observation(
        self, channel_name: str
    ) -> np.ndarray | None:
        source = self.geometry_distance_channels.get(channel_name)
        return (
            None
            if source is None
            else self.geometry_distance_values(source)
        )

    def _configure_scenario(self) -> None:
        self.model.body_mass[:] *= self.body_mass_scale
        self.model.body_inertia[:] *= self.body_mass_scale
        self.model.dof_damping[:] *= self.joint_damping_scale
        self.model.actuator_gainprm[:, 0] *= self.actuator_strength_scale
        self.model.geom_friction[:, 0] = float(self.scenario["friction"])
        torso = mujoco.mj_name2id(self.model, mujoco.mjtObj.mjOBJ_BODY, self.base_body_name)
        if torso >= 0:
            self.model.body_mass[torso] += float(self.scenario["payloadKg"])

    def reset(self) -> dict[str, np.ndarray]:
        if self.model.nkey:
            mujoco.mj_resetDataKeyframe(self.model, self.data, 0)
        else:
            mujoco.mj_resetData(self.model, self.data)
        initial_base_pose = self.scenario.get("initialBasePose")
        if initial_base_pose is not None:
            if self.model.nq < 7:
                raise RuntimeError("Scenario initialBasePose requires a free-root robot")
            self.data.qpos[:3] = np.asarray(initial_base_pose["positionM"], dtype=np.float64)
            self.data.qpos[3:7] = np.asarray(initial_base_pose["orientationWxyz"], dtype=np.float64)
            self.data.qvel[:6] = 0.0
        joint_position_noise = float(self.scenario.get("initialJointPositionNoiseStd", 0.0))
        joint_velocity_noise = float(self.scenario.get("initialJointVelocityNoiseStd", 0.0))
        if joint_position_noise:
            self.data.qpos[7:] += self.rng.normal(0.0, joint_position_noise, size=self.model.nq - 7)
        if joint_velocity_noise:
            self.data.qvel[6:] += self.rng.normal(0.0, joint_velocity_noise, size=self.model.nv - 6)
        mujoco.mj_forward(self.model, self.data)
        self.initial_xy = self.data.qpos[:2].copy()
        self.previous_xy = self.initial_xy.copy()
        self.phase_initial_xy = self.initial_xy.copy()
        self.step_index = 0
        self.mission_phase_index = 0
        self.mission_phase_entered_step = 0
        self.mission_completed = False
        self.mission_prefix_completed = False
        self.mission_recovery_stable_steps = 0
        self.recovery_stable_latched = False
        self.recovery_stable_at_seconds = None
        self.recovery_stable_since_seconds = None
        self.recovery_deadline_expired_latched = False
        self.recovery_deadline_expired_at_seconds = None
        self.mission_phase_timeout_count = 0
        self.push_started = False
        self.external_push_started_at_seconds = None
        self.external_push_trigger_qualifying_since_seconds = None
        self.external_push_trigger_timed_out = False
        self.external_push_trigger_state = None
        initial_phase = self.mission_phase()
        self.active_phase_id = str(initial_phase["id"]) if initial_phase is not None else None
        self.previous_action.fill(0)
        self.previous_joint_acceleration = None
        self.previous_body_angular_acceleration = None
        self.last_commanded_action.fill(0)
        self.last_applied_action.fill(0)
        self.command_history = deque([np.zeros(self.model.nu, dtype=np.float64) for _ in range(4)], maxlen=4)
        self.applied_history = deque([np.zeros(self.model.nu, dtype=np.float64) for _ in range(4)], maxlen=4)
        self.sensor_histories = {}
        for channel in self.compiled["observationContract"]["channels"]:
            source = str(channel["source"])
            if source.startswith("sensor-list-history-4:"):
                current = self._sensor_history_sample(source.split(":", 1)[1])
                self.sensor_histories[source] = deque(
                    [current.copy() for _ in range(4)],
                    maxlen=4,
                )
        self.delay = deque([np.zeros(self.model.nu, dtype=np.float64) for _ in range(int(self.scenario["actuatorDelaySteps"]) + 1)], maxlen=int(self.scenario["actuatorDelaySteps"]) + 1)
        self.recovery_relapse_tracker.reset()
        self.recovery_evaluation_active = False
        self.recovery_triggered = False
        self.recovery_stable_steps = 0
        self.recovery_measurement_version = 0
        self.recovery_measurement_cache_version = -1
        self.recovery_measurement_cache = None
        self.recovery_measurement_history = deque(
            maxlen=self._recovery_measurement_window_steps()
        )
        self._append_recovery_measurement()
        initial_command = self.motion_command(0)
        self.events = [{
            "type": "episode.reset", "time": 0.0, "seed": self.seed, "scenario": self.scenario["id"], "motionCommand": initial_command.tolist(),
            "initialBasePose": initial_base_pose,
            "plant": {
                "bodyMassScale": self.body_mass_scale,
                "jointDampingScale": self.joint_damping_scale,
                "actuatorStrengthScale": self.actuator_strength_scale,
                "friction": float(self.scenario["friction"]),
                "observationNoiseStd": float(self.scenario["observationNoiseStd"]),
                "actuatorDelaySteps": int(self.scenario["actuatorDelaySteps"]),
            },
            "disturbance": self.external_push,
        }]
        if initial_phase is not None and int(self.task["version"]) == 8:
            self.events.append({
                "type": "mission.stage-changed",
                "time": 0.0,
                "step": 0,
                "from": None,
                "to": initial_phase["id"],
                "intent": initial_phase["intent"],
                "requiredCapabilities": initial_phase["requiredCapabilities"],
                "cause": "episode-start",
                "timedOut": False,
            })
        return self.observation()

    def mission_phase(self) -> dict[str, Any] | None:
        phases = self.task.get("missionPhases")
        if not phases:
            return None
        if int(self.task["version"]) == 8:
            if self.mission_completed:
                return None
            return phases[self.mission_phase_index]
        return active_mission_phase(self.task, self.step_index * self.control_dt)

    def motion_command(self, step_index: int | None = None) -> np.ndarray:
        if int(self.task["version"]) == 8:
            phase = self.mission_phase()
            if phase is None:
                phase = self.task["missionPhases"][-1]
            return motion_command_vector(phase["command"])
        step = self.step_index if step_index is None else int(step_index)
        active = self.motion_command_schedule[0]["command"]
        for segment in self.motion_command_schedule[1:]:
            if int(segment["atStep"]) > step: break
            active = segment["command"]
        return np.asarray(active, dtype=np.float64).copy()

    def _recovery_measurement_window_steps(self) -> int:
        target = self.task.get("recoveryTarget")
        if target is None or "measurementWindowSeconds" not in target:
            return 1
        return max(
            1,
            round(float(target["measurementWindowSeconds"]) / self.control_dt),
        )

    def _current_recovery_measurement(self) -> dict[str, Any]:
        return {
            "height": float(self.data.qpos[2]),
            "tilt": self.body_tilt(),
            "linearVelocity": np.asarray(
                self.data.qvel[:3],
                dtype=np.float64,
            ).copy(),
            "angularVelocity": np.asarray(
                self.data.qvel[3:6],
                dtype=np.float64,
            ).copy(),
            "measuredMotion": np.asarray(
                [self.data.qvel[0], self.data.qvel[1], self.data.qvel[5]],
                dtype=np.float64,
            ),
            "motionCommand": self.motion_command().copy(),
        }

    def _append_recovery_measurement(self) -> None:
        self.recovery_measurement_history.append(
            self._current_recovery_measurement()
        )
        self.recovery_measurement_version += 1
        self.recovery_measurement_cache = None

    def _recovery_measurement(self) -> dict[str, Any] | None:
        target = self.task.get("recoveryTarget")
        if target is None:
            return None
        if "measurementWindowSeconds" not in target:
            return self._current_recovery_measurement()
        required_steps = self._recovery_measurement_window_steps()
        if len(self.recovery_measurement_history) < required_steps:
            return None
        if (
            self.recovery_measurement_cache_version
            == self.recovery_measurement_version
            and self.recovery_measurement_cache is not None
        ):
            return self.recovery_measurement_cache
        samples = list(self.recovery_measurement_history)
        measurement = {
            # Height and tilt remain hard safety envelopes over the whole
            # window. Velocity and tracking use causal vector means so a
            # periodic gait is not judged as if it were a stationary stand.
            "height": min(float(sample["height"]) for sample in samples),
            "tilt": max(float(sample["tilt"]) for sample in samples),
            "linearVelocity": np.mean(
                np.asarray(
                    [sample["linearVelocity"] for sample in samples],
                    dtype=np.float64,
                ),
                axis=0,
            ),
            "angularVelocity": np.mean(
                np.asarray(
                    [sample["angularVelocity"] for sample in samples],
                    dtype=np.float64,
                ),
                axis=0,
            ),
            "measuredMotion": np.mean(
                np.asarray(
                    [sample["measuredMotion"] for sample in samples],
                    dtype=np.float64,
                ),
                axis=0,
            ),
            "motionCommand": np.mean(
                np.asarray(
                    [sample["motionCommand"] for sample in samples],
                    dtype=np.float64,
                ),
                axis=0,
            ),
        }
        self.recovery_measurement_cache = measurement
        self.recovery_measurement_cache_version = (
            self.recovery_measurement_version
        )
        return measurement

    def recovery_target_satisfied(self) -> bool:
        target = self.task.get("recoveryTarget")
        if target is None:
            return False
        measurement = self._recovery_measurement()
        if measurement is None:
            return False
        body_tilt = float(measurement["tilt"])
        command = np.asarray(measurement["motionCommand"], dtype=np.float64)
        measured_motion = np.asarray(
            measurement["measuredMotion"],
            dtype=np.float64,
        )
        maximum_planar_tracking_error = target.get(
            "maximumPlanarTrackingErrorMps"
        )
        maximum_yaw_tracking_error = target.get(
            "maximumYawRateTrackingErrorRadPerSec"
        )
        return bool(
            float(measurement["height"]) >= float(target["minimumBaseHeightM"])
            and body_tilt <= float(target["maximumBodyTiltRad"])
            and float(np.linalg.norm(measurement["linearVelocity"])) <= float(target["maximumLinearSpeedMps"])
            and float(np.linalg.norm(measurement["angularVelocity"])) <= float(target["maximumAngularSpeedRadPerSec"])
            and (
                maximum_planar_tracking_error is None
                or float(np.linalg.norm(measured_motion[:2] - command[:2]))
                <= float(maximum_planar_tracking_error)
            )
            and (
                maximum_yaw_tracking_error is None
                or abs(float(measured_motion[2] - command[2]))
                <= float(maximum_yaw_tracking_error)
            )
        )

    def recovery_target_progress(self) -> dict[str, float]:
        """Smooth, conjunctive progress toward the authored recovery target."""
        target = self.task.get("recoveryTarget")
        if target is None:
            return {
                "height": 0.0,
                "tilt": 0.0,
                "linearSpeed": 0.0,
                "angularSpeed": 0.0,
                "combined": 0.0,
            }
        measurement = self._recovery_measurement()
        if measurement is None:
            return {
                "height": 0.0,
                "tilt": 0.0,
                "linearSpeed": 0.0,
                "angularSpeed": 0.0,
                **(
                    {"planarTracking": 0.0}
                    if "maximumPlanarTrackingErrorMps" in target
                    else {}
                ),
                **(
                    {"yawTracking": 0.0}
                    if "maximumYawRateTrackingErrorRadPerSec" in target
                    else {}
                ),
                "measurementWindow": float(
                    len(self.recovery_measurement_history)
                    / self._recovery_measurement_window_steps()
                ),
                "combined": 0.0,
            }
        height = float(measurement["height"])
        tilt = float(measurement["tilt"])
        linear_speed = float(np.linalg.norm(measurement["linearVelocity"]))
        angular_speed = float(np.linalg.norm(measurement["angularVelocity"]))
        command = np.asarray(measurement["motionCommand"], dtype=np.float64)
        measured_motion = np.asarray(
            measurement["measuredMotion"],
            dtype=np.float64,
        )
        planar_tracking_error = float(
            np.linalg.norm(measured_motion[:2] - command[:2])
        )
        yaw_tracking_error = abs(float(measured_motion[2] - command[2]))
        minimum_height = float(target["minimumBaseHeightM"])
        maximum_tilt = float(target["maximumBodyTiltRad"])
        maximum_linear_speed = float(target["maximumLinearSpeedMps"])
        maximum_angular_speed = float(target["maximumAngularSpeedRadPerSec"])
        components = {
            "height": 1.0 if height >= minimum_height else float(
                np.clip(
                    (height - 0.05) / max(minimum_height - 0.05, 1e-9),
                    0.0,
                    1.0,
                )
            ),
            "tilt": 1.0 if tilt <= maximum_tilt else float(
                np.clip(
                    (np.pi - tilt) / max(np.pi - maximum_tilt, 1e-9),
                    0.0,
                    1.0,
                )
            ),
            "linearSpeed": float(
                np.exp(
                    -max(0.0, linear_speed - maximum_linear_speed)
                    / max(maximum_linear_speed, 0.05)
                )
            ),
            "angularSpeed": float(
                np.exp(
                    -max(0.0, angular_speed - maximum_angular_speed)
                    / max(maximum_angular_speed, 0.05)
                )
            ),
        }
        if "maximumPlanarTrackingErrorMps" in target:
            maximum_planar_tracking_error = float(
                target["maximumPlanarTrackingErrorMps"]
            )
            components["planarTracking"] = float(
                np.exp(
                    -max(
                        0.0,
                        planar_tracking_error
                        - maximum_planar_tracking_error,
                    )
                    / max(maximum_planar_tracking_error, 0.05)
                )
            )
        if "maximumYawRateTrackingErrorRadPerSec" in target:
            maximum_yaw_tracking_error = float(
                target["maximumYawRateTrackingErrorRadPerSec"]
            )
            components["yawTracking"] = float(
                np.exp(
                    -max(
                        0.0,
                        yaw_tracking_error - maximum_yaw_tracking_error,
                    )
                    / max(maximum_yaw_tracking_error, 0.05)
                )
            )
        if "measurementWindowSeconds" in target:
            components["measurementWindow"] = 1.0
        components["combined"] = float(
            np.prod(np.asarray(list(components.values()), dtype=np.float64))
            ** (1.0 / len(components))
        )
        return components

    def recovery_stable_progress(self) -> float:
        """Task-authored stable-recovery dwell, normalized and latched at success."""
        if self.recovery_stable_latched:
            return 1.0
        target = self.task.get("recoveryTarget")
        if target is None or int(self.task.get("version", 0)) != 8:
            return 0.0
        required_steps = max(
            1,
            round(float(target["holdSeconds"]) / self.control_dt),
        )
        return float(
            np.clip(self.mission_recovery_stable_steps / required_steps, 0.0, 1.0)
        )

    def runtime_state(self) -> dict[str, float]:
        """Runtime-owned supervisor facts that do not expand the Policy input ABI."""
        mission_phase = self.mission_phase()
        mission_intent = (
            None
            if mission_phase is None
            else mission_phase.get("intent")
        )
        return {
            "recoveryTargetSatisfied": float(self.recovery_target_satisfied()),
            "recoveryStableProgress": self.recovery_stable_progress(),
            "recoveryStableLatched": float(self.recovery_stable_latched),
            "recoveryDeadlineExpired": float(
                self.recovery_deadline_expired_latched
            ),
            "missionDisturbanceActive": float(
                mission_intent == "disturbance"
            ),
            "missionRecoveryActive": float(
                mission_intent == "recover"
            ),
        }

    def body_tilt(self) -> float:
        quaternion = np.asarray(self.data.qpos[3:7], dtype=np.float64)
        _, x, y, _ = quaternion
        return float(np.arccos(np.clip(1.0 - 2.0 * (x * x + y * y), -1.0, 1.0)))

    def _sensor_list_values(self, sensor_names: str) -> np.ndarray:
        values: list[np.ndarray] = []
        for sensor_name in sensor_names.split(","):
            sensor_id = mujoco.mj_name2id(self.model, mujoco.mjtObj.mjOBJ_SENSOR, sensor_name)
            if sensor_id < 0:
                raise RuntimeError(f"Observation references unknown sensor '{sensor_name}'")
            start = self.model.sensor_adr[sensor_id]
            size = self.model.sensor_dim[sensor_id]
            values.append(self.data.sensordata[start:start + size])
        return np.concatenate(values).astype(np.float64, copy=True)

    def _sensor_history_sample(self, sensor_names: str) -> np.ndarray:
        value = self._sensor_list_values(sensor_names)
        noise = float(self.scenario["observationNoiseStd"])
        if noise:
            value += self.sensor_history_rng.normal(0.0, noise, size=value.shape)
        return value

    def _advance_recovery_monitor(
        self,
        mission_phase: dict[str, Any] | None,
    ) -> dict[str, Any] | None:
        target = self.task.get("recoveryTarget")
        if target is None:
            return None
        if mission_phase is not None and mission_phase.get("intent") == "recover":
            self.recovery_evaluation_active = True
        if not self.recovery_evaluation_active:
            return None
        satisfied = self.recovery_target_satisfied()
        if not satisfied:
            self.recovery_triggered = True
            self.recovery_stable_steps = 0
        elif self.recovery_triggered and self.recovery_relapse_tracker.self_righted_at is None:
            self.recovery_stable_steps += 1
            required_steps = max(
                1,
                round(float(target["holdSeconds"]) / self.control_dt),
            )
            if self.recovery_stable_steps >= required_steps:
                self.recovery_relapse_tracker.mark_self_righted(float(self.data.time))
        return self.recovery_relapse_tracker.observe(
            float(self.data.time),
            float(self.data.qpos[2]),
            self.body_tilt(),
            str(mission_phase["id"]) if mission_phase is not None else None,
        )

    def _advance_causal_mission(self, pushing: bool) -> dict[str, Any] | None:
        if int(self.task["version"]) != 8 or self.mission_completed:
            return None
        phase = self.task["missionPhases"][self.mission_phase_index]
        exit_contract = phase["exit"]
        elapsed_steps = self.step_index - self.mission_phase_entered_step
        elapsed_seconds = elapsed_steps * self.control_dt
        recovery_satisfied = self.recovery_target_satisfied()
        if pushing:
            self.push_started = True
        condition_met = False
        if exit_contract["kind"] == "elapsed":
            condition_met = elapsed_seconds + 1e-9 >= float(exit_contract["afterSeconds"])
            timeout_seconds = None
        else:
            timeout_seconds = float(exit_contract["timeoutSeconds"])
            if exit_contract["kind"] == "external-push-start":
                condition_met = pushing
            elif exit_contract["kind"] == "external-push-end":
                condition_met = self.push_started and not pushing
            elif exit_contract["kind"] == "recovery-stable":
                if recovery_satisfied:
                    self.mission_recovery_stable_steps += 1
                else:
                    self.mission_recovery_stable_steps = 0
                required_steps = max(
                    1,
                    round(float(self.task["recoveryTarget"]["holdSeconds"]) / self.control_dt),
                )
                condition_met = self.mission_recovery_stable_steps >= required_steps
                if condition_met and not self.recovery_stable_latched:
                    self.recovery_stable_latched = True
                    self.recovery_stable_at_seconds = float(self.data.time)
                    self.recovery_stable_since_seconds = float(
                        self.data.time - (required_steps - 1) * self.control_dt
                    )
                    self.events.append({
                        "type": "robot.recovery-stable-latched",
                        "time": self.recovery_stable_at_seconds,
                        "step": self.step_index,
                        "stableSince": self.recovery_stable_since_seconds,
                        "requiredDwellSeconds": float(
                            self.task["recoveryTarget"]["holdSeconds"]
                        ),
                        "source": "task-recovery-target",
                    })
            else:
                raise RuntimeError(f"Unsupported Mission exit '{exit_contract['kind']}'")
        timed_out = bool(
            not condition_met
            and timeout_seconds is not None
            and elapsed_seconds + 1e-9 >= timeout_seconds
        )
        if not condition_met and not timed_out:
            return None
        if timed_out:
            self.mission_phase_timeout_count += 1
            if (
                phase.get("intent") == "recover"
                and not self.recovery_deadline_expired_latched
            ):
                self.recovery_deadline_expired_latched = True
                self.recovery_deadline_expired_at_seconds = float(self.data.time)
                self.events.append({
                    "type": "robot.recovery-deadline-expired",
                    "time": self.recovery_deadline_expired_at_seconds,
                    "step": self.step_index,
                    "phase": phase["id"],
                    "timeoutSeconds": timeout_seconds,
                    "source": "task-mission-exit",
                })
        transition = {
            "from": phase["id"],
            "condition": exit_contract["kind"],
            "cause": exit_contract["kind"] if condition_met else "timeout",
            "conditionMet": condition_met,
            "timedOut": timed_out,
            "phaseEnteredAtSeconds": self.mission_phase_entered_step * self.control_dt,
            "phaseElapsedSeconds": elapsed_seconds,
            "recoveryTargetSatisfied": recovery_satisfied,
            "missionPhaseTimeoutCount": self.mission_phase_timeout_count,
        }
        if self.episode_end_phase == phase["id"]:
            self.mission_prefix_completed = True
        previous_command = motion_command_vector(phase["command"])
        next_index = self.mission_phase_index + 1
        if next_index >= len(self.task["missionPhases"]):
            self.mission_completed = True
            transition["to"] = None
            self.events.append({
                "type": "mission.completed",
                "time": float(self.data.time),
                "step": self.step_index,
                **transition,
            })
            return transition
        next_phase = self.task["missionPhases"][next_index]
        self.mission_phase_index = next_index
        self.mission_phase_entered_step = self.step_index
        self.mission_recovery_stable_steps = 0
        self.phase_initial_xy = self.data.qpos[:2].copy()
        self.active_phase_id = str(next_phase["id"])
        transition["to"] = next_phase["id"]
        self.events.append({
            "type": "mission.stage-changed",
            "time": float(self.data.time),
            "step": self.step_index,
            "intent": next_phase["intent"],
            "requiredCapabilities": next_phase["requiredCapabilities"],
            **transition,
        })
        next_command = motion_command_vector(next_phase["command"])
        if not np.array_equal(previous_command, next_command):
            self.events.append({
                "type": "motion-command.changed",
                "time": float(self.data.time),
                "step": self.step_index,
                "fromMissionPhase": phase["id"],
                "toMissionPhase": next_phase["id"],
                "motionCommand": next_command.tolist(),
            })
        return transition

    def observation(self) -> dict[str, np.ndarray]:
        result: dict[str, np.ndarray] = {}
        for channel in self.compiled["observationContract"]["channels"]:
            source = channel["source"]
            if source == "qpos:joints": value = self.data.qpos[7:]
            elif source == "qvel:joints": value = self.data.qvel[6:]
            elif source == "qpos:root-height": value = self.data.qpos[2:3]
            elif source == "qpos:root-quaternion": value = self.data.qpos[3:7]
            elif source == "qvel:root": value = self.data.qvel[:6]
            elif source == "control:last-commanded": value = self.last_commanded_action
            elif source == "control:last-applied": value = self.last_applied_action
            elif source in ("control:command-history-4", "control:command-history-4-stable"): value = np.concatenate(tuple(self.command_history))
            elif source in ("control:applied-history-4", "control:applied-history-4-stable"): value = np.concatenate(tuple(self.applied_history))
            elif source == "control:actuator-delay-steps": value = np.array([float(self.scenario["actuatorDelaySteps"])])
            elif source.startswith("sensor-list-history-4:"):
                value = np.concatenate(tuple(self.sensor_histories[source]))
            elif source == "task:motion-command":
                value = self.motion_command()
            elif source == "task:recovery-target-satisfied":
                value = np.array([float(self.recovery_target_satisfied())])
            elif source == "task:recovery-stable-progress":
                value = np.array([self.recovery_stable_progress()])
            elif source == "task:recovery-stable-latched":
                value = np.array([float(self.recovery_stable_latched)])
            elif source == "task:recovery-deadline-expired":
                value = np.array([float(self.recovery_deadline_expired_latched)])
            elif source.startswith("geometry-distance-list:"):
                value = self.geometry_distance_values(source)
            elif source.startswith("sensor:"):
                sensor_name = source.split(":", 1)[1]
                sensor_id = mujoco.mj_name2id(self.model, mujoco.mjtObj.mjOBJ_SENSOR, sensor_name)
                if sensor_id < 0: raise RuntimeError(f"Observation references unknown sensor '{sensor_name}'")
                start = self.model.sensor_adr[sensor_id]; size = self.model.sensor_dim[sensor_id]
                value = self.data.sensordata[start:start + size]
            elif source.startswith("sensor-list:"):
                values: list[np.ndarray] = []
                for sensor_name in source.split(":", 1)[1].split(","):
                    sensor_id = mujoco.mj_name2id(self.model, mujoco.mjtObj.mjOBJ_SENSOR, sensor_name)
                    if sensor_id < 0: raise RuntimeError(f"Observation references unknown sensor '{sensor_name}'")
                    start = self.model.sensor_adr[sensor_id]; size = self.model.sensor_dim[sensor_id]
                    values.append(self.data.sensordata[start:start + size])
                value = np.concatenate(values)
            else: raise RuntimeError(f"Unsupported observation source '{source}'")
            value = np.asarray(value, dtype=np.float64).reshape(-1)
            if value.size != int(channel["size"]): raise RuntimeError(f"Observation '{channel['name']}' expected {channel['size']} values, got {value.size}")
            noise = float(self.scenario["observationNoiseStd"])
            stable_history = (
                source in ("control:command-history-4-stable", "control:applied-history-4-stable")
                or source.startswith("sensor-list-history-4:")
            )
            if noise and channel["kind"] not in ("command", "runtime-state") and not stable_history:
                value = value + self.rng.normal(0.0, noise, size=value.shape)
            result[channel["name"]] = value.copy()
        return result

    def vector(self, observation: dict[str, np.ndarray]) -> np.ndarray:
        return np.concatenate([observation[channel["name"]] for channel in self.compiled["observationContract"]["channels"]]).astype(np.float32)

    def foot_positions_world(self) -> np.ndarray | None:
        if not self.contact_points:
            return None
        site_ids = [mujoco.mj_name2id(self.model, mujoco.mjtObj.mjOBJ_SITE, str(point["site"])) for point in self.contact_points]
        if any(site_id < 0 for site_id in site_ids):
            return None
        return np.asarray([self.data.site_xpos[site_id].copy() for site_id in site_ids], dtype=np.float64)

    def foot_contact_forces(self) -> np.ndarray | None:
        if not self.contact_points or any("sensor" not in point for point in self.contact_points):
            return None
        values: list[float] = []
        for name in [str(point["sensor"]) for point in self.contact_points]:
            sensor_id = mujoco.mj_name2id(self.model, mujoco.mjtObj.mjOBJ_SENSOR, name)
            if sensor_id < 0:
                return None
            start = int(self.model.sensor_adr[sensor_id]); size = int(self.model.sensor_dim[sensor_id])
            if size != 1:
                return None
            values.append(float(self.data.sensordata[start]))
        return np.asarray(values, dtype=np.float64)

    def _start_external_push(
        self,
        now: float,
        evidence: dict[str, Any],
    ) -> None:
        self.external_push_started_at_seconds = now
        self.external_push_trigger_state = {
            **evidence,
            "status": "triggered",
            "triggeredAtSeconds": now,
        }
        self.events.append({
            "type": "scenario.push-triggered",
            "time": now,
            "step": self.step_index,
            "source": "scenario-external-push-trigger",
            **self.external_push_trigger_state,
        })

    def _external_push_active(self, now: float) -> bool:
        push = self.external_push
        if push is None:
            self.external_push_trigger_state = None
            return False
        trigger = push["trigger"]
        if self.external_push_started_at_seconds is not None:
            pushing = (
                now
                < self.external_push_started_at_seconds
                + float(push["durationSeconds"])
                - 1e-12
            )
            if not pushing:
                self.external_push_trigger_state = {
                    **(self.external_push_trigger_state or {}),
                    "status": "complete",
                    "triggeredAtSeconds": (
                        self.external_push_started_at_seconds
                    ),
                }
            return pushing
        if self.external_push_trigger_timed_out:
            return False
        if trigger["kind"] == "time":
            target = float(trigger["timeSeconds"])
            evidence = {
                "kind": "time",
                "targetTimeSeconds": target,
            }
            if now + 1e-9 >= target:
                self._start_external_push(now, evidence)
                return True
            self.external_push_trigger_state = {
                **evidence,
                "status": "waiting",
            }
            return False

        not_before = float(trigger["notBeforeSeconds"])
        deadline = not_before + float(trigger["timeoutSeconds"])
        threshold = float(trigger["contactForceThresholdNewton"])
        minimum_feet = int(trigger["minimumSupportingFeet"])
        minimum_total_force = float(trigger["minimumTotalForceNewton"])
        minimum_dwell = float(trigger["minimumDwellSeconds"])
        forces = self.foot_contact_forces()
        if forces is None:
            raise RuntimeError(
                "Measured-support external push could not read compiled "
                "foot-contact force sensors"
            )
        supporting_feet = int(np.count_nonzero(forces > threshold))
        total_force = float(np.sum(np.maximum(forces, 0.0)))
        eligible = now + 1e-9 >= not_before
        qualified = bool(
            eligible
            and supporting_feet >= minimum_feet
            and total_force + 1e-9 >= minimum_total_force
        )
        if qualified:
            if self.external_push_trigger_qualifying_since_seconds is None:
                self.external_push_trigger_qualifying_since_seconds = now
        else:
            self.external_push_trigger_qualifying_since_seconds = None
        qualifying_since = (
            self.external_push_trigger_qualifying_since_seconds
        )
        qualified_dwell = (
            0.0
            if qualifying_since is None
            else max(0.0, now - qualifying_since)
        )
        evidence = {
            "kind": "measured-support",
            "notBeforeSeconds": not_before,
            "deadlineSeconds": deadline,
            "minimumSupportingFeet": minimum_feet,
            "contactForceThresholdNewton": threshold,
            "minimumTotalForceNewton": minimum_total_force,
            "minimumDwellSeconds": minimum_dwell,
            "supportingFeet": supporting_feet,
            "totalSupportForceNewton": total_force,
            "footContactForceNewton": forces.tolist(),
            "qualifying": qualified,
            "qualifyingSinceSeconds": qualifying_since,
            "qualifiedDwellSeconds": qualified_dwell,
        }
        if qualified and qualified_dwell + 1e-9 >= minimum_dwell:
            self._start_external_push(now, evidence)
            return True
        if now + 1e-9 >= deadline:
            self.external_push_trigger_timed_out = True
            self.external_push_trigger_state = {
                **evidence,
                "status": "timed-out",
            }
            self.events.append({
                "type": "scenario.push-trigger-timeout",
                "time": now,
                "step": self.step_index,
                "source": "scenario-external-push-trigger",
                **self.external_push_trigger_state,
            })
            return False
        self.external_push_trigger_state = {
            **evidence,
            "status": "qualifying" if qualified else "waiting",
        }
        return False

    def step(
        self,
        action: np.ndarray,
        motion_reference: np.ndarray | None = None,
    ) -> StepResult:
        command_step = self.step_index
        motion_intent = self.motion_command(command_step)
        target = (
            motion_intent.copy()
            if motion_reference is None
            else np.asarray(motion_reference, dtype=np.float64).reshape(-1)
        )
        if target.shape != (3,) or not np.all(np.isfinite(target)):
            raise RuntimeError(
                "Controller motion reference must contain three finite values"
            )
        mission_phase = self.mission_phase()
        mission_phase_id = str(mission_phase["id"]) if mission_phase is not None else None
        mission_phase_entered_step = self.mission_phase_entered_step
        if mission_phase_id != self.active_phase_id:
            self.phase_initial_xy = self.data.qpos[:2].copy()
            self.active_phase_id = mission_phase_id
        step_initial_xy = self.data.qpos[:2].copy()
        previous_joint_velocity = self.data.qvel[6:].copy()
        previous_body_angular_velocity = self.data.qvel[3:6].copy()
        previous_foot_positions = self.foot_positions_world()
        previous_foot_forces = self.foot_contact_forces()
        if command_step > 0 and command_step in self.motion_command_by_step:
            self.events.append({"type": "motion-command.changed", "time": command_step * self.control_dt, "step": command_step, "motionCommand": target.tolist()})
        action = np.asarray(action, dtype=np.float64).reshape(-1)
        if action.size != self.model.nu: raise RuntimeError(f"Action expected {self.model.nu} values, got {action.size}")
        if not np.isfinite(action).all(): raise RuntimeError("Action contains non-finite values")
        action = np.clip(action, self.compiled["actionLow"], self.compiled["actionHigh"])
        self.delay.append(action.copy())
        applied = self.delay[0]
        self.last_commanded_action = action.copy()
        self.last_applied_action = applied.copy()
        self.command_history.append(action.copy())
        self.applied_history.append(applied.copy())
        self.data.ctrl[:] = applied
        push = self.external_push
        pushing = False
        if push:
            now = self.step_index * self.control_dt
            pushing = self._external_push_active(now)
            torso = mujoco.mj_name2id(self.model, mujoco.mjtObj.mjOBJ_BODY, self.base_body_name)
            if torso >= 0:
                direction = np.asarray(push["directionXY"], dtype=np.float64)
                self.data.xfrc_applied[torso, :2] = (
                    float(push["forceNewton"]) * direction if pushing else 0.0
                )
        for _ in range(self.physics_steps): mujoco.mj_step(self.model, self.data)
        self.step_index += 1
        self._append_recovery_measurement()
        for source, history in self.sensor_histories.items():
            history.append(self._sensor_history_sample(source.split(":", 1)[1]))
        height = float(self.data.qpos[2])
        healthy_min, healthy_max = self.task["healthyHeight"]
        healthy = float(healthy_min) <= height <= float(healthy_max)
        measured_motion = np.asarray([self.data.qvel[0], self.data.qvel[1], self.data.qvel[5]], dtype=np.float64)
        planar_velocity_error = float(np.linalg.norm(measured_motion[:2] - target[:2]))
        yaw_rate_error = abs(float(measured_motion[2] - target[2]))
        velocity_error = float(np.linalg.norm(measured_motion - target))
        target_speed = float(np.linalg.norm(target[:2]))
        step_displacement_xy = self.data.qpos[:2] - step_initial_xy
        if target_speed > 1e-9:
            direction = target[:2] / target_speed
            forward_velocity = float(np.dot(self.data.qvel[:2], direction))
            normalized_progress_rate = float(np.clip(forward_velocity / target_speed, -1.0, 1.5))
            reference_xy = self.phase_initial_xy if int(self.task["version"]) in (7, 8) else self.initial_xy
            planar_displacement = self.data.qpos[:2] - reference_xy
            lateral_displacement = float(np.linalg.norm(planar_displacement - np.dot(planar_displacement, direction) * direction))
            commanded_progress_delta = float(np.dot(step_displacement_xy, direction))
        else:
            forward_velocity = 0.0
            normalized_progress_rate = 0.0
            reference_xy = self.phase_initial_xy if int(self.task["version"]) in (7, 8) else self.initial_xy
            lateral_displacement = float(np.linalg.norm(self.data.qpos[:2] - reference_xy))
            commanded_progress_delta = 0.0
        upright = float(1.0 - min(1.0, np.linalg.norm(self.data.qpos[4:6])))
        # Mechanical actuator power lives in transmission space, not in the
        # vector of generalized joint velocities.  Those vectors only have the
        # same length for fully actuated robots; passive joints (a spring waist,
        # compliant toes, four-bars, and so on) make nv - 6 larger than nu.
        energy = float(
            np.sum(
                np.abs(
                    np.asarray(self.data.actuator_force, dtype=np.float64)
                    * np.asarray(self.data.actuator_velocity, dtype=np.float64)
                )
            )
        )
        smoothness = float(np.mean(np.square(applied - self.previous_action)))
        action_slew = np.abs(applied - self.previous_action) / self.control_dt
        control_low = np.asarray(self.compiled["actionLow"], dtype=np.float64)
        control_high = np.asarray(self.compiled["actionHigh"], dtype=np.float64)
        saturation_tolerance = 0.01 * np.maximum(np.abs(control_high - control_low), 1e-12)
        saturation_rate = float(np.mean(np.logical_or(applied <= control_low + saturation_tolerance, applied >= control_high - saturation_tolerance)))
        joint_acceleration = (
            self.data.qvel[6:] - previous_joint_velocity
        ) / self.control_dt
        body_angular_acceleration = (
            self.data.qvel[3:6] - previous_body_angular_velocity
        ) / self.control_dt
        joint_jerk_valid = self.previous_joint_acceleration is not None
        body_angular_jerk_valid = (
            self.previous_body_angular_acceleration is not None
        )
        joint_jerk = (
            np.zeros_like(joint_acceleration)
            if self.previous_joint_acceleration is None
            else (
                joint_acceleration - self.previous_joint_acceleration
            )
            / self.control_dt
        )
        body_angular_jerk = (
            np.zeros_like(body_angular_acceleration)
            if self.previous_body_angular_acceleration is None
            else (
                body_angular_acceleration
                - self.previous_body_angular_acceleration
            )
            / self.control_dt
        )
        current_foot_positions = self.foot_positions_world()
        current_foot_forces = self.foot_contact_forces()
        foot_support_count = (
            None
            if current_foot_forces is None
            else int(np.count_nonzero(current_foot_forces > 1.0))
        )
        foot_slip_speeds: list[float] | None = None
        foot_contact_impacts: list[float] | None = None
        if previous_foot_positions is not None and previous_foot_forces is not None and current_foot_positions is not None and current_foot_forces is not None:
            foot_slip_speeds = []
            foot_contact_impacts = []
            for foot_index in range(len(current_foot_forces)):
                planted = previous_foot_forces[foot_index] > 1.0 and current_foot_forces[foot_index] > 1.0
                foot_slip_speeds.append(float(np.linalg.norm(current_foot_positions[foot_index, :2] - previous_foot_positions[foot_index, :2]) / self.control_dt) if planted else 0.0)
                foot_contact_impacts.append(max(0.0, float(current_foot_forces[foot_index] - previous_foot_forces[foot_index]) / self.control_dt))
        quality = {
            "jointAccelerationMeanAbsRadPerSec2": float(
                np.mean(np.abs(joint_acceleration))
            ),
            "bodyAngularAccelerationMeanAbsRadPerSec2": float(
                np.mean(np.abs(body_angular_acceleration))
            ),
            "jointJerkMeanAbsRadPerSec3": (
                float(np.mean(np.abs(joint_jerk)))
                if joint_jerk_valid
                else 0.0
            ),
            "jointJerkValid": joint_jerk_valid,
            "bodyAngularJerkMeanAbsRadPerSec3": (
                float(np.mean(np.abs(body_angular_jerk)))
                if body_angular_jerk_valid
                else 0.0
            ),
            "bodyAngularJerkValid": body_angular_jerk_valid,
            "actionSlewMeanAbsPerSec": float(np.mean(action_slew)),
            "actuatorSaturationRate": saturation_rate,
            "footEvidenceAvailable": foot_slip_speeds is not None,
            "footSlipMeanMps": float(np.mean(foot_slip_speeds)) if foot_slip_speeds is not None else 0.0,
            "footContactImpactMeanNPerSec": float(np.mean(foot_contact_impacts)) if foot_contact_impacts is not None else 0.0,
        }
        self_collision_margins = (
            self.exact_geometry_distance_observation(
                "self-collision-margin"
            )
        )
        velocity_reward = float(np.exp(-10.0 * velocity_error * velocity_error))
        if int(self.task["version"]) == 4:
            quaternion = self.data.qpos[3:7]
            world_up_alignment = float(1.0 - 2.0 * (quaternion[1] * quaternion[1] + quaternion[2] * quaternion[2]))
            target_height = float(self.task["recoveryTarget"]["minimumBaseHeightM"])
            height_progress = float(np.clip((height - 0.05) / max(target_height - 0.05, 1e-9), 0.0, 1.0))
            reward = 4.0 * world_up_alignment + 2.0 * height_progress - 0.002 * energy - 0.001 * smoothness
        else:
            reward = (1.0 if healthy else -1.0) + 1.5 * velocity_reward + 0.75 * normalized_progress_rate + upright - 2.0 * lateral_displacement - 0.002 * energy - 0.001 * smoothness
        recovery_relapse_event = self._advance_recovery_monitor(mission_phase)
        mission_transition = self._advance_causal_mission(pushing)
        terminated = bool(self.task["terminateOnFall"] and not healthy)
        truncated = bool(
            self.step_index >= self.max_steps
            or self.mission_completed
            or self.mission_prefix_completed
        )
        self.previous_action = applied.copy()
        self.previous_joint_acceleration = joint_acceleration.copy()
        self.previous_body_angular_acceleration = (
            body_angular_acceleration.copy()
        )
        self.previous_xy = self.data.qpos[:2].copy()
        return StepResult(self.observation(), float(reward), terminated, truncated, {
            "height": height, "healthy": healthy, "velocityError": velocity_error, "planarVelocityError": planar_velocity_error, "yawRateError": yaw_rate_error,
            "baseLinearSpeedMps": float(np.linalg.norm(self.data.qvel[:3])),
            "baseAngularSpeedRadPerSec": float(np.linalg.norm(self.data.qvel[3:6])),
            "commandStep": command_step,
            "motionCommand": motion_intent.copy(),
            "motionReference": target.copy(),
            "measuredMotion": measured_motion.copy(),
            "missionPhase": mission_phase_id, "missionIntent": mission_phase.get("intent") if mission_phase is not None else None,
            "missionPhaseEnteredAtSeconds": mission_phase_entered_step * self.control_dt if mission_phase is not None else None,
            "missionPhaseElapsedSeconds": (command_step - mission_phase_entered_step) * self.control_dt if mission_phase is not None else None,
            "missionTransition": mission_transition,
            "missionCompleted": self.mission_completed,
            "missionPhaseTimeoutCount": self.mission_phase_timeout_count,
            "recoveryTargetSatisfied": self.recovery_target_satisfied(),
            "recoveryTargetProgress": self.recovery_target_progress()["combined"],
            "recoveryTargetProgressComponents": self.recovery_target_progress(),
            "recoveryStableProgress": self.recovery_stable_progress(),
            "recoveryStableLatched": self.recovery_stable_latched,
            "recoveryStableAtSeconds": self.recovery_stable_at_seconds,
            "recoveryStableSinceSeconds": self.recovery_stable_since_seconds,
            "recoveryDeadlineExpired": self.recovery_deadline_expired_latched,
            "recoveryDeadlineExpiredAtSeconds": self.recovery_deadline_expired_at_seconds,
            "recoverySelfRightedAtSeconds": self.recovery_relapse_tracker.self_righted_at,
            "recoveryRelapseEntered": recovery_relapse_event is not None,
            "recoveryRelapseCount": self.recovery_relapse_tracker.count,
            "recoveryRelapseEvent": recovery_relapse_event,
            "stepDisplacementXY": step_displacement_xy.copy(), "commandedProgressDeltaM": commanded_progress_delta,
            "normalizedProgressRate": normalized_progress_rate, "forwardVelocity": forward_velocity, "lateralDisplacement": lateral_displacement,
            "upright": upright, "bodyTiltRad": self.body_tilt(),
            "energy": energy, "smoothness": smoothness, "pushing": pushing,
            "externalPushStartedAtSeconds": (
                self.external_push_started_at_seconds
            ),
            "externalPushTrigger": (
                None
                if self.external_push_trigger_state is None
                else dict(self.external_push_trigger_state)
            ),
            "footSupportCount": foot_support_count,
            "allFeetAirborne": (
                None if foot_support_count is None else foot_support_count == 0
            ),
            "commandedAction": action.copy(), "appliedAction": applied.copy(), "motionQuality": quality,
            "selfCollisionMarginsM": (
                None
                if self_collision_margins is None
                else self_collision_margins.copy()
            ),
            "minimumSelfCollisionMarginM": (
                None
                if self_collision_margins is None
                else float(np.min(self_collision_margins))
            ),
        })
