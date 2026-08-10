from __future__ import annotations

import json
import hashlib
import os
import shutil
import time
from pathlib import Path
from typing import Any

import mujoco
import numpy as np

from .controllers import compiled_mujoco_runtime_context, load_policy_controller, load_program_controller
from .collisions import disallowed_self_contact_geom_pairs
from .environment import RecoveryRelapseTracker, RobotEnvironment, active_mission_phase, compile_motion_command_schedule, controller_motion_reference, resolved_transient_measurement
from .geometry import quaternion_body_tilt, quaternion_pitch, quaternion_yaw
from .io import atomic_directory, canonical_json, hash_file, hash_json, sha256_bytes, write_json
from .replay import select_replay_rows

EVALUATION_CACHE_VERSION = 1

DEFAULT_RUN_STORAGE = {
    "kind": "compact-replay-v1",
    "targetFramesPerSecond": 30,
    "maximumFrames": 1800,
    "footContactThresholdNewton": 1,
}


def resolved_run_storage(request: dict[str, Any]) -> dict[str, Any]:
    value = request.get("runStorage", DEFAULT_RUN_STORAGE)
    if not isinstance(value, dict):
        raise RuntimeError("runStorage must be an object")
    kind = value.get("kind")
    if kind not in ("compact-replay-v1", "diagnostic-full-v1"):
        raise RuntimeError(f"Unsupported Run storage profile '{kind}'")
    target_fps = float(value.get("targetFramesPerSecond", 30))
    maximum_frames = int(value.get("maximumFrames", 1800))
    contact_threshold = float(value.get("footContactThresholdNewton", 1))
    if not np.isfinite(target_fps) or not 1 <= target_fps <= 120:
        raise RuntimeError("Run compact replay rate must be within [1, 120] Hz")
    if not 2 <= maximum_frames <= 10_000:
        raise RuntimeError("Run compact replay maximumFrames must be within [2, 10000]")
    if not np.isfinite(contact_threshold) or contact_threshold <= 0:
        raise RuntimeError("Run compact replay contact threshold must be positive")
    return {
        "kind": kind,
        "targetFramesPerSecond": target_fps,
        "maximumFrames": maximum_frames,
        "footContactThresholdNewton": contact_threshold,
    }


def trajectory_stream_hash(trajectory: list[dict[str, Any]]) -> str:
    digest = hashlib.sha256()
    for row in trajectory:
        digest.update(canonical_json(row).encode())
        digest.update(b"\n")
    return digest.hexdigest()


def compact_run_replay(
    trajectory: list[dict[str, Any]],
    storage: dict[str, Any],
) -> tuple[list[dict[str, Any]], list[int], dict[str, Any]]:
    return select_replay_rows(
        trajectory,
        {
            "stride": 1,
            "displaySampling": {
                "kind": "deterministic-time-semantic-v2",
                "targetFramesPerSecond": storage["targetFramesPerSecond"],
                "maximumFrames": storage["maximumFrames"],
                "footContactThresholdNewton": storage[
                    "footContactThresholdNewton"
                ],
            },
        },
    )


COMPACT_REPLAY_ROW_KEYS = (
    "step",
    "commandStep",
    "time",
    "qpos",
    "qvel",
    "motionCommand",
    "motionReference",
    "measuredMotion",
    "pitchRad",
    "pitchRateRadPerSec",
    "bodyTiltRad",
    "missionStage",
    "missionPhaseEnteredAtSeconds",
    "missionPhaseElapsedSeconds",
    "missionTransition",
    "externalPushStartedAtSeconds",
    "externalPushTrigger",
    "recoveryEvaluationActive",
    "recoveryTargetSatisfied",
    "recoveryTargetProgress",
    "recoveryTargetProgressComponents",
    "recoveryStableProgress",
    "recoveryStableLatched",
    "recoveryStableAtSeconds",
    "recoveryStableSinceSeconds",
    "recoveryDeadlineExpired",
    "recoveryDeadlineExpiredAtSeconds",
    "controllerPhase",
    "disallowedSelfContact",
    "disallowedSelfContactPairs",
    "jointLimitMarginRad",
    "selfCollisionMarginM",
    "footContactForce",
    "action",
    "reward",
    "healthy",
    "motionQuality",
)


COMPACT_CONTROLLER_TELEMETRY_KEYS = {
    "mode",
    "phase",
    "locomotionRegime",
    "disturbanceBraking",
    "filteredMotionCommand",
    "runtimeSchedule",
    "policyActorExecution",
    "fallenPose",
    "recoveryPose",
    "supportFeet",
    "targetStreakSteps",
    "transitionReason",
    "fallDetector",
    "transitionCount",
    "locomotionStrategy",
    "measuredDelaySteps",
    "startupRampScale",
    "startupRampActive",
    "tractionRecovery",
    "policyResidualGateScale",
    "policyResidualGateTargetScale",
    "missionCommandStarted",
    "recoveryCompleted",
    "plantTriggered",
    "tipTriggered",
    "locomotionFlightRequestedMode",
    "locomotionFlightAppliedMode",
    "locomotionFlightPendingMode",
    "locomotionFlightTransitionConstraint",
    "locomotionAppliedFlightDutyFloor",
    "locomotionFlightRequestedAuthority",
    "locomotionFlightAuthority",
    "locomotionFlightTrackingReadiness",
    "locomotionFlightEntryArmed",
    "locomotionFlightEntryStabilityDwellSeconds",
    "locomotionFlightEntryPlanarTrackingErrorMps",
    "locomotionFlightEntryYawRateErrorRadPerSec",
}


def compact_controller_telemetry(value: Any) -> dict[str, Any] | None:
    if not isinstance(value, dict):
        return None
    retained: dict[str, Any] = {}
    for key, item in value.items():
        if key not in COMPACT_CONTROLLER_TELEMETRY_KEYS:
            continue
        if item is None or isinstance(item, (str, bool, int, float, list, dict)):
            retained[key] = item
    return retained


def compact_replay_row(row: dict[str, Any]) -> dict[str, Any]:
    result = {key: row[key] for key in COMPACT_REPLAY_ROW_KEYS if key in row}
    telemetry = compact_controller_telemetry(row.get("controllerTelemetry"))
    if telemetry is not None:
        result["controllerTelemetry"] = telemetry
    return result


def minimum_joint_limit_margin(model: mujoco.MjModel, data: mujoco.MjData) -> float:
    margins: list[float] = []
    for joint_index in range(model.njnt):
        if not bool(model.jnt_limited[joint_index]):
            continue
        joint_type = int(model.jnt_type[joint_index])
        if joint_type not in (int(mujoco.mjtJoint.mjJNT_HINGE), int(mujoco.mjtJoint.mjJNT_SLIDE)):
            continue
        qpos_index = int(model.jnt_qposadr[joint_index])
        lower, upper = model.jnt_range[joint_index]
        value = float(data.qpos[qpos_index])
        margins.append(min(value - float(lower), float(upper) - value))
    return min(margins, default=1_000_000.0)


def has_disallowed_self_contact(model: mujoco.MjModel, data: mujoco.MjData) -> bool:
    return bool(disallowed_self_contact_geom_pairs(model, data))


def named_disallowed_self_contact_pairs(
    model: mujoco.MjModel,
    data: mujoco.MjData,
) -> list[dict[str, list[str]]]:
    result = []
    for first_geom, second_geom in sorted(
        disallowed_self_contact_geom_pairs(model, data)
    ):
        geoms = [
            mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_GEOM, geom)
            or f"geom-{geom}"
            for geom in (first_geom, second_geom)
        ]
        bodies = [
            mujoco.mj_id2name(
                model,
                mujoco.mjtObj.mjOBJ_BODY,
                int(model.geom_bodyid[geom]),
            )
            or f"body-{int(model.geom_bodyid[geom])}"
            for geom in (first_geom, second_geom)
        ]
        result.append({"geoms": geoms, "bodies": bodies})
    return result


def simulation_run_key(
    request: dict[str, Any],
    compiled: dict[str, Any],
) -> str:
    return hash_json({
        "runtimeVersion": request["runtimeVersion"],
        "evaluatorSourceHash": request["evaluatorSourceHash"],
        "mujocoVersion": mujoco.__version__,
        "assemblyHash": compiled["assemblyHash"],
        "controllerHash": request["controllerHash"],
        "authorityProfileHash": request.get("authorityProfileHash"),
        "trainingSteps": request.get("trainingSteps", 0),
        "policyCheckpoint": request.get("policyCheckpoint"),
        "task": request["task"],
        "scenario": request["scenario"],
        "objective": request["objective"],
        "seed": request["seed"],
        "runStorage": resolved_run_storage(request),
    })


def evaluation_cache_target(
    request: dict[str, Any],
    run_key: str,
) -> tuple[Path, int] | None:
    settings = request.get("evaluationCache")
    if settings is None:
        return None
    if not isinstance(settings, dict):
        raise RuntimeError("evaluationCache must be an object")
    project_dir = Path(request["projectDir"]).resolve()
    expected_root = (
        project_dir / ".mujica" / "evaluation-cache"
    ).resolve()
    root = Path(str(settings.get("root", ""))).resolve()
    if root != expected_root:
        raise RuntimeError(
            "evaluationCache root must be the project-derived cache"
        )
    cache_key = str(settings.get("key", ""))
    key_material = settings.get("keyMaterial")
    identity = settings.get("identity")
    if (
        len(cache_key) != 64
        or any(character not in "0123456789abcdef" for character in cache_key)
        or not isinstance(key_material, str)
        or not isinstance(identity, dict)
        or sha256_bytes(key_material.encode()) != cache_key
        or json.loads(key_material) != identity
    ):
        raise RuntimeError(
            "evaluationCache key must bind its complete identity"
        )
    maximum_entries = int(settings.get("maximumEntries", 256))
    if maximum_entries < 1 or maximum_entries > 2048:
        raise RuntimeError(
            "evaluationCache maximumEntries must be within [1, 2048]"
        )
    return root / f"evaluation-{cache_key}", maximum_entries


def load_evaluation_cache(
    request: dict[str, Any],
    run_key: str,
) -> dict[str, Any] | None:
    resolved = evaluation_cache_target(request, run_key)
    if resolved is None:
        return None
    target, _ = resolved
    manifest_path = target / "manifest.json"
    result_path = target / "result.json"
    if not manifest_path.exists() and not result_path.exists():
        return None
    if not manifest_path.exists() or not result_path.exists():
        raise RuntimeError(
            f"Evaluation cache '{target.name}' is incomplete"
        )
    manifest = json.loads(manifest_path.read_text())
    result = json.loads(result_path.read_text())
    if (
        manifest.get("version") != EVALUATION_CACHE_VERSION
        or manifest.get("kind") != "derived-evaluation-cache"
        or manifest.get("completed") is not True
        or manifest.get("cacheKey")
            != request["evaluationCache"]["key"]
        or manifest.get("identity")
            != request["evaluationCache"]["identity"]
        or manifest.get("runKey") != run_key
        or result.get("runKey") != run_key
        or result.get("runId") != f"run-{run_key[:16]}"
        or result.get("resultHash") != manifest.get("resultHash")
        or hash_file(result_path) != manifest.get("payloadHash")
    ):
        raise RuntimeError(
            f"Evaluation cache '{target.name}' failed integrity verification"
        )
    return {
        **result,
        "cached": True,
        "cacheKind": "derived-evaluation",
    }


