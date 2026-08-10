from __future__ import annotations

import json
import random
import shutil
import sys
import time
from collections import deque
from copy import deepcopy
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import mujoco
import numpy as np
import torch

from .controllers import (
    Controller,
    PolicyNetwork,
    advance_program_residual_gate_scale,
    apply_program_parameter_residual,
    compiled_mujoco_runtime_context,
    create_policy_network,
    is_program_controller_residual,
    load_program_controller,
    load_python_module,
    policy_observation_vector,
    policy_actor_execution_contract,
    program_policy_feature_contract,
    program_residual_action_size,
    program_residual_scale_vector,
    transform_policy_action,
    zero_policy_actor_output,
)
from .environment import RobotEnvironment, controller_motion_reference, resolved_transient_measurement
from .io import atomic_directory, hardware_info, hash_directory, hash_file, hash_json, write_json


QUALITY_REWARD_REFERENCES = {
    "jointAcceleration": 1000.0,
    "bodyAngularAcceleration": 100.0,
    "jointJerk": 7500.0,
    "bodyAngularJerk": 3000.0,
    "actionSlew": 800.0,
    "actuatorSaturation": 1.0,
    "footSlip": 1.0,
    "footImpact": 20000.0,
}
QUALITY_REWARD_FEATURES = {
    "jointAcceleration": "jointAccelerationMeanAbsRadPerSec2",
    "bodyAngularAcceleration": "bodyAngularAccelerationMeanAbsRadPerSec2",
    "jointJerk": "jointJerkMeanAbsRadPerSec3",
    "bodyAngularJerk": "bodyAngularJerkMeanAbsRadPerSec3",
    "actionSlew": "actionSlewMeanAbsPerSec",
    "actuatorSaturation": "actuatorSaturationRate",
    "footSlip": "footSlipMeanMps",
    "footImpact": "footContactImpactMeanNPerSec",
}


def emit_training_progress(event: dict[str, Any]) -> None:
    """Emit bounded, machine-readable progress without contaminating stdout."""
    sys.stderr.write(
        json.dumps(
            {
                "kind": "mujica.progress",
                "operation": "train",
                **event,
            },
            separators=(",", ":"),
            ensure_ascii=False,
        )
        + "\n"
    )
    sys.stderr.flush()


DOMAIN_PARAMETER_NAMES = (
    "bodyMassScale",
    "jointDampingScale",
    "actuatorStrengthScale",
    "frictionScale",
    "observationNoiseStd",
    "actuatorDelayJitterSteps",
    "pushTimeOffsetSeconds",
    "pushForceScale",
    "pushDirectionJitterRad",
)


def sample_domain_profile(profile: dict[str, Any] | None, seed: int) -> dict[str, float | int]:
    if not profile:
        return {}
    rng = np.random.default_rng(seed)
    sample: dict[str, float | int] = {}
    for name in DOMAIN_PARAMETER_NAMES:
        bounds = profile.get("parameters", {}).get(name)
        if not bounds:
            continue
        minimum = bounds["minimum"]; maximum = bounds["maximum"]
        if name == "actuatorDelayJitterSteps":
            sample[name] = int(rng.integers(int(minimum), int(maximum) + 1))
        else:
            sample[name] = float(rng.uniform(float(minimum), float(maximum)))
    return sample


def summarize_domain_samples(samples: list[dict[str, Any]]) -> dict[str, dict[str, float]]:
    summary: dict[str, dict[str, float]] = {}
    for name in DOMAIN_PARAMETER_NAMES:
        values = [float(item["parameters"][name]) for item in samples if name in item["parameters"]]
        if values:
            summary[name] = {"minimum": min(values), "mean": float(np.mean(values)), "maximum": max(values)}
    return summary


def summarize_actuator_delay_coverage(
    samples: list[dict[str, Any]],
) -> dict[str, dict[str, Any]]:
    """Expose whether a bounded delay envelope actually received actor authority."""
    summary: dict[int, dict[str, Any]] = {}
    for sample in samples:
        delay_steps = int(sample["effectiveActuatorDelaySteps"])
        outcome = summary.setdefault(delay_steps, {
            "effectiveActuatorDelaySteps": delay_steps,
            "episodesStarted": 0,
            "episodesCompleted": 0,
            "completeMissionEpisodes": 0,
            "steps": 0,
            "activePolicySteps": 0,
            "actorAuthoritySum": 0.0,
            "actorRecoveryTargetEntryCount": 0,
            "actorContributedRecoveryTargetEntryCount": 0,
            "episodesWithActorRecoveryTargetEntry": 0,
            "episodesWithActorContributedRecoveryTargetEntry": 0,
            "recoveryStableTransitionCount": 0,
            "episodesWithRecoveryStableTransition": 0,
            "missionPhaseTimeoutEpisodes": 0,
            "timeoutFreeMissionEpisodes": 0,
        })
        outcome["episodesStarted"] += 1
        outcome["episodesCompleted"] += int(bool(sample.get("completed")))
        outcome["completeMissionEpisodes"] += int(
            bool(sample.get("completeMissionStage"))
        )
        outcome["steps"] += int(sample.get("steps", 0))
        outcome["activePolicySteps"] += int(sample.get("activePolicySteps", 0))
        outcome["actorAuthoritySum"] += float(
            sample.get("actorAuthoritySum", 0.0)
        )
        actor_target_entries = int(
            sample.get("actorRecoveryTargetEntryCount", 0)
        )
        contributed_target_entries = int(
            sample.get("actorContributedRecoveryTargetEntryCount", 0)
        )
        stable_transitions = int(
            sample.get("recoveryStableTransitionCount", 0)
        )
        phase_timeouts = int(sample.get("missionPhaseTimeoutCount", 0))
        mission_completed = bool(sample.get("missionCompleted"))
        outcome["actorRecoveryTargetEntryCount"] += actor_target_entries
        outcome["actorContributedRecoveryTargetEntryCount"] += (
            contributed_target_entries
        )
        outcome["episodesWithActorRecoveryTargetEntry"] += int(
            actor_target_entries > 0
        )
        outcome["episodesWithActorContributedRecoveryTargetEntry"] += int(
            contributed_target_entries > 0
        )
        outcome["recoveryStableTransitionCount"] += stable_transitions
        outcome["episodesWithRecoveryStableTransition"] += int(
            stable_transitions > 0
        )
        outcome["missionPhaseTimeoutEpisodes"] += int(phase_timeouts > 0)
        outcome["timeoutFreeMissionEpisodes"] += int(
            mission_completed and phase_timeouts == 0
        )
    for outcome in summary.values():
        steps = max(int(outcome["steps"]), 1)
        outcome["activePolicyFraction"] = float(
            outcome["activePolicySteps"] / steps
        )
        outcome["meanActorAuthority"] = float(
            outcome.pop("actorAuthoritySum") / steps
        )
    return {
        str(delay_steps): summary[delay_steps]
        for delay_steps in sorted(summary)
    }


def authored_lateral_impact(scenario: dict[str, Any]) -> dict[str, Any] | None:
    """Describe the authored lateral impulse without inferring from an id label."""
    push = scenario.get("externalPush")
    if push is not None:
        direction = np.asarray(push["directionXY"], dtype=np.float64)
        norm = float(np.linalg.norm(direction))
        force_newton = float(push["forceNewton"])
        if norm <= 0.0:
            return None
        direction /= norm
    else:
        legacy = scenario.get("lateralPush")
        if legacy is None:
            return None
        force_newton = abs(float(legacy["forceNewton"]))
        direction = np.asarray(
            [0.0, 1.0 if float(legacy["forceNewton"]) >= 0.0 else -1.0],
            dtype=np.float64,
        )
        push = legacy
    if abs(float(direction[1])) <= 1e-9:
        return None
    duration_seconds = float(push["durationSeconds"])
    return {
        "direction": "positive-y" if direction[1] > 0.0 else "negative-y",
        "directionXY": direction.tolist(),
        "forceNewton": force_newton,
        "durationSeconds": duration_seconds,
        "lateralImpulseNs": float(
            force_newton * duration_seconds * direction[1]
        ),
    }


def summarize_lateral_impact_pairs(
    samples: list[dict[str, Any]],
) -> dict[str, dict[str, Any]]:
    """Audit whether opposite labels are also physically mirrored plants."""
    by_curriculum: dict[str, dict[str, dict[str, Any]]] = {}
    for sample in samples:
        impact = sample.get("authoredLateralImpact")
        if not isinstance(impact, dict):
            continue
        curriculum = str(sample["curriculum"])
        scenarios = by_curriculum.setdefault(curriculum, {})
        scenarios.setdefault(str(sample["scenario"]), {
            "scenario": sample["scenario"],
            "direction": impact["direction"],
            "directionXY": impact["directionXY"],
            "forceNewton": impact["forceNewton"],
            "durationSeconds": impact["durationSeconds"],
            "lateralImpulseNs": impact["lateralImpulseNs"],
            "friction": sample["authoredPlant"]["friction"],
            "payloadKg": sample["authoredPlant"]["payloadKg"],
            "observationNoiseStd": sample["authoredPlant"][
                "observationNoiseStd"
            ],
            "actuatorDelaySteps": sample["authoredPlant"][
                "actuatorDelaySteps"
            ],
        })
    audits: dict[str, dict[str, Any]] = {}
    for curriculum, scenario_map in by_curriculum.items():
        scenarios = sorted(
            scenario_map.values(), key=lambda item: str(item["scenario"])
        )
        positive = [
            item for item in scenarios if item["direction"] == "positive-y"
        ]
        negative = [
            item for item in scenarios if item["direction"] == "negative-y"
        ]
        pair_complete = len(positive) == 1 and len(negative) == 1
        opposite_directions = bool(
            pair_complete
            and np.allclose(
                np.asarray(positive[0]["directionXY"]),
                -np.asarray(negative[0]["directionXY"]),
                rtol=0.0,
                atol=1e-9,
            )
        )
        equal_impulse_magnitude = bool(
            pair_complete
            and np.isclose(
                abs(float(positive[0]["lateralImpulseNs"])),
                abs(float(negative[0]["lateralImpulseNs"])),
                rtol=0.0,
                atol=1e-9,
            )
        )
        same_plant = bool(
            pair_complete
            and all(
                np.isclose(
                    float(positive[0][name]),
                    float(negative[0][name]),
                    rtol=0.0,
                    atol=1e-9,
                )
                for name in (
                    "friction",
                    "payloadKg",
                    "observationNoiseStd",
                    "actuatorDelaySteps",
                )
            )
        )
        physically_mirrored = bool(
            pair_complete
            and opposite_directions
            and equal_impulse_magnitude
            and same_plant
        )
        audits[curriculum] = {
            "curriculum": curriculum,
            "scenarios": scenarios,
            "pairComplete": pair_complete,
            "oppositeDirections": opposite_directions,
            "equalImpulseMagnitude": equal_impulse_magnitude,
            "samePlant": same_plant,
            "physicallyMirrored": physically_mirrored,
            "status": (
                "PHYSICALLY-MIRRORED"
                if physically_mirrored
                else "LOAD-MAGNITUDE-ASYMMETRIC"
                if pair_complete
                and opposite_directions
                and same_plant
                and not equal_impulse_magnitude
                else "NOT-A-MIRROR-PAIR"
            ),
        }
    return audits


def summarize_mission_outcomes(
    samples: list[dict[str, Any]],
) -> dict[str, dict[str, Any]]:
    """Aggregate episode outcomes without hiding Scenario direction or Mission stage."""
    summary: dict[str, dict[str, Any]] = {}
    for sample in samples:
        key = f"{sample['curriculum']}:{sample['scenario']}"
        outcome = summary.setdefault(key, {
            "curriculum": sample["curriculum"],
            "role": sample["role"],
            "task": sample["task"],
            "scenario": sample["scenario"],
            "episodesStarted": 0,
            "episodesCompleted": 0,
            "steps": 0,
            "activePolicySteps": 0,
            "actorAuthoritySum": 0.0,
            "recoveryTargetEntryCount": 0,
            "actorRecoveryTargetEntryCount": 0,
            "actorContributedRecoveryTargetEntryCount": 0,
            "episodesWithRecoveryTargetEntry": 0,
            "episodesWithActorRecoveryTargetEntry": 0,
            "episodesWithActorContributedRecoveryTargetEntry": 0,
            "recoveryStableTransitionCount": 0,
            "episodesWithRecoveryStableTransition": 0,
            "recoveryRelapseCount": 0,
            "episodesWithRecoveryRelapse": 0,
            "recoveryDeadlineExpiredEpisodes": 0,
            "missionPhaseTimeoutCount": 0,
            "missionPhaseTimeoutEpisodes": 0,
            "missionCompletedEpisodes": 0,
            "timeoutFreeMissionEpisodes": 0,
            "maximumRecoveryStableProgress": 0.0,
        })
        outcome["episodesStarted"] += 1
        outcome["episodesCompleted"] += int(bool(sample.get("completed")))
        outcome["steps"] += int(sample.get("steps", 0))
        outcome["activePolicySteps"] += int(sample.get("activePolicySteps", 0))
        outcome["actorAuthoritySum"] += float(sample.get("actorAuthoritySum", 0.0))
        target_entries = int(sample.get("recoveryTargetEntryCount", 0))
        actor_target_entries = int(sample.get("actorRecoveryTargetEntryCount", 0))
        contributed_target_entries = int(
            sample.get("actorContributedRecoveryTargetEntryCount", 0)
        )
        stable_transitions = int(sample.get("recoveryStableTransitionCount", 0))
        relapses = int(sample.get("recoveryRelapseCount", 0))
        phase_timeouts = int(sample.get("missionPhaseTimeoutCount", 0))
        outcome["recoveryTargetEntryCount"] += target_entries
        outcome["actorRecoveryTargetEntryCount"] += actor_target_entries
        outcome["actorContributedRecoveryTargetEntryCount"] += (
            contributed_target_entries
        )
        outcome["episodesWithRecoveryTargetEntry"] += int(target_entries > 0)
        outcome["episodesWithActorRecoveryTargetEntry"] += int(actor_target_entries > 0)
        outcome["episodesWithActorContributedRecoveryTargetEntry"] += int(
            contributed_target_entries > 0
        )
        outcome["recoveryStableTransitionCount"] += stable_transitions
        outcome["episodesWithRecoveryStableTransition"] += int(stable_transitions > 0)
        outcome["recoveryRelapseCount"] += relapses
        outcome["episodesWithRecoveryRelapse"] += int(relapses > 0)
        outcome["recoveryDeadlineExpiredEpisodes"] += int(
            bool(sample.get("recoveryDeadlineExpired"))
        )
        outcome["missionPhaseTimeoutCount"] += phase_timeouts
        outcome["missionPhaseTimeoutEpisodes"] += int(phase_timeouts > 0)
        mission_completed = bool(sample.get("missionCompleted"))
        outcome["missionCompletedEpisodes"] += int(mission_completed)
        outcome["timeoutFreeMissionEpisodes"] += int(
            mission_completed and phase_timeouts == 0
        )
        outcome["maximumRecoveryStableProgress"] = max(
            float(outcome["maximumRecoveryStableProgress"]),
            float(sample.get("maximumRecoveryStableProgress", 0.0)),
        )
    for outcome in summary.values():
        steps = max(int(outcome["steps"]), 1)
        outcome["activePolicyFraction"] = float(
            outcome["activePolicySteps"] / steps
        )
        outcome["meanActorAuthority"] = float(
            outcome.pop("actorAuthoritySum") / steps
        )
    return summary


def summarize_intervention_timing(
    samples: list[dict[str, Any]],
) -> dict[str, dict[str, Any]]:
    """Expose whether Program and learned authority arrive inside the Task budget."""
    summary: dict[str, dict[str, Any]] = {}
    for sample in samples:
        key = f"{sample['curriculum']}:{sample['scenario']}"
        outcome = summary.setdefault(key, {
            "curriculum": sample["curriculum"],
            "role": sample["role"],
            "task": sample["task"],
            "scenario": sample["scenario"],
            "episodesStarted": 0,
            "episodesWithImpactEnd": 0,
            "episodesWithRecoveryPhase": 0,
            "episodesWithProgramRecovery": 0,
            "episodesWithActorAuthority": 0,
            "actorBeforeProgramEpisodes": 0,
            "programResponseLatenciesSeconds": [],
            "actorResponseLatenciesSeconds": [],
            "programRecoveryBudgetsRemainingSeconds": [],
            "actorRecoveryBudgetsRemainingSeconds": [],
        })
        outcome["episodesStarted"] += 1
        impact_end = sample.get("impactEndedAtSeconds")
        recovery_entry = sample.get("recoveryPhaseEnteredAtSeconds")
        deadline = sample.get("recoveryDeadlineAtSeconds")
        program_entry = sample.get("firstProgramRecoveryAtSeconds")
        actor_entry = sample.get("firstActorAuthorityAtSeconds")
        outcome["episodesWithImpactEnd"] += int(impact_end is not None)
        outcome["episodesWithRecoveryPhase"] += int(recovery_entry is not None)
        outcome["episodesWithProgramRecovery"] += int(program_entry is not None)
        outcome["episodesWithActorAuthority"] += int(actor_entry is not None)
        outcome["actorBeforeProgramEpisodes"] += int(
            actor_entry is not None
            and (program_entry is None or float(actor_entry) < float(program_entry))
        )
        if impact_end is not None and program_entry is not None:
            outcome["programResponseLatenciesSeconds"].append(
                float(program_entry) - float(impact_end)
            )
        if impact_end is not None and actor_entry is not None:
            outcome["actorResponseLatenciesSeconds"].append(
                float(actor_entry) - float(impact_end)
            )
        if deadline is not None and program_entry is not None:
            outcome["programRecoveryBudgetsRemainingSeconds"].append(
                float(deadline) - float(program_entry)
            )
        if deadline is not None and actor_entry is not None:
            outcome["actorRecoveryBudgetsRemainingSeconds"].append(
                float(deadline) - float(actor_entry)
            )
    for outcome in summary.values():
        for source, prefix in (
            ("programResponseLatenciesSeconds", "programResponseLatencySeconds"),
            ("actorResponseLatenciesSeconds", "actorResponseLatencySeconds"),
            (
                "programRecoveryBudgetsRemainingSeconds",
                "programRecoveryBudgetRemainingSeconds",
            ),
            (
                "actorRecoveryBudgetsRemainingSeconds",
                "actorRecoveryBudgetRemainingSeconds",
            ),
        ):
            values = outcome.pop(source)
            outcome[prefix] = (
                {
                    "minimum": min(values),
                    "mean": float(np.mean(values)),
                    "maximum": max(values),
                }
                if values
                else None
            )
    return summary


def mission_outcome_sample(
    *,
    episode: int,
    curriculum_index: int,
    entry: dict[str, Any],
    scenario: dict[str, Any],
    environment_seed: int,
    domain_seed: int,
    domain_profile: dict[str, Any] | None,
    domain_profile_hash: str | None,
    domain_sample: dict[str, float | int],
    global_step_start: int | None,
    transition_objective: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Create one lossless episode ledger row for training or frozen probing."""
    mission_phases = entry["task"].get("missionPhases", [])
    complete_mission_stage = bool(
        mission_phases
        and entry.get("throughPhase") == mission_phases[-1]["id"]
    )
    recovery_phase = next(
        (
            phase
            for phase in mission_phases
            if phase.get("intent") == "recover"
        ),
        None,
    )
    recovery_timeout_seconds = (
        float(recovery_phase["exit"]["timeoutSeconds"])
        if recovery_phase
        and recovery_phase.get("exit", {}).get("kind") == "recovery-stable"
        else None
    )
    impact = authored_lateral_impact(scenario)
    physical_running_phases = [
        str(phase["id"])
        for phase in mission_phases
        if "airborne-running-trot"
        in phase.get("requiredCapabilities", [])
    ]
    transient_measurement = (
        resolved_transient_measurement(
            entry["task"],
            transition_objective,
        )
        if "controlHz" in entry["task"]
        else {
            "averagingSteps": 1,
            "holdSteps": 1,
            "averagingSeconds": 0.0,
            "holdSeconds": 0.0,
        }
    )
    initial_mission_phase = (
        str(mission_phases[0]["id"]) if mission_phases else None
    )
    return {
        "episode": episode,
        "curriculum": str(entry["id"]),
        "curriculumIndex": curriculum_index,
        "role": entry["role"],
        "task": entry["task"]["id"],
        "scenario": scenario["id"],
        "environmentSeed": environment_seed,
        "domainSeed": domain_seed,
        "globalStepStart": global_step_start,
        "throughPhase": entry.get("throughPhase"),
        "episodeStartPhase": entry.get("episodeStartPhase"),
        "programWarmupSteps": 0,
        "programWarmupSeconds": 0.0,
        "completeMissionStage": complete_mission_stage,
        "episodeEndSeconds": entry.get(
            "episodeEndSeconds", float(entry["task"]["durationSeconds"])
        ),
        "episodeEndPhase": entry.get("episodeEndPhase"),
        "domainProfileId": domain_profile.get("id") if domain_profile else None,
        "domainProfileHash": domain_profile_hash,
        "effectiveActuatorDelaySteps": (
            int(scenario.get("actuatorDelaySteps", 0))
            + int(domain_sample.get("actuatorDelayJitterSteps", 0))
        ),
        "authoredLateralImpact": impact,
        "authoredPlant": {
            "friction": float(scenario.get("friction", 1.0)),
            "payloadKg": float(scenario.get("payloadKg", 0.0)),
            "observationNoiseStd": float(
                scenario.get("observationNoiseStd", 0.0)
            ),
            "actuatorDelaySteps": int(
                scenario.get("actuatorDelaySteps", 0)
            ),
        },
        "steps": 0,
        "completed": False,
        "activePolicySteps": 0,
        "actorAuthoritySum": 0.0,
        "recoveryTargetEntryCount": 0,
        "actorRecoveryTargetEntryCount": 0,
        "actorContributedRecoveryTargetEntryCount": 0,
        "actorInterventionSinceTargetEntry": False,
        "recoveryStableTransitionCount": 0,
        "recoveryRelapseCount": 0,
        "recoveryDeadlineExpired": False,
        "missionPhaseTimeoutCount": 0,
        "missionCompleted": False,
        "maximumRecoveryStableProgress": 0.0,
        "impactEndedAtSeconds": None,
        "recoveryPhaseEnteredAtSeconds": None,
        "recoveryTimeoutSeconds": recovery_timeout_seconds,
        "recoveryDeadlineAtSeconds": None,
        "firstProgramRecoveryAtSeconds": None,
        "firstActorAuthorityAtSeconds": None,
        "curriculumValidation": {
            "steps": 0,
            "healthySteps": 0,
            "fell": False,
            "planarCommandSteps": 0,
            "planarTargetDistanceM": 0.0,
            "planarDirectedProgressM": 0.0,
            "planarRootPathM": 0.0,
            "yawCommandSteps": 0,
            "yawTargetAngleRad": 0.0,
            "yawDirectedProgressRad": 0.0,
            "stopSteps": 0,
            "stopRootPathM": 0.0,
            "stopAbsoluteYawMotionRad": 0.0,
            "transitionCount": 0,
            "enforcedTransitionCount": 0,
            "transientAveragingSeconds": float(
                transient_measurement["averagingSeconds"]
            ),
            "transientHoldSeconds": float(
                transient_measurement["holdSeconds"]
            ),
            "maximumTransitionTerminalPlanarTrackingError": 0.0,
            "maximumTransitionTerminalYawRateTrackingError": 0.0,
            "maximumDecelerationTerminalPlanarTrackingError": 0.0,
            "velocityErrorSum": 0.0,
            "bodyTiltSumRad": 0.0,
            "maximumBodyTiltRad": 0.0,
            "minimumSelfCollisionMarginM": None,
            "maximumCrossTrackM": 0.0,
            "maximumCommandedPlanarCrossTrackM": 0.0,
            "physicalRunningPhases": {
                phase: {
                    "sampleCount": 0,
                    "evidenceSampleCount": 0,
                    "airborneSampleCount": 0,
                    "currentAirborneSteps": 0,
                    "maximumAirborneSteps": 0,
                    "currentAirborneDurationSeconds": 0.0,
                    "maximumAirborneDurationSeconds": 0.0,
                }
                for phase in physical_running_phases
            },
            "qualitySums": {
                feature: 0.0
                for feature in QUALITY_REWARD_FEATURES.values()
            },
            **(
                {
                    "_transitionWindowPhase": None,
                    "_transitionWindow": [],
                    "_transitionAveragingSteps": int(
                        transient_measurement["averagingSteps"]
                    ),
                    "_initialMissionPhase": initial_mission_phase,
                }
                if global_step_start is None
                else {}
            ),
        },
        "parameters": domain_sample,
    }


def record_mission_outcome_step(
    sample: dict[str, Any],
    info: dict[str, Any],
    actor_authority: float,
    previous_target_satisfied: bool,
    *,
    time_seconds: float | None = None,
    program_telemetry: dict[str, Any] | None = None,
) -> bool:
    """Advance an episode ledger row and return the current target state."""
    now = float(time_seconds) if time_seconds is not None else None
    if (
        sample.get("recoveryPhaseEnteredAtSeconds") is None
        and info.get("missionIntent") == "recover"
        and info.get("missionPhaseEnteredAtSeconds") is not None
    ):
        recovery_entry = float(info["missionPhaseEnteredAtSeconds"])
        sample["recoveryPhaseEnteredAtSeconds"] = recovery_entry
        timeout = sample.get("recoveryTimeoutSeconds")
        sample["recoveryDeadlineAtSeconds"] = (
            recovery_entry + float(timeout) if timeout is not None else None
        )
    if (
        sample.get("firstProgramRecoveryAtSeconds") is None
        and isinstance(program_telemetry, dict)
        and program_telemetry.get("mode") == "recovery"
        and now is not None
    ):
        sample["firstProgramRecoveryAtSeconds"] = now
    if (
        sample.get("firstActorAuthorityAtSeconds") is None
        and actor_authority > 0.0
        and now is not None
    ):
        sample["firstActorAuthorityAtSeconds"] = now
    target_satisfied = bool(info.get("recoveryTargetSatisfied"))
    sample["actorInterventionSinceTargetEntry"] = bool(
        sample.get("actorInterventionSinceTargetEntry")
        or actor_authority > 0.0
    )
    if target_satisfied and not previous_target_satisfied:
        sample["recoveryTargetEntryCount"] += 1
        sample["actorRecoveryTargetEntryCount"] += int(actor_authority > 0.0)
        sample["actorContributedRecoveryTargetEntryCount"] += int(
            sample["actorInterventionSinceTargetEntry"]
        )
        sample["actorInterventionSinceTargetEntry"] = False
    mission_transition = info.get("missionTransition")
    if isinstance(mission_transition, dict):
        if (
            sample.get("impactEndedAtSeconds") is None
            and mission_transition.get("condition") == "external-push-end"
            and now is not None
        ):
            sample["impactEndedAtSeconds"] = now
        sample["recoveryStableTransitionCount"] += int(
            mission_transition.get("condition") == "recovery-stable"
            and mission_transition.get("conditionMet") is True
        )
        sample["missionPhaseTimeoutCount"] += int(
            mission_transition.get("timedOut") is True
        )
    sample["recoveryRelapseCount"] += int(
        info.get("recoveryRelapseEntered") is True
    )
    sample["recoveryDeadlineExpired"] = bool(
        sample["recoveryDeadlineExpired"]
        or info.get("recoveryDeadlineExpired")
    )
    sample["missionCompleted"] = bool(
        sample["missionCompleted"] or info.get("missionCompleted")
    )
    sample["maximumRecoveryStableProgress"] = max(
        float(sample["maximumRecoveryStableProgress"]),
        float(info.get("recoveryStableProgress", 0.0)),
    )
    return target_satisfied


def record_curriculum_validation_step(
    sample: dict[str, Any],
    info: dict[str, Any],
    *,
    body_tilt_rad: float,
    control_dt: float,
    terminated: bool,
) -> None:
    """Accumulate controller-agnostic physical evidence for one frozen probe.

    The ledger deliberately uses Runtime facts rather than Trainer rewards.
    This keeps checkpoint selection sensitive to actual displacement, wasted
    root motion, cross-track error, balance, and motion quality.
    """
    validation = sample["curriculumValidation"]
    target = np.asarray(
        info.get("motionReference", info["motionCommand"]),
        dtype=np.float64,
    )
    measured = np.asarray(info["measuredMotion"], dtype=np.float64)
    step_displacement = np.asarray(
        info["stepDisplacementXY"], dtype=np.float64
    )
    root_step_distance = float(np.linalg.norm(step_displacement))
    planar_target_speed = float(np.linalg.norm(target[:2]))
    yaw_target_rate = abs(float(target[2]))
    mission_phase = (
        str(info["missionPhase"])
        if info.get("missionPhase") is not None
        else None
    )
    if validation["_transitionWindowPhase"] != mission_phase:
        validation["_transitionWindowPhase"] = mission_phase
        validation["_transitionWindow"] = []
    transition_window = validation["_transitionWindow"]
    transition_window.append(measured.tolist())
    maximum_window_steps = int(validation["_transitionAveragingSteps"])
    if len(transition_window) > maximum_window_steps:
        del transition_window[:-maximum_window_steps]

    validation["steps"] += 1
    validation["healthySteps"] += int(bool(info["healthy"]))
    validation["fell"] = bool(validation["fell"] or terminated)
    validation["velocityErrorSum"] += float(info["velocityError"])
    validation["bodyTiltSumRad"] += float(body_tilt_rad)
    validation["maximumBodyTiltRad"] = max(
        float(validation["maximumBodyTiltRad"]),
        float(body_tilt_rad),
    )
    self_collision_margin = info.get("minimumSelfCollisionMarginM")
    if self_collision_margin is not None:
        previous_margin = validation["minimumSelfCollisionMarginM"]
        validation["minimumSelfCollisionMarginM"] = (
            float(self_collision_margin)
            if previous_margin is None
            else min(float(previous_margin), float(self_collision_margin))
        )

    if planar_target_speed > 1e-9:
        validation["planarCommandSteps"] += 1
        validation["planarTargetDistanceM"] += planar_target_speed * control_dt
        validation["planarDirectedProgressM"] += float(
            info["commandedProgressDeltaM"]
        )
        validation["planarRootPathM"] += root_step_distance
        validation["maximumCrossTrackM"] = max(
            float(validation["maximumCrossTrackM"]),
            float(info["lateralDisplacement"]),
        )
    if yaw_target_rate > 1e-9:
        validation["yawCommandSteps"] += 1
        validation["yawTargetAngleRad"] += yaw_target_rate * control_dt
        validation["yawDirectedProgressRad"] += float(
            np.sign(float(target[2])) * float(measured[2]) * control_dt
        )
    if planar_target_speed <= 1e-9 and yaw_target_rate <= 1e-9:
        validation["stopSteps"] += 1
        validation["stopRootPathM"] += root_step_distance
        validation["stopAbsoluteYawMotionRad"] += (
            abs(float(measured[2])) * control_dt
        )

    mission_transition = info.get("missionTransition")
    if isinstance(mission_transition, dict):
        from_phase = str(mission_transition.get("from"))
        is_response_transition = (
            from_phase != str(validation["_initialMissionPhase"])
        )
        if is_response_transition:
            validation["transitionCount"] += 1
        settling_enforced = (
            is_response_transition
            and info.get("missionIntent") not in ("disturbance", "recover")
        )
        if settling_enforced:
            terminal = np.mean(
                np.asarray(transition_window, dtype=np.float64),
                axis=0,
            )
            planar_terminal_error = float(
                np.linalg.norm(terminal[:2] - target[:2])
            )
            yaw_terminal_error = abs(float(terminal[2] - target[2]))
            validation["enforcedTransitionCount"] += 1
            if planar_target_speed > 1e-9:
                validation[
                    "maximumCommandedPlanarCrossTrackM"
                ] = max(
                    float(
                        validation[
                            "maximumCommandedPlanarCrossTrackM"
                        ]
                    ),
                    float(info["lateralDisplacement"]),
                )
            validation[
                "maximumTransitionTerminalPlanarTrackingError"
            ] = max(
                float(
                    validation[
                        "maximumTransitionTerminalPlanarTrackingError"
                    ]
                ),
                planar_terminal_error,
            )
            validation[
                "maximumTransitionTerminalYawRateTrackingError"
            ] = max(
                float(
                    validation[
                        "maximumTransitionTerminalYawRateTrackingError"
                    ]
                ),
                yaw_terminal_error,
            )
            if from_phase in {"decelerate", "crawl"}:
                validation[
                    "maximumDecelerationTerminalPlanarTrackingError"
                ] = max(
                    float(
                        validation[
                            "maximumDecelerationTerminalPlanarTrackingError"
                        ]
                    ),
                    planar_terminal_error,
                )

    running_phase = validation["physicalRunningPhases"].get(
        str(info.get("missionPhase"))
    )
    if running_phase is not None:
        running_phase["sampleCount"] += 1
        airborne = info.get("allFeetAirborne")
        if airborne is not None:
            running_phase["evidenceSampleCount"] += 1
        if airborne is True:
            running_phase["airborneSampleCount"] += 1
            running_phase["currentAirborneSteps"] += 1
            running_phase["currentAirborneDurationSeconds"] += control_dt
            running_phase["maximumAirborneSteps"] = max(
                int(running_phase["maximumAirborneSteps"]),
                int(running_phase["currentAirborneSteps"]),
            )
            running_phase["maximumAirborneDurationSeconds"] = max(
                float(running_phase["maximumAirborneDurationSeconds"]),
                float(running_phase["currentAirborneDurationSeconds"]),
            )
        else:
            running_phase["currentAirborneSteps"] = 0
            running_phase["currentAirborneDurationSeconds"] = 0.0

    quality = info.get("motionQuality", {})
    for feature in QUALITY_REWARD_FEATURES.values():
        validation["qualitySums"][feature] += float(quality.get(feature, 0.0))


def finalize_curriculum_validation_sample(sample: dict[str, Any]) -> None:
    """Publish normalized, comparable evidence for one frozen-policy episode."""
    validation = sample["curriculumValidation"]
    steps = max(int(validation["steps"]), 1)
    planar_target = float(validation["planarTargetDistanceM"])
    yaw_target = float(validation["yawTargetAngleRad"])
    planar_path = float(validation["planarRootPathM"])
    task_progress_components = []
    planar_progress_ratio = (
        float(validation["planarDirectedProgressM"]) / planar_target
        if planar_target > 1e-9
        else None
    )
    yaw_progress_ratio = (
        float(validation["yawDirectedProgressRad"]) / yaw_target
        if yaw_target > 1e-9
        else None
    )
    if planar_progress_ratio is not None:
        task_progress_components.append(planar_progress_ratio)
    if yaw_progress_ratio is not None:
        task_progress_components.append(yaw_progress_ratio)
    running_phases = validation["physicalRunningPhases"]
    running_durations = [
        float(phase["maximumAirborneDurationSeconds"])
        for phase in running_phases.values()
    ]
    validation.update({
        "survivalRate": float(validation["healthySteps"]) / steps,
        "planarProgressRatio": planar_progress_ratio,
        "yawProgressRatio": yaw_progress_ratio,
        "taskProgressRatio": (
            float(np.mean(task_progress_components))
            if task_progress_components
            else 0.0
        ),
        "directedPathEfficiency": (
            float(validation["planarDirectedProgressM"]) / planar_path
            if planar_path > 1e-9
            else None
        ),
        "meanVelocityError": float(validation["velocityErrorSum"]) / steps,
        "meanBodyTiltRad": float(validation["bodyTiltSumRad"]) / steps,
        "physicalRunningPhaseCount": len(running_phases),
        "physicalRunningEvidenceAvailable": bool(
            running_phases
            and all(
                int(phase["sampleCount"]) > 0
                and int(phase["evidenceSampleCount"])
                == int(phase["sampleCount"])
                for phase in running_phases.values()
            )
        ),
        "physicalRunningAirbornePhaseCount": sum(
            int(int(phase["maximumAirborneSteps"]) > 0)
            for phase in running_phases.values()
        ),
        "minimumPhysicalRunningMaximumAirborneDurationSeconds": (
            min(running_durations) if running_durations else 0.0
        ),
        "maximumPhysicalRunningMaximumAirborneDurationSeconds": (
            max(running_durations) if running_durations else 0.0
        ),
        "qualityMeans": {
            feature: float(total) / steps
            for feature, total in validation["qualitySums"].items()
        },
    })
    validation.pop("_transitionWindowPhase", None)
    validation.pop("_transitionWindow", None)
    validation.pop("_transitionAveragingSteps", None)
    validation.pop("_initialMissionPhase", None)


def quality_reward_penalty(info: dict[str, Any], weights: dict[str, Any] | None) -> tuple[float, dict[str, float]]:
    quality = info.get("motionQuality", {})
    terms = {
        name: float((weights or {}).get(name, 0.0)) * float(quality.get(feature, 0.0)) / reference
        for name, reference in QUALITY_REWARD_REFERENCES.items()
        for feature in [QUALITY_REWARD_FEATURES[name]]
    }
    clearance = (weights or {}).get("selfCollisionClearance")
    margin = info.get("minimumSelfCollisionMarginM")
    if clearance is not None and margin is not None:
        minimum_margin = float(clearance["minimumMarginM"])
        signed_margin = float(margin)
        terms["selfCollisionClearance"] = (
            float(clearance["weight"])
            * max(0.0, minimum_margin - signed_margin)
            / minimum_margin
            + float(clearance.get("penetrationWeight", 0.0))
            * max(0.0, -signed_margin)
            / minimum_margin
        )
    else:
        terms["selfCollisionClearance"] = 0.0
    return float(sum(terms.values())), terms


def mission_reward_bonus(
    info: dict[str, Any],
    weights: dict[str, Any] | None,
    actor_authority: float,
) -> tuple[float, dict[str, float]]:
    terms = {
        "commandProgress": 0.0,
        "velocityTracking": 0.0,
        "decelerationTracking": 0.0,
        "transitionTracking": 0.0,
        "yawTracking": 0.0,
        "crossTrackPenalty": 0.0,
        "bodyTiltPenalty": 0.0,
        "stopStability": 0.0,
        "airborneRunning": 0.0,
        "recoverySuccess": 0.0,
        "recoveryRelapsePenalty": 0.0,
        "phaseTimeoutPenalty": 0.0,
        "timeoutFreeCompletion": 0.0,
    }
    if not weights:
        return 0.0, terms
    if actor_authority > 0.0:
        target = np.asarray(
            info.get(
                "motionReference",
                info.get("motionCommand", np.zeros(3)),
            ),
            dtype=np.float64,
        )
        target_speed = float(np.linalg.norm(target[:2]))
        intent = info.get("missionIntent")
        mission_phase = str(info.get("missionPhase") or "")
        planar_velocity_error = float(
            info.get("planarVelocityError", 0.0)
        )
        yaw_rate_error = float(info.get("yawRateError", 0.0))
        lateral_displacement = float(
            info.get("lateralDisplacement", 0.0)
        )
        body_tilt_rad = float(info.get("bodyTiltRad", 0.0))
        terms["yawTracking"] = float(
            weights.get("yawTracking", 0.0)
        ) * float(np.exp(-20.0 * yaw_rate_error * yaw_rate_error))
        terms["crossTrackPenalty"] = -float(
            weights.get("crossTrackPenalty", 0.0)
        ) * float(
            np.clip((lateral_displacement / 0.08) ** 2, 0.0, 4.0)
        )
        terms["bodyTiltPenalty"] = -float(
            weights.get("bodyTiltPenalty", 0.0)
        ) * float(np.clip((body_tilt_rad / 0.35) ** 2, 0.0, 4.0))
        if mission_phase in {"decelerate", "crawl"}:
            terms["decelerationTracking"] = float(
                weights.get("decelerationTracking", 0.0)
            ) * float(
                np.exp(
                    -200.0
                    * planar_velocity_error
                    * planar_velocity_error
                )
            )
        if target_speed > 1e-9 and intent not in ("disturbance", "recover", "stop"):
            terms["commandProgress"] = float(weights.get("commandProgress", 0.0)) * float(info.get("normalizedProgressRate", 0.0))
            velocity_error = float(info.get("velocityError", 0.0))
            terms["velocityTracking"] = float(weights.get("velocityTracking", 0.0)) * float(np.exp(-10.0 * velocity_error * velocity_error))
            airborne_running = weights.get("airborneRunning")
            if (
                isinstance(airborne_running, dict)
                and target_speed
                >= float(airborne_running["minimumCommandSpeedMps"])
                and info.get("allFeetAirborne") is True
            ):
                terms["airborneRunning"] = (
                    float(airborne_running["weight"])
                    * float(np.exp(-10.0 * velocity_error * velocity_error))
                    * float(np.clip(info.get("upright", 0.0), 0.0, 1.0))
                )
        elif (
            abs(float(target[2])) > 1e-9
            and intent not in ("disturbance", "recover", "stop")
        ):
            velocity_error = float(info.get("velocityError", 0.0))
            terms["velocityTracking"] = float(
                weights.get("velocityTracking", 0.0)
            ) * float(np.exp(-10.0 * velocity_error * velocity_error))
        elif intent not in ("disturbance", "recover"):
            velocity_error = float(info.get("velocityError", 0.0))
            terms["stopStability"] = float(weights.get("stopStability", 0.0)) * float(np.exp(-10.0 * velocity_error * velocity_error))
    if info.get("recoveryRelapseEntered") is True:
        terms["recoveryRelapsePenalty"] = -float(weights.get("recoveryRelapsePenalty", 0.0))
    transition = info.get("missionTransition")
    if isinstance(transition, dict):
        if (
            actor_authority > 0.0
            and str(transition.get("from")) in {"decelerate", "crawl"}
        ):
            terms["transitionTracking"] = float(
                weights.get("transitionTracking", 0.0)
            ) * float(
                np.exp(
                    -200.0
                    * float(info.get("planarVelocityError", 0.0))
                    * float(info.get("planarVelocityError", 0.0))
                )
            )
        if transition.get("condition") == "recovery-stable" and transition.get("conditionMet") is True:
            terms["recoverySuccess"] = float(weights.get("recoverySuccess", 0.0))
        if transition.get("timedOut") is True:
            terms["phaseTimeoutPenalty"] = -float(weights.get("phaseTimeoutPenalty", 0.0))
        if (
            transition.get("to") is None
            and info.get("missionCompleted") is True
            and int(info.get("missionPhaseTimeoutCount", 0)) == 0
        ):
            terms["timeoutFreeCompletion"] = float(weights.get("timeoutFreeCompletion", 0.0))
    return float(sum(terms.values())), terms


def recovery_reward_bonus(
    info: dict[str, Any],
    telemetry: dict[str, Any] | None,
    weights: dict[str, Any] | None,
    actor_authority: float,
) -> tuple[float, dict[str, float]]:
    terms = {
        "upright": 0.0,
        "height": 0.0,
        "stillness": 0.0,
        "support": 0.0,
        "tiltEscape": 0.0,
        "taskTargetProgress": 0.0,
        "taskTargetEntry": 0.0,
    }
    allowed_modes = (
        weights.get("allowedProgramModes", ["recovery"])
        if weights
        else ["recovery"]
    )
    if (
        not weights
        or actor_authority <= 0.0
        or not isinstance(telemetry, dict)
        or telemetry.get("mode") not in allowed_modes
    ):
        return 0.0, terms
    values = {
        "tilt": telemetry.get("bodyTiltRad"),
        "height": info.get("height"),
        "linearSpeed": info.get("baseLinearSpeedMps"),
        "angularSpeed": info.get("baseAngularSpeedRadPerSec"),
        "supportFeet": telemetry.get("supportFeet"),
    }
    if any(
        isinstance(value, bool)
        or not isinstance(value, (int, float))
        or not np.isfinite(float(value))
        for value in values.values()
    ):
        return 0.0, terms
    tilt = float(values["tilt"])
    height = float(values["height"])
    linear_speed = float(values["linearSpeed"])
    angular_speed = float(values["angularSpeed"])
    support_feet = float(values["supportFeet"])
    terms["upright"] = float(weights.get("upright", 0.0)) * float(
        np.exp(-8.0 * tilt * tilt)
    )
    terms["tiltEscape"] = float(weights.get("tiltEscape", 0.0)) * float(
        np.clip((np.pi - tilt) / np.pi, 0.0, 1.0)
    )
    terms["height"] = float(weights.get("height", 0.0)) * float(
        np.clip((height - 0.05) / (0.32 - 0.05), 0.0, 1.0)
    )
    stillness_maximum_tilt = float(
        weights.get("stillnessMaximumTiltRad", np.pi)
    )
    if tilt <= stillness_maximum_tilt:
        terms["stillness"] = float(weights.get("stillness", 0.0)) * float(
            1.0
            / (
                1.0
                + 2.0 * linear_speed * linear_speed
                + 2.0 * angular_speed * angular_speed
            )
        )
    terms["support"] = float(weights.get("support", 0.0)) * float(
        np.clip(support_feet / 4.0, 0.0, 1.0)
    )
    terms["taskTargetProgress"] = float(
        weights.get("taskTargetProgress", 0.0)
    ) * float(np.clip(info.get("recoveryTargetProgress", 0.0), 0.0, 1.0))
    # The gate is evaluated before this action and the Task target afterward.
    # This therefore credits only an actor-authorized action that causally enters
    # the authored target. The next step fails closed because target-satisfied is
    # a Runtime authority predicate, preventing target-occupancy reward farming.
    if info.get("recoveryTargetSatisfied") is True:
        terms["taskTargetEntry"] = float(weights.get("taskTargetEntry", 0.0))
    return float(sum(terms.values())), terms


def normalize_masked_advantages(
    advantages: np.ndarray, policy_masks: np.ndarray
) -> np.ndarray:
    normalized = np.zeros_like(advantages, dtype=np.float32)
    active = policy_masks > 0.0
    if not np.any(active):
        return normalized
    active_advantages = advantages[active]
    normalized[active] = (
        active_advantages - active_advantages.mean()
    ) / (active_advantages.std() + 1e-8)
    return normalized


def masked_mean(values: torch.Tensor, masks: torch.Tensor) -> torch.Tensor:
    denominator = masks.sum()
    if float(denominator.detach().item()) <= 0.0:
        return values.sum() * 0.0
    return (values * masks).sum() / denominator


def diagonal_gaussian_reverse_kl(
    reference_mean: torch.Tensor,
    reference_log_std: torch.Tensor,
    current_mean: torch.Tensor,
    current_log_std: torch.Tensor,
) -> torch.Tensor:
    """KL(reference || current) for each sample of a diagonal Gaussian."""
    reference_variance = torch.exp(2.0 * reference_log_std)
    current_variance = torch.exp(2.0 * current_log_std)
    return (
        current_log_std
        - reference_log_std
        + (
            reference_variance
            + torch.square(reference_mean - current_mean)
        )
        / (2.0 * current_variance)
        - 0.5
    ).mean(dim=-1)


def structured_differences(
    left: Any,
    right: Any,
    path: str = "$",
    limit: int = 8,
) -> list[str]:
    differences: list[str] = []
    if isinstance(left, dict) and isinstance(right, dict):
        for key in sorted(set(left) | set(right)):
            if len(differences) >= limit:
                break
            if key not in left:
                differences.append(f"{path}.{key}: missing in parent")
            elif key not in right:
                differences.append(f"{path}.{key}: missing in trainer")
            else:
                differences.extend(structured_differences(
                    left[key],
                    right[key],
                    f"{path}.{key}",
                    limit - len(differences),
                ))
    elif isinstance(left, list) and isinstance(right, list):
        if len(left) != len(right):
            differences.append(
                f"{path}: length parent={len(left)} trainer={len(right)}"
            )
        else:
            for index, (left_item, right_item) in enumerate(zip(left, right)):
                if len(differences) >= limit:
                    break
                differences.extend(structured_differences(
                    left_item,
                    right_item,
                    f"{path}[{index}]",
                    limit - len(differences),
                ))
    elif (
        type(left) is not type(right)
        and not (
            isinstance(left, (int, float))
            and not isinstance(left, bool)
            and isinstance(right, (int, float))
            and not isinstance(right, bool)
        )
    ) or left != right:
        differences.append(f"{path}: parent={left!r} trainer={right!r}")
    return differences[:limit]


@dataclass(frozen=True)
class BilateralSymmetry:
    """A declared involution over one compiled Observation/Action ABI."""

    contract: dict[str, Any]
    observation_permutation: np.ndarray
    observation_signs: np.ndarray
    action_permutation: np.ndarray
    action_signs: np.ndarray

    def mirror_observation(self, value: np.ndarray) -> np.ndarray:
        array = np.asarray(value)
        return array[..., self.observation_permutation] * self.observation_signs

    def mirror_action(self, value: np.ndarray) -> np.ndarray:
        array = np.asarray(value)
        return array[..., self.action_permutation] * self.action_signs

    def mirror_action_tensor(self, value: torch.Tensor) -> torch.Tensor:
        permutation = torch.as_tensor(
            self.action_permutation, dtype=torch.long, device=value.device
        )
        signs = torch.as_tensor(
            self.action_signs, dtype=value.dtype, device=value.device
        )
        return value.index_select(-1, permutation) * signs


def _expand_symmetry_transform(
    size: int,
    definition: dict[str, Any],
    label: str,
) -> tuple[np.ndarray, np.ndarray]:
    block_size = int(definition.get("blockSize", size))
    if block_size <= 0 or size % block_size != 0:
        raise RuntimeError(
            f"Bilateral symmetry {label} blockSize must divide channel size {size}"
        )
    permutation = np.asarray(definition.get("permutation"), dtype=np.int64)
    signs = np.asarray(definition.get("signs"), dtype=np.float64)
    if permutation.shape != (block_size,) or signs.shape != (block_size,):
        raise RuntimeError(
            f"Bilateral symmetry {label} requires {block_size} permutation and sign entries"
        )
    if sorted(permutation.tolist()) != list(range(block_size)):
        raise RuntimeError(
            f"Bilateral symmetry {label} permutation must contain each block index once"
        )
    if not np.all(np.isin(signs, (-1.0, 1.0))):
        raise RuntimeError(
            f"Bilateral symmetry {label} signs must contain only -1 or 1"
        )
    if not np.array_equal(permutation[permutation], np.arange(block_size)):
        raise RuntimeError(
            f"Bilateral symmetry {label} permutation must be an involution"
        )
    if not np.allclose(signs * signs[permutation], 1.0):
        raise RuntimeError(
            f"Bilateral symmetry {label} signs must invert back to identity"
        )
    blocks = size // block_size
    expanded_permutation = np.concatenate(
        [permutation + block * block_size for block in range(blocks)]
    )
    expanded_signs = np.tile(signs, blocks)
    return expanded_permutation, expanded_signs


def compile_bilateral_symmetry(
    definition: dict[str, Any] | None,
    observation_contract: dict[str, Any],
    action_size: int,
) -> BilateralSymmetry | None:
    """Validate a robot-authored reflection against the exact compiled ABI."""
    if definition is None:
        return None
    if definition.get("kind") != "lateral-reflection-v1":
        raise RuntimeError("Unsupported bilateral symmetry kind")
    coefficient = float(definition.get("policyConsistencyCoefficient", 0.0))
    if not np.isfinite(coefficient) or coefficient <= 0.0:
        raise RuntimeError(
            "Bilateral symmetry policyConsistencyCoefficient must be positive"
        )
    transforms = definition.get("observationTransforms")
    identities = definition.get("identityObservationChannels")
    if not isinstance(transforms, dict) or not isinstance(identities, list):
        raise RuntimeError(
            "Bilateral symmetry requires observationTransforms and identityObservationChannels"
        )
    channels = observation_contract["channels"]
    channel_names = [str(channel["name"]) for channel in channels]
    declared_names = set(map(str, transforms)) | set(map(str, identities))
    if declared_names != set(channel_names):
        missing = sorted(set(channel_names) - declared_names)
        unknown = sorted(declared_names - set(channel_names))
        raise RuntimeError(
            "Bilateral symmetry must classify every Observation channel exactly "
            f"(missing={missing}, unknown={unknown})"
        )
    overlap = set(map(str, transforms)) & set(map(str, identities))
    if overlap:
        raise RuntimeError(
            f"Bilateral symmetry channels cannot be transformed and identity: {sorted(overlap)}"
        )
    observation_size = int(observation_contract["size"])
    observation_permutation = np.arange(observation_size, dtype=np.int64)
    observation_signs = np.ones(observation_size, dtype=np.float64)
    offset = 0
    for channel in channels:
        name = str(channel["name"])
        size = int(channel["size"])
        if name in transforms:
            permutation, signs = _expand_symmetry_transform(
                size, transforms[name], f"Observation channel '{name}'"
            )
            observation_permutation[offset : offset + size] = (
                offset + permutation
            )
            observation_signs[offset : offset + size] = signs
        offset += size
    action_definition = definition.get("actionTransform")
    if not isinstance(action_definition, dict):
        raise RuntimeError("Bilateral symmetry requires an actionTransform")
    action_permutation, action_signs = _expand_symmetry_transform(
        action_size, action_definition, "Action"
    )
    canonical_contract = deepcopy(definition)
    canonical_contract["identityObservationChannels"] = [
        name for name in channel_names if name in set(map(str, identities))
    ]
    canonical_contract["observationSize"] = observation_size
    canonical_contract["actionSize"] = action_size
    canonical_contract["validatedInvolution"] = True
    return BilateralSymmetry(
        contract=canonical_contract,
        observation_permutation=observation_permutation,
        observation_signs=observation_signs,
        action_permutation=action_permutation,
        action_signs=action_signs,
    )


class RunningNormalizer:
    def __init__(
        self,
        size: int,
        identity_indices: np.ndarray | None = None,
    ):
        self.count = 1e-4
        self.mean = np.zeros(size, dtype=np.float64)
        self.m2 = np.ones(size, dtype=np.float64) * 1e-4
        self.identity_indices = (
            np.asarray(identity_indices, dtype=np.int64)
            if identity_indices is not None
            else np.asarray([], dtype=np.int64)
        )
        if (
            self.identity_indices.ndim != 1
            or np.any(self.identity_indices < 0)
            or np.any(self.identity_indices >= size)
            or len(np.unique(self.identity_indices))
            != len(self.identity_indices)
        ):
            raise RuntimeError("Normalizer identity indices violate Observation ABI")
        self._restore_identity_channels()

    @property
    def variance(self) -> np.ndarray: return np.maximum(self.m2 / self.count, 1e-6)

    def _restore_identity_channels(self) -> None:
        if self.identity_indices.size == 0:
            return
        self.mean[self.identity_indices] = 0.0
        self.m2[self.identity_indices] = self.count

    def update(self, value: np.ndarray) -> None:
        self.count += 1.0
        delta = value - self.mean
        self.mean += delta / self.count
        self.m2 += delta * (value - self.mean)
        self._restore_identity_channels()

    def normalize(self, value: np.ndarray) -> np.ndarray: return ((value - self.mean) / np.sqrt(self.variance + 1e-8)).astype(np.float32)


def effective_action_transform(base: dict[str, Any] | None, config: dict[str, Any]) -> dict[str, Any] | None:
    transform = deepcopy(base)
    if "residualScale" in config:
        if transform is None:
            raise RuntimeError("Training residualScale requires a Trainer action transform")
        if (
            transform.get("kind")
            == "program-controller-parameter-residual"
        ):
            raise RuntimeError(
                "Parameter residual authority is declared per named parameter; "
                "Training residualScale is not supported"
            )
        transform["residualScale"] = float(config["residualScale"])
        transform.pop("residualScaleByAction", None)
    return transform


def apply_program_residual_training_action(
    transform: dict[str, Any],
    program_prior: Controller,
    raw_action: np.ndarray,
    observation: dict[str, np.ndarray],
    time_seconds: float,
    previous_gate_scale: float,
    elapsed_seconds: float,
    runtime_state: dict[str, float],
    previous_applied_residual: np.ndarray | None = None,
) -> tuple[np.ndarray, float, dict[str, Any] | None, np.ndarray]:
    """Execute one typed Program residual without bypassing Program structure."""
    runtime_state_setter = getattr(
        program_prior, "set_runtime_state", None
    )
    if callable(runtime_state_setter):
        runtime_state_setter(runtime_state)
    parameter_residual = (
        transform.get("kind")
        == "program-controller-parameter-residual"
    )
    if parameter_residual:
        gate_scale, _ = advance_program_residual_gate_scale(
            transform,
            program_prior,
            observation,
            previous_gate_scale,
            elapsed_seconds,
            runtime_state,
        )
        applied = apply_program_parameter_residual(
            transform,
            program_prior,
            raw_action,
            gate_scale,
            previous_applied_residual,
            elapsed_seconds,
        )
        action = program_prior.act(observation, time_seconds)
    else:
        action = program_prior.act(observation, time_seconds)
        gate_scale, _ = advance_program_residual_gate_scale(
            transform,
            program_prior,
            observation,
            previous_gate_scale,
            elapsed_seconds,
            runtime_state,
        )
        applied = (
            gate_scale
            * program_residual_scale_vector(transform, raw_action.size)
            * raw_action
        )
        action = action + applied
    telemetry_provider = getattr(program_prior, "telemetry", None)
    telemetry = (
        telemetry_provider()
        if callable(telemetry_provider)
        else None
    )
    if not isinstance(telemetry, dict):
        telemetry = None
    return action, gate_scale, telemetry, applied


def warmup_program_prior_to_mission_phase(
    environment: RobotEnvironment,
    program_prior: Controller,
    observation: dict[str, np.ndarray],
    target_phase: str,
    lows: np.ndarray,
    highs: np.ndarray,
) -> tuple[dict[str, np.ndarray], int]:
    """Reach one causal Mission event under the unmodified Program prior.

    Warmup advances the complete plant, Task state machine, Program state, and
    disturbance clock. It contributes no learning transitions. Deterministic
    checkpoint probes deliberately do not call this helper and still replay
    the full Mission from reset.
    """
    phase_ids = {
        str(phase["id"])
        for phase in environment.task.get("missionPhases", [])
    }
    if target_phase not in phase_ids:
        raise RuntimeError(
            f"Event-centered Training names unknown Mission phase "
            f"'{target_phase}'"
        )
    maximum_steps = max(
        1,
        int(
            np.ceil(
                float(environment.task["durationSeconds"])
                / environment.control_dt
            )
        ),
    )
    warmup_steps = 0
    while True:
        phase = environment.mission_phase()
        if phase is not None and str(phase["id"]) == target_phase:
            return observation, warmup_steps
        if warmup_steps >= maximum_steps:
            raise RuntimeError(
                f"Event-centered Training could not reach Mission phase "
                f"'{target_phase}'"
            )
        runtime_state_setter = getattr(
            program_prior, "set_runtime_state", None
        )
        if callable(runtime_state_setter):
            runtime_state_setter(environment.runtime_state())
        action = program_prior.act(
            {name: value.copy() for name, value in observation.items()},
            float(environment.data.time),
        )
        telemetry_provider = getattr(program_prior, "telemetry", None)
        telemetry = (
            telemetry_provider()
            if callable(telemetry_provider)
            else None
        )
        result = environment.step(
            np.clip(action, lows, highs),
            motion_reference=controller_motion_reference(telemetry),
        )
        observation = result.observation
        warmup_steps += 1
        if result.terminated or result.truncated:
            raise RuntimeError(
                f"Event-centered Training episode ended before Mission "
                f"phase '{target_phase}'"
            )


def select_curriculum_index(
    weights: np.ndarray,
    completed_steps: np.ndarray,
    rng: np.random.Generator,
    sampling: str,
) -> int:
    if sampling == "episode-probability":
        return int(rng.choice(len(weights), p=weights))
    if sampling != "step-share":
        raise RuntimeError(f"Unsupported curriculum sampling '{sampling}'")
    total = float(completed_steps.sum())
    if total <= 0.0:
        return int(rng.choice(len(weights), p=weights))
    deficits = weights * total - completed_steps
    maximum = float(deficits.max())
    tied = np.flatnonzero(np.isclose(deficits, maximum, rtol=0.0, atol=1e-9))
    if tied.size == 1:
        return int(tied[0])
    tied_weights = weights[tied] / weights[tied].sum()
    return int(rng.choice(tied, p=tied_weights))


def select_progression_index(
    progression: list[dict[str, Any]], completed_steps: int
) -> int:
    for index, stage in enumerate(progression):
        if completed_steps < int(stage["untilStep"]):
            return index
    return len(progression) - 1


def mission_prefix_end_seconds(task: dict[str, Any], through_phase: str) -> float:
    if int(task.get("version", 0)) != 7:
        raise RuntimeError("Mission progression requires an integrated Mission Task")
    phases = task["missionPhases"]
    for index, phase in enumerate(phases):
        if phase["id"] != through_phase:
            continue
        if index + 1 < len(phases):
            return float(phases[index + 1]["atSeconds"])
        return float(task["durationSeconds"])
    raise RuntimeError(f"Mission progression names unknown phase '{through_phase}'")


def mission_progression_episode_limit(
    task: dict[str, Any],
    through_phase: str,
) -> dict[str, Any]:
    version = int(task.get("version", 0))
    if version == 7:
        return {"episodeEndSeconds": mission_prefix_end_seconds(task, through_phase)}
    if version == 8:
        if through_phase not in {str(phase["id"]) for phase in task["missionPhases"]}:
            raise RuntimeError(f"Mission progression names unknown phase '{through_phase}'")
        return {
            "episodeEndSeconds": float(task["durationSeconds"]),
            "episodeEndPhase": through_phase,
        }
    raise RuntimeError("Mission progression requires an integrated Mission Task")


def run_deterministic_mission_probe(
    *,
    request: dict[str, Any],
    curriculum: list[dict[str, Any]],
    network: PolicyNetwork,
    normalizer: RunningNormalizer,
    action_transform: dict[str, Any] | None,
    residual_scale_vector: np.ndarray | None,
    lows: np.ndarray,
    highs: np.ndarray,
    seed: int,
    actor_execution: dict[str, Any] | None = None,
    policy_observation_contract: dict[str, Any] | None = None,
    probes_per_scenario: int = 1,
    active_observation_sink: list[np.ndarray] | None = None,
    active_reference_sink: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Replay each Mission stage and Scenario with the frozen actor mean.

    Probe steps are evaluation-only: they neither update the normalizer/network
    nor consume the declared Training budget.
    """
    samples: list[dict[str, Any]] = []
    probe_index = 0
    maximum_absolute_raw_actor_mean = 0.0
    execution = policy_actor_execution_contract(actor_execution)
    actor_period_steps = int(execution["periodSteps"])
    total_actor_inference_count = 0
    total_actor_held_step_count = 0
    network.eval()
    for curriculum_index, entry in enumerate(curriculum):
        for scenario in entry["scenarios"]:
            for probe_repeat in range(probes_per_scenario):
                probe_index += 1
                environment_seed = seed + 30_000_000 + probe_index
                domain_seed = seed + 40_000_000 + probe_index
                effective_domain_profile = (
                    entry.get("domainProfile") or request.get("domainProfile")
                )
                domain_sample = sample_domain_profile(
                    effective_domain_profile, domain_seed
                )
                sample = mission_outcome_sample(
                    episode=probe_index,
                    curriculum_index=curriculum_index,
                    entry=entry,
                    scenario=scenario,
                    environment_seed=environment_seed,
                    domain_seed=domain_seed,
                    domain_profile=effective_domain_profile,
                    domain_profile_hash=entry.get("domainProfileHash")
                    or request.get("domainProfileHash"),
                    domain_sample=domain_sample,
                    global_step_start=None,
                    transition_objective=request.get(
                        "promotionObjective"
                    ),
                )
                sample["probeRepeat"] = probe_repeat
                environment = RobotEnvironment(
                    Path(request["modelPath"]),
                    request["compiled"],
                    entry["task"],
                    scenario,
                    environment_seed,
                    domain_sample,
                    entry.get("episodeEndSeconds"),
                    entry.get("episodeEndPhase"),
                )
                program_prior: Controller | None = None
                if is_program_controller_residual(action_transform):
                    program_prior = load_program_controller(
                        Path(request["priorControllerRoot"]),
                        request["priorController"],
                        compiled_mujoco_runtime_context(
                            Path(request["modelPath"]),
                            request["compiled"],
                        ),
                    )
                    program_prior.reset(environment_seed)
                observation_map = environment.reset()
                observation = policy_observation_vector(
                    observation_map,
                    request["compiled"]["observationContract"]["channels"],
                    program_prior,
                    policy_observation_contract,
                )
                previous_target_satisfied = environment.recovery_target_satisfied()
                residual_gate_scale_state = 0.0
                previous_applied_residual_state: (
                    np.ndarray | None
                ) = None
                actor_step = 0
                raw_action: np.ndarray | None = None
                actor_inference_count = 0
                actor_held_step_count = 0
                while True:
                    normalized = normalizer.normalize(observation)
                    actor_due = actor_step % actor_period_steps == 0
                    if actor_due:
                        with torch.no_grad():
                            mean, _, _ = network(
                                torch.from_numpy(normalized).unsqueeze(0)
                            )
                        raw_action = mean[0].numpy().copy()
                        actor_inference_count += 1
                        total_actor_inference_count += 1
                        maximum_absolute_raw_actor_mean = max(
                            maximum_absolute_raw_actor_mean,
                            float(np.max(np.abs(raw_action))),
                        )
                    elif raw_action is None:
                        raise RuntimeError(
                            "Deterministic actor hold has no step-zero "
                            "inference result"
                        )
                    else:
                        actor_held_step_count += 1
                        total_actor_held_step_count += 1
                    reference_gate_scale = 1.0
                    prior_telemetry: dict[str, Any] | None = None
                    if is_program_controller_residual(action_transform):
                        if program_prior is None or residual_scale_vector is None:
                            raise RuntimeError(
                                "Program residual deterministic probe has no prior"
                            )
                        (
                            transformed,
                            residual_gate_scale,
                            prior_telemetry,
                            applied_residual,
                        ) = apply_program_residual_training_action(
                            action_transform,
                            program_prior,
                            raw_action,
                            observation_map,
                            float(environment.data.time),
                            residual_gate_scale_state,
                            environment.control_dt,
                            environment.runtime_state(),
                            previous_applied_residual_state,
                        )
                        residual_gate_scale_state = residual_gate_scale
                        previous_applied_residual_state = (
                            applied_residual.copy()
                        )
                        reference_gate_scale = residual_gate_scale
                        actor_authority = residual_gate_scale * float(
                            np.max(residual_scale_vector)
                        )
                    else:
                        transformed = transform_policy_action(
                            raw_action,
                            observation_map,
                            action_transform,
                            float(environment.data.time),
                        )
                        actor_authority = 1.0
                    if (
                        active_observation_sink is not None
                        and actor_authority > 0.0
                        and actor_due
                    ):
                        active_observation_sink.append(normalized.copy())
                    result = environment.step(
                        np.clip(transformed, lows, highs),
                        motion_reference=controller_motion_reference(
                            prior_telemetry
                        ),
                    )
                    if (
                        active_reference_sink is not None
                        and actor_authority > 0.0
                        and actor_due
                    ):
                        active_reference_sink.append({
                            "observation": observation.copy(),
                            "gateScale": float(reference_gate_scale),
                            "curriculum": str(entry["id"]),
                            "scenario": str(scenario["id"]),
                            "completeMissionStage": bool(
                                sample.get("completeMissionStage")
                            ),
                            "missionPhase": result.info.get("missionPhase"),
                        })
                    sample["steps"] += 1
                    sample["activePolicySteps"] += int(actor_authority > 0.0)
                    sample["actorAuthoritySum"] += actor_authority
                    actor_step += 1
                    record_curriculum_validation_step(
                        sample,
                        result.info,
                        body_tilt_rad=environment.body_tilt(),
                        control_dt=environment.control_dt,
                        terminated=result.terminated,
                    )
                    previous_target_satisfied = record_mission_outcome_step(
                        sample,
                        result.info,
                        actor_authority,
                        previous_target_satisfied,
                        time_seconds=float(environment.data.time),
                        program_telemetry=prior_telemetry,
                    )
                    observation_map = result.observation
                    observation = policy_observation_vector(
                        observation_map,
                        request["compiled"]["observationContract"]["channels"],
                        program_prior,
                        policy_observation_contract,
                    )
                    if result.terminated or result.truncated:
                        sample["completed"] = True
                        sample["observedDurationSeconds"] = float(
                            environment.data.time
                        )
                        sample["missionCompleted"] = bool(
                            environment.mission_completed
                        )
                        sample["missionPrefixCompleted"] = bool(
                            environment.mission_prefix_completed
                        )
                        break
                sample["actorInferenceCount"] = actor_inference_count
                sample["actorHeldStepCount"] = actor_held_step_count
                finalize_curriculum_validation_sample(sample)
                samples.append(sample)
    return {
        "actionMode": "deterministic-actor-mean",
        "actorExecution": execution,
        "actorInferenceCount": total_actor_inference_count,
        "actorHeldStepCount": total_actor_held_step_count,
        "trainingBudgetCharged": False,
        "maximumAbsoluteRawActorMean": maximum_absolute_raw_actor_mean,
        "episodes": samples,
        "actuatorDelayCoverage": summarize_actuator_delay_coverage(samples),
        "lateralImpactPairAudit": summarize_lateral_impact_pairs(samples),
        "interventionTimingCoverage": summarize_intervention_timing(samples),
        "missionOutcomeCoverage": summarize_mission_outcomes(samples),
    }


def deterministic_checkpoint_rank(
    probe: dict[str, Any],
) -> dict[str, Any]:
    """Rank one frozen actor by complete-Mission, side-balanced Task evidence.

    This is intentionally not a Benchmark score. Training may select which
    frozen weights to publish, but the locked Judge remains the only promotion
    authority.
    """
    episodes = [
        sample
        for sample in probe.get("episodes", [])
        if sample.get("completeMissionStage") is True
    ]
    if not episodes:
        raise RuntimeError(
            "Deterministic checkpoint selection requires a complete Mission stage"
        )
    scenarios = sorted({str(sample["scenario"]) for sample in episodes})

    def minimum_per_scenario(value: Any) -> int:
        return min(
            sum(int(value(sample)) for sample in episodes if sample["scenario"] == scenario)
            for scenario in scenarios
        )

    timeout_free = lambda sample: bool(
        sample.get("missionCompleted")
        and int(sample.get("missionPhaseTimeoutCount", 0)) == 0
    )
    mission_completed = lambda sample: bool(sample.get("missionCompleted"))
    stable_transition = lambda sample: int(
        sample.get("recoveryStableTransitionCount", 0)
    )
    actor_target_entry = lambda sample: bool(
        int(sample.get("actorRecoveryTargetEntryCount", 0)) > 0
    )
    actor_contributed_target_entry = lambda sample: bool(
        int(sample.get("actorContributedRecoveryTargetEntryCount", 0)) > 0
    )
    progress = [
        float(sample.get("maximumRecoveryStableProgress", 0.0))
        for sample in episodes
    ]
    rank = {
        "scope": "complete-mission",
        "episodes": len(episodes),
        "scenarios": scenarios,
        "minimumTimeoutFreeMissionsPerScenario": minimum_per_scenario(timeout_free),
        "timeoutFreeMissionEpisodes": sum(int(timeout_free(sample)) for sample in episodes),
        "minimumCompletedMissionsPerScenario": minimum_per_scenario(mission_completed),
        "missionCompletedEpisodes": sum(int(mission_completed(sample)) for sample in episodes),
        "minimumRecoveryStableTransitionsPerScenario": minimum_per_scenario(stable_transition),
        "recoveryStableTransitionCount": sum(stable_transition(sample) for sample in episodes),
        "minimumActorContributedTargetEntryEpisodesPerScenario": minimum_per_scenario(actor_contributed_target_entry),
        "actorContributedTargetEntryEpisodes": sum(int(actor_contributed_target_entry(sample)) for sample in episodes),
        "minimumActorTargetEntryEpisodesPerScenario": minimum_per_scenario(actor_target_entry),
        "actorTargetEntryEpisodes": sum(int(actor_target_entry(sample)) for sample in episodes),
        "recoveryRelapseCount": sum(
            int(sample.get("recoveryRelapseCount", 0)) for sample in episodes
        ),
        "missionPhaseTimeoutEpisodes": sum(
            int(int(sample.get("missionPhaseTimeoutCount", 0)) > 0)
            for sample in episodes
        ),
        "minimumRecoveryStableProgress": min(progress),
        "meanRecoveryStableProgress": float(np.mean(progress)),
    }
    rank["comparisonKey"] = [
        rank["minimumTimeoutFreeMissionsPerScenario"],
        rank["timeoutFreeMissionEpisodes"],
        rank["minimumCompletedMissionsPerScenario"],
        rank["missionCompletedEpisodes"],
        rank["minimumRecoveryStableTransitionsPerScenario"],
        rank["recoveryStableTransitionCount"],
        rank["minimumActorContributedTargetEntryEpisodesPerScenario"],
        rank["actorContributedTargetEntryEpisodes"],
        rank["minimumActorTargetEntryEpisodesPerScenario"],
        rank["actorTargetEntryEpisodes"],
        -rank["recoveryRelapseCount"],
        -rank["missionPhaseTimeoutEpisodes"],
        rank["minimumRecoveryStableProgress"],
        rank["meanRecoveryStableProgress"],
    ]
    return rank


def deterministic_curriculum_checkpoint_rank(
    probe: dict[str, Any],
) -> dict[str, Any]:
    """Rank a frozen actor by absolute mixed-curriculum physical outcomes.

    This is validation evidence, not a Benchmark score. The comparison is
    deliberately lexicographic: staying alive and making worst-case directed
    progress precede average progress, path efficiency, tracking, and motion
    quality. That prevents a high-reward but immaterial final PPO update from
    winning merely because it was trained last.
    """
    episodes = list(probe.get("episodes", []))
    if not episodes:
        raise RuntimeError(
            "Deterministic curriculum checkpoint selection requires probe episodes"
        )
    validations = [sample["curriculumValidation"] for sample in episodes]
    physical_running = [
        item for item in validations
        if int(item.get("physicalRunningPhaseCount", 0)) > 0
    ]
    planar = [
        item for item in validations
        if item["planarProgressRatio"] is not None
    ]
    yaw = [
        item for item in validations
        if item["yawProgressRatio"] is not None
    ]
    path = [
        item for item in validations
        if item["directedPathEfficiency"] is not None
    ]

    def minimum(items: list[dict[str, Any]], field: str) -> float:
        return min(float(item[field]) for item in items) if items else 0.0

    def mean(items: list[dict[str, Any]], field: str) -> float:
        return (
            float(np.mean([float(item[field]) for item in items]))
            if items
            else 0.0
        )

    quality_fields = tuple(QUALITY_REWARD_FEATURES.values())
    quality_means = {
        field: float(np.mean([
            float(item["qualityMeans"].get(field, 0.0))
            for item in validations
        ]))
        for field in quality_fields
    }
    maximum_quality_means = {
        field: max(
            (
                float(item["qualityMeans"].get(field, 0.0))
                for item in validations
            ),
            default=0.0,
        )
        for field in quality_fields
    }
    case_outcomes = sorted(
        [
            {
                "curriculum": str(sample["curriculum"]),
                "scenario": str(sample["scenario"]),
                "probeRepeat": int(sample.get("probeRepeat", 0)),
                "fell": bool(validation["fell"]),
                "survivalRate": float(validation["survivalRate"]),
                "taskProgressRatio": float(
                    validation["taskProgressRatio"]
                ),
                "planarProgressRatio": (
                    float(validation["planarProgressRatio"])
                    if validation["planarProgressRatio"] is not None
                    else None
                ),
                "yawProgressRatio": (
                    float(validation["yawProgressRatio"])
                    if validation["yawProgressRatio"] is not None
                    else None
                ),
                "directedPathEfficiency": (
                    float(validation["directedPathEfficiency"])
                    if validation["directedPathEfficiency"] is not None
                    else None
                ),
                "maximumCrossTrackM": float(
                    validation["maximumCrossTrackM"]
                ),
                "maximumCommandedPlanarCrossTrackM": float(
                    validation.get(
                        "maximumCommandedPlanarCrossTrackM",
                        validation["maximumCrossTrackM"],
                    )
                ),
                "meanVelocityError": float(
                    validation["meanVelocityError"]
                ),
                "maximumTransitionTerminalPlanarTrackingError": float(
                    validation.get(
                        "maximumTransitionTerminalPlanarTrackingError",
                        0.0,
                    )
                ),
                "maximumTransitionTerminalYawRateTrackingError": float(
                    validation.get(
                        "maximumTransitionTerminalYawRateTrackingError",
                        0.0,
                    )
                ),
                "maximumDecelerationTerminalPlanarTrackingError": float(
                    validation.get(
                        "maximumDecelerationTerminalPlanarTrackingError",
                        0.0,
                    )
                ),
                "maximumBodyTiltRad": float(
                    validation["maximumBodyTiltRad"]
                ),
                "minimumSelfCollisionMarginM": (
                    None
                    if validation.get("minimumSelfCollisionMarginM") is None
                    else float(
                        validation["minimumSelfCollisionMarginM"]
                    )
                ),
                "physicalRunningPhaseCount": int(
                    validation.get("physicalRunningPhaseCount", 0)
                ),
                "physicalRunningAirbornePhaseCount": int(
                    validation.get(
                        "physicalRunningAirbornePhaseCount", 0
                    )
                ),
                "minimumPhysicalRunningMaximumAirborneDurationSeconds": (
                    float(
                        validation.get(
                            "minimumPhysicalRunningMaximumAirborneDurationSeconds",
                            0.0,
                        )
                    )
                ),
            }
            for sample, validation in zip(episodes, validations)
        ],
        key=lambda item: (
            item["curriculum"],
            item["scenario"],
            item["probeRepeat"],
        ),
    )
    minimum_progress_case = min(
        case_outcomes, key=lambda item: item["taskProgressRatio"]
    )
    efficiency_cases = [
        item for item in case_outcomes
        if item["directedPathEfficiency"] is not None
    ]
    minimum_efficiency_case = (
        min(
            efficiency_cases,
            key=lambda item: item["directedPathEfficiency"],
        )
        if efficiency_cases
        else None
    )
    self_collision_validations = [
        item
        for item in validations
        if item.get("minimumSelfCollisionMarginM") is not None
    ]
    rank = {
        "scope": "curriculum-suite",
        "episodes": len(episodes),
        "planarCommandEpisodes": len(planar),
        "yawCommandEpisodes": len(yaw),
        "cases": sorted({
            f"{sample['curriculum']}:{sample['scenario']}"
            for sample in episodes
        }),
        "fallEpisodes": sum(int(bool(item["fell"])) for item in validations),
        "minimumSurvivalRate": minimum(validations, "survivalRate"),
        "meanSurvivalRate": mean(validations, "survivalRate"),
        "selfCollisionMarginEvidenceAvailable": (
            len(self_collision_validations) == len(validations)
        ),
        "minimumSelfCollisionMarginM": (
            minimum(
                self_collision_validations,
                "minimumSelfCollisionMarginM",
            )
            if self_collision_validations
            else None
        ),
        "physicalRunningEvaluationCount": len(physical_running),
        "physicalRunningEvidenceAvailable": bool(
            physical_running
            and all(
                bool(item.get("physicalRunningEvidenceAvailable"))
                for item in physical_running
            )
        ),
        "minimumPhysicalRunningAirbornePhaseCount": (
            min(
                int(item["physicalRunningAirbornePhaseCount"])
                for item in physical_running
            )
            if physical_running
            else 0
        ),
        "minimumPhysicalRunningMaximumAirborneDurationSeconds": (
            minimum(
                physical_running,
                "minimumPhysicalRunningMaximumAirborneDurationSeconds",
            )
        ),
        "meanPhysicalRunningMaximumAirborneDurationSeconds": (
            mean(
                physical_running,
                "minimumPhysicalRunningMaximumAirborneDurationSeconds",
            )
        ),
        "minimumTaskProgressRatio": minimum(
            validations, "taskProgressRatio"
        ),
        "meanTaskProgressRatio": mean(validations, "taskProgressRatio"),
        "minimumPlanarProgressRatio": minimum(
            planar, "planarProgressRatio"
        ),
        "meanPlanarProgressRatio": mean(planar, "planarProgressRatio"),
        "minimumYawProgressRatio": minimum(yaw, "yawProgressRatio"),
        "meanYawProgressRatio": mean(yaw, "yawProgressRatio"),
        "minimumDirectedPathEfficiency": minimum(
            path, "directedPathEfficiency"
        ),
        "meanDirectedPathEfficiency": mean(
            path, "directedPathEfficiency"
        ),
        "maximumCrossTrackM": max(
            float(item["maximumCrossTrackM"]) for item in validations
        ),
        "maximumCommandedPlanarCrossTrackM": max(
            float(
                item.get(
                    "maximumCommandedPlanarCrossTrackM",
                    item["maximumCrossTrackM"],
                )
            )
            for item in validations
        ),
        "meanVelocityError": mean(validations, "meanVelocityError"),
        "maximumTransitionTerminalPlanarTrackingError": max(
            float(
                item.get(
                    "maximumTransitionTerminalPlanarTrackingError",
                    0.0,
                )
            )
            for item in validations
        ),
        "maximumTransitionTerminalYawRateTrackingError": max(
            float(
                item.get(
                    "maximumTransitionTerminalYawRateTrackingError",
                    0.0,
                )
            )
            for item in validations
        ),
        "maximumDecelerationTerminalPlanarTrackingError": max(
            float(
                item.get(
                    "maximumDecelerationTerminalPlanarTrackingError",
                    0.0,
                )
            )
            for item in validations
        ),
        "maximumBodyTiltRad": max(
            float(item["maximumBodyTiltRad"]) for item in validations
        ),
        "meanBodyTiltRad": mean(validations, "meanBodyTiltRad"),
        "meanStopRootPathM": mean(validations, "stopRootPathM"),
        "meanStopAbsoluteYawMotionRad": mean(
            validations, "stopAbsoluteYawMotionRad"
        ),
        "qualityMeans": quality_means,
        "maximumQualityMeans": maximum_quality_means,
        "minimumTaskProgressCase": {
            "curriculum": minimum_progress_case["curriculum"],
            "scenario": minimum_progress_case["scenario"],
            "probeRepeat": minimum_progress_case["probeRepeat"],
        },
        "minimumDirectedPathEfficiencyCase": (
            {
                "curriculum": minimum_efficiency_case["curriculum"],
                "scenario": minimum_efficiency_case["scenario"],
                "probeRepeat": minimum_efficiency_case["probeRepeat"],
            }
            if minimum_efficiency_case is not None
            else None
        ),
        "maximumCrossTrackCase": {
            key: max(
                case_outcomes,
                key=lambda item: item["maximumCrossTrackM"],
            )[key]
            for key in ("curriculum", "scenario", "probeRepeat")
        },
        "maximumCommandedPlanarCrossTrackCase": {
            key: max(
                case_outcomes,
                key=lambda item: item[
                    "maximumCommandedPlanarCrossTrackM"
                ],
            )[key]
            for key in ("curriculum", "scenario", "probeRepeat")
        },
        "maximumBodyTiltCase": {
            key: max(
                case_outcomes,
                key=lambda item: item["maximumBodyTiltRad"],
            )[key]
            for key in ("curriculum", "scenario", "probeRepeat")
        },
        "caseOutcomes": case_outcomes,
    }
    rank["comparisonKey"] = [
        -rank["fallEpisodes"],
        rank["minimumSurvivalRate"],
        rank["meanSurvivalRate"],
        int(rank["selfCollisionMarginEvidenceAvailable"]),
        (
            rank["minimumSelfCollisionMarginM"]
            if rank["minimumSelfCollisionMarginM"] is not None
            else -1_000_000.0
        ),
        int(rank["physicalRunningEvidenceAvailable"]),
        rank["minimumPhysicalRunningAirbornePhaseCount"],
        rank["minimumPhysicalRunningMaximumAirborneDurationSeconds"],
        rank["meanPhysicalRunningMaximumAirborneDurationSeconds"],
        -rank["maximumDecelerationTerminalPlanarTrackingError"],
        -rank["maximumTransitionTerminalPlanarTrackingError"],
        -rank["maximumTransitionTerminalYawRateTrackingError"],
        rank["minimumTaskProgressRatio"],
        rank["meanTaskProgressRatio"],
        rank["minimumDirectedPathEfficiency"],
        rank["meanDirectedPathEfficiency"],
        -rank["maximumCommandedPlanarCrossTrackM"],
        -rank["meanVelocityError"],
        -rank["maximumBodyTiltRad"],
        -rank["meanBodyTiltRad"],
        -rank["meanStopRootPathM"],
        -rank["meanStopAbsoluteYawMotionRad"],
        -quality_means["jointJerkMeanAbsRadPerSec3"],
        -quality_means["bodyAngularJerkMeanAbsRadPerSec3"],
        -quality_means["jointAccelerationMeanAbsRadPerSec2"],
        -quality_means["bodyAngularAccelerationMeanAbsRadPerSec2"],
        -quality_means["actionSlewMeanAbsPerSec"],
        -quality_means["actuatorSaturationRate"],
        -quality_means["footSlipMeanMps"],
        -quality_means["footContactImpactMeanNPerSec"],
    ]
    return rank


def program_safe_curriculum_improvement(
    candidate: dict[str, Any],
    baseline: dict[str, Any],
    promotion_objective: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Require a material Task-semantic improvement without hiding violence."""
    tolerance = 1e-12
    balance_only = (
        int(baseline.get("planarCommandEpisodes", 0)) == 0
        and int(baseline.get("yawCommandEpisodes", 0)) == 0
        and int(candidate.get("planarCommandEpisodes", 0)) == 0
        and int(candidate.get("yawCommandEpisodes", 0)) == 0
    )
    gates = (promotion_objective or {}).get("gates", {})

    def protected_upper(
        field: str,
        gate: str,
        *,
        slack: float = 0.0,
    ) -> bool:
        candidate_value = float(candidate[field])
        baseline_value = float(baseline[field])
        if gate not in gates:
            return candidate_value <= baseline_value + slack
        limit = float(gates[gate])
        return (
            candidate_value <= limit + tolerance
            if baseline_value <= limit + tolerance
            else candidate_value <= baseline_value + tolerance
        )

    def protected_lower(field: str, gate: str) -> bool:
        candidate_value = float(candidate.get(field, 0.0))
        baseline_value = float(baseline.get(field, 0.0))
        if gate not in gates:
            return candidate_value + tolerance >= baseline_value
        limit = float(gates[gate])
        return (
            candidate_value + tolerance >= limit
            if baseline_value + tolerance >= limit
            else candidate_value + tolerance >= baseline_value
        )

    non_regression_checks = {
        "fallEpisodes": candidate["fallEpisodes"] <= baseline["fallEpisodes"],
        "minimumSurvivalRate": (
            candidate["minimumSurvivalRate"] + tolerance
            >= baseline["minimumSurvivalRate"]
        ),
        "selfCollisionMarginEvidenceAvailable": (
            not baseline.get(
                "selfCollisionMarginEvidenceAvailable", False
            )
            or candidate.get(
                "selfCollisionMarginEvidenceAvailable", False
            )
        ),
        "minimumSelfCollisionMarginM": (
            (
                candidate.get("minimumSelfCollisionMarginM") is not None
                and baseline.get("minimumSelfCollisionMarginM") is not None
                and float(candidate["minimumSelfCollisionMarginM"])
                + tolerance
                >= float(baseline["minimumSelfCollisionMarginM"])
            )
            if baseline.get("selfCollisionMarginEvidenceAvailable", False)
            else True
        ),
        "physicalRunningEvidenceAvailable": (
            not baseline.get("physicalRunningEvidenceAvailable", False)
            or candidate.get("physicalRunningEvidenceAvailable", False)
        ),
        "minimumPhysicalRunningAirbornePhaseCount": (
            protected_lower(
                "minimumPhysicalRunningAirbornePhaseCount",
                "minimumRunningAirbornePhaseCount",
            )
        ),
        "minimumPhysicalRunningMaximumAirborneDurationSeconds": (
            protected_lower(
                "minimumPhysicalRunningMaximumAirborneDurationSeconds",
                "minimumRunningAirborneDurationSeconds",
            )
        ),
        "minimumTaskProgressRatio": (
            candidate["minimumTaskProgressRatio"] + tolerance
            >= baseline["minimumTaskProgressRatio"]
        ),
        "meanTaskProgressRatio": (
            candidate["meanTaskProgressRatio"] + tolerance
            >= baseline["meanTaskProgressRatio"]
        ),
        "minimumDirectedPathEfficiency": (
            candidate["minimumDirectedPathEfficiency"] + tolerance
            >= baseline["minimumDirectedPathEfficiency"]
        ),
        "meanDirectedPathEfficiency": (
            candidate["meanDirectedPathEfficiency"] + tolerance
            >= baseline["meanDirectedPathEfficiency"]
        ),
        "maximumCommandedPlanarCrossTrackM": (
            protected_upper(
                "maximumCommandedPlanarCrossTrackM",
                "maximumCommandedPlanarCrossTrackM",
            )
        ),
        "maximumBodyTiltRad": (
            protected_upper(
                "maximumBodyTiltRad",
                "maximumBodyTiltRad",
            )
        ),
        "meanBodyTiltRad": (
            candidate["meanBodyTiltRad"]
            <= baseline["meanBodyTiltRad"]
            + max(1e-6, 0.02 * baseline["meanBodyTiltRad"])
        ),
        "meanVelocityError": (
            candidate["meanVelocityError"]
            <= baseline["meanVelocityError"]
            + max(1e-6, 0.02 * baseline["meanVelocityError"])
        ),
        "maximumTransitionTerminalPlanarTrackingError": (
            protected_upper(
                "maximumTransitionTerminalPlanarTrackingError",
                "maximumTransitionTerminalPlanarTrackingError",
                slack=1e-6,
            )
        ),
        "maximumTransitionTerminalYawRateTrackingError": (
            protected_upper(
                "maximumTransitionTerminalYawRateTrackingError",
                "maximumTransitionTerminalYawRateTrackingError",
                slack=1e-6,
            )
        ),
        "maximumDecelerationTerminalPlanarTrackingError": (
            candidate["maximumDecelerationTerminalPlanarTrackingError"]
            <= baseline["maximumDecelerationTerminalPlanarTrackingError"]
            + 1e-6
        ),
        "meanStopRootPathM": (
            candidate["meanStopRootPathM"]
            <= baseline["meanStopRootPathM"]
            + max(1e-6, 0.02 * baseline["meanStopRootPathM"])
        ),
        "meanStopAbsoluteYawMotionRad": (
            candidate["meanStopAbsoluteYawMotionRad"]
            <= baseline["meanStopAbsoluteYawMotionRad"]
            + max(
                1e-6,
                0.02 * baseline["meanStopAbsoluteYawMotionRad"],
            )
        ),
    }
    quality_non_regression = {
        field: (
            float(candidate["qualityMeans"].get(field, 0.0))
            <= 1.25
            * float(baseline["qualityMeans"].get(field, 0.0))
            + tolerance
        )
        for field in QUALITY_REWARD_FEATURES.values()
    }
    quality_gate_fields = {
        "jointJerkMeanAbsRadPerSec3":
            "maximumMeanJointJerkRadPerSec3",
        "bodyAngularJerkMeanAbsRadPerSec3":
            "maximumMeanBodyAngularJerkRadPerSec3",
        "actionSlewMeanAbsPerSec":
            "maximumMeanActionSlewRatePerSec",
        "actuatorSaturationRate":
            "maximumActuatorSaturationRate",
        "footSlipMeanMps":
            "maximumMeanFootSlipSpeedMps",
    }
    quality_within_promotion_gates = {
        field: (
            float(
                candidate.get("maximumQualityMeans", {}).get(
                    field,
                    candidate["qualityMeans"].get(field, 0.0),
                )
            )
            <= float(gates[gate]) + tolerance
        )
        for field, gate in quality_gate_fields.items()
        if gate in gates
    }
    material_improvements = {
        "minimumPhysicalRunningAirbornePhaseCount": (
            int(baseline.get("physicalRunningEvaluationCount", 0)) > 0
            and candidate.get(
                "minimumPhysicalRunningAirbornePhaseCount", 0
            )
            > baseline.get(
                "minimumPhysicalRunningAirbornePhaseCount", 0
            )
        ),
        "minimumPhysicalRunningMaximumAirborneDurationSeconds": (
            int(baseline.get("physicalRunningEvaluationCount", 0)) > 0
            and candidate.get(
                "minimumPhysicalRunningMaximumAirborneDurationSeconds",
                0.0,
            )
            > baseline.get(
                "minimumPhysicalRunningMaximumAirborneDurationSeconds",
                0.0,
            )
            + 0.0005
        ),
        "maximumDecelerationTerminalPlanarTrackingError": (
            int(baseline.get("physicalRunningEvaluationCount", 0)) > 0
            and candidate[
                "maximumDecelerationTerminalPlanarTrackingError"
            ]
            < baseline[
                "maximumDecelerationTerminalPlanarTrackingError"
            ]
            - 0.001
        ),
        "minimumTaskProgressRatio": (
            not balance_only
            and candidate["minimumTaskProgressRatio"]
            > baseline["minimumTaskProgressRatio"] + 1e-4
        ),
        "meanTaskProgressRatio": (
            not balance_only
            and candidate["meanTaskProgressRatio"]
            > baseline["meanTaskProgressRatio"] + 1e-4
        ),
        "minimumSelfCollisionMarginM": (
            baseline.get("minimumSelfCollisionMarginM") is not None
            and candidate.get("minimumSelfCollisionMarginM") is not None
            and float(candidate["minimumSelfCollisionMarginM"])
            > float(baseline["minimumSelfCollisionMarginM"]) + 0.0005
        ),
        "maximumBodyTiltRad": (
            balance_only
            and candidate["maximumBodyTiltRad"]
            < baseline["maximumBodyTiltRad"]
            - max(0.005, 0.05 * baseline["maximumBodyTiltRad"])
        ),
        "meanStopRootPathM": (
            balance_only
            and candidate["meanStopRootPathM"]
            < baseline["meanStopRootPathM"]
            - max(0.003, 0.05 * baseline["meanStopRootPathM"])
        ),
    }
    return {
        "eligible": (
            all(non_regression_checks.values())
            and all(quality_non_regression.values())
            and all(quality_within_promotion_gates.values())
            and any(material_improvements.values())
        ),
        "rule": (
            "material-curriculum-balance-dominance-over-program-step-0"
            if balance_only
            else "material-curriculum-locomotion-dominance-over-program-step-0"
        ),
        "taskSemantics": "balance-only" if balance_only else "commanded-motion",
        "nonRegression": non_regression_checks,
        "qualityWithin125PercentOfProgram": quality_non_regression,
        "qualityWithinPromotionGates": quality_within_promotion_gates,
        "materialImprovement": material_improvements,
    }


def program_safe_complete_mission_improvement(
    candidate: dict[str, Any],
    baseline: dict[str, Any],
) -> dict[str, Any]:
    """Require bilateral end-to-end progress before replacing Program step 0.

    Actor intervention and target-entry counts remain useful diagnostics, but
    they cannot by themselves establish that the whole robot improved.
    """
    non_regression_checks = {
        "minimumTimeoutFreeMissionsPerScenario": (
            candidate["minimumTimeoutFreeMissionsPerScenario"]
            >= baseline["minimumTimeoutFreeMissionsPerScenario"]
        ),
        "timeoutFreeMissionEpisodes": (
            candidate["timeoutFreeMissionEpisodes"]
            >= baseline["timeoutFreeMissionEpisodes"]
        ),
        "minimumCompletedMissionsPerScenario": (
            candidate["minimumCompletedMissionsPerScenario"]
            >= baseline["minimumCompletedMissionsPerScenario"]
        ),
        "missionCompletedEpisodes": (
            candidate["missionCompletedEpisodes"]
            >= baseline["missionCompletedEpisodes"]
        ),
        "minimumRecoveryStableTransitionsPerScenario": (
            candidate["minimumRecoveryStableTransitionsPerScenario"]
            >= baseline["minimumRecoveryStableTransitionsPerScenario"]
        ),
        "recoveryStableTransitionCount": (
            candidate["recoveryStableTransitionCount"]
            >= baseline["recoveryStableTransitionCount"]
        ),
        "recoveryRelapseCount": (
            candidate["recoveryRelapseCount"]
            <= baseline["recoveryRelapseCount"]
        ),
        "missionPhaseTimeoutEpisodes": (
            candidate["missionPhaseTimeoutEpisodes"]
            <= baseline["missionPhaseTimeoutEpisodes"]
        ),
        "minimumRecoveryStableProgress": (
            candidate["minimumRecoveryStableProgress"]
            >= baseline["minimumRecoveryStableProgress"]
        ),
        "meanRecoveryStableProgress": (
            candidate["meanRecoveryStableProgress"]
            >= baseline["meanRecoveryStableProgress"]
        ),
    }
    worst_case_improvements = {
        "minimumTimeoutFreeMissionsPerScenario": (
            candidate["minimumTimeoutFreeMissionsPerScenario"]
            > baseline["minimumTimeoutFreeMissionsPerScenario"]
        ),
        "minimumCompletedMissionsPerScenario": (
            candidate["minimumCompletedMissionsPerScenario"]
            > baseline["minimumCompletedMissionsPerScenario"]
        ),
        "minimumRecoveryStableTransitionsPerScenario": (
            candidate["minimumRecoveryStableTransitionsPerScenario"]
            > baseline["minimumRecoveryStableTransitionsPerScenario"]
        ),
        "minimumRecoveryStableProgress": (
            candidate["minimumRecoveryStableProgress"]
            > baseline["minimumRecoveryStableProgress"]
        ),
    }
    return {
        "eligible": (
            all(non_regression_checks.values())
            and any(worst_case_improvements.values())
        ),
        "rule": "bilateral-complete-mission-dominance-over-program-step-0",
        "nonRegression": non_regression_checks,
        "worstCaseImprovement": worst_case_improvements,
    }


@dataclass
class PPOTrainer:
    hidden_sizes: list[int]
    action_transform: dict[str, Any] | None = None
    initial_log_std: float = -0.5
    history_encoder: dict[str, Any] | None = None
    bilateral_symmetry: dict[str, Any] | None = None
    command_mixture: dict[str, Any] | None = None
    program_features: list[dict[str, Any]] | None = None

    def train(self, request: dict[str, Any], output_dir: Path) -> dict[str, Any]:
        config = request["training"]
        action_transform = effective_action_transform(self.action_transform, config)
        elite_replay_config = config.get("eliteReplay")
        reflex_distillation_config = request.get("reflexDistillation")
        warm_start_config = request.get("warmStart")
        deterministic_checkpoint_config = config.get("deterministicCheckpoint")
        checkpoint_actor_execution = policy_actor_execution_contract(
            deterministic_checkpoint_config.get("actorExecution")
            if deterministic_checkpoint_config
            else None
        )
        deterministic_checkpoint_scope = (
            str(deterministic_checkpoint_config["scope"])
            if deterministic_checkpoint_config
            else None
        )
        deterministic_checkpoint_probes_per_scenario = (
            int(deterministic_checkpoint_config.get("probesPerScenario", 1))
            if deterministic_checkpoint_config
            else 1
        )
        program_reference_config = config.get("programReference")
        include_initial_program_policy = bool(
            deterministic_checkpoint_config
            and deterministic_checkpoint_config.get(
                "includeInitialProgramPolicy", False
            )
        )
        include_warm_start_policy_baseline = bool(
            deterministic_checkpoint_config
            and deterministic_checkpoint_config.get(
                "includeWarmStartPolicyBaseline", False
            )
        )
        if (
            deterministic_checkpoint_config
            and deterministic_checkpoint_scope
            not in ("complete-mission", "curriculum-suite")
        ):
            raise RuntimeError(
                "Unsupported deterministic checkpoint selection scope"
            )
        if (
            include_initial_program_policy
            and not is_program_controller_residual(action_transform)
        ):
            raise RuntimeError(
                "Initial Program Policy checkpoint requires a Program residual Trainer"
            )
        if include_initial_program_policy and warm_start_config:
            raise RuntimeError(
                "Initial Program Policy checkpoint cannot be combined with warm-start weights"
            )
        if include_warm_start_policy_baseline and not warm_start_config:
            raise RuntimeError(
                "Warm-start Policy checkpoint baseline requires warm-start weights"
            )
        if (
            include_initial_program_policy
            and include_warm_start_policy_baseline
        ):
            raise RuntimeError(
                "Program step-zero and warm-start checkpoint baselines are mutually exclusive"
            )
        if program_reference_config and (
            program_reference_config.get("scope")
            != "complete-mission-active-states"
            or not include_initial_program_policy
            or not is_program_controller_residual(action_transform)
        ):
            raise RuntimeError(
                "Program Reference requires a step-0 Program residual complete-Mission baseline"
            )
        if program_reference_config and warm_start_config:
            raise RuntimeError(
                "Program Reference cannot be combined with warm-start weights"
            )
        seed = int(request["seed"])
        random.seed(seed); np.random.seed(seed); torch.manual_seed(seed)
        torch.use_deterministic_algorithms(True, warn_only=True)
        progression = request.get("progression")
        curriculum = request.get("curriculum")
        if progression:
            if not request.get("task") or not request.get("scenarios"):
                raise RuntimeError("Mission progression requires one expanded Task and at least one Scenario")
            curriculum = [{
                **stage,
                "role": "mission-progression",
                "task": request["task"],
                "scenarios": request["scenarios"],
                **mission_progression_episode_limit(
                    request["task"], str(stage["throughPhase"])
                ),
            } for stage in progression]
        elif not curriculum:
            curriculum = [{
                "id": "legacy-training",
                "role": "skill",
                "weight": 1.0,
                "task": request["task"],
                "scenarios": request["scenarios"],
            }]
        if (
            deterministic_checkpoint_scope == "complete-mission"
            and not progression
        ):
            raise RuntimeError(
                "Complete-Mission checkpoint selection requires Mission progression"
            )
        if (
            deterministic_checkpoint_scope == "curriculum-suite"
            and progression
        ):
            raise RuntimeError(
                "Curriculum-suite checkpoint selection requires mixed Curriculum Training"
            )
        progression_sampling = (
            str(config.get("progressionSampling", "sequential"))
            if progression
            else None
        )
        if progression_sampling not in (None, "sequential", "interleaved-step-share"):
            raise RuntimeError(
                f"Unsupported Mission progression sampling '{progression_sampling}'"
            )
        progression_step_budgets = (
            [
                int(entry["untilStep"])
                - (
                    0
                    if index == 0
                    else int(curriculum[index - 1]["untilStep"])
                )
                for index, entry in enumerate(curriculum)
            ]
            if progression
            else None
        )
        weights = np.asarray(
            progression_step_budgets
            if progression_step_budgets is not None
            else [float(entry["weight"]) for entry in curriculum],
            dtype=np.float64,
        )
        weights /= weights.sum()
        curriculum_sampling = (
            progression_sampling
            if progression
            else str(config.get("curriculumSampling", "episode-probability"))
        )
        curriculum_rng = np.random.default_rng(seed + 20_000_000)
        scenario_indices = {str(entry["id"]): 0 for entry in curriculum}
        curriculum_step_counts = np.zeros(len(curriculum), dtype=np.int64)
        curriculum_active_policy_steps = np.zeros(len(curriculum), dtype=np.int64)
        curriculum_actor_authority_sums = np.zeros(len(curriculum), dtype=np.float64)
        curriculum_learning_reward_sums = np.zeros(len(curriculum), dtype=np.float64)
        episode_index = 0
        completed_steps = 0
        domain_samples: list[dict[str, Any]] = []

        def make_environment() -> RobotEnvironment:
            nonlocal episode_index
            if progression and progression_sampling == "sequential":
                curriculum_index = select_progression_index(
                    curriculum, completed_steps
                )
            else:
                curriculum_index = select_curriculum_index(
                    weights,
                    curriculum_step_counts,
                    curriculum_rng,
                    "step-share"
                    if progression
                    else str(curriculum_sampling),
                )
            entry = curriculum[curriculum_index]
            entry_id = str(entry["id"])
            scenario_index = scenario_indices[entry_id]
            scenario = entry["scenarios"][scenario_index % len(entry["scenarios"])]
            scenario_indices[entry_id] = scenario_index + 1
            episode_index += 1
            episode_seed = seed + episode_index
            domain_seed = seed + 10_000_000 + episode_index
            effective_domain_profile = entry.get("domainProfile") or request.get("domainProfile")
            domain_sample = sample_domain_profile(effective_domain_profile, domain_seed)
            domain_samples.append(mission_outcome_sample(
                episode=episode_index,
                curriculum_index=curriculum_index,
                entry=entry,
                scenario=scenario,
                environment_seed=episode_seed,
                domain_seed=domain_seed,
                domain_profile=effective_domain_profile,
                domain_profile_hash=entry.get("domainProfileHash") or request.get("domainProfileHash"),
                domain_sample=domain_sample,
                global_step_start=completed_steps,
                transition_objective=request.get("promotionObjective"),
            ))
            return RobotEnvironment(
                Path(request["modelPath"]),
                request["compiled"],
                entry["task"],
                scenario,
                episode_seed,
                domain_sample,
                entry.get("episodeEndSeconds"),
                entry.get("episodeEndPhase"),
            )

        environment = make_environment()
        program_prior: Controller | None = None
        if is_program_controller_residual(action_transform):
            if not request.get("priorController") or not request.get("priorControllerRoot"): raise RuntimeError("Program residual Trainer requires a priorController")
            program_prior = load_program_controller(
                Path(request["priorControllerRoot"]),
                request["priorController"],
                compiled_mujoco_runtime_context(
                    Path(request["modelPath"]),
                    request["compiled"],
                ),
            )
            program_prior.reset(seed + episode_index)
        observation_map = environment.reset()
        action_size = program_residual_action_size(
            action_transform,
            environment.model.nu,
        )
        physical_observation_size = int(
            request["compiled"]["observationContract"]["size"]
        )
        if self.program_features and not is_program_controller_residual(
            action_transform
        ):
            raise RuntimeError(
                "Program Policy features require a Program residual Trainer"
            )
        if self.program_features and self.bilateral_symmetry:
            raise RuntimeError(
                "Program Policy features require an explicit feature symmetry "
                "contract before bilateral augmentation"
            )
        policy_observation_contract = program_policy_feature_contract(
            {
                "kind": "compiled-plus-causal-program-features-v1",
                "physicalObservationSize": physical_observation_size,
                "features": self.program_features,
            }
            if self.program_features
            else None,
            physical_observation_size,
        )
        lows = np.asarray(
            request["compiled"]["actionLow"], dtype=np.float32
        )
        highs = np.asarray(
            request["compiled"]["actionHigh"], dtype=np.float32
        )
        episode_start_phase = domain_samples[-1].get(
            "episodeStartPhase"
        )
        if episode_start_phase is not None:
            if program_prior is None:
                raise RuntimeError(
                    "Event-centered Training requires a Program prior"
                )
            observation_map, program_warmup_steps = (
                warmup_program_prior_to_mission_phase(
                    environment,
                    program_prior,
                    observation_map,
                    str(episode_start_phase),
                    lows,
                    highs,
                )
            )
            domain_samples[-1]["programWarmupSteps"] = (
                program_warmup_steps
            )
            domain_samples[-1]["programWarmupSeconds"] = float(
                program_warmup_steps * environment.control_dt
            )
        observation = policy_observation_vector(
            observation_map,
            request["compiled"]["observationContract"]["channels"],
            program_prior,
            policy_observation_contract,
        )
        episode_recovery_target_satisfied = (
            environment.recovery_target_satisfied()
        )
        observation_size = observation.size
        reflex_distillation_observations: np.ndarray | None = None
        reflex_distillation_actions: np.ndarray | None = None
        reflex_distillation_rng = np.random.default_rng(seed + 60_000_000)
        if reflex_distillation_config:
            demonstrations = reflex_distillation_config.get("demonstrations")
            if (
                reflex_distillation_config.get("target")
                != "pre-transform-actor-raw-action"
                or not isinstance(demonstrations, list)
                or not demonstrations
            ):
                raise RuntimeError(
                    "Reflex Distillation requires nonempty pre-transform actor targets"
                )
            reflex_distillation_observations = np.asarray(
                [item.get("observation") for item in demonstrations],
                dtype=np.float32,
            )
            reflex_distillation_actions = np.asarray(
                [item.get("rawAction") for item in demonstrations],
                dtype=np.float32,
            )
            gate_scales = np.asarray(
                [item.get("gateScale") for item in demonstrations],
                dtype=np.float32,
            )
            if (
                reflex_distillation_observations.shape
                != (len(demonstrations), observation_size)
                or reflex_distillation_actions.shape
                != (len(demonstrations), action_size)
                or gate_scales.shape != (len(demonstrations),)
                or not np.all(np.isfinite(reflex_distillation_observations))
                or not np.all(np.isfinite(reflex_distillation_actions))
                or not np.all(np.isfinite(gate_scales))
                or np.any(gate_scales <= 0.0)
                or np.any(gate_scales > 1.0)
            ):
                raise RuntimeError(
                    "Reflex Distillation demonstrations violate the compiled contracts"
                )
        bilateral_symmetry = compile_bilateral_symmetry(
            self.bilateral_symmetry,
            request["compiled"]["observationContract"],
            action_size,
        )
        residual_scale_vector = (
            program_residual_scale_vector(action_transform, action_size)
            if is_program_controller_residual(action_transform)
            else None
        )
        residual_gate_scale_state = 0.0
        previous_applied_residual_state: np.ndarray | None = None
        architecture: dict[str, Any] = {"kind": "mlp-actor-critic", "observationSize": observation_size, "actionSize": action_size, "hiddenSizes": self.hidden_sizes, "activation": "tanh", "distribution": "diagonal-normal"}
        offsets: dict[str, int] = {}
        channels_by_name: dict[str, dict[str, Any]] = {}
        offset = 0
        for channel in request["compiled"]["observationContract"]["channels"]:
            offsets[str(channel["name"])] = offset
            channels_by_name[str(channel["name"])] = channel
            offset += int(channel["size"])
        identity_normalizer_indices = np.asarray([], dtype=np.int64)
        if policy_observation_contract is not None:
            architecture["policyObservation"] = (
                policy_observation_contract
            )
            feature_offset = physical_observation_size
            identity_feature_indices: list[int] = []
            for feature in policy_observation_contract["features"]:
                feature_size = int(feature["size"])
                if feature["normalization"] == "identity":
                    identity_feature_indices.extend(
                        range(
                            feature_offset,
                            feature_offset + feature_size,
                        )
                    )
                feature_offset += feature_size
            identity_normalizer_indices = np.asarray(
                identity_feature_indices,
                dtype=np.int64,
            )
        if bilateral_symmetry:
            architecture["bilateralSymmetry"] = bilateral_symmetry.contract
        if self.history_encoder:
            architecture["kind"] = "history-gru-actor-critic"
            if "channels" in self.history_encoder:
                architecture["history"] = {
                    "channels": [
                        {
                            "start": offsets[str(channel["channel"])],
                            "steps": int(channel["steps"]),
                            "size": int(channel["size"]),
                        }
                        for channel in self.history_encoder["channels"]
                    ],
                    "recurrentSize": int(self.history_encoder["recurrentSize"]),
                }
            else:
                architecture["history"] = {
                    "commandStart": offsets[str(self.history_encoder["commandChannel"])],
                    "appliedStart": offsets[str(self.history_encoder["appliedChannel"])],
                    "steps": int(self.history_encoder["steps"]),
                    "actionSize": action_size,
                    "recurrentSize": int(self.history_encoder["recurrentSize"]),
                }
        if self.command_mixture:
            if self.history_encoder:
                raise RuntimeError(
                    "Command mixture and history encoder cannot share one Trainer"
                )
            command_channel_name = str(
                self.command_mixture.get(
                    "commandChannel", "motion-command"
                )
            )
            command_channel = channels_by_name.get(command_channel_name)
            if (
                command_channel is None
                or command_channel.get("kind") != "command"
                or int(command_channel["size"]) != 3
            ):
                raise RuntimeError(
                    "Command mixture requires a three-value command Observation"
                )
            command_start = offsets[command_channel_name]
            architecture["kind"] = "command-mixture-actor-critic"
            architecture["commandMixture"] = {
                "kind": "analytic-command-magnitude-v1",
                "commandChannel": command_channel_name,
                "commandStart": command_start,
                "commandSize": 3,
                "experts": [
                    "forward",
                    "reverse",
                    "lateral",
                    "yaw",
                ],
            }
            identity_normalizer_indices = np.unique(
                np.concatenate([
                    identity_normalizer_indices,
                    np.arange(
                        command_start,
                        command_start + 3,
                        dtype=np.int64,
                    ),
                ])
            )
        artifact_action_transform = action_transform
        if is_program_controller_residual(artifact_action_transform):
            artifact_action_transform = {
                **artifact_action_transform,
                "controllerId": request["priorController"]["id"],
                "controllerHash": request["priorControllerHash"],
            }
        artifact_architecture = {
            **architecture,
            "actionTransform": artifact_action_transform,
            "actorExecution": checkpoint_actor_execution,
        }
        network = create_policy_network(architecture)
        frozen_policy_anchor: torch.nn.Module | None = None
        normalizer = RunningNormalizer(
            observation_size,
            identity_indices=identity_normalizer_indices,
        )
        normalizer_frozen = False
        if warm_start_config:
            parent_architecture_hash = hash_json(
                warm_start_config.get("architecture")
            )
            trainer_architecture_hash = hash_json(artifact_architecture)
            architecture_differences = structured_differences(
                warm_start_config.get("architecture"),
                artifact_architecture,
            )
            if (
                warm_start_config.get("normalizerMode") != "frozen"
                or warm_start_config.get("trustRegion", {}).get("kind")
                != "reverse-kl-to-frozen-policy"
                or architecture_differences
            ):
                raise RuntimeError(
                    "Warm-start Policy architecture or trust-region contract does not match this Trainer "
                    f"(parent={parent_architecture_hash}, trainer={trainer_architecture_hash}; "
                    f"differences={architecture_differences})"
                )
            policy_root = Path(str(warm_start_config["root"])).resolve()
            policies_root = (Path(request["projectDir"]) / "policies").resolve()
            if policies_root not in policy_root.parents:
                raise RuntimeError("Warm-start Policy path escapes the project")
            if hash_file(policy_root / "model.pt") != warm_start_config["modelHash"]:
                raise RuntimeError("Warm-start Policy model bytes changed")
            parent_normalizer = json.loads(
                (policy_root / "normalizer.json").read_text()
            )
            if structured_differences(
                parent_normalizer,
                warm_start_config["normalizer"],
            ):
                raise RuntimeError("Warm-start Policy normalizer changed")
            parent_state = torch.load(
                policy_root / "model.pt",
                map_location="cpu",
                weights_only=True,
            )
            network.load_state_dict(parent_state)
            frozen_policy_anchor = create_policy_network(architecture)
            frozen_policy_anchor.load_state_dict(parent_state)
            frozen_policy_anchor.eval()
            for parameter in frozen_policy_anchor.parameters():
                parameter.requires_grad_(False)
            count = float(parent_normalizer["count"])
            mean = np.asarray(parent_normalizer["mean"], dtype=np.float64)
            variance = np.asarray(
                parent_normalizer["variance"], dtype=np.float64
            )
            if (
                not np.isfinite(count)
                or count <= 0.0
                or mean.shape != (observation_size,)
                or variance.shape != (observation_size,)
                or not np.all(np.isfinite(mean))
                or not np.all(np.isfinite(variance))
                or np.any(variance <= 0.0)
            ):
                raise RuntimeError(
                    "Warm-start Policy normalizer violates the Observation contract"
                )
            normalizer.count = count
            normalizer.mean = mean
            normalizer.m2 = variance * count
            normalizer_frozen = True
        else:
            if self.action_transform:
                zero_policy_actor_output(network)
            with torch.no_grad():
                network.log_std.fill_(self.initial_log_std)
        optimizer = torch.optim.Adam(
            network.parameters(), lr=float(config["learningRate"])
        )
        total_steps = int(config["totalSteps"]); rollout_steps = int(config["rolloutSteps"])
        progress_step_interval = max(
            rollout_steps,
            int(np.ceil(total_steps / (32.0 * rollout_steps)))
            * rollout_steps,
        )
        next_progress_step = progress_step_interval
        emit_training_progress({
            "event": "training-start",
            "trainer": request.get("trainer", {}).get(
                "id", self.__class__.__name__
            ),
            "totalSteps": total_steps,
            "rolloutSteps": rollout_steps,
            "checkpointSelection": deterministic_checkpoint_scope,
        })
        metrics: list[dict[str, Any]] = []
        episode_reward = 0.0; completed_rewards: list[float] = []
        mission_phase_samples: dict[str, dict[str, Any]] = {}
        policy_anchor_observation_tensor: torch.Tensor | None = None
        policy_anchor_reference_mean: torch.Tensor | None = None
        policy_anchor_reference_log_std: torch.Tensor | None = None
        policy_anchor_observation_count = 0
        warm_start_anchor_probe: dict[str, Any] | None = None
        if frozen_policy_anchor is not None:
            policy_anchor_observations: list[np.ndarray] = []
            warm_start_anchor_probe = run_deterministic_mission_probe(
                request=request,
                curriculum=curriculum,
                network=frozen_policy_anchor,
                normalizer=normalizer,
                action_transform=action_transform,
                residual_scale_vector=residual_scale_vector,
                lows=lows,
                highs=highs,
                seed=seed,
                actor_execution=checkpoint_actor_execution,
                policy_observation_contract=policy_observation_contract,
                probes_per_scenario=(
                    deterministic_checkpoint_probes_per_scenario
                ),
                active_observation_sink=policy_anchor_observations,
            )
            if not policy_anchor_observations:
                raise RuntimeError(
                    "Warm-start trust region found no active parent-policy states "
                    "in the deterministic complete-Mission probe"
                )
            anchor_indices = np.arange(len(policy_anchor_observations))
            if len(anchor_indices) > 512:
                anchor_indices = np.linspace(
                    0,
                    len(anchor_indices) - 1,
                    num=512,
                    dtype=np.int64,
                )
            policy_anchor_observation_tensor = torch.tensor(
                np.asarray(
                    [
                        policy_anchor_observations[int(index)]
                        for index in anchor_indices
                    ]
                ),
                dtype=torch.float32,
            )
            policy_anchor_observation_count = len(
                policy_anchor_observation_tensor
            )
            with torch.no_grad():
                (
                    policy_anchor_reference_mean,
                    _,
                    policy_anchor_reference_log_std,
                ) = frozen_policy_anchor(policy_anchor_observation_tensor)
            network.train()
        elite_replay_observations: deque[np.ndarray] = deque(
            maxlen=int(elite_replay_config["capacity"])
            if elite_replay_config
            else 1
        )
        elite_replay_actions: deque[np.ndarray] = deque(
            maxlen=int(elite_replay_config["capacity"])
            if elite_replay_config
            else 1
        )
        elite_replay_rng = np.random.default_rng(seed + 50_000_000)
        episode_elite_candidates: list[tuple[np.ndarray, np.ndarray]] = []
        episode_elite_admitted = False
        elite_replay_admissions = 0
        elite_replay_mirrored_admissions = 0
        elite_replay_episode_admissions = 0
        elite_replay_admission_coverage: dict[str, dict[str, Any]] = {}
        program_reference_samples: list[dict[str, Any]] = []
        program_reference_observations: np.ndarray | None = None
        program_reference_gate_scales: np.ndarray | None = None
        program_reference_coverage: dict[str, dict[str, Any]] = {}
        deterministic_checkpoint_candidates: list[dict[str, Any]] = []
        selected_checkpoint_state: dict[str, torch.Tensor] | None = None
        selected_checkpoint_normalizer: dict[str, Any] | None = None
        selected_checkpoint_rank: dict[str, Any] | None = None
        selected_checkpoint_steps: int | None = None
        selected_checkpoint_probe: dict[str, Any] | None = None
        checkpoint_every_steps = (
            int(deterministic_checkpoint_config["everySteps"])
            if deterministic_checkpoint_config
            else total_steps
        )
        checkpoint_minimum_steps = (
            int(
                deterministic_checkpoint_config.get(
                    "minimumSteps", checkpoint_every_steps
                )
            )
            if deterministic_checkpoint_config
            else total_steps
        )
        next_checkpoint_step = max(
            checkpoint_every_steps,
            (
                (checkpoint_minimum_steps + checkpoint_every_steps - 1)
                // checkpoint_every_steps
            )
            * checkpoint_every_steps,
        )

        def consider_deterministic_checkpoint(
            probe_override: dict[str, Any] | None = None,
        ) -> None:
            nonlocal selected_checkpoint_state
            nonlocal selected_checkpoint_normalizer
            nonlocal selected_checkpoint_rank
            nonlocal selected_checkpoint_steps
            nonlocal selected_checkpoint_probe
            emit_training_progress({
                "event": "checkpoint-start",
                "steps": completed_steps,
                "totalSteps": total_steps,
                "scope": deterministic_checkpoint_scope,
            })
            probe = (
                probe_override
                if probe_override is not None
                else run_deterministic_mission_probe(
                    request=request,
                    curriculum=curriculum,
                    network=network,
                    normalizer=normalizer,
                    action_transform=action_transform,
                    residual_scale_vector=residual_scale_vector,
                    lows=lows,
                    highs=highs,
                    seed=seed,
                    actor_execution=checkpoint_actor_execution,
                    policy_observation_contract=(
                        policy_observation_contract
                    ),
                    probes_per_scenario=(
                        deterministic_checkpoint_probes_per_scenario
                    ),
                    active_reference_sink=(
                        program_reference_samples
                        if program_reference_config
                        and completed_steps == 0
                        else None
                    ),
                )
            )
            rank = (
                deterministic_checkpoint_rank(probe)
                if deterministic_checkpoint_scope == "complete-mission"
                else deterministic_curriculum_checkpoint_rank(probe)
            )
            candidate = {
                "steps": completed_steps,
                "rank": rank,
                "maximumAbsoluteRawActorMean": probe[
                    "maximumAbsoluteRawActorMean"
                ],
                "actorInferenceCount": probe["actorInferenceCount"],
                "actorHeldStepCount": probe["actorHeldStepCount"],
            }
            deterministic_checkpoint_candidates.append(candidate)
            if (
                include_initial_program_policy
                and completed_steps == 0
                and probe["maximumAbsoluteRawActorMean"] != 0.0
            ):
                raise RuntimeError(
                    "Initial Program Policy checkpoint actor mean is not exactly zero"
                )
            if include_initial_program_policy:
                candidate["programSafeAgainstInitial"] = (
                    {
                        "eligible": True,
                        "rule": "program-equivalent-baseline",
                    }
                    if completed_steps == 0
                    else (
                        program_safe_complete_mission_improvement(
                            rank,
                            deterministic_checkpoint_candidates[0]["rank"],
                        )
                        if deterministic_checkpoint_scope == "complete-mission"
                        else program_safe_curriculum_improvement(
                            rank,
                            deterministic_checkpoint_candidates[0]["rank"],
                            request.get("promotionObjective"),
                        )
                    )
                )
            if include_warm_start_policy_baseline:
                candidate["warmStartSafeAgainstInitial"] = (
                    {
                        "eligible": True,
                        "rule": "warm-start-checkpoint-equivalent-baseline",
                    }
                    if completed_steps == 0
                    else (
                        program_safe_complete_mission_improvement(
                            rank,
                            deterministic_checkpoint_candidates[0]["rank"],
                        )
                        if deterministic_checkpoint_scope == "complete-mission"
                        else program_safe_curriculum_improvement(
                            rank,
                            deterministic_checkpoint_candidates[0]["rank"],
                            request.get("promotionObjective"),
                        )
                    )
                )
            eligible = (
                (
                    not include_initial_program_policy
                    or candidate["programSafeAgainstInitial"]["eligible"]
                )
                and (
                    not include_warm_start_policy_baseline
                    or candidate["warmStartSafeAgainstInitial"]["eligible"]
                )
            )
            if (
                eligible
                and (
                    selected_checkpoint_rank is None
                    or tuple(rank["comparisonKey"])
                    > tuple(selected_checkpoint_rank["comparisonKey"])
                )
            ):
                selected_checkpoint_state = {
                    name: tensor.detach().clone()
                    for name, tensor in network.state_dict().items()
                }
                selected_checkpoint_normalizer = {
                    "count": float(normalizer.count),
                    "mean": normalizer.mean.copy(),
                    "m2": normalizer.m2.copy(),
                }
                selected_checkpoint_rank = rank
                selected_checkpoint_steps = completed_steps
                selected_checkpoint_probe = probe
            checkpoint_directory = (
                output_dir
                / "checkpoints"
                / f"{completed_steps:08d}"
            )
            checkpoint_directory.mkdir(parents=True, exist_ok=False)
            torch.save(
                network.state_dict(),
                checkpoint_directory / "model.pt",
            )
            write_json(
                checkpoint_directory / "normalizer.json",
                {
                    "count": normalizer.count,
                    "mean": normalizer.mean.tolist(),
                    "variance": normalizer.variance.tolist(),
                },
            )
            write_json(
                checkpoint_directory / "evaluation.json",
                {
                    "version": 1,
                    "scope": deterministic_checkpoint_scope,
                    "steps": completed_steps,
                    "candidate": candidate,
                    "probe": {
                        "actionMode": probe["actionMode"],
                        "actorExecution": probe["actorExecution"],
                        "actorInferenceCount": probe[
                            "actorInferenceCount"
                        ],
                        "actorHeldStepCount": probe[
                            "actorHeldStepCount"
                        ],
                        "trainingBudgetCharged": probe[
                            "trainingBudgetCharged"
                        ],
                        "maximumAbsoluteRawActorMean": probe[
                            "maximumAbsoluteRawActorMean"
                        ],
                        "episodes": [
                            {
                                "curriculum": sample["curriculum"],
                                "scenario": sample["scenario"],
                                "probeRepeat": sample.get("probeRepeat", 0),
                                "environmentSeed": sample["environmentSeed"],
                                "domainSeed": sample["domainSeed"],
                                "actorInferenceCount": sample[
                                    "actorInferenceCount"
                                ],
                                "actorHeldStepCount": sample[
                                    "actorHeldStepCount"
                                ],
                                "curriculumValidation": sample[
                                    "curriculumValidation"
                                ],
                            }
                            for sample in probe["episodes"]
                        ],
                    },
                },
            )
            emit_training_progress({
                "event": "checkpoint-complete",
                "steps": completed_steps,
                "totalSteps": total_steps,
                "scope": deterministic_checkpoint_scope,
                "eligible": eligible,
                "selectedSoFar": selected_checkpoint_steps == completed_steps,
                "maximumBodyTiltRad": rank.get("maximumBodyTiltRad"),
                "minimumTaskProgressRatio": rank.get(
                    "minimumTaskProgressRatio"
                ),
                "minimumRecoveryStableProgress": rank.get(
                    "minimumRecoveryStableProgress"
                ),
            })
            network.train()

        def finalize_program_reference() -> None:
            nonlocal program_reference_observations
            nonlocal program_reference_gate_scales
            eligible_samples = [
                sample
                for sample in program_reference_samples
                if sample["completeMissionStage"] is True
            ]
            if not eligible_samples:
                raise RuntimeError(
                    "Program Reference found no actor-authorized states in a complete Mission"
                )
            maximum_samples = int(
                program_reference_config["maximumSamples"]
            )
            selected_indices = np.arange(len(eligible_samples))
            if len(selected_indices) > maximum_samples:
                selected_indices = np.linspace(
                    0,
                    len(selected_indices) - 1,
                    num=maximum_samples,
                    dtype=np.int64,
                )
            retained_samples = [
                eligible_samples[int(index)]
                for index in selected_indices
            ]
            program_reference_observations = np.asarray(
                [sample["observation"] for sample in retained_samples],
                dtype=np.float32,
            )
            program_reference_gate_scales = np.asarray(
                [sample["gateScale"] for sample in retained_samples],
                dtype=np.float32,
            )
            if (
                program_reference_observations.shape
                != (len(retained_samples), observation_size)
                or program_reference_gate_scales.shape
                != (len(retained_samples),)
                or not np.all(np.isfinite(program_reference_observations))
                or not np.all(np.isfinite(program_reference_gate_scales))
                or np.any(program_reference_gate_scales <= 0.0)
                or np.any(program_reference_gate_scales > 1.0)
            ):
                raise RuntimeError(
                    "Program Reference samples violate the compiled contracts"
                )
            for sample in eligible_samples:
                key = f"{sample['curriculum']}:{sample['scenario']}"
                coverage = program_reference_coverage.setdefault(
                    key,
                    {
                        "curriculum": sample["curriculum"],
                        "scenario": sample["scenario"],
                        "observedActiveStates": 0,
                        "retainedActiveStates": 0,
                        "missionPhases": {},
                    },
                )
                coverage["observedActiveStates"] += 1
                phase = str(sample.get("missionPhase") or "unknown")
                coverage["missionPhases"][phase] = (
                    int(coverage["missionPhases"].get(phase, 0)) + 1
                )
            for sample in retained_samples:
                key = f"{sample['curriculum']}:{sample['scenario']}"
                program_reference_coverage[key][
                    "retainedActiveStates"
                ] += 1

        if (
            include_initial_program_policy
            or include_warm_start_policy_baseline
        ):
            consider_deterministic_checkpoint(
                warm_start_anchor_probe
                if include_warm_start_policy_baseline
                else None
            )
        if program_reference_config:
            finalize_program_reference()

        while completed_steps < total_steps:
            batch_obs: list[np.ndarray] = []; batch_actions: list[np.ndarray] = []; batch_log_probs: list[float] = []; batch_rewards: list[float] = []; batch_dones: list[float] = []; batch_values: list[float] = []
            batch_mirrored_obs: list[np.ndarray] = []
            batch_base_rewards: list[float] = []; batch_quality_penalties: list[float] = []; batch_quality_terms: dict[str, list[float]] = {name: [] for name in QUALITY_REWARD_REFERENCES}
            batch_mission_bonuses: list[float] = []; batch_mission_terms: dict[str, list[float]] = {name: [] for name in ("commandProgress", "velocityTracking", "decelerationTracking", "transitionTracking", "yawTracking", "crossTrackPenalty", "bodyTiltPenalty", "stopStability", "airborneRunning", "recoverySuccess", "recoveryRelapsePenalty", "phaseTimeoutPenalty", "timeoutFreeCompletion")}
            batch_recovery_bonuses: list[float] = []; batch_recovery_terms: dict[str, list[float]] = {name: [] for name in ("upright", "height", "stillness", "support", "tiltEscape", "taskTargetProgress", "taskTargetEntry")}
            batch_residual_gate_scales: list[float] = []
            batch_residual_l2: list[float] = []
            batch_policy_masks: list[float] = []
            batch_elite_replay_losses: list[float] = []
            batch_reflex_distillation_losses: list[float] = []
            batch_symmetry_losses: list[float] = []
            batch_frozen_policy_kls: list[float] = []
            batch_attempted_frozen_policy_kls: list[float] = []
            batch_policy_anchor_losses: list[float] = []
            batch_program_reference_losses: list[float] = []
            batch_program_reference_residual_rms: list[float] = []
            batch_attempted_program_reference_residual_rms: list[float] = []
            trust_region_rollback_count = 0
            trust_region_accepted_steps = 0
            program_reference_rollback_count = 0
            program_reference_accepted_steps = 0
            for _ in range(min(rollout_steps, total_steps - completed_steps)):
                if not normalizer_frozen:
                    normalizer.update(observation)
                    if (
                        bilateral_symmetry
                        and bilateral_symmetry.contract.get(
                            "augmentNormalizer", False
                        )
                    ):
                        normalizer.update(
                            bilateral_symmetry.mirror_observation(observation)
                        )
                normalized = normalizer.normalize(observation)
                mirrored_normalized = (
                    normalizer.normalize(
                        bilateral_symmetry.mirror_observation(observation)
                    )
                    if bilateral_symmetry
                    else None
                )
                obs_tensor = torch.from_numpy(normalized).unsqueeze(0)
                with torch.no_grad():
                    mean, value, log_std = network(obs_tensor); distribution = torch.distributions.Normal(mean, log_std.exp()); action_tensor = distribution.sample(); log_prob = distribution.log_prob(action_tensor).sum(-1)
                raw_action = action_tensor[0].numpy()
                prior_telemetry: dict[str, Any] | None = None
                if is_program_controller_residual(action_transform):
                    if program_prior is None: raise RuntimeError("Program residual prior is unavailable")
                    (
                        transformed,
                        residual_gate_scale,
                        prior_telemetry,
                        applied_residual,
                    ) = apply_program_residual_training_action(
                        action_transform,
                        program_prior,
                        raw_action,
                        observation_map,
                        float(environment.data.time),
                        residual_gate_scale_state,
                        environment.control_dt,
                        environment.runtime_state(),
                        previous_applied_residual_state,
                    )
                    residual_gate_scale_state = residual_gate_scale
                    previous_applied_residual_state = (
                        applied_residual.copy()
                    )
                    batch_residual_gate_scales.append(residual_gate_scale)
                    batch_policy_masks.append(residual_gate_scale)
                    batch_residual_l2.append(
                        float(
                            np.linalg.norm(applied_residual)
                            / np.sqrt(applied_residual.size)
                        )
                    )
                else:
                    transformed = transform_policy_action(raw_action, observation_map, action_transform, float(environment.data.time))
                    batch_policy_masks.append(1.0)
                actor_authority = float(batch_policy_masks[-1]) * (
                    float(np.max(residual_scale_vector))
                    if residual_scale_vector is not None
                    else 1.0
                )
                if elite_replay_config and actor_authority > 0.0:
                    episode_elite_candidates.append(
                        (observation.copy(), raw_action.astype(np.float32))
                    )
                    tail_steps = int(elite_replay_config["tailSteps"])
                    if len(episode_elite_candidates) > tail_steps:
                        del episode_elite_candidates[:-tail_steps]
                action = np.clip(transformed, lows, highs)
                result = environment.step(
                    action,
                    motion_reference=controller_motion_reference(
                        prior_telemetry
                    ),
                )
                quality_penalty, quality_terms = quality_reward_penalty(result.info, config.get("qualityReward"))
                mission_bonus, mission_terms = mission_reward_bonus(result.info, config.get("missionReward"), actor_authority)
                recovery_bonus, recovery_terms = recovery_reward_bonus(
                    result.info,
                    prior_telemetry,
                    config.get("recoveryReward"),
                    actor_authority,
                )
                learning_reward = result.reward - quality_penalty + mission_bonus + recovery_bonus
                curriculum_index = int(domain_samples[-1]["curriculumIndex"])
                curriculum_active_policy_steps[curriculum_index] += int(actor_authority > 0.0)
                curriculum_actor_authority_sums[curriculum_index] += actor_authority
                curriculum_learning_reward_sums[curriculum_index] += learning_reward
                episode_sample = domain_samples[-1]
                episode_sample["activePolicySteps"] += int(actor_authority > 0.0)
                episode_sample["actorAuthoritySum"] += actor_authority
                previous_target_satisfied = episode_recovery_target_satisfied
                previous_contributed_target_entries = int(
                    episode_sample.get(
                        "actorContributedRecoveryTargetEntryCount", 0
                    )
                )
                episode_recovery_target_satisfied = record_mission_outcome_step(
                    episode_sample,
                    result.info,
                    actor_authority,
                    episode_recovery_target_satisfied,
                    time_seconds=float(environment.data.time),
                    program_telemetry=prior_telemetry,
                )
                actor_target_entry = bool(
                    actor_authority > 0.0
                    and episode_recovery_target_satisfied
                    and not previous_target_satisfied
                )
                actor_contributed_target_entry = bool(
                    int(
                        episode_sample.get(
                            "actorContributedRecoveryTargetEntryCount", 0
                        )
                    )
                    > previous_contributed_target_entries
                )
                elite_triggered = bool(
                    elite_replay_config
                    and (
                        actor_target_entry
                        if elite_replay_config["trigger"]
                        == "actor-recovery-target-entry"
                        else actor_contributed_target_entry
                    )
                )
                if (
                    elite_replay_config
                    and elite_triggered
                    and not episode_elite_admitted
                    and (
                        elite_replay_config.get("scope", "all-progression")
                        == "all-progression"
                        or episode_sample.get("completeMissionStage") is True
                    )
                ):
                    for elite_observation, elite_action in episode_elite_candidates:
                        elite_replay_observations.append(elite_observation)
                        elite_replay_actions.append(elite_action)
                        if (
                            bilateral_symmetry
                            and bilateral_symmetry.contract.get(
                                "mirrorEliteReplay", False
                            )
                        ):
                            elite_replay_observations.append(
                                bilateral_symmetry.mirror_observation(
                                    elite_observation
                                ).astype(np.float32)
                            )
                            elite_replay_actions.append(
                                bilateral_symmetry.mirror_action(
                                    elite_action
                                ).astype(np.float32)
                            )
                            elite_replay_mirrored_admissions += 1
                    elite_replay_admissions += len(episode_elite_candidates)
                    elite_replay_episode_admissions += 1
                    admission_key = (
                        f"{episode_sample['curriculum']}:"
                        f"{episode_sample['scenario']}"
                    )
                    admission = elite_replay_admission_coverage.setdefault(
                        admission_key,
                        {
                            "curriculum": episode_sample["curriculum"],
                            "scenario": episode_sample["scenario"],
                            "completeMissionStage": bool(
                                episode_sample.get("completeMissionStage")
                            ),
                            "episodes": 0,
                            "transitions": 0,
                            "mirroredTransitions": 0,
                        },
                    )
                    admission["episodes"] += 1
                    admission["transitions"] += len(episode_elite_candidates)
                    admission["mirroredTransitions"] += (
                        len(episode_elite_candidates)
                        if bilateral_symmetry
                        and bilateral_symmetry.contract.get(
                            "mirrorEliteReplay", False
                        )
                        else 0
                    )
                    episode_elite_admitted = True
                episode_reward += learning_reward
                done = result.terminated or result.truncated
                batch_obs.append(normalized); batch_actions.append(raw_action.astype(np.float32)); batch_log_probs.append(float(log_prob.item())); batch_rewards.append(learning_reward); batch_dones.append(float(done)); batch_values.append(float(value.item()))
                if mirrored_normalized is not None:
                    batch_mirrored_obs.append(mirrored_normalized)
                batch_base_rewards.append(result.reward); batch_quality_penalties.append(quality_penalty)
                for name, value in quality_terms.items():
                    batch_quality_terms.setdefault(name, []).append(value)
                batch_mission_bonuses.append(mission_bonus)
                for name, value in mission_terms.items(): batch_mission_terms[name].append(value)
                batch_recovery_bonuses.append(recovery_bonus)
                for name, value in recovery_terms.items(): batch_recovery_terms[name].append(value)
                phase_id = result.info.get("missionPhase")
                if phase_id is not None:
                    curriculum_id = str(domain_samples[-1]["curriculum"])
                    phase_key = f"{curriculum_id}:{phase_id}"
                    sample = mission_phase_samples.setdefault(phase_key, {
                        "curriculum": curriculum_id,
                        "role": domain_samples[-1]["role"],
                        "task": domain_samples[-1]["task"],
                        "phase": str(phase_id),
                        "intent": result.info.get("missionIntent"),
                        "steps": 0,
                        "activePolicySteps": 0,
                        "actorAuthoritySum": 0.0,
                        "baseRewardSum": 0.0,
                        "missionRewardSum": 0.0,
                        "recoveryRewardSum": 0.0,
                        "learningRewardSum": 0.0,
                        "qualityPenaltySum": 0.0,
                        "commandedProgressM": 0.0,
                    })
                    sample["steps"] += 1
                    sample["activePolicySteps"] += int(actor_authority > 0.0)
                    sample["actorAuthoritySum"] += actor_authority
                    sample["baseRewardSum"] += float(result.reward)
                    sample["missionRewardSum"] += mission_bonus
                    sample["recoveryRewardSum"] += recovery_bonus
                    sample["learningRewardSum"] += learning_reward
                    sample["qualityPenaltySum"] += quality_penalty
                    sample["commandedProgressM"] += float(result.info.get("commandedProgressDeltaM", 0.0))
                observation_map = result.observation
                observation = policy_observation_vector(
                    observation_map,
                    request["compiled"]["observationContract"]["channels"],
                    program_prior,
                    policy_observation_contract,
                )
                completed_steps += 1
                domain_samples[-1]["steps"] += 1
                curriculum_step_counts[int(domain_samples[-1]["curriculumIndex"])] += 1
                if done:
                    domain_samples[-1]["completed"] = True
                    domain_samples[-1]["observedDurationSeconds"] = float(environment.data.time)
                    domain_samples[-1]["missionCompleted"] = bool(environment.mission_completed)
                    domain_samples[-1]["missionPrefixCompleted"] = bool(environment.mission_prefix_completed)
                    completed_rewards.append(episode_reward); episode_reward = 0.0
                    if completed_steps < total_steps:
                        environment = make_environment()
                        if program_prior is not None:
                            program_prior = load_program_controller(
                                Path(request["priorControllerRoot"]),
                                request["priorController"],
                                compiled_mujoco_runtime_context(
                                    Path(request["modelPath"]),
                                    request["compiled"],
                                ),
                            )
                            program_prior.reset(seed + episode_index)
                        residual_gate_scale_state = 0.0
                        previous_applied_residual_state = None
                        episode_elite_candidates = []
                        episode_elite_admitted = False
                        observation_map = environment.reset()
                        episode_start_phase = domain_samples[-1].get(
                            "episodeStartPhase"
                        )
                        if episode_start_phase is not None:
                            if program_prior is None:
                                raise RuntimeError(
                                    "Event-centered Training requires a "
                                    "Program prior"
                                )
                            (
                                observation_map,
                                program_warmup_steps,
                            ) = warmup_program_prior_to_mission_phase(
                                environment,
                                program_prior,
                                observation_map,
                                str(episode_start_phase),
                                lows,
                                highs,
                            )
                            domain_samples[-1][
                                "programWarmupSteps"
                            ] = program_warmup_steps
                            domain_samples[-1][
                                "programWarmupSeconds"
                            ] = float(
                                program_warmup_steps
                                * environment.control_dt
                            )
                        observation = policy_observation_vector(
                            observation_map,
                            request["compiled"]["observationContract"][
                                "channels"
                            ],
                            program_prior,
                            policy_observation_contract,
                        )
                        episode_recovery_target_satisfied = (
                            environment.recovery_target_satisfied()
                        )
            with torch.no_grad():
                normalized = normalizer.normalize(observation); _, next_value, _ = network(torch.from_numpy(normalized).unsqueeze(0)); bootstrap = float(next_value.item())
            advantages = np.zeros(len(batch_rewards), dtype=np.float32); last_advantage = 0.0
            for index in reversed(range(len(batch_rewards))):
                next_nonterminal = 1.0 - batch_dones[index]
                following = bootstrap if index == len(batch_rewards) - 1 else batch_values[index + 1]
                delta = batch_rewards[index] + float(config["gamma"]) * following * next_nonterminal - batch_values[index]
                last_advantage = delta + float(config["gamma"]) * float(config["gaeLambda"]) * next_nonterminal * last_advantage
                advantages[index] = last_advantage
            returns = advantages + np.asarray(batch_values, dtype=np.float32)
            policy_masks = np.asarray(batch_policy_masks, dtype=np.float32)
            advantages = normalize_masked_advantages(advantages, policy_masks)
            tensors = (torch.tensor(np.asarray(batch_obs)), torch.tensor(np.asarray(batch_actions)), torch.tensor(np.asarray(batch_log_probs)), torch.tensor(advantages), torch.tensor(returns), torch.tensor(policy_masks))
            mirrored_observation_tensor = (
                torch.tensor(np.asarray(batch_mirrored_obs))
                if bilateral_symmetry
                else None
            )
            program_reference_observation_tensor = (
                torch.tensor(
                    normalizer.normalize(program_reference_observations),
                    dtype=torch.float32,
                )
                if program_reference_observations is not None
                else None
            )
            program_reference_gate_tensor = (
                torch.tensor(
                    program_reference_gate_scales,
                    dtype=torch.float32,
                ).unsqueeze(-1)
                if program_reference_gate_scales is not None
                else None
            )
            program_reference_scale_tensor = (
                torch.tensor(
                    residual_scale_vector,
                    dtype=torch.float32,
                ).unsqueeze(0)
                if program_reference_config
                and residual_scale_vector is not None
                else None
            )
            losses: list[float] = []
            indices = np.arange(len(batch_rewards))
            for _ in range(int(config["epochs"])):
                np.random.shuffle(indices)
                for start in range(0, len(indices), int(config["minibatchSize"])):
                    selected = indices[start:start + int(config["minibatchSize"])]
                    obs_t, action_t, old_log_t, advantage_t, return_t, policy_mask_t = (tensor[selected] for tensor in tensors)
                    mean, value, log_std = network(obs_t); distribution = torch.distributions.Normal(mean, log_std.exp()); new_log = distribution.log_prob(action_t).sum(-1); entropy = masked_mean(distribution.entropy().sum(-1), policy_mask_t)
                    ratio = (new_log - old_log_t).exp(); clipped = torch.clamp(ratio, 1.0 - float(config["clipRatio"]), 1.0 + float(config["clipRatio"]))
                    policy_loss = -masked_mean(torch.min(ratio * advantage_t, clipped * advantage_t), policy_mask_t); value_loss = 0.5 * torch.square(value - return_t).mean()
                    residual_penalty = float(config.get("residualPenalty", 0.0)) * masked_mean(torch.square(mean).mean(dim=-1), policy_mask_t)
                    elite_replay_loss = torch.zeros((), dtype=mean.dtype)
                    reflex_distillation_loss = torch.zeros(
                        (), dtype=mean.dtype
                    )
                    symmetry_loss = torch.zeros((), dtype=mean.dtype)
                    policy_anchor_loss = torch.zeros((), dtype=mean.dtype)
                    program_reference_loss = torch.zeros(
                        (), dtype=mean.dtype
                    )
                    frozen_policy_kl = torch.zeros((), dtype=mean.dtype)
                    if (
                        policy_anchor_observation_tensor is not None
                        and policy_anchor_reference_mean is not None
                        and policy_anchor_reference_log_std is not None
                    ):
                        anchor_mean, _, anchor_log_std = network(
                            policy_anchor_observation_tensor
                        )
                        frozen_policy_kl = (
                            diagonal_gaussian_reverse_kl(
                                policy_anchor_reference_mean,
                                policy_anchor_reference_log_std,
                                anchor_mean,
                                anchor_log_std,
                            ).mean()
                        )
                        policy_anchor_loss = float(
                            warm_start_config["trustRegion"]["coefficient"]
                        ) * frozen_policy_kl
                        batch_policy_anchor_losses.append(
                            float(policy_anchor_loss.detach().item())
                        )
                    if (
                        program_reference_config
                        and program_reference_observation_tensor is not None
                        and program_reference_gate_tensor is not None
                        and program_reference_scale_tensor is not None
                    ):
                        reference_mean, _, _ = network(
                            program_reference_observation_tensor
                        )
                        reference_applied_residual = (
                            reference_mean
                            * program_reference_gate_tensor
                            * program_reference_scale_tensor
                        )
                        program_reference_loss = float(
                            program_reference_config["coefficient"]
                        ) * torch.square(
                            reference_applied_residual
                        ).mean()
                        batch_program_reference_losses.append(
                            float(
                                program_reference_loss.detach().item()
                            )
                        )
                    if bilateral_symmetry and mirrored_observation_tensor is not None:
                        mirrored_mean, _, _ = network(
                            mirrored_observation_tensor[selected]
                        )
                        symmetry_error = torch.square(
                            mirrored_mean
                            - bilateral_symmetry.mirror_action_tensor(mean)
                        ).mean(dim=-1)
                        symmetry_loss = float(
                            bilateral_symmetry.contract[
                                "policyConsistencyCoefficient"
                            ]
                        ) * masked_mean(symmetry_error, policy_mask_t)
                        batch_symmetry_losses.append(
                            float(symmetry_loss.detach().item())
                        )
                    if elite_replay_config and elite_replay_observations:
                        elite_batch_size = min(
                            int(elite_replay_config["minibatchSize"]),
                            len(elite_replay_observations),
                        )
                        elite_indices = elite_replay_rng.integers(
                            0,
                            len(elite_replay_observations),
                            size=elite_batch_size,
                        )
                        elite_observations = normalizer.normalize(np.asarray([
                            elite_replay_observations[int(index)]
                            for index in elite_indices
                        ]))
                        elite_actions = np.asarray([
                            elite_replay_actions[int(index)]
                            for index in elite_indices
                        ])
                        elite_mean, _, _ = network(
                            torch.tensor(elite_observations)
                        )
                        elite_replay_loss = float(
                            elite_replay_config["coefficient"]
                        ) * torch.square(
                            elite_mean - torch.tensor(elite_actions)
                        ).mean()
                        batch_elite_replay_losses.append(
                            float(elite_replay_loss.detach().item())
                        )
                    if (
                        reflex_distillation_config
                        and reflex_distillation_observations is not None
                        and reflex_distillation_actions is not None
                        and completed_steps
                        < int(reflex_distillation_config["untilStep"])
                    ):
                        reflex_batch_size = min(
                            int(reflex_distillation_config["minibatchSize"]),
                            len(reflex_distillation_observations),
                        )
                        reflex_indices = reflex_distillation_rng.integers(
                            0,
                            len(reflex_distillation_observations),
                            size=reflex_batch_size,
                        )
                        reflex_observations = normalizer.normalize(
                            reflex_distillation_observations[reflex_indices]
                        )
                        reflex_actions = reflex_distillation_actions[
                            reflex_indices
                        ]
                        reflex_mean, _, _ = network(
                            torch.tensor(reflex_observations)
                        )
                        reflex_coefficient = float(
                            reflex_distillation_config["coefficient"]
                        ) * max(
                            0.0,
                            1.0
                            - completed_steps
                            / float(reflex_distillation_config["untilStep"]),
                        )
                        reflex_distillation_loss = reflex_coefficient * torch.square(
                            reflex_mean - torch.tensor(reflex_actions)
                        ).mean()
                        batch_reflex_distillation_losses.append(
                            float(reflex_distillation_loss.detach().item())
                        )
                    loss = policy_loss + value_loss + residual_penalty + elite_replay_loss + reflex_distillation_loss + symmetry_loss + policy_anchor_loss + program_reference_loss - float(config["entropyCoefficient"]) * entropy
                    network_state_before_step = (
                        {
                            name: tensor.detach().clone()
                            for name, tensor in network.state_dict().items()
                        }
                        if (
                            frozen_policy_anchor is not None
                            or program_reference_config is not None
                        )
                        else None
                    )
                    optimizer_state_before_step = (
                        deepcopy(optimizer.state_dict())
                        if (
                            frozen_policy_anchor is not None
                            or program_reference_config is not None
                        )
                        else None
                    )
                    optimizer.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(network.parameters(), 0.5); optimizer.step(); losses.append(float(loss.item()))
                    if (
                        frozen_policy_anchor is not None
                        and policy_anchor_observation_tensor is not None
                        and policy_anchor_reference_mean is not None
                        and policy_anchor_reference_log_std is not None
                        and network_state_before_step is not None
                        and optimizer_state_before_step is not None
                    ):
                        with torch.no_grad():
                            candidate_mean, _, candidate_log_std = network(
                                policy_anchor_observation_tensor
                            )
                            attempted_kl = (
                                diagonal_gaussian_reverse_kl(
                                    policy_anchor_reference_mean,
                                    policy_anchor_reference_log_std,
                                    candidate_mean,
                                    candidate_log_std,
                                ).mean()
                            )
                        attempted_kl_value = float(attempted_kl.item())
                        batch_attempted_frozen_policy_kls.append(
                            attempted_kl_value
                        )
                        if attempted_kl_value > float(
                            warm_start_config["trustRegion"]["maximumMeanKl"]
                        ):
                            network.load_state_dict(network_state_before_step)
                            optimizer.load_state_dict(
                                optimizer_state_before_step
                            )
                            trust_region_rollback_count += 1
                            batch_frozen_policy_kls.append(
                                float(frozen_policy_kl.detach().item())
                            )
                        else:
                            trust_region_accepted_steps += 1
                            batch_frozen_policy_kls.append(
                                attempted_kl_value
                            )
                    if (
                        program_reference_config
                        and program_reference_observation_tensor is not None
                        and program_reference_gate_tensor is not None
                        and program_reference_scale_tensor is not None
                        and network_state_before_step is not None
                        and optimizer_state_before_step is not None
                    ):
                        with torch.no_grad():
                            candidate_reference_mean, _, _ = network(
                                program_reference_observation_tensor
                            )
                            candidate_applied_residual = (
                                candidate_reference_mean
                                * program_reference_gate_tensor
                                * program_reference_scale_tensor
                            )
                            attempted_reference_rms = torch.sqrt(
                                torch.square(
                                    candidate_applied_residual
                                ).mean()
                            )
                        attempted_reference_rms_value = float(
                            attempted_reference_rms.item()
                        )
                        batch_attempted_program_reference_residual_rms.append(
                            attempted_reference_rms_value
                        )
                        if attempted_reference_rms_value > float(
                            program_reference_config[
                                "maximumAppliedResidualRms"
                            ]
                        ):
                            network.load_state_dict(
                                network_state_before_step
                            )
                            optimizer.load_state_dict(
                                optimizer_state_before_step
                            )
                            program_reference_rollback_count += 1
                            with torch.no_grad():
                                accepted_reference_mean, _, _ = network(
                                    program_reference_observation_tensor
                                )
                                accepted_applied_residual = (
                                    accepted_reference_mean
                                    * program_reference_gate_tensor
                                    * program_reference_scale_tensor
                                )
                                accepted_reference_rms = torch.sqrt(
                                    torch.square(
                                        accepted_applied_residual
                                    ).mean()
                                )
                            batch_program_reference_residual_rms.append(
                                float(accepted_reference_rms.item())
                            )
                        else:
                            program_reference_accepted_steps += 1
                            batch_program_reference_residual_rms.append(
                                attempted_reference_rms_value
                            )
            metrics.append({
                "steps": completed_steps, "meanLoss": float(np.mean(losses)), "meanEpisodeReward": float(np.mean(completed_rewards[-10:])) if completed_rewards else episode_reward,
                "meanBaseReward": float(np.mean(batch_base_rewards)), "meanQualityPenalty": float(np.mean(batch_quality_penalties)),
                "meanQualityTerms": {name: float(np.mean(values)) if values else 0.0 for name, values in batch_quality_terms.items()},
                "meanMissionReward": float(np.mean(batch_mission_bonuses)),
                "meanMissionTerms": {name: float(np.mean(values)) if values else 0.0 for name, values in batch_mission_terms.items()},
                "meanRecoveryReward": float(np.mean(batch_recovery_bonuses)),
                "meanRecoveryTerms": {name: float(np.mean(values)) if values else 0.0 for name, values in batch_recovery_terms.items()},
                "meanResidualGateScale": float(np.mean(batch_residual_gate_scales)) if batch_residual_gate_scales else None,
                "meanResidualL2": float(np.mean(batch_residual_l2)) if batch_residual_l2 else None,
                "activePolicyFraction": float(np.mean(policy_masks > 0.0)),
                "meanEliteReplayLoss": float(np.mean(batch_elite_replay_losses)) if batch_elite_replay_losses else None,
                "meanReflexDistillationLoss": float(np.mean(batch_reflex_distillation_losses)) if batch_reflex_distillation_losses else None,
                "reflexDistillationCoefficient": (
                    float(reflex_distillation_config["coefficient"])
                    * max(
                        0.0,
                        1.0
                        - completed_steps
                        / float(reflex_distillation_config["untilStep"]),
                    )
                    if reflex_distillation_config
                    else None
                ),
                "meanBilateralSymmetryLoss": float(np.mean(batch_symmetry_losses)) if batch_symmetry_losses else None,
                "meanFrozenPolicyKl": float(np.mean(batch_frozen_policy_kls)) if batch_frozen_policy_kls else None,
                "maximumFrozenPolicyKl": float(np.max(batch_frozen_policy_kls)) if batch_frozen_policy_kls else None,
                "maximumAttemptedFrozenPolicyKl": float(np.max(batch_attempted_frozen_policy_kls)) if batch_attempted_frozen_policy_kls else None,
                "meanPolicyAnchorLoss": float(np.mean(batch_policy_anchor_losses)) if batch_policy_anchor_losses else None,
                "meanProgramReferenceLoss": float(np.mean(batch_program_reference_losses)) if batch_program_reference_losses else None,
                "meanProgramReferenceAppliedResidualRms": float(np.mean(batch_program_reference_residual_rms)) if batch_program_reference_residual_rms else None,
                "maximumProgramReferenceAppliedResidualRms": float(np.max(batch_program_reference_residual_rms)) if batch_program_reference_residual_rms else None,
                "maximumAttemptedProgramReferenceAppliedResidualRms": float(np.max(batch_attempted_program_reference_residual_rms)) if batch_attempted_program_reference_residual_rms else None,
                "trustRegionRollbackCount": trust_region_rollback_count,
                "trustRegionAcceptedOptimizerSteps": trust_region_accepted_steps,
                "programReferenceRollbackCount": program_reference_rollback_count,
                "programReferenceAcceptedOptimizerSteps": program_reference_accepted_steps,
                "eliteReplayTransitions": len(elite_replay_observations),
                "eliteReplayEpisodeAdmissions": elite_replay_episode_admissions,
            })
            if (
                completed_steps >= next_progress_step
                or completed_steps == total_steps
            ):
                emit_training_progress({
                    "event": "rollout-complete",
                    "steps": completed_steps,
                    "totalSteps": total_steps,
                    "episodes": len(completed_rewards),
                    "meanEpisodeReward": metrics[-1][
                        "meanEpisodeReward"
                    ],
                    "activePolicyFraction": metrics[-1][
                        "activePolicyFraction"
                    ],
                })
                while next_progress_step <= completed_steps:
                    next_progress_step += progress_step_interval
            if deterministic_checkpoint_config and (
                completed_steps >= next_checkpoint_step
                or completed_steps == total_steps
            ):
                consider_deterministic_checkpoint()
                while next_checkpoint_step <= completed_steps:
                    next_checkpoint_step += checkpoint_every_steps

        assert_program_residual_authority(
            action_transform,
            completed_steps,
            sum(curriculum_active_policy_steps),
        )
        assert_step_share_curriculum_exposure(
            curriculum_sampling,
            curriculum,
            curriculum_step_counts,
        )
        deterministic_checkpoint_selection: dict[str, Any] | None = None
        if deterministic_checkpoint_config:
            if (
                not deterministic_checkpoint_candidates
                or deterministic_checkpoint_candidates[-1]["steps"]
                != completed_steps
            ):
                consider_deterministic_checkpoint()
            if (
                selected_checkpoint_state is None
                or selected_checkpoint_normalizer is None
                or selected_checkpoint_rank is None
                or selected_checkpoint_steps is None
            ):
                raise RuntimeError("Deterministic checkpoint selection found no candidate")
            network.load_state_dict(selected_checkpoint_state)
            normalizer.count = selected_checkpoint_normalizer["count"]
            normalizer.mean = selected_checkpoint_normalizer["mean"]
            normalizer.m2 = selected_checkpoint_normalizer["m2"]
            for candidate in deterministic_checkpoint_candidates:
                candidate["selected"] = (
                    candidate["steps"] == selected_checkpoint_steps
                )
            deterministic_checkpoint_selection = {
                **deterministic_checkpoint_config,
                "actorExecution": checkpoint_actor_execution,
                "trainingBudgetCharged": False,
                "initialProbeSource": (
                    "warm-start-trust-region-anchor"
                    if include_warm_start_policy_baseline
                    else (
                        "program-step-zero"
                        if include_initial_program_policy
                        else None
                    )
                ),
                "comparisonOrder": (
                    [
                        "minimumTimeoutFreeMissionsPerScenario",
                        "timeoutFreeMissionEpisodes",
                        "minimumCompletedMissionsPerScenario",
                        "missionCompletedEpisodes",
                        "minimumRecoveryStableTransitionsPerScenario",
                        "recoveryStableTransitionCount",
                        "minimumActorContributedTargetEntryEpisodesPerScenario",
                        "actorContributedTargetEntryEpisodes",
                        "minimumActorTargetEntryEpisodesPerScenario",
                        "actorTargetEntryEpisodes",
                        "negativeRecoveryRelapseCount",
                        "negativeMissionPhaseTimeoutEpisodes",
                        "minimumRecoveryStableProgress",
                        "meanRecoveryStableProgress",
                    ]
                    if deterministic_checkpoint_scope == "complete-mission"
                    else [
                        "negativeFallEpisodes",
                        "minimumSurvivalRate",
                        "meanSurvivalRate",
                        "minimumTaskProgressRatio",
                        "meanTaskProgressRatio",
                        "minimumDirectedPathEfficiency",
                        "meanDirectedPathEfficiency",
                        "negativeMaximumCrossTrackM",
                        "negativeMeanVelocityError",
                        "negativeMaximumBodyTiltRad",
                        "negativeMeanBodyTiltRad",
                        "negativeMeanStopRootPathM",
                        "negativeMeanStopAbsoluteYawMotionRad",
                        "negativeMotionQuality",
                    ]
                ),
                "tieBreak": "earliest-checkpoint",
                "latestTrainedSteps": completed_steps,
                "selectedSteps": selected_checkpoint_steps,
                "selectedProgramEquivalentInitialPolicy": (
                    include_initial_program_policy
                    and selected_checkpoint_steps == 0
                ),
                "selectedWarmStartEquivalentInitialPolicy": (
                    include_warm_start_policy_baseline
                    and selected_checkpoint_steps == 0
                ),
                "initialProgramPolicy": (
                    {
                        "included": True,
                        "step": 0,
                        "semantics": "program-controller-plus-zero-residual",
                        "programController": request["priorController"]["id"],
                        "controllerHash": request["priorControllerHash"],
                        "maximumAbsoluteRawActorMean": (
                            deterministic_checkpoint_candidates[0][
                                "maximumAbsoluteRawActorMean"
                            ]
                        ),
                    }
                    if include_initial_program_policy
                    else None
                ),
                "initialWarmStartPolicy": (
                    {
                        "included": True,
                        "step": 0,
                        "semantics": (
                            "immutable-warm-start-policy-checkpoint"
                            if warm_start_config.get("checkpoint")
                            else "immutable-warm-start-policy-head"
                        ),
                        "policy": warm_start_config["policy"],
                        "policyHash": warm_start_config["policyHash"],
                        "modelHash": warm_start_config["modelHash"],
                        "normalizerHash": warm_start_config[
                            "normalizerHash"
                        ],
                        "checkpoint": warm_start_config.get("checkpoint"),
                        "maximumAbsoluteRawActorMean": (
                            deterministic_checkpoint_candidates[0][
                                "maximumAbsoluteRawActorMean"
                            ]
                        ),
                    }
                    if include_warm_start_policy_baseline
                    else None
                ),
                "programSafeSelection": (
                    {
                        "baselineStep": 0,
                        "rule": (
                            "bilateral-complete-mission-dominance-over-program-step-0"
                            if deterministic_checkpoint_scope
                            == "complete-mission"
                            else (
                                "material-curriculum-balance-dominance-over-program-step-0"
                                if int(
                                    deterministic_checkpoint_candidates[0][
                                        "rank"
                                    ].get("planarCommandEpisodes", 0)
                                )
                                == 0
                                and int(
                                    deterministic_checkpoint_candidates[0][
                                        "rank"
                                    ].get("yawCommandEpisodes", 0)
                                )
                                == 0
                                else "material-curriculum-locomotion-dominance-over-program-step-0"
                            )
                        ),
                        "localActorEvidenceCanPromote": False,
                    }
                    if include_initial_program_policy
                    else None
                ),
                "warmStartSafeSelection": (
                    {
                        "baselineStep": 0,
                        "rule": (
                            "bilateral-complete-mission-dominance-over-warm-start"
                            if deterministic_checkpoint_scope
                            == "complete-mission"
                            else (
                                "material-curriculum-balance-dominance-over-warm-start"
                                if int(
                                    deterministic_checkpoint_candidates[0][
                                        "rank"
                                    ].get("planarCommandEpisodes", 0)
                                )
                                == 0
                                and int(
                                    deterministic_checkpoint_candidates[0][
                                        "rank"
                                    ].get("yawCommandEpisodes", 0)
                                )
                                == 0
                                else "material-curriculum-locomotion-dominance-over-warm-start"
                            )
                        ),
                        "localActorEvidenceCanPromote": False,
                    }
                    if include_warm_start_policy_baseline
                    else None
                ),
                "restoredEarlierCheckpoint": selected_checkpoint_steps
                != completed_steps,
                "selectedRank": selected_checkpoint_rank,
                "candidates": deterministic_checkpoint_candidates,
            }
        deterministic_final_probe_source: str | None = None
        if (
            progression
            and deterministic_checkpoint_scope == "complete-mission"
            and selected_checkpoint_probe is not None
        ):
            deterministic_mission_probe = selected_checkpoint_probe
            deterministic_final_probe_source = "selected-checkpoint-reuse"
        elif progression:
            deterministic_mission_probe = run_deterministic_mission_probe(
                request=request,
                curriculum=curriculum,
                network=network,
                normalizer=normalizer,
                action_transform=action_transform,
                residual_scale_vector=residual_scale_vector,
                lows=lows,
                highs=highs,
                seed=seed,
                actor_execution=checkpoint_actor_execution,
                policy_observation_contract=policy_observation_contract,
            )
            deterministic_final_probe_source = "post-selection-replay"
        else:
            deterministic_mission_probe = None
        if (
            deterministic_checkpoint_scope == "curriculum-suite"
            and selected_checkpoint_probe is not None
        ):
            deterministic_curriculum_probe = selected_checkpoint_probe
            deterministic_final_probe_source = "selected-checkpoint-reuse"
        elif deterministic_checkpoint_scope == "curriculum-suite":
            deterministic_curriculum_probe = run_deterministic_mission_probe(
                request=request,
                curriculum=curriculum,
                network=network,
                normalizer=normalizer,
                action_transform=action_transform,
                residual_scale_vector=residual_scale_vector,
                lows=lows,
                highs=highs,
                seed=seed,
                actor_execution=checkpoint_actor_execution,
                policy_observation_contract=policy_observation_contract,
                probes_per_scenario=(
                    deterministic_checkpoint_probes_per_scenario
                ),
            )
            deterministic_final_probe_source = "post-selection-replay"
        else:
            deterministic_curriculum_probe = None
        torch.save(network.state_dict(), output_dir / "model.pt")
        if is_program_controller_residual(action_transform):
            prior_dir = output_dir / "prior"
            shutil.copytree(Path(request["priorControllerRoot"]), prior_dir, ignore=shutil.ignore_patterns(".DS_Store", "__pycache__"))
        write_json(output_dir / "architecture.json", artifact_architecture)
        if policy_observation_contract is not None:
            write_json(
                output_dir / "policy-observation-contract.json",
                policy_observation_contract,
            )
        write_json(output_dir / "normalizer.json", {"count": normalizer.count, "mean": normalizer.mean.tolist(), "variance": normalizer.variance.tolist()})
        write_json(output_dir / "training-metrics.json", {
            "updates": metrics, "totalSteps": completed_steps, "episodes": len(completed_rewards),
            "finalMeanEpisodeReward": float(np.mean(completed_rewards[-10:])) if completed_rewards else episode_reward,
            "qualityRewardReferences": QUALITY_REWARD_REFERENCES,
            "trainingMode": "mission-progression" if progression else "curriculum",
            "curriculumSampling": curriculum_sampling,
            "domainProfile": {
                "id": request["domainProfile"]["id"],
                "hash": request["domainProfileHash"],
                "evidenceHash": request.get("domainProfileEvidenceHash"),
                "provenance": request["domainProfile"]["provenance"],
            } if request.get("domainProfile") else None,
            "domainSamples": domain_samples,
            "domainCoverage": summarize_domain_samples(domain_samples),
            "actuatorDelayCoverage": summarize_actuator_delay_coverage(
                domain_samples
            ),
            "lateralImpactPairAudit": summarize_lateral_impact_pairs(
                domain_samples
            ),
            "interventionTimingCoverage": summarize_intervention_timing(
                domain_samples
            ),
            "bilateralSymmetry": {
                **bilateral_symmetry.contract,
                "normalizerSamplesPerEnvironmentStep": (
                    2
                    if bilateral_symmetry.contract.get(
                        "augmentNormalizer", False
                    )
                    else 1
                ),
                "sourceEliteReplayTransitions": elite_replay_admissions,
                "mirroredEliteReplayTransitions": (
                    elite_replay_mirrored_admissions
                ),
            } if bilateral_symmetry else None,
            "missionOutcomeActionMode": "stochastic-sampled",
            "rolloutActorExecution": {
                "kind": "stochastic-actor-every-transition-v1",
                "periodSteps": 1,
                "trainingDecisionSemantics": "one-PPO-decision-per-environment-transition",
            },
            "artifactActorExecution": checkpoint_actor_execution,
            "missionOutcomeCoverage": summarize_mission_outcomes(domain_samples),
            "deterministicMissionProbe": deterministic_mission_probe,
            "deterministicCurriculumProbe": deterministic_curriculum_probe,
            "deterministicFinalProbeSource": (
                deterministic_final_probe_source
            ),
            "deterministicCheckpointSelection": deterministic_checkpoint_selection,
            "warmStart": {
                "policy": warm_start_config["policy"],
                "policyHash": warm_start_config["policyHash"],
                "modelHash": warm_start_config["modelHash"],
                "architectureHash": warm_start_config["architectureHash"],
                "normalizerHash": warm_start_config["normalizerHash"],
                "createdByTrainingRun": warm_start_config[
                    "createdByTrainingRun"
                ],
                "checkpoint": warm_start_config.get("checkpoint"),
                "priorControllerSource": warm_start_config.get(
                    "priorControllerSource", "project"
                ),
                "normalizerMode": warm_start_config["normalizerMode"],
                "initialWeightsByteIdentical": True,
                "anchorDistribution": (
                    "frozen-parent-deterministic-complete-mission-active-states"
                ),
                "anchorObservationCount": policy_anchor_observation_count,
                "trustRegion": warm_start_config["trustRegion"],
                "maximumObservedMeanKl": max(
                    (
                        float(update["maximumFrozenPolicyKl"])
                        for update in metrics
                        if update["maximumFrozenPolicyKl"] is not None
                    ),
                    default=0.0,
                ),
                "maximumAttemptedMeanKl": max(
                    (
                        float(update["maximumAttemptedFrozenPolicyKl"])
                        for update in metrics
                        if update["maximumAttemptedFrozenPolicyKl"] is not None
                    ),
                    default=0.0,
                ),
                "acceptedOptimizerSteps": sum(
                    int(update["trustRegionAcceptedOptimizerSteps"])
                    for update in metrics
                ),
                "rolledBackOptimizerSteps": sum(
                    int(update["trustRegionRollbackCount"])
                    for update in metrics
                ),
            } if warm_start_config else None,
            "programReference": {
                **program_reference_config,
                "programController": request["priorController"]["id"],
                "controllerHash": request["priorControllerHash"],
                "distribution": (
                    "step-0-program-complete-mission-active-states"
                ),
                "target": "zero-pre-transform-residual-action",
                "normalization": "current-training-normalizer",
                "trainingBudgetCharged": False,
                "seedDerivation": (
                    "training-seed-plus-deterministic-probe-offset"
                ),
                "observedActiveStates": sum(
                    int(item["observedActiveStates"])
                    for item in program_reference_coverage.values()
                ),
                "retainedActiveStates": (
                    len(program_reference_observations)
                    if program_reference_observations is not None
                    else 0
                ),
                "coverage": dict(
                    sorted(program_reference_coverage.items())
                ),
                "maximumObservedAppliedResidualRms": max(
                    (
                        float(
                            update[
                                "maximumProgramReferenceAppliedResidualRms"
                            ]
                        )
                        for update in metrics
                        if update[
                            "maximumProgramReferenceAppliedResidualRms"
                        ] is not None
                    ),
                    default=0.0,
                ),
                "maximumAttemptedAppliedResidualRms": max(
                    (
                        float(
                            update[
                                "maximumAttemptedProgramReferenceAppliedResidualRms"
                            ]
                        )
                        for update in metrics
                        if update[
                            "maximumAttemptedProgramReferenceAppliedResidualRms"
                        ] is not None
                    ),
                    default=0.0,
                ),
                "acceptedOptimizerSteps": sum(
                    int(
                        update[
                            "programReferenceAcceptedOptimizerSteps"
                        ]
                    )
                    for update in metrics
                ),
                "rolledBackOptimizerSteps": sum(
                    int(update["programReferenceRollbackCount"])
                    for update in metrics
                ),
                "authorityBoundary": {
                    "reference": "training-only",
                    "promotion": "locked-judge-only",
                },
            } if program_reference_config else None,
            "eliteReplay": {
                **elite_replay_config,
                "admittedTransitions": elite_replay_admissions,
                "mirroredTransitions": elite_replay_mirrored_admissions,
                "retainedTransitions": len(elite_replay_observations),
                "admittedEpisodes": elite_replay_episode_admissions,
                "admissionCoverage": dict(
                    sorted(elite_replay_admission_coverage.items())
                ),
            } if elite_replay_config else None,
            "reflexDistillation": {
                "search": reflex_distillation_config["search"],
                "evaluationHash": reflex_distillation_config["evaluationHash"],
                "demonstrationsHash": reflex_distillation_config[
                    "demonstrationsHash"
                ],
                "target": reflex_distillation_config["target"],
                "coefficient": float(
                    reflex_distillation_config["coefficient"]
                ),
                "minibatchSize": int(
                    reflex_distillation_config["minibatchSize"]
                ),
                "untilStep": int(reflex_distillation_config["untilStep"]),
                "schedule": "linear-to-zero",
                "demonstrations": len(
                    reflex_distillation_config["demonstrations"]
                ),
                "cases": sorted({
                    str(item["case"])
                    for item in reflex_distillation_config["demonstrations"]
                }),
                "sides": sorted({
                    str(item["side"])
                    for item in reflex_distillation_config["demonstrations"]
                }),
                "roles": {
                    role: sum(
                        int(item.get("role") == role)
                        for item in reflex_distillation_config[
                            "demonstrations"
                        ]
                    )
                    for role in sorted({
                        str(item.get("role"))
                        for item in reflex_distillation_config[
                            "demonstrations"
                        ]
                    })
                },
                "searchAuthority": reflex_distillation_config[
                    "dataPartition"
                ]["search"]["authority"],
                "judgeAuthority": reflex_distillation_config[
                    "dataPartition"
                ]["judge"]["authority"],
            } if reflex_distillation_config else None,
            "progressionSampling": progression_sampling,
            "curriculumCoverage": {
                str(entry["id"]): {
                    "role": entry["role"],
                    "weight": float(entry["weight"]),
                    "episodeStartPhase": entry.get(
                        "episodeStartPhase"
                    ),
                    "programWarmupSteps": sum(
                        int(sample.get("programWarmupSteps", 0))
                        for sample in domain_samples
                        if sample["curriculum"] == entry["id"]
                    ),
                    "targetStepShare": float(weights[index]),
                    "episodesStarted": sum(sample["curriculum"] == entry["id"] for sample in domain_samples),
                    "episodesCompleted": sum(sample["curriculum"] == entry["id"] and sample["completed"] for sample in domain_samples),
                    "steps": int(curriculum_step_counts[index]),
                    "actualStepShare": float(curriculum_step_counts[index] / completed_steps),
                    "stepShareDeviation": float(curriculum_step_counts[index] / completed_steps - weights[index]),
                    "activePolicySteps": int(curriculum_active_policy_steps[index]),
                    "activePolicyFraction": float(curriculum_active_policy_steps[index] / max(curriculum_step_counts[index], 1)),
                    "meanActorAuthority": float(curriculum_actor_authority_sums[index] / max(curriculum_step_counts[index], 1)),
                    "meanLearningReward": float(curriculum_learning_reward_sums[index] / max(curriculum_step_counts[index], 1)),
                }
                for index, entry in enumerate(curriculum)
            } if not progression else None,
            "missionProgression": {
                str(entry["id"]): {
                    "throughPhase": entry["throughPhase"],
                    "sampling": progression_sampling,
                    "quotaSteps": int(progression_step_budgets[index]),
                    "targetStepShare": float(weights[index]),
                    "actualStepShare": float(
                        curriculum_step_counts[index] / completed_steps
                    ),
                    "stepShareDeviation": float(
                        curriculum_step_counts[index] / completed_steps
                        - weights[index]
                    ),
                    "scheduledStartStep": (
                        0
                        if index == 0
                        else int(curriculum[index - 1]["untilStep"])
                    ) if progression_sampling == "sequential" else None,
                    "scheduledUntilStep": (
                        int(entry["untilStep"])
                        if progression_sampling == "sequential"
                        else None
                    ),
                    "episodeEndSeconds": float(entry["episodeEndSeconds"]),
                    "episodeEndPhase": entry.get("episodeEndPhase"),
                    "meanObservedDurationSeconds": float(np.mean([
                        float(sample["observedDurationSeconds"])
                        for sample in domain_samples
                        if sample["curriculum"] == entry["id"] and sample.get("observedDurationSeconds") is not None
                    ])) if any(sample["curriculum"] == entry["id"] and sample.get("observedDurationSeconds") is not None for sample in domain_samples) else None,
                    "domainProfileId": entry["domainProfile"]["id"] if entry.get("domainProfile") else (
                        request["domainProfile"]["id"] if request.get("domainProfile") else None
                    ),
                    "domainProfileHash": entry.get("domainProfileHash") or request.get("domainProfileHash"),
                    "episodesStarted": sum(sample["curriculum"] == entry["id"] for sample in domain_samples),
                    "episodesCompleted": sum(sample["curriculum"] == entry["id"] and sample["completed"] for sample in domain_samples),
                    "steps": int(curriculum_step_counts[index]),
                    "observedStartStep": min(
                        (int(sample["globalStepStart"]) for sample in domain_samples if sample["curriculum"] == entry["id"]),
                        default=None,
                    ),
                    "observedEndStep": max(
                        (int(sample["globalStepStart"]) + int(sample["steps"]) for sample in domain_samples if sample["curriculum"] == entry["id"]),
                        default=None,
                    ),
                    "activePolicySteps": int(curriculum_active_policy_steps[index]),
                    "activePolicyFraction": float(curriculum_active_policy_steps[index] / max(curriculum_step_counts[index], 1)),
                    "meanActorAuthority": float(curriculum_actor_authority_sums[index] / max(curriculum_step_counts[index], 1)),
                    "meanLearningReward": float(curriculum_learning_reward_sums[index] / max(curriculum_step_counts[index], 1)),
                }
                for index, entry in enumerate(curriculum)
            } if progression else None,
            "missionPhaseCoverage": {
                key: {
                    "curriculum": sample["curriculum"],
                    "role": sample["role"],
                    "task": sample["task"],
                    "phase": sample["phase"],
                    "intent": sample["intent"],
                    "steps": sample["steps"],
                    "activePolicySteps": sample["activePolicySteps"],
                    "activePolicyFraction": sample["activePolicySteps"] / sample["steps"],
                    "meanActorAuthority": sample["actorAuthoritySum"] / sample["steps"],
                    "meanBaseReward": sample["baseRewardSum"] / sample["steps"],
                    "meanMissionReward": sample["missionRewardSum"] / sample["steps"],
                    "meanRecoveryReward": sample["recoveryRewardSum"] / sample["steps"],
                    "meanLearningReward": sample["learningRewardSum"] / sample["steps"],
                    "meanQualityPenalty": sample["qualityPenaltySum"] / sample["steps"],
                    "commandedProgressM": sample["commandedProgressM"],
                }
                for key, sample in mission_phase_samples.items()
            },
        })
        emit_training_progress({
            "event": "training-complete",
            "steps": completed_steps,
            "totalSteps": total_steps,
            "episodes": len(completed_rewards),
            "selectedCheckpointSteps": selected_checkpoint_steps,
            "restoredEarlierCheckpoint": bool(
                deterministic_checkpoint_selection
                and deterministic_checkpoint_selection[
                    "restoredEarlierCheckpoint"
                ]
            ),
        })
        return {
            "totalSteps": completed_steps,
            "updates": len(metrics),
            "episodes": len(completed_rewards),
            "finalMeanEpisodeReward": float(np.mean(completed_rewards[-10:]))
            if completed_rewards
            else episode_reward,
            "selectedCheckpointSteps": selected_checkpoint_steps,
            "selectedProgramEquivalentInitialPolicy": bool(
                deterministic_checkpoint_selection
                and deterministic_checkpoint_selection[
                    "selectedProgramEquivalentInitialPolicy"
                ]
            ),
            "selectedWarmStartEquivalentInitialPolicy": bool(
                deterministic_checkpoint_selection
                and deterministic_checkpoint_selection[
                    "selectedWarmStartEquivalentInitialPolicy"
                ]
            ),
            "restoredEarlierCheckpoint": bool(
                deterministic_checkpoint_selection
                and deterministic_checkpoint_selection[
                    "restoredEarlierCheckpoint"
                ]
            ),
            "warmStartPolicy": (
                str(warm_start_config["policy"])
                if warm_start_config
                else None
            ),
            "warmStartCheckpointSteps": (
                int(warm_start_config["checkpoint"]["steps"])
                if warm_start_config
                and warm_start_config.get("checkpoint")
                else None
            ),
            "maximumObservedMeanKl": (
                max(
                    (
                        float(update["maximumFrozenPolicyKl"])
                        for update in metrics
                        if update["maximumFrozenPolicyKl"] is not None
                    ),
                    default=0.0,
                )
                if warm_start_config
                else None
            ),
            "programReferenceMaximumObservedAppliedResidualRms": (
                max(
                    (
                        float(
                            update[
                                "maximumProgramReferenceAppliedResidualRms"
                            ]
                        )
                        for update in metrics
                        if update[
                            "maximumProgramReferenceAppliedResidualRms"
                        ] is not None
                    ),
                    default=0.0,
                )
                if program_reference_config
                else None
            ),
        }


def assert_domain_profile_plant_compatible(request: dict[str, Any]) -> None:
    profiles = [request.get("domainProfile")]
    profiles.extend(stage.get("domainProfile") for stage in request.get("progression") or [])
    for profile in profiles:
        if profile and profile.get("plantHash") is not None and profile["plantHash"] != request["compiled"]["plantHash"]:
            raise RuntimeError(f"Training Domain Profile '{profile['id']}' plantHash does not match compiled Assembly '{request['compiled']['id']}'")


def assert_program_residual_authority(
    action_transform: dict[str, Any] | None,
    completed_steps: int,
    active_policy_steps: int,
) -> None:
    """Reject a residual training run that never gave its actor control."""
    if (
        is_program_controller_residual(action_transform)
        and completed_steps > 0
        and active_policy_steps == 0
    ):
        gate = action_transform.get("residualGate")
        raise RuntimeError(
            "Program residual training completed with zero actor-authority "
            "steps; no learned action reached the plant. Check the residual "
            f"gate and prior telemetry before spending another budget: {gate!r}"
        )


def assert_step_share_curriculum_exposure(
    curriculum_sampling: str,
    curriculum: list[dict[str, Any]],
    step_counts: np.ndarray,
) -> None:
    """Reject a nominally mixed curriculum that never sampled an entry."""
    if curriculum_sampling != "step-share" or len(curriculum) <= 1:
        return
    missing = [
        str(entry["id"])
        for index, entry in enumerate(curriculum)
        if float(entry.get("weight", 1.0)) > 0.0
        and int(step_counts[index]) == 0
    ]
    if missing:
        raise RuntimeError(
            "Step-share curriculum completed without exposing every declared "
            "entry. Increase the transition budget or shorten the longest "
            f"episode; unsampled entries: {', '.join(missing)}"
        )


def train(request: dict[str, Any]) -> dict[str, Any]:
    project_dir = Path(request["projectDir"]); trainer_root = Path(request["trainerRoot"]); definition = request["trainer"]
    assert_domain_profile_plant_compatible(request)
    module = load_python_module((trainer_root / definition["entry"]).resolve(), f"mujica_trainer_{definition['id'].replace('-', '_')}")
    trainer = module.create_trainer()
    warm_start_identity = (
        {
            key: value
            for key, value in request["warmStart"].items()
            if key not in {"root", "architecture", "normalizer"}
        }
        if request.get("warmStart")
        else None
    )
    run_key = hash_json({"runtimeVersion": request["runtimeVersion"], "trainingSourceHash": request["trainingSourceHash"], "harnessDependencyLockHash": request["harnessDependencyLockHash"], "mujocoVersion": mujoco.__version__, "torchVersion": torch.__version__, "assemblyHash": request["compiled"]["assemblyHash"], "plantHash": request["compiled"]["plantHash"], "trainerHash": request["trainerHash"], "priorControllerHash": request.get("priorControllerHash"), "warmStart": warm_start_identity, "domainProfile": request.get("domainProfile"), "domainProfileHash": request.get("domainProfileHash"), "domainProfileEvidenceHash": request.get("domainProfileEvidenceHash"), "training": request["training"], "task": request.get("task"), "scenarios": request.get("scenarios"), "curriculum": request.get("curriculum"), "progression": request.get("progression"), "seed": request["seed"], "dependencyLockHash": request["dependencyLockHash"]})
    training_run_id = f"training-{run_key[:16]}"; training_run = project_dir / "training-runs" / training_run_id
    if (training_run / "manifest.json").exists(): return {**json.loads((training_run / "result.json").read_text()), "artifactPath": str(training_run), "cached": True}
    policy_result: dict[str, Any] = {}

    def run_writer(directory: Path) -> None:
        nonlocal policy_result
        work = directory / "work"; work.mkdir()
        started = time.time(); training_metrics = trainer.train(request, work); elapsed = time.time() - started
        model_hash = hash_file(work / "model.pt")
        architecture = json.loads((work / "architecture.json").read_text())
        artifact_hash_kind = "file-bytes-v1"
        architecture_hash = hash_file(work / "architecture.json")
        policy_observation = architecture.get("policyObservation")
        policy_observation_hash = (
            hash_file(work / "policy-observation-contract.json")
            if policy_observation is not None
            else None
        )
        checkpoint_set_hash = (
            hash_directory(work / "checkpoints")
            if (work / "checkpoints").exists()
            else None
        )
        observation_hash = hash_json(request["compiled"]["observationContract"]); action_hash = hash_json(request["compiled"]["actionContract"])
        warm_start = request.get("warmStart") or {}
        policy_identity = {"runtimeVersion": request["runtimeVersion"], "trainingSourceHash": request["trainingSourceHash"], "harnessDependencyLockHash": request["harnessDependencyLockHash"], "mujocoVersion": mujoco.__version__, "torchVersion": torch.__version__, "trainerHash": request["trainerHash"], "priorControllerHash": request.get("priorControllerHash"), "warmStartPolicyId": warm_start.get("policy"), "warmStartPolicyHash": warm_start.get("policyHash"), "warmStartModelHash": warm_start.get("modelHash"), "warmStartNormalizerHash": warm_start.get("normalizerHash"), "warmStartCheckpointSteps": (warm_start.get("checkpoint") or {}).get("steps"), "warmStartCheckpointHash": (warm_start.get("checkpoint") or {}).get("checkpointHash"), "domainProfileId": request["domainProfile"]["id"] if request.get("domainProfile") else None, "domainProfileHash": request.get("domainProfileHash"), "domainProfileEvidenceHash": request.get("domainProfileEvidenceHash"), "trainingHash": hash_json(request["training"]), "assemblyHash": request["compiled"]["assemblyHash"], "executionHash": request["compiled"]["executionHash"], "modelXmlHash": request["compiled"]["modelHash"], "plantHash": request["compiled"]["plantHash"], "catalogHash": request["compiled"]["catalogHash"], "observationContractHash": observation_hash, "policyArtifactHashKind": artifact_hash_kind, "policyObservationHash": policy_observation_hash, "architectureHash": architecture_hash, "actionContractHash": action_hash, "taskHash": hash_json(request["task"]) if request.get("task") else None, "scenarioHashes": [hash_json(item) for item in request.get("scenarios", [])], "curriculumHash": hash_json(request["curriculum"]) if request.get("curriculum") else None, "progressionHash": hash_json(request["progression"]) if request.get("progression") else None, "seed": request["seed"], "budget": request["training"]["totalSteps"], "dependencyLockHash": request["dependencyLockHash"], "modelHash": model_hash, "checkpointSetHash": checkpoint_set_hash}
        policy_id = f"{request['training']['id']}-{hash_json(policy_identity)[:16]}"; policy_dir = project_dir / "policies" / policy_id
        reuse_policy = False
        if policy_dir.exists():
            existing = json.loads((policy_dir / "manifest.json").read_text())
            if existing.get("modelHash") != model_hash: raise RuntimeError(f"Policy identity collision with different model: {policy_dir}")
            reuse_policy = True

        def policy_writer(target: Path) -> None:
            for name in ["model.pt", "architecture.json", "normalizer.json", "training-metrics.json"]: shutil.copy2(work / name, target / name)
            if policy_observation is not None:
                shutil.copy2(
                    work / "policy-observation-contract.json",
                    target / "policy-observation-contract.json",
                )
            if (work / "prior").exists(): shutil.copytree(work / "prior", target / "prior")
            if (work / "checkpoints").exists():
                shutil.copytree(work / "checkpoints", target / "checkpoints")
            write_json(target / "observation-contract.json", request["compiled"]["observationContract"]); write_json(target / "action-contract.json", request["compiled"]["actionContract"])
            write_json(target / "training-config.json", request["training"]); write_json(target / "source-hashes.json", request["sourceHashes"])
            if request.get("domainProfile"):
                write_json(target / "domain-profile.json", {
                    "definition": request["domainProfile"],
                    "evidenceHash": request.get("domainProfileEvidenceHash"),
                    "hash": request["domainProfileHash"],
                })
            if request.get("progression"):
                write_json(target / "mission-progression.json", [{
                    "id": stage["id"],
                    "throughPhase": stage["throughPhase"],
                    "untilStep": stage["untilStep"],
                    "domainProfile": stage.get("domainProfile"),
                    "domainProfileEvidenceHash": stage.get("domainProfileEvidenceHash"),
                    "domainProfileHash": stage.get("domainProfileHash"),
                } for stage in request["progression"]])
            write_json(target / "manifest.json", {"version": 1, "id": policy_id, **policy_identity, "parentPolicy": warm_start_identity, "hardware": hardware_info(), "trainingDeterminism": "best-effort", "evaluationDeterminism": "same-environment-bitwise-intended", "createdByTrainingRun": training_run_id})
        if not reuse_policy: atomic_directory(policy_dir, policy_writer)
        policy_result = {"trainingRunId": training_run_id, "policyId": policy_id, "policyPath": str(policy_dir), "modelHash": model_hash, "trainingMetrics": training_metrics, "elapsedSeconds": elapsed}
        write_json(directory / "request.json", request); write_json(directory / "result.json", policy_result)
        write_json(directory / "manifest.json", {"version": 1, "id": training_run_id, "runKey": run_key, "policyId": policy_id, "completed": True})
        shutil.rmtree(work)
    atomic_directory(training_run, run_writer)
    return {**policy_result, "artifactPath": str(training_run), "cached": False}