def write_evaluation_cache(
    request: dict[str, Any],
    run_key: str,
    result: dict[str, Any],
) -> Path | None:
    resolved = evaluation_cache_target(request, run_key)
    if resolved is None:
        return None
    target, maximum_entries = resolved
    if target.exists():
        load_evaluation_cache(request, run_key)
        return target

    def writer(directory: Path) -> None:
        result_path = directory / "result.json"
        write_json(result_path, result)
        write_json(directory / "manifest.json", {
            "version": EVALUATION_CACHE_VERSION,
            "kind": "derived-evaluation-cache",
            "cacheKey": request["evaluationCache"]["key"],
            "identity": request["evaluationCache"]["identity"],
            "runKey": run_key,
            "resultHash": result["resultHash"],
            "payloadHash": hash_file(result_path),
            "runtimeVersion": request["runtimeVersion"],
            "runtimeSourceHash": request["runtimeSourceHash"],
            "evaluatorSourceHash": request["evaluatorSourceHash"],
            "mujocoVersion": mujoco.__version__,
            "completed": True,
            "authorityBoundary": {
                "kind": "derived-cache",
                "promotionAuthority": False,
                "immutableRunRequiredForVisualReview": True,
            },
        })

    try:
        atomic_directory(target, writer)
    except OSError:
        load_evaluation_cache(request, run_key)

    cache_entries: list[tuple[int, str, Path]] = []
    for path in target.parent.glob("evaluation-*"):
        try:
            if path.is_dir():
                cache_entries.append((
                    path.stat().st_mtime_ns,
                    path.name,
                    path,
                ))
        except FileNotFoundError:
            # Another evaluator may prune the same derived entry between
            # directory discovery and stat. Cache deletion has no authority.
            continue
    entries = [
        entry[2]
        for entry in sorted(cache_entries)
    ]
    for stale in entries[:-maximum_entries]:
        if stale != target:
            try:
                shutil.rmtree(stale)
            except FileNotFoundError:
                # Concurrent bounded-cache pruning is intentionally
                # idempotent; losing a derived entry only costs recomputation.
                pass
    return target


def read_controller_telemetry(controller: Any) -> dict[str, Any] | None:
    provider = getattr(controller, "telemetry", None)
    if provider is None:
        return None
    telemetry = provider()
    if not isinstance(telemetry, dict):
        raise RuntimeError("Controller telemetry() must return an object")
    try:
        return json.loads(json.dumps(telemetry, allow_nan=False))
    except (TypeError, ValueError) as error:
        raise RuntimeError("Controller telemetry() must return finite JSON data") from error


def resolved_motion_command_schedule(
    task: dict[str, Any],
    trajectory: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    if int(task["version"]) != 8:
        return compile_motion_command_schedule(task)
    schedule: list[dict[str, Any]] = []
    previous: np.ndarray | None = None
    previous_phase: str | None = None
    control_hz = float(task["controlHz"])
    for row in trajectory:
        command = np.asarray(row["motionCommand"], dtype=np.float64)
        mission_phase = (
            str(row["missionStage"])
            if row.get("missionStage") is not None
            else None
        )
        if (
            previous is not None
            and np.array_equal(previous, command)
            and previous_phase == mission_phase
        ):
            continue
        at_step = int(row["commandStep"])
        schedule.append({
            "atStep": at_step,
            "atSeconds": at_step / control_hz,
            "command": command.copy(),
            "missionPhase": mission_phase,
        })
        previous = command
        previous_phase = mission_phase
    return schedule


def motion_metrics(initial_position: np.ndarray, final_position: np.ndarray, distance_traveled: float, task: dict[str, Any], duration_seconds: float, measurement_start_seconds: float = 0.0, trajectory: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    displacement = np.asarray(final_position, dtype=np.float64) - np.asarray(initial_position, dtype=np.float64)
    schedule = resolved_motion_command_schedule(task, trajectory or [])
    target_displacement = np.zeros(2, dtype=np.float64)
    for index, segment in enumerate(schedule):
        end_seconds = float(schedule[index + 1]["atSeconds"]) if index + 1 < len(schedule) else measurement_start_seconds + duration_seconds
        start_seconds = max(float(segment["atSeconds"]), measurement_start_seconds)
        if end_seconds > start_seconds:
            target_displacement += np.asarray(segment["command"][:2], dtype=np.float64) * (end_seconds - start_seconds)
    target_distance = float(np.linalg.norm(target_displacement))
    if target_distance > 1e-9:
        direction = target_displacement / target_distance
        forward_displacement = float(np.dot(displacement[:2], direction))
        lateral_vector = displacement[:2] - forward_displacement * direction
        forward_progress = float(np.clip(forward_displacement / target_distance, 0.0, 1.0))
        signed_forward_progress = forward_displacement / target_distance
    else:
        forward_displacement = 0.0
        lateral_vector = displacement[:2]
        forward_progress = 1.0
        signed_forward_progress = 1.0
    return {
        "initialBasePosition": np.asarray(initial_position, dtype=np.float64).tolist(),
        "finalBasePosition": np.asarray(final_position, dtype=np.float64).tolist(),
        "netDisplacement": displacement.tolist(),
        "targetPlanarDisplacement": target_displacement.tolist(),
        "forwardDisplacement": forward_displacement,
        "targetDistance": target_distance,
        "forwardProgress": forward_progress,
        "signedForwardProgress": signed_forward_progress,
        "backwardDisplacement": max(0.0, -forward_displacement),
        "meanForwardVelocity": forward_displacement / max(float(duration_seconds), 1e-9),
        "lateralDrift": float(np.linalg.norm(lateral_vector)),
        "distanceTraveled": float(distance_traveled),
    }


def command_phase_metrics(
    trajectory: list[dict[str, Any]],
    task: dict[str, Any],
    objective: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Measure each command phase in a fixed world frame.

    Aggregate endpoint metrics are intentionally insufficient here: opposing
    commands can cancel and a long oscillatory path can end near the target.
    Every phase therefore retains its own signed displacement/rotation witness.
    """
    schedule = resolved_motion_command_schedule(task, trajectory)
    control_hz = float(task["controlHz"])
    terminal_window_steps = int(
        resolved_transient_measurement(task, objective)["averagingSteps"]
    )
    mission_intents = {
        str(phase["id"]): str(phase["intent"])
        for phase in task.get("missionPhases", [])
    }
    final_command_step = (
        int(trajectory[-1]["commandStep"]) + 1
        if trajectory
        else round(float(task["durationSeconds"]) * control_hz)
    )
    phases: list[dict[str, Any]] = []
    planar_progress: list[float] = []
    yaw_progress: list[float] = []
    planar_efficiency: list[float] = []
    planar_cross_track: list[float] = []
    stop_planar_drift: list[float] = []
    stop_yaw_drift: list[float] = []

    def phase_motion_quality(rows: list[dict[str, Any]]) -> dict[str, Any]:
        """Attribute control-grid quality to the exact authored phase.

        Global averages can identify a gate failure but cannot tell an Agent
        whether launch, touchdown, recovery, or braking caused it.  Preserve
        both scalar summaries and channel vectors so the next experiment can
        target a mechanism instead of blindly changing the whole gait.
        """
        if not rows or any(
            not isinstance(row.get("motionQuality"), dict)
            for row in rows
        ):
            return {
                "motionQualityEvidenceAvailable": False,
                "meanJointJerkRadPerSec3": None,
                "peakJointJerkRadPerSec3": None,
                "meanAbsoluteJointJerkByDofRadPerSec3": [],
                "peakAbsoluteJointJerkByDofRadPerSec3": [],
                "meanActionSlewRatePerSec": None,
                "peakActionSlewRatePerSec": None,
                "meanAbsoluteActionSlewByChannelPerSec": [],
                "peakAbsoluteActionSlewByChannelPerSec": [],
                "meanFootContactImpactNPerSec": None,
                "peakFootContactImpactNPerSec": None,
                "meanFootContactImpactByFootNPerSec": [],
                "peakFootContactImpactByFootNPerSec": [],
            }

        def vector_summary(
            key: str,
            valid_key: str,
        ) -> tuple[float | None, float | None, list[float], list[float]]:
            vectors = [
                np.abs(
                    np.asarray(row["motionQuality"][key], dtype=np.float64)
                )
                for row in rows
                if row["motionQuality"].get(valid_key) is True
                and isinstance(row["motionQuality"].get(key), list)
            ]
            if (
                not vectors
                or any(vector.ndim != 1 for vector in vectors)
                or any(vector.shape != vectors[0].shape for vector in vectors)
                or any(not np.all(np.isfinite(vector)) for vector in vectors)
            ):
                return None, None, [], []
            matrix = np.vstack(vectors)
            return (
                float(np.mean(matrix)),
                float(np.max(matrix)),
                np.mean(matrix, axis=0).tolist(),
                np.max(matrix, axis=0).tolist(),
            )

        joint_mean, joint_peak, joint_by_dof, joint_peak_by_dof = (
            vector_summary("jointJerkRadPerSec3", "jointJerkValid")
        )
        action_mean, action_peak, action_by_channel, action_peak_by_channel = (
            vector_summary("actionSlewRatePerSec", "actionSlewValid")
        )
        impact_mean, impact_peak, impact_by_foot, impact_peak_by_foot = (
            vector_summary(
                "footContactImpactNPerSec",
                "footContactImpactValid",
            )
        )
        return {
            "motionQualityEvidenceAvailable": True,
            "meanJointJerkRadPerSec3": joint_mean,
            "peakJointJerkRadPerSec3": joint_peak,
            "meanAbsoluteJointJerkByDofRadPerSec3": joint_by_dof,
            "peakAbsoluteJointJerkByDofRadPerSec3": joint_peak_by_dof,
            "meanActionSlewRatePerSec": action_mean,
            "peakActionSlewRatePerSec": action_peak,
            "meanAbsoluteActionSlewByChannelPerSec": action_by_channel,
            "peakAbsoluteActionSlewByChannelPerSec": action_peak_by_channel,
            "meanFootContactImpactNPerSec": impact_mean,
            "peakFootContactImpactNPerSec": impact_peak,
            "meanFootContactImpactByFootNPerSec": impact_by_foot,
            "peakFootContactImpactByFootNPerSec": impact_peak_by_foot,
        }

    def physical_support(rows: list[dict[str, Any]]) -> dict[str, Any]:
        """Summarize measured support without trusting Controller gait labels."""
        if not rows:
            return {
                "physicalSupportEvidenceAvailable": False,
                "physicalFootCount": 0,
                "minimumPhysicalSupportCount": None,
                "meanPhysicalSupportCount": None,
                "airborneSampleCount": 0,
                "airborneFraction": None,
                "airborneIntervalCount": 0,
                "maximumAirborneDurationSeconds": 0.0,
                "singleSupportFraction": None,
                "diagonalSupportFraction": None,
            }
        patterns: list[tuple[bool, ...]] = []
        for row in rows:
            raw_force = row.get("footContactForce")
            if not isinstance(raw_force, list) or not raw_force:
                patterns = []
                break
            force = np.asarray(raw_force, dtype=np.float64)
            if force.ndim != 1 or not np.all(np.isfinite(force)):
                patterns = []
                break
            patterns.append(tuple(bool(value >= 1.0) for value in force))
        if not patterns or any(len(pattern) != len(patterns[0]) for pattern in patterns):
            return {
                "physicalSupportEvidenceAvailable": False,
                "physicalFootCount": 0,
                "minimumPhysicalSupportCount": None,
                "meanPhysicalSupportCount": None,
                "airborneSampleCount": 0,
                "airborneFraction": None,
                "airborneIntervalCount": 0,
                "maximumAirborneDurationSeconds": 0.0,
                "singleSupportFraction": None,
                "diagonalSupportFraction": None,
            }

        support_counts = [sum(pattern) for pattern in patterns]
        airborne_samples = sum(count == 0 for count in support_counts)
        airborne_intervals = 0
        current_airborne_samples = 0
        maximum_airborne_samples = 0
        for count in support_counts:
            if count == 0:
                if current_airborne_samples == 0:
                    airborne_intervals += 1
                current_airborne_samples += 1
                maximum_airborne_samples = max(
                    maximum_airborne_samples,
                    current_airborne_samples,
                )
            else:
                current_airborne_samples = 0
        diagonal_samples = None
        if len(patterns[0]) == 4:
            diagonal_samples = sum(
                pattern in (
                    (True, False, False, True),
                    (False, True, True, False),
                )
                for pattern in patterns
            )
        return {
            "physicalSupportEvidenceAvailable": True,
            "physicalFootCount": len(patterns[0]),
            "minimumPhysicalSupportCount": min(support_counts),
            "meanPhysicalSupportCount": float(np.mean(support_counts)),
            "airborneSampleCount": airborne_samples,
            "airborneFraction": airborne_samples / len(patterns),
            "airborneIntervalCount": airborne_intervals,
            "maximumAirborneDurationSeconds": (
                float(maximum_airborne_samples) / control_hz
            ),
            "singleSupportFraction": (
                sum(count == 1 for count in support_counts) / len(patterns)
            ),
            "diagonalSupportFraction": (
                None
                if diagonal_samples is None
                else diagonal_samples / len(patterns)
            ),
        }

    for index, segment in enumerate(schedule):
        at_step = int(segment["atStep"])
        end_step = (
            int(schedule[index + 1]["atStep"])
            if index + 1 < len(schedule)
            else final_command_step
        )
        indexed_rows = [
            (row_index, row)
            for row_index, row in enumerate(trajectory)
            if at_step <= int(row["commandStep"]) < end_step
        ]
        command = np.asarray(segment["command"], dtype=np.float64)
        planar_active = float(np.linalg.norm(command[:2])) > 1e-9
        yaw_active = abs(float(command[2])) > 1e-9
        kind = (
            "combined"
            if planar_active and yaw_active
            else "planar"
            if planar_active
            else "yaw"
            if yaw_active
            else "stop"
        )
        mission_phase = segment.get("missionPhase")
        mission_intent = (
            mission_intents.get(str(mission_phase))
            if mission_phase is not None
            else None
        )
        judge_eligible = mission_intent not in ("disturbance", "recover")
        stop_judge_eligible = (
            judge_eligible
            and (
                not mission_intents
                or mission_intent == "stop"
            )
        )
        duration_seconds = max(0.0, float(end_step - at_step) / control_hz)
        target_planar = command[:2] * duration_seconds
        target_yaw = float(command[2]) * duration_seconds

        if indexed_rows:
            first_row_index = indexed_rows[0][0]
            rows = [row for _, row in indexed_rows]
            boundary_row = (
                trajectory[first_row_index - 1]
                if first_row_index > 0
                else rows[0]
            )
            position_rows = [
                np.asarray(boundary_row["qpos"][:2], dtype=np.float64),
                *[
                    np.asarray(row["qpos"][:2], dtype=np.float64)
                    for row in rows
                ],
            ]
            yaw_rows = np.unwrap(np.asarray([
                quaternion_yaw(np.asarray(boundary_row["qpos"][3:7]))
                ,
                *[
                    quaternion_yaw(np.asarray(row["qpos"][3:7]))
                    for row in rows
                ],
            ], dtype=np.float64))
            actual_planar = position_rows[-1] - position_rows[0]
            actual_yaw = float(yaw_rows[-1] - yaw_rows[0])
            path_length = float(sum(
                np.linalg.norm(current - previous)
                for previous, current in zip(position_rows, position_rows[1:])
            ))
            planar_excursion = max(
                (
                    float(np.linalg.norm(position - position_rows[0]))
                    for position in position_rows
                ),
                default=0.0,
            )
            yaw_excursion = max(
                (
                    abs(float(yaw - yaw_rows[0]))
                    for yaw in yaw_rows
                ),
                default=0.0,
            )
            start_position = position_rows[0]
            end_position = position_rows[-1]
        else:
            rows = []
            actual_planar = np.zeros(2, dtype=np.float64)
            actual_yaw = 0.0
            path_length = 0.0
            planar_excursion = 0.0
            yaw_excursion = 0.0
            start_position = np.zeros(2, dtype=np.float64)
            end_position = np.zeros(2, dtype=np.float64)
        support = physical_support(rows)
        phase_quality = phase_motion_quality(rows)

        target_planar_norm = float(np.linalg.norm(target_planar))
        commanded_planar_speed = float(np.linalg.norm(command[:2]))
        if planar_active and target_planar_norm > 1e-12:
            target_direction = target_planar / target_planar_norm
            signed_displacement = float(np.dot(actual_planar, target_direction))
            phase_planar_progress = signed_displacement / target_planar_norm
            mean_directed_planar_speed = (
                signed_displacement / max(duration_seconds, 1e-12)
            )
            terminal_sample_count = min(len(rows), terminal_window_steps)
            if terminal_sample_count > 0:
                terminal_displacement = (
                    position_rows[-1]
                    - position_rows[-terminal_sample_count - 1]
                )
                terminal_directed_planar_speed = float(
                    np.dot(terminal_displacement, target_direction)
                    / (terminal_sample_count / control_hz)
                )
            else:
                terminal_directed_planar_speed = None
            cross_track = float(np.linalg.norm(
                actual_planar - signed_displacement * target_direction
            ))
            phase_efficiency = float(np.clip(
                signed_displacement / max(path_length, 1e-12),
                0.0,
                1.0,
            ))
            if judge_eligible:
                planar_progress.append(phase_planar_progress)
                planar_cross_track.append(cross_track)
                planar_efficiency.append(phase_efficiency)
        else:
            phase_planar_progress = None
            mean_directed_planar_speed = None
            terminal_sample_count = 0
            terminal_directed_planar_speed = None
            cross_track = None
            phase_efficiency = None

        if yaw_active and abs(target_yaw) > 1e-12:
            phase_yaw_progress = actual_yaw / target_yaw
            if judge_eligible:
                yaw_progress.append(phase_yaw_progress)
        else:
            phase_yaw_progress = None

        if kind == "stop" and stop_judge_eligible:
            stop_planar_drift.append(planar_excursion)
            stop_yaw_drift.append(yaw_excursion)

        phases.append({
            "index": index,
            "kind": kind,
            "missionPhase": mission_phase,
            "missionIntent": mission_intent,
            "judgeEligible": judge_eligible,
            "atStep": at_step,
            "endStep": end_step,
            "atSeconds": float(at_step) / control_hz,
            "endSeconds": float(end_step) / control_hz,
            "durationSeconds": duration_seconds,
            "sampleCount": len(rows),
            "command": command.tolist(),
            "startPlanarPosition": start_position.tolist(),
            "endPlanarPosition": end_position.tolist(),
            "actualPlanarDisplacement": actual_planar.tolist(),
            "targetPlanarDisplacement": target_planar.tolist(),
            "commandedPlanarSpeedMps": commanded_planar_speed,
            "meanDirectedPlanarSpeedMps": mean_directed_planar_speed,
            "terminalDirectedPlanarSpeedMps": terminal_directed_planar_speed,
            "terminalSpeedWindowSeconds": (
                float(terminal_sample_count) / control_hz
            ),
            "planarProgress": phase_planar_progress,
            "planarPathLengthM": path_length,
            "planarPathEfficiency": phase_efficiency,
            "planarCrossTrackM": cross_track,
            "actualYawChangeRad": actual_yaw,
            "targetYawChangeRad": target_yaw,
            "yawProgress": phase_yaw_progress,
            "maximumPlanarExcursionM": planar_excursion,
            "maximumYawExcursionRad": yaw_excursion,
            "motionQuality": phase_quality,
            **support,
        })

    speed_transitions: list[dict[str, Any]] = []
    acceleration_gains: list[float] = []
    deceleration_reductions: list[float] = []
    speed_phases = [
        phase
        for phase in phases
        if phase["judgeEligible"]
        and phase["terminalDirectedPlanarSpeedMps"] is not None
    ]
    terminal_phase_speeds = [
        float(phase["terminalDirectedPlanarSpeedMps"])
        for phase in speed_phases
    ]
    peak_commanded_speed = max(
        (
            float(phase["commandedPlanarSpeedMps"])
            for phase in speed_phases
        ),
        default=0.0,
    )
    peak_speed_phases = [
        phase
        for phase in speed_phases
        if abs(
            float(phase["commandedPlanarSpeedMps"])
            - peak_commanded_speed
        ) <= 1e-9
    ]
    peak_speed_support_available = bool(peak_speed_phases) and all(
        bool(phase["physicalSupportEvidenceAvailable"])
        for phase in peak_speed_phases
    )
    peak_speed_airborne_durations = (
        [
            float(phase["maximumAirborneDurationSeconds"])
            for phase in peak_speed_phases
        ]
        if peak_speed_support_available
        else []
    )
    peak_speed_airborne_fractions = (
        [
            float(phase["airborneFraction"])
            for phase in peak_speed_phases
        ]
        if peak_speed_support_available
        else []
    )
    for previous, current in zip(speed_phases, speed_phases[1:]):
        previous_command = np.asarray(
            previous["command"][:2], dtype=np.float64
        )
        current_command = np.asarray(
            current["command"][:2], dtype=np.float64
        )
        previous_speed = float(np.linalg.norm(previous_command))
        current_speed = float(np.linalg.norm(current_command))
        if previous_speed <= 1e-9 or current_speed <= 1e-9:
            continue
        previous_direction = previous_command / previous_speed
        current_direction = current_command / current_speed
        if float(np.dot(previous_direction, current_direction)) < 1.0 - 1e-6:
            continue
        commanded_change = current_speed - previous_speed
        if abs(commanded_change) <= 1e-9:
            continue
        previous_measured = float(
            previous["terminalDirectedPlanarSpeedMps"]
        )
        current_measured = float(
            current["terminalDirectedPlanarSpeedMps"]
        )
        measured_change = current_measured - previous_measured
        if commanded_change > 0.0:
            kind = "acceleration"
            signed_response = measured_change
            acceleration_gains.append(signed_response)
        else:
            kind = "deceleration"
            signed_response = -measured_change
            deceleration_reductions.append(signed_response)
        speed_transitions.append({
            "fromPhaseIndex": int(previous["index"]),
            "toPhaseIndex": int(current["index"]),
            "kind": kind,
            "fromCommandedPlanarSpeedMps": previous_speed,
            "toCommandedPlanarSpeedMps": current_speed,
            "commandedSpeedChangeMps": commanded_change,
            "fromTerminalDirectedPlanarSpeedMps": previous_measured,
            "toTerminalDirectedPlanarSpeedMps": current_measured,
            "measuredSpeedChangeMps": measured_change,
            "signedResponseMps": signed_response,
        })

    return {
        "commandPhaseCount": len(phases),
        "commandedPlanarPhaseCount": len(planar_progress),
        "commandedYawPhaseCount": len(yaw_progress),
        "stopPhaseCount": len(stop_planar_drift),
        "minimumCommandedPlanarProgress": min(planar_progress, default=1.0),
        "minimumCommandedYawProgress": min(yaw_progress, default=1.0),
        "minimumCommandedPlanarPathEfficiency": min(
            planar_efficiency,
            default=1.0,
        ),
        "maximumCommandedPlanarCrossTrackM": max(
            planar_cross_track,
            default=0.0,
        ),
        "maximumStopPlanarDriftM": max(stop_planar_drift, default=0.0),
        "maximumStopYawDriftRad": max(stop_yaw_drift, default=0.0),
        "maximumCommandedPhaseTerminalDirectedSpeedMps": max(
            terminal_phase_speeds,
            default=0.0,
        ),
        "peakSpeedPhaseCount": len(peak_speed_phases),
        "peakSpeedPhysicalSupportEvidenceAvailable": (
            peak_speed_support_available
        ),
        "peakSpeedAirbornePhaseCount": sum(
            duration > 0.0
            for duration in peak_speed_airborne_durations
        ),
        "minimumPeakSpeedPhaseAirborneFraction": min(
            peak_speed_airborne_fractions,
            default=0.0,
        ),
        "minimumPeakSpeedPhaseMaximumAirborneDurationSeconds": min(
            peak_speed_airborne_durations,
            default=0.0,
        ),
        "maximumPeakSpeedPhaseAirborneDurationSeconds": max(
            peak_speed_airborne_durations,
            default=0.0,
        ),
        "accelerationTransitionCount": len(acceleration_gains),
        "decelerationTransitionCount": len(deceleration_reductions),
        "minimumAccelerationTerminalDirectedSpeedGainMps": min(
            acceleration_gains,
            default=0.0,
        ),
        "minimumDecelerationTerminalDirectedSpeedReductionMps": min(
            deceleration_reductions,
            default=0.0,
        ),
        "locomotionSpeedTransitions": speed_transitions,
        "commandPhases": phases,
    }


def transition_response_metrics(trajectory: list[dict[str, Any]], task: dict[str, Any], objective: dict[str, Any]) -> dict[str, Any]:
    schedule = resolved_motion_command_schedule(task, trajectory)
    measurement = resolved_transient_measurement(task, objective)
    control_hz = float(task["controlHz"])
    mission_intents = {
        str(phase["id"]): str(phase["intent"])
        for phase in task.get("missionPhases", [])
    }
    averaging_steps = int(measurement["averagingSteps"])
    hold_steps = int(measurement["holdSteps"])

    def settling(rows: list[dict[str, Any]], values: list[np.ndarray], target: np.ndarray, dimensions: slice | int, at_step: int, tolerance: float) -> tuple[float, bool]:
        window_errors = [float(np.linalg.norm(np.mean(values[index:index + averaging_steps], axis=0)[dimensions] - target[dimensions])) for index in range(0, len(values) - averaging_steps + 1)]
        for index, error in enumerate(window_errors):
            if index + hold_steps <= len(window_errors) and error <= tolerance and all(later <= tolerance for later in window_errors[index:]):
                end_row = rows[index + averaging_steps - 1]
                return (float(int(end_row["step"]) - at_step) / control_hz, True)
        return (float(len(rows)) / control_hz, False)

    transitions: list[dict[str, Any]] = []
    for index, segment in enumerate(schedule[1:], start=1):
        at_step = int(segment["atStep"])
        end_step = int(schedule[index + 1]["atStep"]) if index + 1 < len(schedule) else (int(trajectory[-1]["step"]) if trajectory else at_step)
        rows = [row for row in trajectory if at_step <= int(row["commandStep"]) < end_step]
        previous = np.asarray(schedule[index - 1]["command"], dtype=np.float64)
        target = np.asarray(segment["command"], dtype=np.float64)
        measured = [np.asarray(row["measuredMotion"], dtype=np.float64) for row in rows]
        planar_errors = [float(np.linalg.norm(value[:2] - target[:2])) for value in measured]
        yaw_errors = [abs(float(value[2] - target[2])) for value in measured]
        terminal = np.mean(measured[-averaging_steps:], axis=0) if measured else np.zeros(3, dtype=np.float64)
        planar_delta = target[:2] - previous[:2]
        planar_delta_size = float(np.linalg.norm(planar_delta))
        planar_overshoot = max([0.0, *([float(np.dot(value[:2] - target[:2], planar_delta / planar_delta_size)) for value in measured] if planar_delta_size > 1e-12 else [])])
        yaw_delta = float(target[2] - previous[2])
        yaw_overshoot = max([0.0, *([(float(value[2] - target[2]) * np.sign(yaw_delta)) for value in measured] if abs(yaw_delta) > 1e-12 else [])])
        planar_settling, planar_settled = settling(rows, measured, target, slice(0, 2), at_step, float(measurement["planarToleranceMps"]))
        yaw_settling, yaw_settled = settling(rows, measured, target, 2, at_step, float(measurement["yawRateToleranceRadPerSec"]))
        planar_braking = float(np.linalg.norm(previous[:2])) > 1e-9 and float(np.linalg.norm(target[:2])) <= 1e-9
        mission_phase = segment.get("missionPhase")
        mission_intent = mission_intents.get(str(mission_phase)) if mission_phase is not None else None
        # Disturbance and recovery phases have their own physical authority:
        # the former is expected to violate command tracking while the force
        # acts, and the latter ends on an explicit stability target. Preserve
        # both transients, but do not double-count them as ordinary command
        # settling failures.
        settling_enforced = mission_intent not in ("disturbance", "recover")
        transitions.append({
            "index": index, "atStep": at_step, "atSeconds": float(segment["atSeconds"]), "endStep": end_step,
            "missionPhase": mission_phase, "missionIntent": mission_intent, "settlingEnforced": settling_enforced,
            "fromCommand": previous.tolist(), "toCommand": target.tolist(), "sampleCount": len(rows),
            "peakPlanarTrackingError": max(planar_errors, default=0.0), "peakYawRateTrackingError": max(yaw_errors, default=0.0),
            "terminalMeasuredMotion": terminal.tolist(), "terminalPlanarTrackingError": float(np.linalg.norm(terminal[:2] - target[:2])), "terminalYawRateTrackingError": abs(float(terminal[2] - target[2])),
            "planarOvershootMps": planar_overshoot, "yawRateOvershootRadPerSec": yaw_overshoot,
            "planarSettlingTimeSeconds": planar_settling, "yawRateSettlingTimeSeconds": yaw_settling, "planarSettled": planar_settled, "yawRateSettled": yaw_settled,
            "planarBraking": planar_braking,
        })
    enforced_transitions = [
        item for item in transitions if item["settlingEnforced"]
    ]
    return {
        "transientAveragingSeconds": averaging_steps / control_hz,
        "transientHoldSeconds": hold_steps / control_hz,
        "motionCommandSchedule": [{"atStep": int(segment["atStep"]), "atSeconds": float(segment["atSeconds"]), "command": np.asarray(segment["command"]).tolist(), "missionPhase": segment.get("missionPhase")} for segment in schedule],
        "transitionCount": len(transitions), "transitions": transitions,
        "maximumTransitionTerminalPlanarTrackingError": max((item["terminalPlanarTrackingError"] for item in enforced_transitions), default=0.0),
        "maximumTransitionTerminalYawRateTrackingError": max((item["terminalYawRateTrackingError"] for item in enforced_transitions), default=0.0),
        "maximumPlanarSettlingTimeSeconds": max((item["planarSettlingTimeSeconds"] for item in enforced_transitions), default=0.0),
        "maximumPlanarBrakingSettlingTimeSeconds": max((item["planarSettlingTimeSeconds"] for item in enforced_transitions if item["planarBraking"]), default=0.0),
        "maximumYawRateSettlingTimeSeconds": max((item["yawRateSettlingTimeSeconds"] for item in enforced_transitions), default=0.0),
        "maximumPlanarOvershootMps": max((item["planarOvershootMps"] for item in enforced_transitions), default=0.0),
        "maximumYawRateOvershootRadPerSec": max((item["yawRateOvershootRadPerSec"] for item in enforced_transitions), default=0.0),
        "unsettledPlanarTransitionCount": sum(not item["planarSettled"] for item in enforced_transitions), "unsettledYawRateTransitionCount": sum(not item["yawRateSettled"] for item in enforced_transitions),
    }


def mission_phase_metrics(trajectory: list[dict[str, Any]], task: dict[str, Any]) -> dict[str, Any] | None:
    phases = task.get("missionPhases")
    if not phases:
        return None
    control_hz = float(task["controlHz"])
    causal = int(task["version"]) == 8
    evidence: list[dict[str, Any]] = []
    for index, phase in enumerate(phases):
        rows = [row for row in trajectory if row.get("missionStage") == phase["id"]]
        if causal:
            start = float(rows[0].get("missionPhaseEnteredAtSeconds", 0.0)) if rows else 0.0
            transition = next((row.get("missionTransition") for row in reversed(rows) if row.get("missionTransition") is not None), None)
            end = float(rows[-1]["time"]) if rows else start
            exit_seconds = float(phase["exit"].get("afterSeconds", phase["exit"].get("timeoutSeconds", 0.0)))
            expected_steps = round(exit_seconds * control_hz)
        else:
            start = float(phase["atSeconds"])
            end = float(phases[index + 1]["atSeconds"]) if index + 1 < len(phases) else float(task["durationSeconds"])
            transition = None
            expected_steps = round((end - start) * control_hz)
        first_position = np.asarray(rows[0]["qpos"][:3], dtype=np.float64) if rows else np.zeros(3, dtype=np.float64)
        final_position = np.asarray(rows[-1]["qpos"][:3], dtype=np.float64) if rows else first_position
        planar_errors = [
            float(np.linalg.norm(np.asarray(row["measuredMotion"][:2], dtype=np.float64) - np.asarray(row["motionCommand"][:2], dtype=np.float64)))
            for row in rows
        ]
        yaw_errors = [
            abs(float(row["measuredMotion"][2]) - float(row["motionCommand"][2]))
            for row in rows
        ]
        controller_modes = sorted({
            str(row["controllerTelemetry"]["mode"])
            for row in rows
            if isinstance(row.get("controllerTelemetry"), dict) and row["controllerTelemetry"].get("mode") is not None
        })
        evidence.append({
            **phase,
            "atSeconds": start,
            "endSeconds": end,
            "expectedSteps": expected_steps,
            "observedSteps": len(rows),
            "observedDurationSeconds": len(rows) / control_hz,
            "transitionCause": transition.get("cause") if transition else ("clock" if not causal else None),
            "exitConditionMet": transition.get("conditionMet") if transition else (True if not causal else False),
            "timedOut": bool(transition.get("timedOut")) if transition else False,
            "healthyFraction": float(np.mean([bool(row["healthy"]) for row in rows])) if rows else 0.0,
            "meanPlanarTrackingErrorMps": float(np.mean(planar_errors)) if planar_errors else 0.0,
            "meanYawRateTrackingErrorRadPerSec": float(np.mean(yaw_errors)) if yaw_errors else 0.0,
            "maximumBodyTiltRad": max((float(row["bodyTiltRad"]) for row in rows), default=0.0),
            "recoveryTargetSatisfiedFraction": float(np.mean([bool(row.get("recoveryTargetSatisfied")) for row in rows])) if rows else 0.0,
            "netDisplacementM": (final_position - first_position).tolist(),
            "controllerModes": controller_modes,
        })
    required_capabilities = sorted({
        str(capability)
        for phase in phases
        for capability in phase["requiredCapabilities"]
    })
    return {
        "kind": "causal-continuous-mission" if causal else "continuous-mission",
        "phaseAuthority": "runtime-events" if causal else "authored-clock",
        "resetPolicy": "no-reset-within-case",
        "episodeResetCount": 1,
        "phaseCount": len(evidence),
        "requiredCapabilities": required_capabilities,
        "phases": evidence,
    }


def recovery_relapse_events(
    trajectory: list[dict[str, Any]],
    self_righted_at: float | None,
    task: dict[str, Any],
) -> list[dict[str, Any]]:
    """Find sustained physical failures after the first stable self-righting event."""
    tracker = RecoveryRelapseTracker(task)
    if tracker.contract is None or self_righted_at is None:
        return []
    tracker.mark_self_righted(self_righted_at)
    events: list[dict[str, Any]] = []
    for row in trajectory:
        event = tracker.observe(
            float(row["time"]),
            float(row["qpos"][2]),
            float(row["bodyTiltRad"]),
            row.get("missionStage"),
        )
        if event is not None:
            events.append(event)
    return events


def episode_survival_rate(healthy_steps: int, planned_steps: int) -> float:
    """Measure survival against the requested episode, not the truncated trace."""
    return float(healthy_steps) / max(1, int(planned_steps))


def motion_quality_metrics(
    trajectory: list[dict[str, Any]],
    control_hz: float,
    action_low: list[float] | np.ndarray,
    action_high: list[float] | np.ndarray,
    contact_threshold_newton: float = 1.0,
) -> dict[str, Any]:
    """Annotate trajectory rows and aggregate unitful control-grid motion quality."""
    dt = 1.0 / float(control_hz)
    low = np.asarray(action_low, dtype=np.float64)
    high = np.asarray(action_high, dtype=np.float64)
    joint_accelerations: list[np.ndarray | None] = []
    body_angular_accelerations: list[np.ndarray | None] = []
    joint_jerk_samples: list[float] = []
    body_jerk_samples: list[float] = []
    action_slew_samples: list[float] = []
    saturation_samples: list[float] = []
    slip_speed_samples: list[float] = []
    slip_distance_total = 0.0
    impact_samples: list[float] = []
    contact_force_samples: list[float] = []
    foot_evidence_available = bool(trajectory) and all(row.get("footPositionWorld") is not None and row.get("footContactForce") is not None for row in trajectory)

    for index, row in enumerate(trajectory):
        qvel = np.asarray(row["qvel"], dtype=np.float64)
        action = np.asarray(row["action"], dtype=np.float64)
        joint_acceleration = None if index == 0 else (qvel[6:] - np.asarray(trajectory[index - 1]["qvel"], dtype=np.float64)[6:]) / dt
        body_acceleration = None if index == 0 else (qvel[3:6] - np.asarray(trajectory[index - 1]["qvel"], dtype=np.float64)[3:6]) / dt
        joint_accelerations.append(joint_acceleration)
        body_angular_accelerations.append(body_acceleration)

        joint_jerk = np.zeros_like(qvel[6:])
        body_jerk = np.zeros(3, dtype=np.float64)
        if index >= 2 and joint_acceleration is not None and joint_accelerations[index - 1] is not None:
            joint_jerk = (joint_acceleration - joint_accelerations[index - 1]) / dt
            joint_jerk_samples.extend(np.abs(joint_jerk).tolist())
        if index >= 2 and body_acceleration is not None and body_angular_accelerations[index - 1] is not None:
            body_jerk = (body_acceleration - body_angular_accelerations[index - 1]) / dt
            body_jerk_samples.extend(np.abs(body_jerk).tolist())

        action_slew = np.zeros_like(action)
        if index >= 1:
            action_slew = (action - np.asarray(trajectory[index - 1]["action"], dtype=np.float64)) / dt
            action_slew_samples.extend(np.abs(action_slew).tolist())
        tolerance = 0.01 * np.maximum(np.abs(high - low), 1e-12)
        saturated = np.logical_or(action <= low + tolerance, action >= high - tolerance)
        saturation_rate = float(np.mean(saturated)) if action.size else 0.0
        saturation_samples.append(saturation_rate)

        foot_slip_speed: list[float] | None = None
        contact_impact: list[float] | None = None
        if foot_evidence_available:
            force = np.asarray(row["footContactForce"], dtype=np.float64)
            contact_force_samples.extend(force.tolist())
            foot_slip_speed = [0.0] * len(force)
            contact_impact = [0.0] * len(force)
            if index >= 1:
                previous_force = np.asarray(trajectory[index - 1]["footContactForce"], dtype=np.float64)
                positions = np.asarray(row["footPositionWorld"], dtype=np.float64)
                previous_positions = np.asarray(trajectory[index - 1]["footPositionWorld"], dtype=np.float64)
                for foot_index in range(len(force)):
                    if force[foot_index] > contact_threshold_newton and previous_force[foot_index] > contact_threshold_newton:
                        speed = float(np.linalg.norm(positions[foot_index, :2] - previous_positions[foot_index, :2]) / dt)
                        foot_slip_speed[foot_index] = speed
                        slip_speed_samples.append(speed)
                        slip_distance_total += speed * dt
                    impact = max(0.0, float(force[foot_index] - previous_force[foot_index]) / dt)
                    contact_impact[foot_index] = impact
                    impact_samples.append(impact)

        row["motionQuality"] = {
            "jointJerkRadPerSec3": joint_jerk.tolist(),
            "jointJerkValid": index >= 2,
            "bodyAngularJerkRadPerSec3": body_jerk.tolist(),
            "bodyAngularJerkValid": index >= 2,
            "actionSlewRatePerSec": action_slew.tolist(),
            "actionSlewValid": index >= 1,
            "actuatorSaturationRate": saturation_rate,
            "footSlipSpeedMps": foot_slip_speed,
            "footContactImpactNPerSec": contact_impact,
            "footContactImpactValid": (
                foot_evidence_available and index >= 1
            ),
        }

    def mean(values: list[float]) -> float:
        return float(np.mean(values)) if values else 0.0

    def peak(values: list[float]) -> float:
        return max(values, default=0.0)

    return {
        "motionQualityFootEvidenceAvailable": foot_evidence_available,
        "motionQualityContactThresholdNewton": float(contact_threshold_newton),
        "meanJointJerkRadPerSec3": mean(joint_jerk_samples),
        "peakJointJerkRadPerSec3": peak(joint_jerk_samples),
        "meanBodyAngularJerkRadPerSec3": mean(body_jerk_samples),
        "peakBodyAngularJerkRadPerSec3": peak(body_jerk_samples),
        "meanActionSlewRatePerSec": mean(action_slew_samples),
        "peakActionSlewRatePerSec": peak(action_slew_samples),
        "actuatorSaturationRate": mean(saturation_samples),
        "meanFootSlipSpeedMps": mean(slip_speed_samples),
        "peakFootSlipSpeedMps": peak(slip_speed_samples),
        "totalFootSlipDistanceM": float(slip_distance_total),
        "meanFootContactImpactNPerSec": mean(impact_samples),
        "peakFootContactImpactNPerSec": peak(impact_samples),
        "peakFootContactForceNewton": peak(contact_force_samples),
    }


def score_metrics(metrics: dict[str, Any], objective: dict[str, Any], compiled: dict[str, Any], training_steps: int = 0) -> dict[str, Any]:
    weights = objective["weights"]
    transient_burden = metrics.get("maximumTransitionTerminalPlanarTrackingError", 0.0) + metrics.get("maximumTransitionTerminalYawRateTrackingError", 0.0) + metrics.get("maximumPlanarSettlingTimeSeconds", 0.0) + metrics.get("maximumYawRateSettlingTimeSeconds", 0.0) + metrics.get("maximumPlanarOvershootMps", 0.0) + metrics.get("maximumYawRateOvershootRadPerSec", 0.0)
    terms = {
        "survival": weights["survival"] * metrics["survivalRate"],
        "velocityTracking": weights["velocityTracking"] * (1.0 / (1.0 + metrics["meanVelocityTrackingError"])),
        "forwardProgress": weights.get("forwardProgress", 0.0) * metrics["forwardProgress"],
        "upright": weights["upright"] * metrics["meanUpright"],
        "peakTilt": -weights.get("peakTilt", 0.0) * metrics.get("maximumBodyTiltRad", 0.0),
        "lateralDrift": -weights.get("lateralDrift", 0.0) * metrics["lateralDrift"],
        "planarExcursion": -weights.get("planarExcursion", 0.0) * metrics.get("maximumPlanarDisplacementM", 0.0),
        "transitionTracking": weights.get("transitionTracking", 0.0) * (1.0 / (1.0 + transient_burden)),
        "energy": -weights["energy"] * metrics["meanEnergy"],
        "smoothness": -weights["smoothness"] * metrics["meanSmoothness"],
        "jointJerk": -weights.get("jointJerk", 0.0) * metrics.get("meanJointJerkRadPerSec3", 0.0),
        "bodyAngularJerk": -weights.get("bodyAngularJerk", 0.0) * metrics.get("meanBodyAngularJerkRadPerSec3", 0.0),
        "actionSlew": -weights.get("actionSlew", 0.0) * metrics.get("meanActionSlewRatePerSec", 0.0),
        "actuatorSaturation": -weights.get("actuatorSaturation", 0.0) * metrics.get("actuatorSaturationRate", 0.0),
        "footSlip": -weights.get("footSlip", 0.0) * metrics.get("meanFootSlipSpeedMps", 0.0),
        "footImpact": -weights.get("footImpact", 0.0) * metrics.get("meanFootContactImpactNPerSec", 0.0),
        "selfRighting": weights.get("selfRighting", 0.0) * metrics.get("selfRightingSuccess", 0.0),
        "recoveryTime": -weights.get("recoveryTime", 0.0) * metrics.get("timeToStableStandSeconds", 0.0),
        "recoveryRelapse": -weights.get("recoveryRelapse", 0.0) * metrics.get("recoveryRelapseCount", 0.0),
        "jointLimitMargin": weights.get("jointLimitMargin", 0.0) * min(metrics.get("minimumJointLimitMarginRad", 0.0), 1.0),
        "componentMass": -weights["componentMass"] * compiled["totalMassKg"],
        "sensorChannels": -weights["sensorChannels"] * compiled["sensorChannelCount"],
        "trainingSteps": -weights["trainingSteps"] * training_steps,
    }
    return {"terms": terms, "total": float(sum(terms.values()))}


def controller_performance_summary(
    durations_ns: list[int],
    control_hz: float,
    runtime_schedule_timing: dict[str, Any] | None = None,
    runtime_actor_timing: dict[str, Any] | None = None,
) -> dict[str, Any]:
    if control_hz <= 0.0:
        raise RuntimeError("Controller performance requires positive controlHz")
    durations_ms = np.asarray(durations_ns, dtype=np.float64) / 1_000_000.0
    control_period_ms = 1000.0 / control_hz
    deadline_miss_count = int(
        np.count_nonzero(durations_ms > control_period_ms)
    )
    summary = {
        "version": 1,
        "kind": "host-controller-timing",
        "sampleCount": int(durations_ms.size),
        "controlHz": float(control_hz),
        "controlPeriodMs": control_period_ms,
        "meanMs": (
            float(np.mean(durations_ms)) if durations_ms.size else 0.0
        ),
        "p50Ms": (
            float(np.percentile(durations_ms, 50))
            if durations_ms.size
            else 0.0
        ),
        "p95Ms": (
            float(np.percentile(durations_ms, 95))
            if durations_ms.size
            else 0.0
        ),
        "p99Ms": (
            float(np.percentile(durations_ms, 99))
            if durations_ms.size
            else 0.0
        ),
        "maximumMs": (
            float(np.max(durations_ms)) if durations_ms.size else 0.0
        ),
        "deadlineMissCount": deadline_miss_count,
        "deadlineMissFraction": (
            deadline_miss_count / int(durations_ms.size)
            if durations_ms.size
            else 0.0
        ),
        "totalControllerSeconds": float(
            np.sum(durations_ms) / 1000.0
        ),
        "authorityBoundary": {
            "hostSpecific": True,
            "includedInResultHash": False,
            "judgeAuthority": False,
            "hardwareDeadlineEvidence": False,
        },
    }
    if runtime_schedule_timing is not None:
        if runtime_schedule_timing.get("kind") != (
            "deterministic-multi-rate-v1"
        ):
            raise RuntimeError(
                "Controller supplied unsupported Runtime schedule timing"
            )
        stages = []
        for stage in runtime_schedule_timing.get("stages", []):
            stage_durations_ms = (
                np.asarray(stage["durationsNs"], dtype=np.float64)
                / 1_000_000.0
            )
            stages.append({
                "id": stage["id"],
                "periodSteps": int(stage["periodSteps"]),
                "phaseSteps": int(stage["phaseSteps"]),
                "requestedRateHz": (
                    control_hz / int(stage["periodSteps"])
                ),
                "sampleCount": int(stage_durations_ms.size),
                "meanMs": (
                    float(np.mean(stage_durations_ms))
                    if stage_durations_ms.size
                    else 0.0
                ),
                "p95Ms": (
                    float(np.percentile(stage_durations_ms, 95))
                    if stage_durations_ms.size
                    else 0.0
                ),
                "p99Ms": (
                    float(np.percentile(stage_durations_ms, 99))
                    if stage_durations_ms.size
                    else 0.0
                ),
                "maximumMs": (
                    float(np.max(stage_durations_ms))
                    if stage_durations_ms.size
                    else 0.0
                ),
            })
        summary["runtimeSchedule"] = {
            "kind": "deterministic-multi-rate-v1",
            "stages": stages,
        }
    if runtime_actor_timing is not None:
        if (
            runtime_actor_timing.get("kind")
            != "deterministic-actor-hold-v1"
            or runtime_actor_timing.get("phaseSteps") != 0
            or runtime_actor_timing.get("hold") != "zero-order-hold"
        ):
            raise RuntimeError(
                "Controller supplied unsupported Runtime actor timing"
            )
        period_steps = int(runtime_actor_timing.get("periodSteps", 0))
        if period_steps <= 0:
            raise RuntimeError(
                "Runtime actor timing requires positive periodSteps"
            )
        actor_durations_ms = (
            np.asarray(
                runtime_actor_timing.get("durationsNs", []),
                dtype=np.float64,
            )
            / 1_000_000.0
        )
        actor_deadline_misses = int(
            np.count_nonzero(actor_durations_ms > control_period_ms)
        )
        summary["policyActorExecution"] = {
            "kind": "deterministic-actor-hold-v1",
            "periodSteps": period_steps,
            "phaseSteps": 0,
            "hold": "zero-order-hold",
            "requestedRateHz": control_hz / period_steps,
            "sampleCount": int(actor_durations_ms.size),
            "meanMs": (
                float(np.mean(actor_durations_ms))
                if actor_durations_ms.size
                else 0.0
            ),
            "p95Ms": (
                float(np.percentile(actor_durations_ms, 95))
                if actor_durations_ms.size
                else 0.0
            ),
            "p99Ms": (
                float(np.percentile(actor_durations_ms, 99))
                if actor_durations_ms.size
                else 0.0
            ),
            "maximumMs": (
                float(np.max(actor_durations_ms))
                if actor_durations_ms.size
                else 0.0
            ),
            "callbackDeadlineMs": control_period_ms,
            "deadlineMissCount": actor_deadline_misses,
        }
    return summary


def validate_model(request: dict[str, Any]) -> dict[str, Any]:
    model = mujoco.MjModel.from_xml_path(request["modelPath"])
    compiled = request["compiled"]
    if model.nu != compiled["actionContract"]["size"]:
        raise RuntimeError(f"Compiled action contract has size {compiled['actionContract']['size']}, MuJoCo model has {model.nu} controls")
    morphology = compiled.get("morphology", {})
    base_body = str(morphology.get("baseBody", ""))
    if not base_body or mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, base_body) < 0:
        raise RuntimeError(f"Compiled morphology references unknown base body '{base_body}'")
    contact_points = list(morphology.get("contactPoints", []))
    sensed_contact_points = 0
    for point in contact_points:
        if mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_SITE, str(point["site"])) < 0:
            raise RuntimeError(f"Compiled morphology contact point '{point['id']}' references unknown site '{point['site']}'")
        if point.get("sensor") and mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_SENSOR, str(point["sensor"])) >= 0:
            sensed_contact_points += 1
    return {"mujocoVersion": mujoco.__version__, "nq": model.nq, "nv": model.nv, "nu": model.nu, "nsensor": model.nsensor, "ngeom": model.ngeom, "modelMassKg": float(np.sum(model.body_mass)), "timestep": model.opt.timestep, "morphology": {"class": morphology.get("class"), "limbCount": morphology.get("limbCount"), "contactPointCount": len(contact_points), "sensedContactPointCount": sensed_contact_points}}


def simulate(request: dict[str, Any], persist: bool = True) -> dict[str, Any]:
    project_dir = Path(request["projectDir"])
    compiled = request["compiled"]
    model_path = Path(request["modelPath"])
    if hash_file(model_path) != compiled["modelHash"]:
        raise RuntimeError("Compiled Assembly model hash does not match modelPath")
    run_storage = resolved_run_storage(request)
    run_key = simulation_run_key(request, compiled)
    if not persist:
        cached_evaluation = load_evaluation_cache(request, run_key)
        if cached_evaluation is not None:
            return cached_evaluation
    controller_definition = request["controller"]
    if controller_definition["kind"] == "program":
        controller = load_program_controller(
            Path(request["controllerRoot"]),
            controller_definition,
            compiled_mujoco_runtime_context(model_path, compiled),
        )
    else:
        controller = load_policy_controller(
            project_dir,
            controller_definition,
            compiled,
            request.get("policyResidualGateOverride"),
            model_path,
            request.get("policyCheckpoint"),
        )
    controller.reset(int(request["seed"]))
    environment = RobotEnvironment(model_path, compiled, request["task"], request["scenario"], int(request["seed"]))
    observation = environment.reset()
    initial_state = {
        "time": float(environment.data.time),
        "qpos": environment.data.qpos.tolist(),
        "qvel": environment.data.qvel.tolist(),
    }
    initial_position = environment.data.qpos[:3].copy()
    initial_body_tilt = quaternion_body_tilt(environment.data.qpos[3:7])
    previous_position = initial_position.copy()
    distance_traveled = 0.0
    mobility_initial_position: np.ndarray | None = None
    mobility_started_at: float | None = None
    trajectory: list[dict[str, Any]] = []
    totals = {"velocityError": 0.0, "planarVelocityError": 0.0, "yawRateError": 0.0, "upright": 0.0, "energy": 0.0, "smoothness": 0.0}
    measured_motion_total = np.zeros(3, dtype=np.float64)
    motion_command_total = np.zeros(3, dtype=np.float64)
    motion_reference_total = np.zeros(3, dtype=np.float64)
    absolute_pitch_total = 0.0
    maximum_absolute_pitch = 0.0
    maximum_absolute_pitch_rate = 0.0
    body_tilt_total = 0.0
    maximum_body_tilt = 0.0
    minimum_body_tilt = initial_body_tilt
    minimum_pitch = float("inf")
    maximum_pitch = float("-inf")
    minimum_limit_margin = minimum_joint_limit_margin(environment.model, environment.data)
    initial_self_collision_margins = (
        environment.exact_geometry_distance_observation(
            "self-collision-margin"
        )
    )
    minimum_self_collision_margins = (
        None
        if initial_self_collision_margins is None
        else initial_self_collision_margins.copy()
    )
    disallowed_collision_steps = 0
    disallowed_collision_pairs: dict[
        tuple[str, str], dict[str, Any]
    ] = {}
    recovery_target = request["task"].get("recoveryTarget")
    stability_evaluation_kind = (
        "self-righting"
        if request["scenario"].get("initialBasePose") is not None
        else "disturbance-recovery"
        if request["scenario"].get("externalPush") is not None
        or request["scenario"].get("lateralPush") is not None
        else "standing"
    )
    recovery_evaluation_start = (
        None
        if int(request["task"]["version"]) == 8
        else float(request["task"].get("recoveryEvaluationStartSeconds", 0.0))
    )
    recovery_hold_steps = max(1, round(float(recovery_target["holdSeconds"]) * float(request["task"]["controlHz"]))) if recovery_target else 0
    recovery_stable_steps = 0
    maximum_recovery_stable_steps = 0
    recovery_entered_at: float | None = None
    time_to_stable_stand: float | None = None
    recovery_triggered = False
    survived_steps = 0
    fell = False
    previous_pushing = False
    previous_controller_phase: str | None = None
    previous_controller_mode: str | None = None
    previous_mission_stage: str | None = None
    mission_stage_steps: dict[str, int] = {}
    controller_durations_ns: list[int] = []
    while True:
        if (
            int(request["task"]["version"]) in (5, 6, 7)
            and mobility_initial_position is None
            and float(environment.data.time) + 1e-9
            >= float(request["task"]["mobilityMeasurementStartSeconds"])
        ):
            mobility_initial_position = environment.data.qpos[:3].copy()
            mobility_started_at = float(request["task"]["mobilityMeasurementStartSeconds"])
        if int(request["task"]["version"]) == 8:
            phase_before_action = environment.mission_phase()
            if (
                phase_before_action is not None
                and phase_before_action["intent"] == "recover"
                and recovery_evaluation_start is None
            ):
                recovery_evaluation_start = float(environment.data.time)
            if (
                phase_before_action is not None
                and phase_before_action["intent"] == "resume"
                and mobility_initial_position is None
            ):
                mobility_initial_position = environment.data.qpos[:3].copy()
                mobility_started_at = float(environment.data.time)
        runtime_state_provider = getattr(controller, "set_runtime_state", None)
        if runtime_state_provider is not None:
            runtime_state_provider(environment.runtime_state())
        controller_started_ns = time.perf_counter_ns() if persist else 0
        action = controller.act({name: values.copy() for name, values in observation.items()}, float(environment.data.time))
        if persist:
            controller_durations_ns.append(
                time.perf_counter_ns() - controller_started_ns
            )
        controller_telemetry = read_controller_telemetry(controller)
        controller_phase = (
            str(controller_telemetry["phase"])
            if controller_telemetry is not None and controller_telemetry.get("phase") is not None
            else None
        )
        controller_mode = (
            str(controller_telemetry["mode"])
            if controller_telemetry is not None and controller_telemetry.get("mode") is not None
            else None
        )
        if controller_mode is not None and controller_mode != previous_controller_mode:
            environment.events.append({
                "type": "controller.mode-changed",
                "time": float(environment.data.time),
                "step": environment.step_index,
                "from": previous_controller_mode,
                "to": controller_mode,
                "reason": controller_telemetry.get("transitionReason"),
                "transitionCount": controller_telemetry.get("transitionCount"),
            })
            previous_controller_mode = controller_mode
        if controller_phase is not None and controller_phase != previous_controller_phase:
            environment.events.append({
                "type": "controller.phase-changed",
                "time": float(environment.data.time),
                "step": environment.step_index,
                "from": previous_controller_phase,
                "to": controller_phase,
                "telemetry": controller_telemetry,
            })
            previous_controller_phase = controller_phase
        result = environment.step(
            action,
            motion_reference=controller_motion_reference(
                controller_telemetry
            ),
        )
        current_position = environment.data.qpos[:3].copy()
        distance_traveled += float(np.linalg.norm(current_position[:2] - previous_position[:2]))
        previous_position = current_position
        info = result.info
        if info["healthy"]: survived_steps += 1
        if info["pushing"] and not previous_pushing:
            environment.events.append({
                "type": "scenario.push-start",
                "time": float(environment.data.time),
                "appliedFromSeconds": info.get(
                    "externalPushStartedAtSeconds"
                ),
                "forceNewton": environment.external_push["forceNewton"],
                "directionXY": environment.external_push["directionXY"],
                "trigger": info.get("externalPushTrigger"),
            })
        if previous_pushing and not info["pushing"]: environment.events.append({"type": "scenario.push-end", "time": float(environment.data.time)})
        previous_pushing = bool(info["pushing"])
        for key in totals: totals[key] += float(info[key])
        measured_motion_total += np.asarray(info["measuredMotion"], dtype=np.float64)
        motion_command_total += np.asarray(info["motionCommand"], dtype=np.float64)
        motion_reference_total += np.asarray(
            info["motionReference"], dtype=np.float64
        )
        pitch = quaternion_pitch(environment.data.qpos[3:7])
        body_tilt = quaternion_body_tilt(environment.data.qpos[3:7])
        pitch_rate = float(environment.data.qvel[4])
        absolute_pitch_total += abs(pitch)
        maximum_absolute_pitch = max(maximum_absolute_pitch, abs(pitch))
        maximum_absolute_pitch_rate = max(maximum_absolute_pitch_rate, abs(pitch_rate))
        body_tilt_total += body_tilt
        maximum_body_tilt = max(maximum_body_tilt, body_tilt)
        minimum_body_tilt = min(minimum_body_tilt, body_tilt)
        minimum_pitch = min(minimum_pitch, pitch)
        maximum_pitch = max(maximum_pitch, pitch)
        minimum_limit_margin = min(minimum_limit_margin, minimum_joint_limit_margin(environment.model, environment.data))
        self_collision_margins = (
            environment.exact_geometry_distance_observation(
                "self-collision-margin"
            )
        )
        if (
            self_collision_margins is not None
            and minimum_self_collision_margins is not None
        ):
            minimum_self_collision_margins = np.minimum(
                minimum_self_collision_margins,
                self_collision_margins,
            )
        named_contact_pairs = named_disallowed_self_contact_pairs(
            environment.model,
            environment.data,
        )
        disallowed_contact = bool(named_contact_pairs)
        if disallowed_contact:
            disallowed_collision_steps += 1
            for pair in named_contact_pairs:
                key = tuple(pair["geoms"])
                summary = disallowed_collision_pairs.setdefault(key, {
                    **pair,
                    "steps": 0,
                    "firstTimeSeconds": float(environment.data.time),
                })
                summary["steps"] += 1
        recovery_target_satisfied = False
        recovery_evaluation_active = (
            recovery_target is not None
            and recovery_evaluation_start is not None
            and float(environment.data.time) + 1e-9 >= recovery_evaluation_start
        )
        if recovery_target and recovery_evaluation_active:
            recovery_target_satisfied = (
                bool(info["recoveryTargetSatisfied"])
                if int(request["task"]["version"]) == 8
                else (
                    float(environment.data.qpos[2]) >= float(recovery_target["minimumBaseHeightM"])
                    and body_tilt <= float(recovery_target["maximumBodyTiltRad"])
                    and float(np.linalg.norm(environment.data.qvel[:3])) <= float(recovery_target["maximumLinearSpeedMps"])
                    and float(np.linalg.norm(environment.data.qvel[3:6])) <= float(recovery_target["maximumAngularSpeedRadPerSec"])
                )
            )
            if not recovery_target_satisfied and not recovery_triggered:
                recovery_triggered = True
                environment.events.append({
                    "type": "robot.recovery-required",
                    "time": float(environment.data.time),
                    "height": float(environment.data.qpos[2]),
                    "bodyTiltRad": body_tilt,
                })
            # Standing quality is evidence even when the robot was already
            # inside the target envelope when evaluation began.  Previously
            # this counter advanced only after a recovery violation, which
            # made a nominally stable standing case report zero dwell and the
            # full episode as its time-to-stable value.  Keep
            # ``recovery_triggered`` as the separate self-righting witness.
            if recovery_target_satisfied:
                if recovery_stable_steps == 0:
                    recovery_entered_at = float(environment.data.time)
                    environment.events.append({"type": "robot.recovery-target-entered", "time": recovery_entered_at})
                recovery_stable_steps += 1
                maximum_recovery_stable_steps = max(maximum_recovery_stable_steps, recovery_stable_steps)
                if time_to_stable_stand is None and recovery_stable_steps >= recovery_hold_steps:
                    time_to_stable_stand = (
                        float(recovery_entered_at) - float(recovery_evaluation_start)
                    )
                    environment.events.append({
                        "type": (
                            "robot.self-righted"
                            if stability_evaluation_kind == "self-righting"
                            else "robot.stability-restored"
                            if recovery_triggered
                            else "robot.standing-stable"
                        ),
                        "time": float(environment.data.time),
                        "stableSince": recovery_entered_at,
                        "recoveryElapsedSeconds": time_to_stable_stand,
                        "requiredDwellSeconds": float(recovery_target["holdSeconds"]),
                    })
            else:
                if recovery_stable_steps > 0:
                    environment.events.append({"type": "robot.recovery-target-exited", "time": float(environment.data.time), "stableSince": recovery_entered_at})
                recovery_stable_steps = 0
                recovery_entered_at = None
        mission_stage: str | None = None
        if int(request["task"]["version"]) in (7, 8):
            current_time = float(environment.data.time)
            phase = (
                active_mission_phase(request["task"], current_time)
                if int(request["task"]["version"]) == 7
                else next(
                    (
                        candidate
                        for candidate in request["task"]["missionPhases"]
                        if candidate["id"] == info.get("missionPhase")
                    ),
                    None,
                )
            )
            mission_stage = str(info["missionPhase"]) if int(request["task"]["version"]) == 8 and info.get("missionPhase") is not None else (str(phase["id"]) if phase is not None else None)
            if mission_stage is not None:
                mission_stage_steps[mission_stage] = mission_stage_steps.get(mission_stage, 0) + 1
                if int(request["task"]["version"]) == 7 and mission_stage != previous_mission_stage:
                    environment.events.append({
                        "type": "mission.stage-changed",
                        "time": current_time,
                        "from": previous_mission_stage,
                        "to": mission_stage,
                        "intent": phase["intent"],
                        "requiredCapabilities": phase["requiredCapabilities"],
                    })
                previous_mission_stage = mission_stage
        elif int(request["task"]["version"]) == 6:
            push = environment.external_push
            current_time = float(environment.data.time)
            push_started_at = environment.external_push_started_at_seconds
            if push is not None and push_started_at is None:
                mission_stage = "approach"
            elif push is not None and bool(info["pushing"]):
                mission_stage = "disturbance"
            elif time_to_stable_stand is not None:
                mission_stage = "resume"
            elif recovery_triggered:
                mission_stage = "recovery"
            else:
                mission_stage = "post-disturbance"
            mission_stage_steps[mission_stage] = mission_stage_steps.get(mission_stage, 0) + 1
            if mission_stage != previous_mission_stage:
                environment.events.append({
                    "type": "mission.stage-changed",
                    "time": current_time,
                    "from": previous_mission_stage,
                    "to": mission_stage,
                })
                previous_mission_stage = mission_stage
        foot_contact_force = result.observation.get("foot-contact-force")
        foot_positions_world = environment.foot_positions_world()
        trajectory.append({"step": environment.step_index, "commandStep": int(info["commandStep"]), "time": float(environment.data.time), "qpos": environment.data.qpos.tolist(), "qvel": environment.data.qvel.tolist(), "motionCommand": np.asarray(info["motionCommand"]).tolist(), "motionReference": np.asarray(info["motionReference"]).tolist(), "measuredMotion": np.asarray(info["measuredMotion"]).tolist(), "pitchRad": pitch, "pitchRateRadPerSec": pitch_rate, "bodyTiltRad": body_tilt, "missionStage": mission_stage, "missionPhaseEnteredAtSeconds": info.get("missionPhaseEnteredAtSeconds"), "missionPhaseElapsedSeconds": info.get("missionPhaseElapsedSeconds"), "missionTransition": info.get("missionTransition"), "externalPushStartedAtSeconds": info.get("externalPushStartedAtSeconds"), "externalPushTrigger": info.get("externalPushTrigger"), "recoveryEvaluationActive": recovery_evaluation_active, "recoveryTargetSatisfied": recovery_target_satisfied, "recoveryTargetProgress": info.get("recoveryTargetProgress"), "recoveryTargetProgressComponents": info.get("recoveryTargetProgressComponents"), "recoveryStableProgress": info.get("recoveryStableProgress"), "recoveryStableLatched": info.get("recoveryStableLatched"), "recoveryStableAtSeconds": info.get("recoveryStableAtSeconds"), "recoveryStableSinceSeconds": info.get("recoveryStableSinceSeconds"), "recoveryDeadlineExpired": info.get("recoveryDeadlineExpired"), "recoveryDeadlineExpiredAtSeconds": info.get("recoveryDeadlineExpiredAtSeconds"), "controllerPhase": controller_phase, "controllerTelemetry": controller_telemetry, "disallowedSelfContact": disallowed_contact, "disallowedSelfContactPairs": named_contact_pairs, "jointLimitMarginRad": minimum_joint_limit_margin(environment.model, environment.data), "footContactForce": None if foot_contact_force is None else np.asarray(foot_contact_force).tolist(), "footPositionWorld": None if foot_positions_world is None else foot_positions_world.tolist(), "commandedAction": np.asarray(info["commandedAction"]).tolist(), "appliedAction": np.asarray(info["appliedAction"]).tolist(), "action": np.asarray(info["appliedAction"]).tolist(), "reward": result.reward, "healthy": info["healthy"]})
        trajectory[-1]["selfCollisionMarginM"] = (
            None
            if self_collision_margins is None
            else self_collision_margins.tolist()
        )
        observation = result.observation
        if result.terminated:
            fell = True
            environment.events.append({"type": "robot.fall", "time": float(environment.data.time), "height": info["height"]})
        if result.terminated or result.truncated: break
    stability_achieved_at = next(
        (
            float(event["time"])
            for event in environment.events
            if event["type"] in (
                "robot.self-righted",
                "robot.stability-restored",
            )
        ),
        None,
    )
    relapse_events = recovery_relapse_events(
        trajectory,
        stability_achieved_at,
        request["task"],
    )
    environment.events.extend(relapse_events)
    environment.events.sort(key=lambda event: float(event.get("time", 0.0)))
    steps = max(1, environment.step_index)
    mean_measured_motion = measured_motion_total / steps
    mean_motion_command = motion_command_total / steps
    mean_motion_reference = motion_reference_total / steps
    transition_metrics = transition_response_metrics(trajectory, request["task"], request["objective"])
    quality_metrics = motion_quality_metrics(trajectory, float(request["task"]["controlHz"]), compiled["actionLow"], compiled["actionHigh"])
    phase_metrics = command_phase_metrics(
        trajectory,
        request["task"],
        request["objective"],
    )
    residual_gate_scales = [
        float(row["controllerTelemetry"]["policyResidualGateScale"])
        for row in trajectory
        if isinstance(row.get("controllerTelemetry"), dict)
        and isinstance(
            row["controllerTelemetry"].get("policyResidualGateScale"),
            (int, float),
        )
    ]
    residual_gate_targets = [
        float(row["controllerTelemetry"]["policyResidualGateTargetScale"])
        for row in trajectory
        if isinstance(row.get("controllerTelemetry"), dict)
        and isinstance(
            row["controllerTelemetry"].get("policyResidualGateTargetScale"),
            (int, float),
        )
    ]
    residual_actor_mean_l2 = [
        float(row["controllerTelemetry"]["policyActorMeanL2"])
        for row in trajectory
        if isinstance(row.get("controllerTelemetry"), dict)
        and isinstance(
            row["controllerTelemetry"].get("policyActorMeanL2"),
            (int, float),
        )
    ]
    applied_residual_l2 = [
        float(row["controllerTelemetry"]["policyAppliedResidualL2"])
        for row in trajectory
        if isinstance(row.get("controllerTelemetry"), dict)
        and isinstance(
            row["controllerTelemetry"].get("policyAppliedResidualL2"),
            (int, float),
        )
    ]
    residual_gate_entries = sum(
        1
        for previous, current in zip(
            [0.0, *residual_gate_scales[:-1]],
            residual_gate_scales,
        )
        if previous <= 0.0 and current > 0.0
    )
    residual_gate_exits = sum(
        1
        for previous, current in zip(
            [0.0, *residual_gate_targets[:-1]],
            residual_gate_targets,
        )
        if previous > 0.0 and current <= 0.0
    )
    metrics = {
        "durationSeconds": float(environment.data.time), "steps": environment.step_index, "survivalRate": episode_survival_rate(survived_steps, environment.step_index if int(request["task"]["version"]) == 8 and environment.mission_completed else environment.max_steps),
        "fell": fell, "motionCommand": mean_motion_command.tolist(), "meanMotionCommand": mean_motion_command.tolist(), "meanMotionReference": mean_motion_reference.tolist(), "meanMeasuredMotion": mean_measured_motion.tolist(),
        "planarVelocityTrackingError": float(np.linalg.norm(mean_measured_motion[:2] - mean_motion_reference[:2])), "yawRateTrackingError": abs(float(mean_measured_motion[2] - mean_motion_reference[2])),
        "meanVelocityTrackingError": totals["velocityError"] / steps, "meanPlanarVelocityTrackingError": totals["planarVelocityError"] / steps, "meanYawRateTrackingError": totals["yawRateError"] / steps, "meanUpright": totals["upright"] / steps,
        "meanAbsolutePitchRad": absolute_pitch_total / steps, "minimumPitchRad": minimum_pitch, "maximumPitchRad": maximum_pitch, "maximumBackwardPitchRad": max(0.0, -minimum_pitch),
        "maximumAbsolutePitchRad": maximum_absolute_pitch, "maximumAbsolutePitchRateRadPerSec": maximum_absolute_pitch_rate,
        "meanBodyTiltRad": body_tilt_total / steps, "maximumBodyTiltRad": maximum_body_tilt,
        "initialBodyTiltRad": initial_body_tilt, "minimumBodyTiltRad": minimum_body_tilt, "finalBodyTiltRad": quaternion_body_tilt(environment.data.qpos[3:7]), "finalBaseHeightM": float(environment.data.qpos[2]),
        "selfRightingTask": recovery_target is not None
        and stability_evaluation_kind == "self-righting",
        "stabilityTargetDeclared": recovery_target is not None,
        "stabilityEvaluationKind": stability_evaluation_kind if recovery_target is not None else None,
        "stabilityTargetAchieved": time_to_stable_stand is not None,
        "recoveryTriggered": recovery_triggered,
        "selfRightingSuccess": 1.0
        if stability_evaluation_kind == "self-righting"
        and time_to_stable_stand is not None
        else 0.0,
        "timeToStableStandSeconds": time_to_stable_stand if time_to_stable_stand is not None else float(request["task"]["durationSeconds"]) - float(recovery_evaluation_start or 0.0),
        "stableStandingDwellSeconds": maximum_recovery_stable_steps / float(request["task"]["controlHz"]),
        "finalStableStandingDwellSeconds": recovery_stable_steps / float(request["task"]["controlHz"]),
        "recoveryRelapseCount": len(relapse_events),
        "minimumJointLimitMarginRad": minimum_limit_margin,
        "selfCollisionMarginEvidenceAvailable": (
            minimum_self_collision_margins is not None
        ),
        "minimumSelfCollisionMarginM": (
            None
            if minimum_self_collision_margins is None
            else float(np.min(minimum_self_collision_margins))
        ),
        "minimumSelfCollisionMarginsM": (
            None
            if minimum_self_collision_margins is None
            else minimum_self_collision_margins.tolist()
        ),
        "disallowedCollisionSteps": disallowed_collision_steps,
        "disallowedCollisionPairs": sorted(
            disallowed_collision_pairs.values(),
            key=lambda pair: (-int(pair["steps"]), pair["geoms"]),
        ),
        "meanEnergy": totals["energy"] / steps, "meanSmoothness": totals["smoothness"] / steps,
        "peakActuator": max((max(abs(value) for value in row["action"]) for row in trajectory), default=0.0),
        "policyResidualActiveSteps": sum(
            1 for value in residual_gate_scales if value > 0.0
        ),
        "policyResidualTargetActiveSteps": sum(
            1 for value in residual_gate_targets if value > 0.0
        ),
        "policyResidualAuthoritySeconds": (
            sum(residual_gate_scales) / float(request["task"]["controlHz"])
        ),
        "policyResidualGateEntryCount": residual_gate_entries,
        "policyResidualGateExitCount": residual_gate_exits,
        "policyActorMeanL2Mean": (
            float(np.mean(residual_actor_mean_l2))
            if residual_actor_mean_l2
            else None
        ),
        "policyActorMeanL2Maximum": (
            max(residual_actor_mean_l2)
            if residual_actor_mean_l2
            else None
        ),
        "policyAppliedResidualL2Mean": (
            float(np.mean(applied_residual_l2))
            if applied_residual_l2
            else None
        ),
        "policyAppliedResidualL2Maximum": (
            max(applied_residual_l2)
            if applied_residual_l2
            else None
        ),
        "policyAppliedResidualActiveSteps": sum(
            1 for value in applied_residual_l2 if value > 1e-12
        ),
        "maximumPlanarDisplacementM": max(
            (
                float(
                    np.linalg.norm(
                        np.asarray(row["qpos"][:2], dtype=np.float64)
                        - initial_position[:2]
                    )
                )
                for row in trajectory
            ),
            default=0.0,
        ),
        "maximumPlanarSpeedMps": max(
            (
                float(np.linalg.norm(np.asarray(row["qvel"][:2], dtype=np.float64)))
                for row in trajectory
            ),
            default=0.0,
        ),
        **quality_metrics,
        **transition_metrics,
        **phase_metrics,
        **motion_metrics(
            mobility_initial_position if mobility_initial_position is not None else initial_position,
            environment.data.qpos[:3],
            distance_traveled,
            request["task"],
            float(environment.data.time) - float(mobility_started_at or 0.0),
            float(mobility_started_at or 0.0),
            trajectory,
        ),
    }
    metrics["episodeInitialBasePosition"] = initial_position.tolist()
    metrics["mobilityMeasurementStartedAtSeconds"] = mobility_started_at
    metrics["recoveryEvaluationStartedAtSeconds"] = (
        recovery_evaluation_start if recovery_target is not None else None
    )
    metrics["missionCompleted"] = bool(environment.mission_completed) if int(request["task"]["version"]) == 8 else True
    metrics["missionPhaseTimeoutCount"] = sum(
        1
        for event in environment.events
        if event["type"] in ("mission.stage-changed", "mission.completed")
        and bool(event.get("timedOut"))
    )
    metrics["missionStageDurationsSeconds"] = {
        stage: steps / float(request["task"]["controlHz"])
        for stage, steps in mission_stage_steps.items()
    }
    metrics["mission"] = mission_phase_metrics(trajectory, request["task"])
    score = score_metrics(metrics, request["objective"], compiled, int(request.get("trainingSteps", 0)))
    schedule_timing_provider = getattr(
        controller,
        "runtime_schedule_timing",
        None,
    )
    actor_timing_provider = getattr(
        controller,
        "runtime_actor_timing",
        None,
    )
    performance = (
        controller_performance_summary(
            controller_durations_ns,
            float(request["task"]["controlHz"]),
            (
                schedule_timing_provider()
                if schedule_timing_provider is not None
                else None
            ),
            (
                actor_timing_provider()
                if actor_timing_provider is not None
                else None
            ),
        )
        if persist
        else None
    )
    environment.events.append({"type": "episode.completed", "time": float(environment.data.time), "steps": environment.step_index, "score": score["total"]})
    trajectory_evidence_hash = trajectory_stream_hash(trajectory)
    selected_replay, compact_source_indices, compact_sampling = (
        compact_run_replay(trajectory, run_storage)
    )
    compact_replay = [compact_replay_row(row) for row in selected_replay]
    result_hash = hash_json({
        "runKey": run_key,
        "initialState": initial_state,
        "events": environment.events,
        "trajectoryEvidenceHash": trajectory_evidence_hash,
        "metrics": metrics,
        "score": score,
    })
    output = {
        "runId": f"run-{run_key[:16]}",
        "runKey": run_key,
        "resultHash": result_hash,
        **(
            {"policyCheckpoint": request["policyCheckpoint"]}
            if request.get("policyCheckpoint") is not None
            else {}
        ),
        "metrics": metrics,
        "score": score,
        "events": environment.events,
        "storage": {
            "profile": run_storage["kind"],
            "controlRateStepCount": len(trajectory),
            "compactFrameCount": len(compact_replay),
            "trajectoryEvidenceHash": trajectory_evidence_hash,
        },
        **({"performance": performance} if performance is not None else {}),
    }
    if not persist:
        cache_path = write_evaluation_cache(request, run_key, output)
        return {
            **output,
            "cached": False,
            **(
                {
                    "cacheKind": "derived-evaluation",
                    "cachePath": str(cache_path),
                }
                if cache_path is not None
                else {}
            ),
        }
    target = project_dir / "runs" / output["runId"]
    if (target / "manifest.json").exists():
        existing = json.loads((target / "manifest.json").read_text())
        if existing["resultHash"] != result_hash: raise RuntimeError("Deterministic run key produced a different result")
        persisted_performance = (
            json.loads((target / "performance.json").read_text())
            if (target / "performance.json").exists()
            else performance
        )
        return {
            **output,
            **(
                {"performance": persisted_performance}
                if persisted_performance is not None
                else {}
            ),
            "artifactPath": str(target),
            "cached": True,
        }
    if target.exists():
        quarantine = target.with_name(
            f".{target.name}.incomplete-{os.getpid()}-{time.time_ns()}"
        )
        try:
            os.replace(target, quarantine)
        except FileNotFoundError:
            # A concurrent publisher already moved or completed it.
            pass

    def writer(directory: Path) -> None:
        write_json(directory / "inputs" / "compiled-assembly.json", compiled)
        shutil.copyfile(model_path, directory / "inputs" / "model.xml")
        write_json(directory / "inputs" / "controller.json", controller_definition)
        if request.get("policyCheckpoint") is not None:
            write_json(
                directory / "inputs" / "policy-checkpoint.json",
                request["policyCheckpoint"],
            )
        if request.get("authorityProfile") is not None:
            write_json(
                directory / "inputs" / "authority-profile.json",
                request["authorityProfile"],
            )
        write_json(directory / "inputs" / "task.json", request["task"])
        write_json(directory / "inputs" / "scenario.json", request["scenario"])
        write_json(directory / "inputs" / "objective.json", request["objective"])
        write_json(directory / "inputs" / "initial-state.json", initial_state)
        with (directory / "events.ndjson").open("w") as stream:
            for event in environment.events: stream.write(json.dumps(event, separators=(",", ":")) + "\n")
        with (directory / "compact-replay.ndjson").open("w") as stream:
            for row in compact_replay:
                stream.write(
                    json.dumps(row, separators=(",", ":"), ensure_ascii=False)
                    + "\n"
                )
        if run_storage["kind"] == "diagnostic-full-v1":
            with (directory / "trajectory.ndjson").open("w") as stream:
                for row in trajectory:
                    stream.write(
                        json.dumps(
                            row,
                            separators=(",", ":"),
                            ensure_ascii=False,
                            sort_keys=True,
                        )
                        + "\n"
                    )
        write_json(directory / "metrics.json", metrics)
        write_json(directory / "score.json", score)
        if performance is not None:
            write_json(directory / "performance.json", performance)
        checkpoint_report = (
            f"- Diagnostic Policy checkpoint: `{request['policyCheckpoint']['steps']}` "
            "(no promotion or hardware authority)\n"
            if request.get("policyCheckpoint") is not None
            else ""
        )
        (directory / "report.md").write_text(f"# Mujica simulation run\n\n- Run: `{output['runId']}`\n{checkpoint_report}- Score: `{score['total']:.6f}`\n- Survival: `{metrics['survivalRate']:.3f}`\n- Fell: `{metrics['fell']}`\n")
        compact_path = directory / "compact-replay.ndjson"
        file_hashes = {
            path.relative_to(directory).as_posix(): hash_file(path)
            for path in directory.rglob("*")
            if path.is_file() and path.name != "manifest.json"
        }
        write_json(directory / "manifest.json", {
            "version": 4,
            "id": output["runId"],
            "runKey": run_key,
            "resultHash": result_hash,
            "runtimeVersion": request["runtimeVersion"],
            "runtimeSourceHash": request["runtimeSourceHash"],
            "evaluatorSourceHash": request["evaluatorSourceHash"],
            "assemblyHash": compiled["assemblyHash"],
            "modelHash": compiled["modelHash"],
            "controllerHash": request["controllerHash"],
            "authorityProfileHash": request.get("authorityProfileHash"),
            "trainingSteps": request.get("trainingSteps", 0),
            "policyCheckpoint": request.get("policyCheckpoint"),
            "seed": request["seed"],
            "mujocoVersion": mujoco.__version__,
            "storage": {
                "profile": run_storage["kind"],
                "replayPath": "compact-replay.ndjson",
                "compactReplayHash": hash_file(compact_path),
                "controlRateStepCount": len(trajectory),
                "compactFrameCount": len(compact_replay),
                "sourceFrameIndices": compact_source_indices,
                "sampling": compact_sampling,
                "trajectoryEvidenceHash": trajectory_evidence_hash,
                "fullTrajectoryRetained": (
                    run_storage["kind"] == "diagnostic-full-v1"
                ),
            },
            "files": file_hashes,
            "completed": True,
        })
    try:
        atomic_directory(target, writer)
    except OSError:
        # Another identical simulation may have won the atomic publish race.
        # Reuse it only after verifying the complete immutable result.
        if (target / "manifest.json").exists():
            existing = json.loads((target / "manifest.json").read_text())
            if existing["resultHash"] == result_hash:
                return {**output, "artifactPath": str(target), "cached": True}
        raise
    return {**output, "artifactPath": str(target), "cached": False}
