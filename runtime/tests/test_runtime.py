from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
import unittest
from contextlib import redirect_stderr
from io import StringIO
from pathlib import Path

import mujoco
import numpy as np
import torch

from mujica_runtime.calibration import OneStepEstimator, _fit
from mujica_runtime.collisions import within_kinematic_edges
from mujica_runtime.controllers import POLICY_WARMUP_PASSES, advance_program_residual_gate_scale, apply_program_parameter_residual, compiled_mujoco_runtime_context, create_policy_network, load_policy_controller, load_program_controller, load_python_module, policy_observation_vector, program_policy_feature_contract, program_residual_action_size, program_residual_gate_scale, program_residual_scale_vector, transform_policy_action, zero_policy_actor_output
from mujica_runtime.design_analysis import DESIGN_ANALYZER_ID, analyze_design
from mujica_runtime.design_preview import DESIGN_PREVIEW_RENDERER_ID, render_design_preview
from mujica_runtime.environment import RecoveryRelapseTracker, RobotEnvironment, active_mission_phase, compile_motion_command_schedule, resolved_transient_measurement
from mujica_runtime.hardware_capture import _command_lease_expiration, _device_health, _device_health_assessment, _device_health_reasons, _driver_deadline_rejection, _state_age_reason, _state_safety_reasons, _stopped_acknowledged
from mujica_runtime.io import hash_directory, hash_file, hash_json
from mujica_runtime.replay import RENDERER_ID, render_replay, select_replay_rows
from mujica_runtime.simulation import active_mission_phase, command_phase_metrics, controller_performance_summary, episode_survival_rate, mission_phase_metrics, motion_metrics, motion_quality_metrics, quaternion_body_tilt, quaternion_pitch, quaternion_yaw, read_controller_telemetry, recovery_relapse_events, score_metrics, simulate, transition_response_metrics
from mujica_runtime.state_abi import STATE_ABI_KIND, describe_state
from mujica_runtime.training import PPOTrainer, RunningNormalizer, apply_program_residual_training_action, assert_domain_profile_plant_compatible, assert_program_residual_authority, assert_step_share_curriculum_exposure, authored_lateral_impact, compile_bilateral_symmetry, deterministic_checkpoint_rank, deterministic_curriculum_checkpoint_rank, diagonal_gaussian_reverse_kl, effective_action_transform, emit_training_progress, finalize_curriculum_validation_sample, masked_mean, mission_outcome_sample, mission_prefix_end_seconds, mission_progression_episode_limit, mission_reward_bonus, normalize_masked_advantages, program_safe_curriculum_improvement, quality_reward_penalty, record_curriculum_validation_step, record_mission_outcome_step, recovery_reward_bonus, sample_domain_profile, select_curriculum_index, select_progression_index, summarize_domain_samples, summarize_intervention_timing, summarize_lateral_impact_pairs, summarize_mission_outcomes, warmup_program_prior_to_mission_phase
from mujica_runtime.twin_audit import AUDITOR_ID, audit_twin


ROOT = Path(__file__).resolve().parents[2]
PROJECT = ROOT / "examples" / "quadruped"
HEXAPOD = ROOT / "examples" / "hexapod"


def compiled_assembly(assembly_id: str, project: Path = PROJECT) -> tuple[Path, dict]:
    manifests = sorted((project / ".mujica" / "cache" / "assemblies").glob("*/compiled-assembly.json"), key=lambda path: path.stat().st_mtime_ns, reverse=True)
    for manifest_path in manifests:
        manifest = json.loads(manifest_path.read_text())
        if manifest["id"] != assembly_id:
            continue
        observation = json.loads((manifest_path.parent / "observation-contract.json").read_text())
        action = json.loads((manifest_path.parent / "action-contract.json").read_text())
        compiled = {
            **manifest,
            "observationContract": observation,
            "actionContract": action,
            "actionLow": [-6.0] * action["size"],
            "actionHigh": [6.0] * action["size"],
            "sensorChannelCount": sum(channel["size"] for channel in observation["channels"] if channel["kind"] == "sensor"),
        }
        return manifest_path.parent / "model.xml", compiled
    raise AssertionError(f"Assembly '{assembly_id}' was not compiled by the TypeScript test phase")


class RuntimeContractTest(unittest.TestCase):
    def test_geometry_distance_observation_exposes_signed_self_collision_margin(self):
        model, compiled = compiled_assembly("solo12-informed")
        task = json.loads(
            (
                PROJECT
                / "tasks"
                / "solo12-forward-walk.task.json"
            ).read_text()
        )
        scenario = json.loads(
            (PROJECT / "scenarios" / "nominal.scenario.json").read_text()
        )
        environment = RobotEnvironment(
            model, compiled, task, scenario, 7312
        )
        observation = environment.reset()
        margins = observation["self-collision-margin"]
        self.assertEqual(margins.shape, (4,))
        self.assertTrue(np.all(np.isfinite(margins)))
        self.assertTrue(np.all(margins > 0.0))

        environment.data.qpos[7:] = np.asarray([
            1.1234036169, 1.4437399332, -1.5391612882,
            -1.7480705150, 2.7365748552, 1.6796535929,
            -1.4064009774, -1.7800061052, 1.9380527067,
            0.5493653266, -1.9039009550, -0.4399425057,
        ])
        mujoco.mj_forward(environment.model, environment.data)
        collision_margins = (
            environment.exact_geometry_distance_observation(
                "self-collision-margin"
            )
        )
        self.assertIsNotNone(collision_margins)
        self.assertLess(float(collision_margins[1]), 0.0)

    def test_minimum_jerk_motion_profile_is_bounded_continuous_and_exact(self):
        module = load_python_module(
            (
                PROJECT
                / "controllers"
                / "solo12-command-crawl"
                / "motion_profile.py"
            ),
            "mujica_test_minimum_jerk_motion_profile",
        )
        profile = module.MinimumJerkVelocityProfile(3, 0.08)
        acceleration_limit = np.asarray([0.3, 0.15, 0.625])
        jerk_limit = np.asarray([1.5, 0.75, 3.125])
        target = np.asarray([0.28, -0.08, 0.3])
        profile.plan(
            target,
            0.0,
            acceleration_limit,
            jerk_limit,
        )
        duration = profile.duration_seconds
        sample_times = np.linspace(0.0, duration, 2001)
        values = []
        accelerations = []
        jerks = []
        for time_seconds in sample_times:
            values.append(profile.sample(float(time_seconds)))
            accelerations.append(profile.acceleration.copy())
            jerks.append(profile.jerk.copy())
        values = np.asarray(values)
        accelerations = np.asarray(accelerations)
        jerks = np.asarray(jerks)
        np.testing.assert_allclose(values[0], np.zeros(3), atol=1e-12)
        np.testing.assert_allclose(values[-1], target, atol=1e-12)
        np.testing.assert_allclose(accelerations[[0, -1]], 0.0, atol=1e-10)
        np.testing.assert_allclose(jerks[[0, -1]], 0.0, atol=1e-9)
        self.assertTrue(
            np.all(
                np.max(np.abs(accelerations), axis=0)
                <= acceleration_limit + 1e-8
            )
        )
        self.assertTrue(
            np.all(
                np.max(np.abs(jerks), axis=0)
                <= jerk_limit + 1e-8
            )
        )

        profile.plan(
            np.zeros(3),
            duration,
            acceleration_limit,
            jerk_limit,
        )
        np.testing.assert_allclose(profile.value, target, atol=1e-12)
        braking_duration = profile.duration_seconds
        before_end = profile.sample(
            duration + braking_duration - 1e-6
        )
        at_end = profile.sample(duration + braking_duration)
        self.assertLess(float(np.linalg.norm(before_end)), 1e-5)
        np.testing.assert_allclose(at_end, np.zeros(3), atol=1e-12)
        np.testing.assert_allclose(profile.acceleration, 0.0, atol=1e-12)
        np.testing.assert_allclose(profile.jerk, 0.0, atol=1e-12)

    def test_controller_reference_separates_task_intent_from_reward_target(self):
        model, compiled = compiled_assembly("command-conditioned-history-3dof")
        task = json.loads(
            (PROJECT / "tasks" / "forward-walk.task.json").read_text()
        )
        scenario = json.loads(
            (PROJECT / "scenarios" / "nominal.scenario.json").read_text()
        )
        environment = RobotEnvironment(model, compiled, task, scenario, 7)
        environment.reset()
        reference = np.asarray([0.05, 0.0, 0.0])
        result = environment.step(
            np.zeros(environment.model.nu),
            motion_reference=reference,
        )
        np.testing.assert_allclose(
            result.info["motionCommand"],
            [0.25, 0.0, 0.0],
        )
        np.testing.assert_allclose(
            result.info["motionReference"],
            reference,
        )
        self.assertAlmostEqual(
            result.info["planarVelocityError"],
            float(
                np.linalg.norm(
                    result.info["measuredMotion"][:2] - reference[:2]
                )
            ),
        )

    def test_checkpoint_transition_evidence_uses_judge_terminal_window(self):
        task = {
            "version": 8,
            "id": "windowed-mission",
            "durationSeconds": 4.0,
            "controlHz": 4,
            "missionPhases": [
                {
                    "id": "start",
                    "intent": "operate",
                    "requiredCapabilities": [],
                },
                {
                    "id": "decelerate",
                    "intent": "operate",
                    "requiredCapabilities": ["deceleration"],
                },
                {
                    "id": "impact",
                    "intent": "disturbance",
                    "requiredCapabilities": [],
                },
                {
                    "id": "stop",
                    "intent": "stop",
                    "requiredCapabilities": ["controlled-stop"],
                },
            ],
        }
        objective = {
            "transientMeasurement": {
                "planarToleranceMps": 0.05,
                "yawRateToleranceRadPerSec": 0.1,
                "averagingSeconds": 0.75,
                "holdSeconds": 0.25,
            },
        }
        measurement = resolved_transient_measurement(task, objective)
        self.assertEqual(measurement["averagingSteps"], 3)
        self.assertEqual(measurement["holdSteps"], 1)
        sample = mission_outcome_sample(
            episode=1,
            curriculum_index=0,
            entry={
                "id": "mission",
                "role": "mission",
                "task": task,
            },
            scenario={
                "id": "nominal",
                "friction": 1.0,
                "payloadKg": 0.0,
                "observationNoiseStd": 0.0,
                "actuatorDelaySteps": 0,
            },
            environment_seed=1,
            domain_seed=2,
            domain_profile=None,
            domain_profile_hash=None,
            domain_sample={},
            global_step_start=None,
            transition_objective=objective,
        )

        def record(
            phase: str,
            intent: str,
            target_speed: float,
            measured_speed: float,
            transition: dict | None = None,
        ) -> None:
            record_curriculum_validation_step(
                sample,
                {
                    "motionCommand": np.asarray(
                        [target_speed, 0.0, 0.0]
                    ),
                    "measuredMotion": np.asarray(
                        [measured_speed, 0.0, 0.0]
                    ),
                    "stepDisplacementXY": np.zeros(2),
                    "healthy": True,
                    "velocityError": abs(measured_speed - target_speed),
                    "commandedProgressDeltaM": 0.0,
                    "lateralDisplacement": 0.0,
                    "missionPhase": phase,
                    "missionIntent": intent,
                    "missionTransition": transition,
                    "allFeetAirborne": False,
                    "motionQuality": {},
                },
                body_tilt_rad=0.0,
                control_dt=0.25,
                terminated=False,
            )

        record(
            "start",
            "operate",
            0.0,
            0.0,
            {"from": "start", "to": "decelerate"},
        )
        record("decelerate", "operate", 0.18, 0.18)
        record("decelerate", "operate", 0.18, 0.18)
        record(
            "decelerate",
            "operate",
            0.18,
            0.30,
            {"from": "decelerate", "to": "impact"},
        )
        record("impact", "disturbance", 0.28, 2.0)
        record("impact", "disturbance", 0.28, 2.0)
        record(
            "impact",
            "disturbance",
            0.28,
            2.0,
            {"from": "impact", "to": "stop"},
        )
        record("stop", "stop", 0.0, 0.0)
        record("stop", "stop", 0.0, 0.0)
        record(
            "stop",
            "stop",
            0.0,
            0.0,
            {"from": "stop", "to": None},
        )
        validation = sample["curriculumValidation"]
        self.assertEqual(validation["transitionCount"], 3)
        self.assertEqual(validation["enforcedTransitionCount"], 2)
        self.assertAlmostEqual(
            validation[
                "maximumDecelerationTerminalPlanarTrackingError"
            ],
            0.04,
        )
        self.assertAlmostEqual(
            validation[
                "maximumTransitionTerminalPlanarTrackingError"
            ],
            0.04,
        )
        finalize_curriculum_validation_sample(sample)
        self.assertNotIn(
            "_transitionWindow",
            sample["curriculumValidation"],
        )

    def test_training_progress_is_machine_readable_and_stderr_only(self):
        stream = StringIO()
        with redirect_stderr(stream):
            emit_training_progress({
                "event": "rollout-complete",
                "steps": 256,
                "totalSteps": 1024,
            })
        event = json.loads(stream.getvalue())
        self.assertEqual(event["kind"], "mujica.progress")
        self.assertEqual(event["operation"], "train")
        self.assertEqual(event["event"], "rollout-complete")
        self.assertEqual(event["steps"], 256)
        self.assertEqual(event["totalSteps"], 1024)

    def test_replay_display_sampling_is_bounded_deterministic_and_source_mapped(self):
        settings = {
            "stride": 1,
            "displaySampling": {
                "kind": "deterministic-time-semantic-v2",
                "targetFramesPerSecond": 60,
                "maximumFrames": 600,
                "footContactThresholdNewton": 1,
            },
        }
        short_rows = [{"time": index / 1_000} for index in range(3_000)]
        selected, indices, sampling = select_replay_rows(short_rows, settings)
        repeated = select_replay_rows(short_rows, settings)
        self.assertEqual(len(selected), 181)
        self.assertEqual(indices, repeated[1])
        self.assertEqual(indices[0], 0)
        self.assertEqual(indices[-1], 2_999)
        self.assertTrue(all(left < right for left, right in zip(indices, indices[1:])))
        self.assertEqual(sampling["selectedFrameCount"], 181)
        self.assertEqual(sampling["candidateFrameCount"], 3_000)

        long_rows = [
            {
                "time": index / 1_000,
                "footContactForce": (
                    [0.0, 0.0, 0.0, 0.0]
                    if 5_491 <= index <= 5_508
                    else [2.0, 2.0, 2.0, 2.0]
                ),
                "healthy": index != 7_777,
            }
            for index in range(20_000)
        ]
        _, long_indices, long_sampling = select_replay_rows(long_rows, settings)
        repeated_long = select_replay_rows(long_rows, settings)
        self.assertEqual(len(long_indices), 600)
        self.assertEqual(long_indices, repeated_long[1])
        self.assertEqual(long_indices[0], 0)
        self.assertEqual(long_indices[-1], 19_999)
        self.assertTrue(any(5_491 <= index <= 5_508 for index in long_indices))
        self.assertIn(7_777, long_indices)
        self.assertEqual(long_sampling["maximumFrames"], 600)
        self.assertEqual(
            long_sampling["kind"],
            "deterministic-time-semantic-v2",
        )
        self.assertGreater(
            long_sampling["semanticSelectedFrameCount"],
            2,
        )
        self.assertEqual(long_sampling["semanticDroppedFrameCount"], 0)

        capture_rows = [{"time": index / 50} for index in range(11)]
        _, capture_indices, _ = select_replay_rows(capture_rows, settings)
        self.assertEqual(capture_indices, list(range(11)))

        with self.assertRaisesRegex(
            RuntimeError,
            "semantic witnesses exceed",
        ):
            select_replay_rows(
                [
                    {"time": 0.000, "healthy": True},
                    {"time": 0.001, "healthy": False},
                    {"time": 0.002, "healthy": True},
                    {"time": 0.003, "healthy": True},
                ],
                {
                    **settings,
                    "displaySampling": {
                        **settings["displaySampling"],
                        "maximumFrames": 2,
                    },
                },
            )

    def test_controller_timing_is_host_diagnostic_without_judge_authority(self):
        summary = controller_performance_summary(
            [500_000, 1_000_000, 2_000_000],
            1000.0,
        )
        self.assertEqual(summary["sampleCount"], 3)
        self.assertEqual(summary["controlPeriodMs"], 1.0)
        self.assertEqual(summary["deadlineMissCount"], 1)
        self.assertAlmostEqual(summary["deadlineMissFraction"], 1.0 / 3.0)
        self.assertFalse(
            summary["authorityBoundary"]["includedInResultHash"]
        )
        self.assertFalse(summary["authorityBoundary"]["judgeAuthority"])
        self.assertFalse(
            summary["authorityBoundary"]["hardwareDeadlineEvidence"]
        )

    def test_program_residual_training_fails_when_actor_never_gets_authority(self):
        with self.assertRaisesRegex(
            RuntimeError, "zero actor-authority steps"
        ):
            assert_program_residual_authority(
                {
                    "kind": "program-controller-residual",
                    "residualGate": {
                        "kind": "prior-telemetry-mode",
                        "allowedModes": ["locomotion"],
                    },
                },
                completed_steps=32768,
                active_policy_steps=0,
            )
        assert_program_residual_authority(
            {"kind": "program-controller-residual"},
            completed_steps=32768,
            active_policy_steps=1,
        )

    def test_step_share_curriculum_fails_when_a_declared_entry_is_unsampled(self):
        curriculum = [
            {"id": "atomic", "role": "skill", "weight": 1.0},
            {"id": "mission", "role": "mission", "weight": 1.0},
        ]
        with self.assertRaisesRegex(RuntimeError, "unsampled entries: atomic"):
            assert_step_share_curriculum_exposure(
                "step-share",
                curriculum,
                np.asarray([0, 16384]),
            )
        assert_step_share_curriculum_exposure(
            "step-share",
            curriculum,
            np.asarray([1, 16383]),
        )
        assert_step_share_curriculum_exposure(
            "step-share",
            [
                {"id": "atomic", "role": "skill", "weight": 1.0},
                {
                    "id": "checkpoint-only-mission",
                    "role": "mission",
                    "weight": 0.0,
                },
            ],
            np.asarray([16384, 0]),
        )

    def test_curriculum_checkpoint_requires_material_efficient_motion(self):
        quality = {
            "jointAccelerationMeanAbsRadPerSec2": 10.0,
            "bodyAngularAccelerationMeanAbsRadPerSec2": 2.0,
            "jointJerkMeanAbsRadPerSec3": 7000.0,
            "bodyAngularJerkMeanAbsRadPerSec3": 1000.0,
            "actionSlewMeanAbsPerSec": 3.0,
            "actuatorSaturationRate": 0.0,
            "footSlipMeanMps": 0.01,
            "footContactImpactMeanNPerSec": 20.0,
        }

        def episode(
            curriculum: str,
            progress: float,
            efficiency: float,
            *,
            cross_track: float = 0.01,
            quality_scale: float = 1.0,
        ) -> dict:
            return {
                "curriculum": curriculum,
                "scenario": "nominal",
                "curriculumValidation": {
                    "fell": False,
                    "survivalRate": 1.0,
                    "planarProgressRatio": progress,
                    "yawProgressRatio": None,
                    "taskProgressRatio": progress,
                    "directedPathEfficiency": efficiency,
                    "maximumCrossTrackM": cross_track,
                    "meanVelocityError": 0.1,
                    "maximumBodyTiltRad": 0.1,
                    "meanBodyTiltRad": 0.05,
                    "stopRootPathM": 0.0,
                    "stopAbsoluteYawMotionRad": 0.0,
                    "qualityMeans": {
                        key: value * quality_scale
                        for key, value in quality.items()
                    },
                },
            }

        baseline = deterministic_curriculum_checkpoint_rank({
            "episodes": [
                episode("forward", 0.10, 0.30),
                episode("tour", 0.08, 0.25),
            ],
        })
        improved = deterministic_curriculum_checkpoint_rank({
            "episodes": [
                episode("forward", 0.14, 0.34, quality_scale=1.1),
                episode("tour", 0.11, 0.28, quality_scale=1.1),
            ],
        })
        wasteful = deterministic_curriculum_checkpoint_rank({
            "episodes": [
                episode("forward", 0.16, 0.20, cross_track=0.03),
                episode("tour", 0.12, 0.18, cross_track=0.03),
            ],
        })
        self.assertGreater(
            tuple(improved["comparisonKey"]),
            tuple(baseline["comparisonKey"]),
        )
        self.assertTrue(
            program_safe_curriculum_improvement(
                improved, baseline
            )["eligible"]
        )
        rejected = program_safe_curriculum_improvement(wasteful, baseline)
        self.assertFalse(rejected["eligible"])
        self.assertFalse(
            rejected["nonRegression"]["minimumDirectedPathEfficiency"]
        )
        self.assertFalse(
            rejected["nonRegression"][
                "maximumCommandedPlanarCrossTrackM"
            ]
        )

    def test_curriculum_checkpoint_can_promote_material_clearance_gain(self):
        quality = {
            "jointAccelerationMeanAbsRadPerSec2": 10.0,
            "bodyAngularAccelerationMeanAbsRadPerSec2": 2.0,
            "jointJerkMeanAbsRadPerSec3": 7000.0,
            "bodyAngularJerkMeanAbsRadPerSec3": 1000.0,
            "actionSlewMeanAbsPerSec": 3.0,
            "actuatorSaturationRate": 0.0,
            "footSlipMeanMps": 0.01,
            "footContactImpactMeanNPerSec": 20.0,
        }

        def episode(margin: float) -> dict:
            return {
                "curriculum": "impact",
                "scenario": "loaded",
                "curriculumValidation": {
                    "fell": False,
                    "survivalRate": 1.0,
                    "selfCollisionMarginEvidenceAvailable": True,
                    "minimumSelfCollisionMarginM": margin,
                    "planarProgressRatio": 0.8,
                    "yawProgressRatio": None,
                    "taskProgressRatio": 0.8,
                    "directedPathEfficiency": 0.9,
                    "maximumCrossTrackM": 0.01,
                    "meanVelocityError": 0.1,
                    "maximumBodyTiltRad": 0.1,
                    "meanBodyTiltRad": 0.05,
                    "stopRootPathM": 0.0,
                    "stopAbsoluteYawMotionRad": 0.0,
                    "qualityMeans": quality,
                },
            }

        baseline = deterministic_curriculum_checkpoint_rank({
            "episodes": [episode(-0.010)],
        })
        improved = deterministic_curriculum_checkpoint_rank({
            "episodes": [episode(-0.008)],
        })
        decision = program_safe_curriculum_improvement(
            improved, baseline
        )
        self.assertGreater(
            tuple(improved["comparisonKey"]),
            tuple(baseline["comparisonKey"]),
        )
        self.assertTrue(decision["eligible"])
        self.assertTrue(
            decision["materialImprovement"][
                "minimumSelfCollisionMarginM"
            ]
        )

    def test_curriculum_checkpoint_ranks_authored_physical_running_before_progress(self):
        quality = {
            "jointAccelerationMeanAbsRadPerSec2": 10.0,
            "bodyAngularAccelerationMeanAbsRadPerSec2": 2.0,
            "actionSlewMeanAbsPerSec": 3.0,
            "actuatorSaturationRate": 0.0,
            "footSlipMeanMps": 0.01,
            "footContactImpactMeanNPerSec": 20.0,
        }

        def episode(
            *,
            progress: float,
            minimum_flight_seconds: float,
        ) -> dict:
            return {
                "curriculum": "robust-speed-mission",
                "scenario": "lateral-impact",
                "curriculumValidation": {
                    "fell": False,
                    "survivalRate": 1.0,
                    "planarProgressRatio": progress,
                    "yawProgressRatio": None,
                    "taskProgressRatio": progress,
                    "directedPathEfficiency": 0.9,
                    "maximumCrossTrackM": 0.01,
                    "meanVelocityError": 0.1,
                    "maximumBodyTiltRad": 0.1,
                    "meanBodyTiltRad": 0.05,
                    "stopRootPathM": 0.01,
                    "stopAbsoluteYawMotionRad": 0.01,
                    "physicalRunningPhaseCount": 2,
                    "physicalRunningEvidenceAvailable": True,
                    "physicalRunningAirbornePhaseCount": 2,
                    "minimumPhysicalRunningMaximumAirborneDurationSeconds": (
                        minimum_flight_seconds
                    ),
                    "qualityMeans": quality,
                },
            }

        baseline = deterministic_curriculum_checkpoint_rank({
            "episodes": [
                episode(progress=0.88, minimum_flight_seconds=0.014),
            ],
        })
        progress_only = deterministic_curriculum_checkpoint_rank({
            "episodes": [
                episode(progress=0.92, minimum_flight_seconds=0.007),
            ],
        })
        running_improved = deterministic_curriculum_checkpoint_rank({
            "episodes": [
                episode(progress=0.88, minimum_flight_seconds=0.016),
            ],
        })
        self.assertLess(
            tuple(progress_only["comparisonKey"]),
            tuple(baseline["comparisonKey"]),
        )
        self.assertFalse(
            program_safe_curriculum_improvement(
                progress_only, baseline
            )["eligible"]
        )
        decision = program_safe_curriculum_improvement(
            running_improved, baseline
        )
        self.assertTrue(decision["eligible"])
        self.assertTrue(
            decision["materialImprovement"][
                "minimumPhysicalRunningMaximumAirborneDurationSeconds"
            ]
        )

    def test_curriculum_checkpoint_can_select_better_deceleration_without_losing_flight(self):
        quality = {
            "jointAccelerationMeanAbsRadPerSec2": 10.0,
            "bodyAngularAccelerationMeanAbsRadPerSec2": 2.0,
            "actionSlewMeanAbsPerSec": 3.0,
            "actuatorSaturationRate": 0.0,
            "footSlipMeanMps": 0.01,
            "footContactImpactMeanNPerSec": 20.0,
        }

        def episode(
            deceleration_error: float,
            *,
            maximum_tilt: float = 0.1,
            joint_jerk: float = 7000.0,
        ) -> dict:
            return {
                "curriculum": "robust-speed-mission",
                "scenario": "lateral-impact",
                "curriculumValidation": {
                    "fell": False,
                    "survivalRate": 1.0,
                    "planarProgressRatio": 0.9,
                    "yawProgressRatio": None,
                    "taskProgressRatio": 0.9,
                    "directedPathEfficiency": 0.9,
                    "maximumCrossTrackM": 0.01,
                    "meanVelocityError": 0.1,
                    "maximumTransitionTerminalPlanarTrackingError": (
                        deceleration_error
                    ),
                    "maximumTransitionTerminalYawRateTrackingError": 0.01,
                    "maximumDecelerationTerminalPlanarTrackingError": (
                        deceleration_error
                    ),
                    "maximumBodyTiltRad": maximum_tilt,
                    "meanBodyTiltRad": 0.05,
                    "stopRootPathM": 0.01,
                    "stopAbsoluteYawMotionRad": 0.01,
                    "physicalRunningPhaseCount": 2,
                    "physicalRunningEvidenceAvailable": True,
                    "physicalRunningAirbornePhaseCount": 2,
                    "minimumPhysicalRunningMaximumAirborneDurationSeconds": (
                        0.019
                    ),
                    "qualityMeans": {
                        **quality,
                        "jointJerkMeanAbsRadPerSec3": joint_jerk,
                    },
                },
            }

        baseline = deterministic_curriculum_checkpoint_rank({
            "episodes": [episode(0.053)],
        })
        improved = deterministic_curriculum_checkpoint_rank({
            "episodes": [episode(0.049)],
        })
        self.assertGreater(
            tuple(improved["comparisonKey"]),
            tuple(baseline["comparisonKey"]),
        )
        decision = program_safe_curriculum_improvement(
            improved,
            baseline,
        )
        self.assertTrue(decision["eligible"])
        self.assertTrue(
            decision["materialImprovement"][
                "maximumDecelerationTerminalPlanarTrackingError"
            ]
        )
        bounded_tilt = deterministic_curriculum_checkpoint_rank({
            "episodes": [
                episode(0.049, maximum_tilt=0.15),
            ],
        })
        self.assertFalse(
            program_safe_curriculum_improvement(
                bounded_tilt,
                baseline,
            )["eligible"]
        )
        gate_aware = program_safe_curriculum_improvement(
            bounded_tilt,
            baseline,
            {
                "gates": {
                    "maximumBodyTiltRad": 0.2,
                    "maximumMeanJointJerkRadPerSec3": 7500.0,
                },
            },
        )
        self.assertTrue(gate_aware["eligible"])
        quality_regression = deterministic_curriculum_checkpoint_rank({
            "episodes": [
                episode(0.049, joint_jerk=7600.0),
            ],
        })
        rejected_quality = program_safe_curriculum_improvement(
            quality_regression,
            baseline,
            {
                "gates": {
                    "maximumMeanJointJerkRadPerSec3": 7500.0,
                },
            },
        )
        self.assertFalse(rejected_quality["eligible"])
        self.assertFalse(
            rejected_quality["qualityWithinPromotionGates"][
                "jointJerkMeanAbsRadPerSec3"
            ]
        )

    def test_balance_curriculum_checkpoint_can_select_material_recovery(self):
        quality = {
            "jointAccelerationMeanAbsRadPerSec2": 10.0,
            "bodyAngularAccelerationMeanAbsRadPerSec2": 2.0,
            "actionSlewMeanAbsPerSec": 3.0,
            "actuatorSaturationRate": 0.0,
            "footSlipMeanMps": 0.01,
            "footContactImpactMeanNPerSec": 20.0,
        }

        def episode(
            scenario: str,
            *,
            maximum_tilt: float,
            mean_tilt: float,
            stop_path: float,
            velocity_error: float,
        ) -> dict:
            return {
                "curriculum": "disturbance-balance",
                "scenario": scenario,
                "curriculumValidation": {
                    "fell": False,
                    "survivalRate": 1.0,
                    "planarProgressRatio": None,
                    "yawProgressRatio": None,
                    "taskProgressRatio": 0.0,
                    "directedPathEfficiency": None,
                    "maximumCrossTrackM": 0.0,
                    "meanVelocityError": velocity_error,
                    "maximumBodyTiltRad": maximum_tilt,
                    "meanBodyTiltRad": mean_tilt,
                    "stopRootPathM": stop_path,
                    "stopAbsoluteYawMotionRad": 0.001,
                    "qualityMeans": quality,
                },
            }

        baseline = deterministic_curriculum_checkpoint_rank({
            "episodes": [
                episode(
                    "push-left",
                    maximum_tilt=0.077,
                    mean_tilt=0.006,
                    stop_path=0.097,
                    velocity_error=0.032,
                ),
                episode(
                    "push-right",
                    maximum_tilt=0.077,
                    mean_tilt=0.006,
                    stop_path=0.097,
                    velocity_error=0.032,
                ),
            ],
        })
        improved = deterministic_curriculum_checkpoint_rank({
            "episodes": [
                episode(
                    "push-left",
                    maximum_tilt=0.068,
                    mean_tilt=0.005,
                    stop_path=0.090,
                    velocity_error=0.030,
                ),
                episode(
                    "push-right",
                    maximum_tilt=0.068,
                    mean_tilt=0.005,
                    stop_path=0.090,
                    velocity_error=0.030,
                ),
            ],
        })
        immaterial = deterministic_curriculum_checkpoint_rank({
            "episodes": [
                episode(
                    "push-left",
                    maximum_tilt=0.075,
                    mean_tilt=0.005,
                    stop_path=0.096,
                    velocity_error=0.031,
                ),
                episode(
                    "push-right",
                    maximum_tilt=0.075,
                    mean_tilt=0.005,
                    stop_path=0.096,
                    velocity_error=0.031,
                ),
            ],
        })

        decision = program_safe_curriculum_improvement(improved, baseline)
        self.assertTrue(decision["eligible"])
        self.assertEqual(decision["taskSemantics"], "balance-only")
        self.assertEqual(
            decision["rule"],
            "material-curriculum-balance-dominance-over-program-step-0",
        )
        self.assertFalse(
            program_safe_curriculum_improvement(
                immaterial, baseline
            )["eligible"]
        )

    def test_command_mixture_routes_atomic_commands_to_distinct_experts(self):
        network = create_policy_network({
            "kind": "command-mixture-actor-critic",
            "observationSize": 6,
            "actionSize": 2,
            "hiddenSizes": [4],
            "commandMixture": {
                "kind": "analytic-command-magnitude-v1",
                "commandChannel": "motion-command",
                "commandStart": 3,
                "commandSize": 3,
                "experts": ["forward", "reverse", "lateral", "yaw"],
            },
        })
        zero_policy_actor_output(network)
        with torch.no_grad():
            for index, expert in enumerate(network.experts):
                expert[-1].bias.fill_(float(index + 1))
        observations = torch.tensor([
            [0.0, 0.0, 0.0, 0.12, 0.0, 0.0],
            [0.0, 0.0, 0.0, -0.12, 0.0, 0.0],
            [0.0, 0.0, 0.0, 0.0, -0.06, 0.0],
            [0.0, 0.0, 0.0, 0.0, 0.0, -0.25],
            [0.0, 0.0, 0.0, 0.12, 0.06, 0.0],
            [0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
        ])
        means, _, _ = network(observations)
        np.testing.assert_allclose(
            means.detach().numpy(),
            np.asarray([
                [1.0, 1.0],
                [2.0, 2.0],
                [3.0, 3.0],
                [4.0, 4.0],
                [5.0 / 3.0, 5.0 / 3.0],
                [0.0, 0.0],
            ]),
            atol=1e-6,
        )

    def test_command_slice_can_remain_identity_normalized(self):
        normalizer = RunningNormalizer(
            5,
            identity_indices=np.asarray([2, 3, 4]),
        )
        for value in (
            np.asarray([1.0, -1.0, 0.12, 0.0, 0.0]),
            np.asarray([2.0, -2.0, 0.0, -0.06, 0.25]),
        ):
            normalizer.update(value)
        normalized = normalizer.normalize(
            np.asarray([1.5, -1.5, -0.12, 0.06, -0.25])
        )
        np.testing.assert_allclose(
            normalized[2:],
            np.asarray([-0.12, 0.06, -0.25]),
            atol=1e-6,
        )
        np.testing.assert_allclose(
            normalizer.variance[2:],
            np.ones(3),
            atol=1e-12,
        )

    def test_command_mixture_trains_and_restores_checkpoint_on_solo12(self):
        model, compiled = compiled_assembly("solo12-informed")
        task = json.loads(
            (PROJECT / "tasks" / "solo12-forward-walk.task.json").read_text()
        )
        task["durationSeconds"] = 0.02
        scenario = json.loads(
            (PROJECT / "scenarios" / "nominal.scenario.json").read_text()
        )
        prior_root = PROJECT / "controllers" / "solo12-command-crawl"
        prior = json.loads((prior_root / "controller.json").read_text())
        request = {
            "projectDir": str(PROJECT),
            "modelPath": str(model),
            "compiled": compiled,
            "task": None,
            "scenarios": [],
            "curriculum": [
                {
                    "id": "forward-skill",
                    "role": "skill",
                    "weight": 1.0,
                    "task": task,
                    "scenarios": [scenario],
                },
                {
                    "id": "forward-mission",
                    "role": "mission",
                    "weight": 1.0,
                    "task": {**task, "id": "short-forward-mission"},
                    "scenarios": [scenario],
                },
            ],
            "priorController": prior,
            "priorControllerRoot": str(prior_root),
            "priorControllerHash": hash_directory(prior_root),
            "seed": 1431,
            "training": {
                "curriculumSampling": "step-share",
                "totalSteps": 64,
                "rolloutSteps": 32,
                "epochs": 1,
                "minibatchSize": 16,
                "learningRate": 0.0003,
                "gamma": 0.99,
                "gaeLambda": 0.95,
                "clipRatio": 0.2,
                "entropyCoefficient": 0.001,
                "residualPenalty": 0.02,
                "deterministicCheckpoint": {
                    "scope": "curriculum-suite",
                    "everySteps": 32,
                    "minimumSteps": 32,
                    "includeInitialProgramPolicy": True,
                },
            },
        }
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            PPOTrainer(
                hidden_sizes=[16],
                initial_log_std=-1.2,
                command_mixture={"commandChannel": "motion-command"},
                action_transform={
                    "kind": "program-controller-residual",
                    "residualScale": 0.5,
                },
            ).train(request, output)
            architecture = json.loads(
                (output / "architecture.json").read_text()
            )
            self.assertEqual(
                architecture["kind"],
                "command-mixture-actor-critic",
            )
            self.assertEqual(
                architecture["commandMixture"]["experts"],
                ["forward", "reverse", "lateral", "yaw"],
            )
            metrics = json.loads(
                (output / "training-metrics.json").read_text()
            )
            checkpoint = metrics["deterministicCheckpointSelection"]
            self.assertEqual(
                [item["steps"] for item in checkpoint["candidates"]],
                [0, 32, 64],
            )
            self.assertTrue(
                (output / "checkpoints" / "00000000" / "model.pt").exists()
            )
            model_state = torch.load(
                output / "model.pt",
                map_location="cpu",
                weights_only=True,
            )
            restored = create_policy_network(architecture)
            restored.load_state_dict(model_state)
            mean, _, _ = restored(torch.zeros((1, compiled[
                "observationContract"
            ]["size"])))
            self.assertTrue(torch.isfinite(mean).all())

    def test_static_and_dynamic_collision_gate_share_local_assembly_edges(self):
        model_path, _ = compiled_assembly("self-righting-balanced-waist-3dof")
        model = mujoco.MjModel.from_xml_path(str(model_path))
        body = lambda name: mujoco.mj_name2id(
            model,
            mujoco.mjtObj.mjOBJ_BODY,
            name,
        )
        lower = body("leg-fl-lower")
        abductor = body("leg-fl-abductor")
        torso = body("torso")
        opposite_lower = body("leg-fr-lower")
        self.assertTrue(within_kinematic_edges(model, lower, abductor))
        self.assertFalse(within_kinematic_edges(model, lower, torso))
        self.assertFalse(within_kinematic_edges(model, lower, opposite_lower))

    def test_hardware_state_abi_names_every_mujoco_coordinate(self):
        model, compiled = compiled_assembly("force-sensing-history-3dof")
        described = describe_state({
            "assembly": compiled["id"],
            "assemblyHash": compiled["assemblyHash"],
            "modelHash": hash_file(model),
            "modelPath": str(model),
        })
        contract = described["stateContract"]
        mujoco_model = mujoco.MjModel.from_xml_path(str(model))
        self.assertEqual(contract["kind"], STATE_ABI_KIND)
        self.assertEqual(described["stateContractHash"], hash_json(contract))
        self.assertEqual(contract["qpos"]["size"], mujoco_model.nq)
        self.assertEqual(contract["qvel"]["size"], mujoco_model.nv)
        self.assertEqual([item["index"] for item in contract["qpos"]["coordinates"]], list(range(mujoco_model.nq)))
        self.assertEqual([item["index"] for item in contract["qvel"]["coordinates"]], list(range(mujoco_model.nv)))
        self.assertEqual(contract["qpos"]["coordinates"][3]["name"], "root.orientation.w")
        self.assertEqual(contract["qvel"]["coordinates"][3]["frame"], "body-local")
        self.assertEqual(contract["quaternionConvention"]["order"], "wxyz")
        self.assertIn("hip-fl", [joint["name"] for joint in contract["joints"]])

    def test_digital_twin_audit_publishes_one_step_device_residuals(self):
        capture_id = "capture-5c09b673d06e0385"
        episode_id = "learned-policy-shadow"
        capture_root = PROJECT / "hardware-captures" / capture_id
        capture = json.loads((capture_root / "manifest.json").read_text())
        episode = next(item for item in capture["episodes"] if item["id"] == episode_id)
        bundle_root = PROJECT / "hardware-bundles" / "hardware-457fe145a8371cf0"
        bundle = json.loads((bundle_root / "manifest.json").read_text())
        model = bundle_root / "revision" / "compiled" / "model.xml"
        trajectory = capture_root / episode["path"]
        described = describe_state({
            "assembly": "history",
            "assemblyHash": bundle["assemblyHash"],
            "modelHash": hash_file(model),
            "modelPath": str(model),
        })
        with tempfile.TemporaryDirectory() as directory:
            request = {
                "runtimeVersion": "test-runtime",
                "runtimeSourceHash": "runtime-source",
                "harnessSourceHash": "harness-source",
                "source": {
                    "kind": "hardware-capture-episode",
                    "captureId": capture_id,
                    "captureHash": capture["captureHash"],
                    "episodeId": episode_id,
                    "episodeHash": episode["hash"],
                    "bundleId": bundle["id"],
                    "bundleHash": bundle["bundleHash"],
                    "environment": capture["environment"],
                    "mode": capture["mode"],
                    "stateContractHash": described["stateContractHash"],
                    "stateContractAuthority": "derived-from-frozen-model",
                },
                "assemblyHash": bundle["assemblyHash"],
                "modelHash": hash_file(model),
                "modelPath": str(model),
                "trajectoryHash": hash_file(trajectory),
                "trajectoryPath": str(trajectory),
                "controlHz": 50,
                "stateContract": described["stateContract"],
                "stateContractHash": described["stateContractHash"],
                "outputRoot": str(Path(directory) / "twin-audits"),
            }
            first = audit_twin(request)
            second = audit_twin(request)
            self.assertFalse(first["cached"])
            self.assertTrue(second["cached"])
            self.assertEqual(first["id"], second["id"])
            self.assertEqual(first["manifest"]["identity"]["auditor"], AUDITOR_ID)
            self.assertEqual(first["manifest"]["transitionCount"], 10)
            self.assertGreater(first["summary"]["metrics"]["jointPositionRad"]["rmse"], 0)
            self.assertEqual(first["summary"]["metrics"]["jointVelocityRadPerSec"]["worstTransition"], 6)
            self.assertEqual(first["summary"]["perJoint"]["names"][0], "abd-fl")
            self.assertFalse(first["summary"]["authority"]["grantsActuation"])
            transitions = [json.loads(line) for line in (Path(first["path"]) / "transitions.ndjson").read_text().splitlines()]
            self.assertEqual(transitions[6]["residual"]["joints"][0]["name"], "abd-fl")
            self.assertEqual(transitions[6]["fromStep"], 6)
            self.assertEqual(transitions[6]["toStep"], 7)
            self.assertEqual(len(transitions[6]["appliedAction"]), 12)
            self.assertEqual(len(transitions[6]["measured"]["qpos"]), 19)
            self.assertEqual(len(transitions[6]["predicted"]["qpos"]), 19)
            (Path(first["path"]) / "summary.json").write_text("{}")
            with self.assertRaisesRegex(RuntimeError, "summary.json integrity"):
                audit_twin(request)

    def test_training_rejects_a_domain_profile_from_another_plant(self):
        compatible = {"compiled": {"id": "history", "plantHash": "a" * 64}, "domainProfile": {"id": "profile", "plantHash": "a" * 64}}
        assert_domain_profile_plant_compatible(compatible)
        assert_domain_profile_plant_compatible({"compiled": compatible["compiled"], "domainProfile": {"id": "legacy"}})
        with self.assertRaisesRegex(RuntimeError, "plantHash does not match"):
            assert_domain_profile_plant_compatible({
                "compiled": compatible["compiled"],
                "domainProfile": {"id": "wrong", "plantHash": "b" * 64},
            })
        with self.assertRaisesRegex(RuntimeError, "stage-wrong"):
            assert_domain_profile_plant_compatible({
                "compiled": compatible["compiled"],
                "progression": [{
                    "id": "stage",
                    "domainProfile": {"id": "stage-wrong", "plantHash": "b" * 64},
                }],
            })

    def test_visual_replay_is_content_addressed_and_reuses_only_complete_frames(self):
        model, compiled = compiled_assembly("force-sensing-3dof")
        run_root = PROJECT / "runs" / "run-e8bd80892b0f0123"
        source_row = next(line for line in (run_root / "trajectory.ndjson").read_text().splitlines() if line.strip())
        run_manifest = json.loads((run_root / "manifest.json").read_text())
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            trajectory = root / "trajectory.ndjson"
            trajectory.write_text(source_row + "\n")
            request = {
                "runtimeVersion": "test-runtime",
                "runtimeSourceHash": "test-source",
                "runId": run_manifest["id"],
                "resultHash": run_manifest["resultHash"],
                "assemblyHash": compiled["assemblyHash"],
                "modelHash": hash_file(model),
                "modelPath": str(model),
                "trajectoryPath": str(trajectory),
                "trajectoryHash": hash_file(trajectory),
                "outputRoot": str(root / "replays"),
                "settings": {"width": 160, "height": 120, "stride": 1, "camera": {"azimuth": 135, "elevation": -22, "distance": 2.2}},
            }
            first = render_replay(request)
            second = render_replay(request)
            self.assertFalse(first["cached"])
            self.assertTrue(second["cached"])
            self.assertEqual(first["id"], second["id"])
            self.assertEqual(first["manifest"]["renderer"], RENDERER_ID)
            self.assertEqual(first["manifest"]["version"], 4)
            self.assertNotIn("runId", first["manifest"])
            self.assertNotIn("resultHash", first["manifest"])
            self.assertEqual(first["manifest"]["frameCount"], 1)
            self.assertEqual(first["manifest"]["sourceFrameCount"], 1)
            self.assertEqual(first["manifest"]["sourceFrameIndices"], [0])
            self.assertEqual(first["manifest"]["sampling"]["kind"], "fixed-source-stride-v1")
            self.assertEqual(first["manifest"]["renderMode"], "webgl-scene-v1")
            scene = Path(first["path"]) / "scene.js"
            self.assertIn(b"mujica-webgl-replay-scene", scene.read_bytes())
            equivalent = render_replay({
                **request,
                "runtimeVersion": "different-runtime-version",
                "runtimeSourceHash": "different-runtime-source",
                "runId": "run-different-objective",
                "resultHash": "0" * 64,
                "assemblyHash": "different-assembly-metadata",
            })
            self.assertTrue(equivalent["cached"])
            self.assertEqual(equivalent["id"], first["id"])
            scene.write_bytes(scene.read_bytes() + b"corrupt")
            with self.assertRaisesRegex(RuntimeError, "integrity"):
                render_replay(request)
            scene.unlink()
            with self.assertRaisesRegex(RuntimeError, "incomplete"):
                render_replay(request)

            capture_request = {
                **request,
                "source": {
                    "kind": "hardware-capture-episode",
                    "captureId": "capture-example",
                    "captureHash": "a" * 64,
                    "bundleId": "hardware-example",
                    "bundleHash": "b" * 64,
                    "episodeId": "commissioning",
                    "episodeHash": hash_file(trajectory),
                    "environment": "dry-run",
                    "mode": "shadow",
                },
            }
            capture = render_replay(capture_request)
            self.assertEqual(capture["manifest"]["version"], 4)
            self.assertEqual(capture["manifest"]["kind"], "mujica-hardware-capture-replay")
            self.assertEqual(capture["manifest"]["source"]["episodeId"], "commissioning")
            self.assertNotEqual(capture["id"], first["id"])
            with self.assertRaisesRegex(RuntimeError, "episode hash"):
                render_replay({**capture_request, "source": {**capture_request["source"], "episodeHash": "0" * 64}})
            with self.assertRaisesRegex(RuntimeError, "source hashes are invalid"):
                render_replay({**capture_request, "source": {**capture_request["source"], "captureHash": "capture"}})
            prediction_request = {
                **request,
                "source": {
                    "kind": "digital-twin-audit-prediction",
                    "auditId": "twin-audit-example",
                    "auditHash": "c" * 64,
                    "captureId": "capture-example",
                    "captureHash": "a" * 64,
                    "bundleId": "hardware-example",
                    "bundleHash": "b" * 64,
                    "episodeId": "commissioning",
                    "episodeHash": "d" * 64,
                    "predictionHash": hash_file(trajectory),
                },
            }
            prediction = render_replay(prediction_request)
            self.assertEqual(prediction["manifest"]["version"], 4)
            self.assertEqual(prediction["manifest"]["kind"], "mujica-digital-twin-prediction-replay")
            self.assertEqual(prediction["manifest"]["source"]["auditId"], "twin-audit-example")
            with self.assertRaisesRegex(RuntimeError, "prediction hash"):
                render_replay({**prediction_request, "source": {**prediction_request["source"], "predictionHash": "0" * 64}})

    def test_design_preview_is_local_content_addressed_and_integrity_checked(self):
        model, compiled = compiled_assembly("resilient-command-conditioned-waist-3dof")
        with tempfile.TemporaryDirectory() as directory:
            request = {
                "runtimeVersion": "test-runtime",
                "runtimeSourceHash": "test-source",
                "assembly": compiled["id"],
                "assemblyHash": compiled["assemblyHash"],
                "modelHash": hash_file(model),
                "modelPath": str(model),
                "baseBody": compiled["morphology"]["baseBody"],
                "outputRoot": str(Path(directory) / "design-previews"),
                "settings": {
                    "width": 320,
                    "height": 240,
                    "cameraDistance": "auto",
                },
            }
            first = render_design_preview(request)
            second = render_design_preview(request)
            self.assertFalse(first["cached"])
            self.assertTrue(second["cached"])
            self.assertEqual(first["id"], second["id"])
            manifest = first["manifest"]
            self.assertEqual(manifest["renderer"], DESIGN_PREVIEW_RENDERER_ID)
            self.assertEqual(manifest["kind"], "mujica-design-preview")
            self.assertEqual(
                manifest["settings"]["cameraDistanceMode"],
                "auto-bounds-v1",
            )
            self.assertLess(manifest["settings"]["cameraDistance"], 2.2)
            self.assertEqual(len(manifest["images"]), 8)
            self.assertEqual(
                {image["pose"] for image in manifest["images"]},
                {
                    "home",
                    "resting-left",
                    "resting-right",
                    "resting-prone",
                    "resting-supine",
                },
            )
            self.assertEqual(
                manifest["authorityBoundary"],
                {
                    "source": "compiled-mjcf",
                    "visual": "derived-local-preview",
                    "designAcceptance": "none",
                    "physicalEvidence": False,
                },
            )
            self.assertEqual(manifest["modelFacts"]["rootFreeJoint"], "root")
            self.assertEqual(len(manifest["modelFacts"]["actuators"]), 14)
            self.assertGreater(manifest["modelFacts"]["totalModelMassKg"], 0)
            primary = Path(first["path"]) / "images" / "home-isometric.png"
            self.assertEqual(primary.read_bytes()[:8], b"\x89PNG\r\n\x1a\n")
            primary.write_bytes(primary.read_bytes() + b"corrupt")
            with self.assertRaisesRegex(RuntimeError, "integrity"):
                render_design_preview(request)

    def test_design_analysis_screening_is_local_deterministic_and_visual(self):
        model, compiled = compiled_assembly("resilient-command-conditioned-waist-3dof")
        with tempfile.TemporaryDirectory() as directory:
            request = {
                "runtimeVersion": "test-runtime",
                "runtimeSourceHash": "test-source",
                "assembly": compiled["id"],
                "assemblyHash": compiled["assemblyHash"],
                "modelHash": hash_file(model),
                "modelPath": str(model),
                "baseBody": compiled["morphology"]["baseBody"],
                "contactPoints": [
                    {"id": item["id"], "site": item["site"]}
                    for item in compiled["morphology"]["contactPoints"]
                ],
                "outputRoot": str(Path(directory) / "design-analyses"),
                "settings": {
                    "samples": 128,
                    "contactToleranceM": 0.03,
                    "floorClearanceM": 0.002,
                    "minimumSupportContacts": 2,
                    "width": 320,
                    "height": 240,
                    "cameraDistance": "auto",
                },
            }
            first = analyze_design(request)
            second = analyze_design(request)
            self.assertFalse(first["cached"])
            self.assertTrue(second["cached"])
            self.assertEqual(first["id"], second["id"])
            analysis = first["analysis"]
            self.assertEqual(analysis["analyzer"], DESIGN_ANALYZER_ID)
            self.assertEqual(
                analysis["settings"]["cameraDistanceMode"],
                "auto-bounds-v1",
            )
            self.assertEqual(analysis["screeningOutcome"], "HOME_SUPPORT_BLOCKED")
            self.assertEqual(
                analysis["homeSupport"]["screeningOutcome"],
                "HOME_SUPPORT_BLOCKED",
            )
            self.assertEqual(
                analysis["homeSupport"]["simultaneousFootContacts"],
                2,
            )
            self.assertEqual(len(analysis["restingPoses"]), 4)
            self.assertEqual(
                {pose["id"] for pose in analysis["restingPoses"]},
                {"fallen-left", "fallen-right", "fallen-front", "fallen-back"},
            )
            back = next(
                pose
                for pose in analysis["restingPoses"]
                if pose["id"] == "fallen-back"
            )
            self.assertEqual(
                back["screeningOutcome"],
                "NO_CONTACT_OPPORTUNITY_IN_SAMPLE_BUDGET",
            )
            self.assertEqual(back["best"]["simultaneousFootContacts"], 1)
            self.assertFalse(back["best"]["selfCollisionPairs"])
            self.assertEqual(
                analysis["authorityBoundary"]["designAcceptance"],
                "none",
            )
            manifest = first["manifest"]
            self.assertEqual(len(manifest["images"]), 4)
            for image in manifest["images"]:
                image_path = Path(first["path"]) / image["file"]
                self.assertEqual(image_path.read_bytes()[:8], b"\x89PNG\r\n\x1a\n")
            report = Path(first["path"]) / "report.md"
            self.assertIn("sampled kinematic screening", report.read_text())
            html_report = Path(first["path"]) / "index.html"
            self.assertIn(
                "deterministic sampled kinematics",
                html_report.read_text(),
            )
            html_report.write_text(html_report.read_text() + "corrupt")
            with self.assertRaisesRegex(RuntimeError, "integrity"):
                analyze_design(request)

    def test_program_prior_policy_freezes_the_exact_controller_source(self):
        policy_root = PROJECT / "policies" / "upright-residual-locomotion-1d4c901d04ccfabb"
        architecture = json.loads((policy_root / "architecture.json").read_text())
        transform = architecture["actionTransform"]
        self.assertEqual(transform["kind"], "program-controller-residual")
        self.assertEqual(transform["controllerId"], "upright-traction-gait")
        self.assertEqual(hash_directory(policy_root / "prior"), transform["controllerHash"])
        prior = json.loads((policy_root / "prior" / "controller.json").read_text())
        self.assertEqual(prior["id"], transform["controllerId"])

    def test_frozen_policy_is_preheated_before_a_device_can_connect(self):
        _, compiled = compiled_assembly("force-sensing-history-3dof")
        compiled["observationContractHash"] = hash_json(compiled["observationContract"])
        compiled["actionContractHash"] = hash_json(compiled["actionContract"])
        definition = json.loads((PROJECT / "controllers" / "capture-calibrated-history-residual-gait" / "controller.json").read_text())
        controller = load_policy_controller(PROJECT, definition, compiled)
        self.assertEqual(POLICY_WARMUP_PASSES, 2)
        self.assertEqual(controller.warmup_passes, POLICY_WARMUP_PASSES)
        self.assertEqual(controller.actor_execution["periodSteps"], 1)

    def test_policy_controller_cadence_must_match_frozen_architecture(self):
        model_path, compiled = compiled_assembly("solo12-informed")
        compiled["observationContractHash"] = hash_json(
            compiled["observationContract"]
        )
        compiled["actionContractHash"] = hash_json(
            compiled["actionContract"]
        )
        definition = json.loads((
            PROJECT
            / "controllers"
            / "solo12-in-motion-impact-parameter-policy"
            / "controller.json"
        ).read_text())
        source_policy = PROJECT / "policies" / definition["policy"]
        with tempfile.TemporaryDirectory() as directory:
            project = Path(directory)
            target_policy = project / "policies" / definition["policy"]
            shutil.copytree(source_policy, target_policy)
            architecture_path = target_policy / "architecture.json"
            architecture = json.loads(architecture_path.read_text())
            architecture["actorExecution"] = definition["execution"]
            architecture_path.write_text(
                json.dumps(architecture, indent=2) + "\n"
            )
            controller = load_policy_controller(
                project,
                definition,
                compiled,
                model_path=model_path,
            )
            self.assertEqual(
                controller.actor_execution,
                architecture["actorExecution"],
            )
            with self.assertRaisesRegex(
                RuntimeError,
                "does not match frozen Policy architecture",
            ):
                load_policy_controller(
                    project,
                    {
                        **definition,
                        "execution": {
                            **definition["execution"],
                            "periodSteps": 1,
                        },
                    },
                    compiled,
                    model_path=model_path,
                )

    def test_diagnostic_policy_checkpoint_is_integrity_bound_and_explicit(self):
        model_path, compiled = compiled_assembly("solo12-informed")
        compiled["observationContractHash"] = hash_json(
            compiled["observationContract"]
        )
        compiled["actionContractHash"] = hash_json(
            compiled["actionContract"]
        )
        definition = json.loads((
            PROJECT
            / "controllers"
            / "solo12-in-motion-impact-parameter-policy"
            / "controller.json"
        ).read_text())
        policy_root = (
            PROJECT
            / "policies"
            / definition["policy"]
        )
        checkpoint_root = policy_root / "checkpoints" / "00016384"
        identity = {
            "policy": definition["policy"],
            "policyHash": hash_directory(policy_root),
            "steps": 16384,
            "modelHash": hash_file(checkpoint_root / "model.pt"),
            "normalizerHash": hash_file(
                checkpoint_root / "normalizer.json"
            ),
            "evaluationHash": hash_file(
                checkpoint_root / "evaluation.json"
            ),
        }
        selection = {
            "version": 1,
            "kind": "diagnostic-policy-checkpoint",
            **identity,
            "checkpointHash": hash_json(identity),
            "authorityBoundary": {
                "kind": "diagnostic-checkpoint",
                "promotionAuthority": False,
                "hardwareExecutionAuthority": False,
            },
        }
        controller = load_policy_controller(
            PROJECT,
            definition,
            compiled,
            model_path=model_path,
            checkpoint_selection=selection,
        )
        self.assertEqual(controller.diagnostic_checkpoint_steps, 16384)
        self.assertEqual(
            controller.diagnostic_checkpoint_hash,
            selection["checkpointHash"],
        )
        controller.reset(7)
        self.assertEqual(
            controller.telemetry()["policyCheckpointSteps"],
            16384,
        )
        task = json.loads((
            PROJECT
            / "tasks"
            / "solo12-disturbance-stand.task.json"
        ).read_text())
        scenario = json.loads((
            PROJECT
            / "scenarios"
            / "solo12-push-left.scenario.json"
        ).read_text())
        environment = RobotEnvironment(
            model_path,
            compiled,
            task,
            scenario,
            7,
        )
        observation = environment.reset()
        controller.reset(7)
        due_steps = []
        for step in range(41):
            controller.set_runtime_state(environment.runtime_state())
            action = controller.act(
                observation,
                float(environment.data.time),
            )
            telemetry = controller.telemetry()
            if telemetry["policyActorExecution"]["due"]:
                due_steps.append(step)
            observation = environment.step(action).observation
        self.assertEqual(due_steps, [0, 20, 40])
        actor_telemetry = controller.telemetry()[
            "policyActorExecution"
        ]
        self.assertEqual(actor_telemetry["inferenceCount"], 3)
        self.assertEqual(actor_telemetry["periodSteps"], 20)
        actor_timing = controller.runtime_actor_timing()
        self.assertEqual(len(actor_timing["durationsNs"]), 3)
        performance = controller_performance_summary(
            [1_000_000] * 41,
            1000.0,
            controller.runtime_schedule_timing(),
            actor_timing,
        )
        self.assertEqual(
            performance["policyActorExecution"]["requestedRateHz"],
            50.0,
        )
        self.assertEqual(
            performance["policyActorExecution"]["sampleCount"],
            3,
        )
        with self.assertRaisesRegex(RuntimeError, "integrity"):
            load_policy_controller(
                PROJECT,
                definition,
                compiled,
                model_path=model_path,
                checkpoint_selection={
                    **selection,
                    "modelHash": "0" * 64,
                },
            )

    def test_latency_controller_integrates_lateral_velocity_from_reset(self):
        root = PROJECT / "controllers" / "latency-aware-spatial-gait"
        definition = json.loads((root / "controller.json").read_text())
        controller = load_program_controller(root, definition); controller.reset(7)
        observation = {
            "joint-position": np.zeros(12), "joint-velocity": np.zeros(12), "base-velocity": np.array([0.0, 0.25, 0.0, 0.0, 0.0, 0.0]),
            "base-orientation": np.array([1.0, 0.0, 0.0, 0.0]), "imu-angular-velocity": np.zeros(3), "foot-contact-force": np.zeros(4), "actuator-delay-steps": np.array([2.0]),
        }
        controller.act(observation, 0.0); controller.act(observation, 0.02)
        self.assertAlmostEqual(controller.lateral_position, 0.005)
        controller.reset(8); self.assertEqual(controller.lateral_position, 0.0); self.assertIsNone(controller.last_time)

    def test_bounded_history_gru_is_a_stateless_replayable_policy_encoder(self):
        architecture = {"kind": "history-gru-actor-critic", "observationSize": 141, "actionSize": 12, "hiddenSizes": [16], "history": {"commandStart": 41, "appliedStart": 89, "steps": 4, "actionSize": 12, "recurrentSize": 8}}
        network = create_policy_network(architecture); observation = torch.linspace(-1, 1, 141).unsqueeze(0)
        first = network(observation); second = network(observation)
        self.assertEqual(first[0].shape, (1, 12)); self.assertEqual(first[1].shape, (1,)); self.assertEqual(first[2].shape, (1, 12))
        torch.testing.assert_close(first[0], second[0]); torch.testing.assert_close(first[1], second[1])

        multi_channel = {
            "kind": "history-gru-actor-critic",
            "observationSize": 157,
            "actionSize": 14,
            "hiddenSizes": [16],
            "history": {
                "channels": [
                    {"start": 29, "steps": 4, "size": 14},
                    {"start": 85, "steps": 4, "size": 14},
                    {"start": 141, "steps": 4, "size": 4},
                ],
                "recurrentSize": 8,
            },
        }
        recurrent = create_policy_network(multi_channel)
        recurrent_output = recurrent(torch.linspace(-1, 1, 157).unsqueeze(0))
        self.assertEqual(recurrent_output[0].shape, (1, 14))

    def test_training_residual_scale_is_frozen_into_the_effective_transform(self):
        base = {
            "kind": "spatial-gait-residual",
            "residualScale": 1.0,
            "residualScaleByAction": [0.1, 0.2],
        }
        effective = effective_action_transform(base, {"residualScale": 0.25})
        self.assertEqual(effective["residualScale"], 0.25)
        self.assertNotIn("residualScaleByAction", effective)
        self.assertEqual(base["residualScale"], 1.0)
        self.assertIn("residualScaleByAction", base)
        with self.assertRaisesRegex(RuntimeError, "requires a Trainer action transform"):
            effective_action_transform(None, {"residualScale": 0.25})

    def test_program_residual_authority_can_be_budgeted_per_actuator(self):
        np.testing.assert_allclose(
            program_residual_scale_vector({"residualScale": 0.25}, 3),
            [0.25, 0.25, 0.25],
        )
        np.testing.assert_allclose(
            program_residual_scale_vector(
                {"residualScaleByAction": [0.1, 0.2, 2.0]},
                3,
            ),
            [0.1, 0.2, 2.0],
        )
        for transform in (
            {"residualScale": -0.1},
            {"residualScaleByAction": [0.1, 0.2]},
            {"residualScaleByAction": [0.1, float("nan"), 0.2]},
            {"residualScaleByAction": [0.1, -0.2, 0.2]},
            {"residualScaleByAction": [True, 0.2, 0.2]},
        ):
            with self.assertRaisesRegex(
                RuntimeError,
                "finite and nonnegative|exactly 3",
            ):
                program_residual_scale_vector(transform, 3)

    def test_program_parameter_residual_is_named_bounded_and_zero_centered(self):
        transform = {
            "kind": "program-controller-parameter-residual",
            "parameters": [
                {
                    "name": "capture-gain-delta-seconds",
                    "unit": "s",
                    "scale": 0.04,
                    "minimum": -0.08,
                    "maximum": 0.04,
                    "maximumRatePerSecond": 0.1,
                },
                {
                    "name": "capture-lateral-scale-delta",
                    "unit": "1",
                    "scale": 0.25,
                    "minimum": -0.5,
                    "maximum": 0.5,
                    "maximumRatePerSecond": 1.0,
                },
            ],
        }

        class Prior:
            def set_policy_parameter_residual(self, residual):
                self.residual = residual

        prior = Prior()
        self.assertEqual(program_residual_action_size(transform, 12), 2)
        np.testing.assert_allclose(
            program_residual_scale_vector(transform, 2),
            [0.04, 0.25],
        )
        applied = apply_program_parameter_residual(
            transform,
            prior,
            np.asarray([4.0, -4.0]),
            1.0,
            np.zeros(2),
            0.1,
        )
        np.testing.assert_allclose(applied, [0.01, -0.1])
        self.assertAlmostEqual(
            prior.residual["capture-gain-delta-seconds"],
            0.01,
        )
        self.assertAlmostEqual(
            prior.residual["capture-lateral-scale-delta"],
            -0.1,
        )
        zero = apply_program_parameter_residual(
            transform,
            prior,
            np.asarray([2.0, -2.0]),
            0.0,
            applied,
            0.001,
        )
        np.testing.assert_array_equal(zero, [0.0, 0.0])

    def test_program_policy_features_are_typed_causal_and_separate_from_sensors(self):
        contract = program_policy_feature_contract(
            {
                "kind": "compiled-plus-causal-program-features-v1",
                "physicalObservationSize": 3,
                "features": [
                    {
                        "name": "planned-support-mask",
                        "telemetryField": "plannedContacts",
                        "size": 4,
                        "minimum": 0,
                        "maximum": 1,
                        "default": [0, 0, 0, 0],
                        "sampleAgeSteps": 1,
                        "normalization": "identity",
                    }
                ],
            },
            3,
        )

        class Prior:
            def telemetry(self):
                return {"plannedContacts": [True, False, False, True]}

        observation = {
            "position": np.asarray([0.25, -0.5], dtype=np.float32),
            "height": np.asarray([0.4], dtype=np.float32),
        }
        channels = [
            {"name": "position", "size": 2},
            {"name": "height", "size": 1},
        ]
        vector = policy_observation_vector(
            observation,
            channels,
            Prior(),
            contract,
        )
        np.testing.assert_allclose(
            vector,
            [0.25, -0.5, 0.4, 1.0, 0.0, 0.0, 1.0],
            atol=1e-7,
        )
        self.assertEqual(contract["physicalObservationSize"], 3)
        self.assertEqual(contract["features"][0]["sampleAgeSteps"], 1)

        class InvalidPrior:
            def telemetry(self):
                return {"plannedContacts": [1, 0, 2, 0]}

        with self.assertRaisesRegex(
            RuntimeError,
            "violates Policy feature",
        ):
            policy_observation_vector(
                observation,
                channels,
                InvalidPrior(),
                contract,
            )
        with self.assertRaisesRegex(RuntimeError, "entry is invalid"):
            program_policy_feature_contract(
                {
                    **contract,
                    "features": [
                        {
                            **contract["features"][0],
                            "sampleAgeSteps": 0,
                        }
                    ],
                },
                3,
            )

    def test_program_residual_gate_fails_closed_and_ramps_inside_allowed_mode(self):
        class Prior:
            def __init__(self, telemetry):
                self.value = telemetry

            def telemetry(self):
                return self.value

        transform = {
            "residualGate": {
                "kind": "prior-telemetry-mode",
                "allowedModes": ["locomotion"],
                "requiredTelemetry": {"recoveryCompleted": False},
                "rampSeconds": 0.5,
            }
        }
        self.assertEqual(program_residual_gate_scale(transform, Prior({"mode": "recovery"})), 0.0)
        self.assertEqual(
            program_residual_gate_scale(
                transform,
                Prior(
                    {
                        "mode": "locomotion",
                        "modeDwellSeconds": 1.0,
                        "recoveryCompleted": True,
                    }
                ),
            ),
            0.0,
        )
        self.assertEqual(
            program_residual_gate_scale(
                transform,
                Prior(
                    {
                        "mode": "locomotion",
                        "modeDwellSeconds": 0.1,
                        "recoveryCompleted": False,
                    }
                ),
            ),
            0.2,
        )
        self.assertEqual(
            program_residual_gate_scale(
                transform,
                Prior(
                    {
                        "mode": "locomotion",
                        "modeDwellSeconds": 1.0,
                        "recoveryCompleted": False,
                    }
                ),
            ),
            1.0,
        )
        self.assertEqual(program_residual_gate_scale(transform, object()), 0.0)
        with self.assertRaisesRegex(RuntimeError, "Unsupported program residual gate"):
            program_residual_gate_scale(
                {"residualGate": {"kind": "unknown"}},
                Prior({"mode": "locomotion"}),
            )

    def test_program_residual_gate_enforces_numeric_telemetry_envelope(self):
        class Prior:
            def __init__(self, telemetry):
                self.value = telemetry

            def telemetry(self):
                return self.value

        transform = {
            "residualGate": {
                "kind": "prior-telemetry-mode",
                "allowedModes": ["recovery"],
                "requiredTelemetry": {
                    "phase": "recovery.settle",
                    "dynamicRecovery": True,
                    "recoveryRetryCount": 0,
                },
                "minimumTelemetry": {
                    "baseHeightM": 0.32,
                    "supportFeet": 2,
                },
                "maximumTelemetry": {
                    "bodyTiltRad": 0.4,
                },
            }
        }
        inside = {
            "mode": "recovery",
            "phase": "recovery.settle",
            "dynamicRecovery": True,
            "recoveryRetryCount": 0,
            "baseHeightM": 0.32,
            "supportFeet": 2,
            "bodyTiltRad": 0.4,
        }
        self.assertEqual(program_residual_gate_scale(transform, Prior(inside)), 1.0)
        for field, outside in (
            ("baseHeightM", 0.319),
            ("supportFeet", 1),
            ("bodyTiltRad", 0.401),
        ):
            telemetry = {**inside, field: outside}
            self.assertEqual(
                program_residual_gate_scale(transform, Prior(telemetry)),
                0.0,
                field,
            )
        for unsafe in (
            {key: value for key, value in inside.items() if key != "bodyTiltRad"},
            {**inside, "bodyTiltRad": float("nan")},
            {**inside, "baseHeightM": True},
            {**inside, "supportFeet": "2"},
        ):
            self.assertEqual(program_residual_gate_scale(transform, Prior(unsafe)), 0.0)
        self.assertEqual(
            program_residual_gate_scale(
                {"residualGate": {**transform["residualGate"], "minimumTelemetry": []}},
                Prior(inside),
            ),
            0.0,
        )

    def test_program_residual_gate_accepts_only_declared_telemetry_phases(self):
        class Prior:
            def __init__(self, phase):
                self.phase = phase

            def telemetry(self):
                return {"mode": "recovery", "phase": self.phase}

        transform = {
            "residualGate": {
                "kind": "prior-telemetry-mode",
                "allowedModes": ["recovery"],
                "allowedTelemetry": {
                    "phase": ["recovery.impulse", "recovery.capture"],
                },
            }
        }
        self.assertEqual(
            program_residual_gate_scale(
                transform, Prior("recovery.impulse")
            ),
            1.0,
        )
        self.assertEqual(
            program_residual_gate_scale(
                transform, Prior("recovery.capture")
            ),
            1.0,
        )
        self.assertEqual(
            program_residual_gate_scale(transform, Prior("recovery.rise")),
            0.0,
        )
        self.assertEqual(
            program_residual_gate_scale(
                {
                    "residualGate": {
                        **transform["residualGate"],
                        "allowedTelemetry": {"phase": []},
                    }
                },
                Prior("recovery.impulse"),
            ),
            0.0,
        )

    def test_program_residual_gate_supports_auditable_alternative_routes(self):
        class Prior:
            def __init__(self, telemetry):
                self.value = telemetry

            def telemetry(self):
                return self.value

        transform = {
            "residualGate": {
                "kind": "prior-telemetry-mode",
                "allowedModes": ["recovery"],
                "requiredTelemetry": {"dynamicRecovery": True},
                "additionalRoutes": [{
                    "allowedModes": ["locomotion"],
                    "minimumTelemetry": {
                        "modeDwellSeconds": 1.0,
                        "absoluteLateralVelocityMps": 0.25,
                        "absoluteRollRateRadPerSec": 1.5,
                    },
                }],
            },
        }
        self.assertEqual(program_residual_gate_scale(
            transform,
            Prior({"mode": "recovery", "dynamicRecovery": True}),
        ), 1.0)
        self.assertEqual(program_residual_gate_scale(
            transform,
            Prior({
                "mode": "locomotion",
                "modeDwellSeconds": 2.5,
                "absoluteLateralVelocityMps": 0.42,
                "absoluteRollRateRadPerSec": 2.4,
            }),
        ), 1.0)
        self.assertEqual(program_residual_gate_scale(
            transform,
            Prior({
                "mode": "locomotion",
                "modeDwellSeconds": 2.5,
                "absoluteLateralVelocityMps": 0.10,
                "absoluteRollRateRadPerSec": 2.4,
            }),
        ), 0.0)
        self.assertEqual(program_residual_gate_scale(
            {"residualGate": {
                **transform["residualGate"],
                "additionalRoutes": "unsafe",
            }},
            Prior({"mode": "recovery", "dynamicRecovery": True}),
        ), 0.0)

    def test_program_residual_gate_requires_scalar_runtime_observation(self):
        class Prior:
            def telemetry(self):
                return {"mode": "locomotion", "modeDwellSeconds": 1.0}

        transform = {
            "residualGate": {
                "kind": "prior-telemetry-mode",
                "allowedModes": ["locomotion"],
                "requiredObservation": {"recovery-stable-latched": 1.0},
            }
        }
        self.assertEqual(program_residual_gate_scale(transform, Prior()), 0.0)
        self.assertEqual(
            program_residual_gate_scale(
                transform,
                Prior(),
                {"recovery-stable-latched": np.asarray([0.0])},
            ),
            0.0,
        )
        self.assertEqual(
            program_residual_gate_scale(
                transform,
                Prior(),
                {"recovery-stable-latched": np.asarray([1.0])},
            ),
            1.0,
        )
        for unsafe in (
            {"recovery-stable-latched": np.asarray([1.0, 1.0])},
            {"recovery-stable-latched": np.asarray([float("nan")])},
            {"other": np.asarray([1.0])},
        ):
            self.assertEqual(
                program_residual_gate_scale(transform, Prior(), unsafe),
                0.0,
            )

    def test_program_residual_gate_requires_exact_runtime_supervisor_state(self):
        class Prior:
            def telemetry(self):
                return {"mode": "recovery"}

        transform = {
            "residualGate": {
                "kind": "prior-telemetry-mode",
                "allowedModes": ["recovery"],
                "requiredObservation": {"recovery-stable-latched": 0.0},
                "requiredRuntimeState": {"recoveryDeadlineExpired": 0.0},
            }
        }
        observation = {"recovery-stable-latched": np.asarray([0.0])}
        self.assertEqual(
            program_residual_gate_scale(
                transform,
                Prior(),
                observation,
                {"recoveryDeadlineExpired": 0.0},
            ),
            1.0,
        )
        for unsafe_state in (
            None,
            {},
            {"recoveryDeadlineExpired": 1.0},
            {"recoveryDeadlineExpired": float("nan")},
            {"recoveryDeadlineExpired": False},
        ):
            self.assertEqual(
                program_residual_gate_scale(
                    transform,
                    Prior(),
                    observation,
                    unsafe_state,
                ),
                0.0,
            )
        self.assertEqual(
            program_residual_gate_scale(
                transform,
                Prior(),
                {"recovery-stable-latched": np.asarray([1.0])},
                {"recoveryDeadlineExpired": 0.0},
            ),
            0.0,
        )

    def test_training_forwards_runtime_supervisor_state_to_program_prior(self):
        class Prior:
            def __init__(self):
                self.runtime_state = None
                self.residual = None

            def set_runtime_state(self, state):
                self.runtime_state = dict(state)

            def set_policy_parameter_residual(self, residual):
                self.residual = dict(residual)

            def telemetry(self):
                return {"mode": "locomotion"}

            def act(self, _observation, _time_seconds):
                self.assert_runtime_state()
                return np.zeros(1, dtype=np.float64)

            def assert_runtime_state(self):
                if self.runtime_state != {
                    "missionDisturbanceActive": 1.0
                }:
                    raise AssertionError("Runtime state was not forwarded")

        prior = Prior()
        transform = {
            "kind": "program-controller-parameter-residual",
            "parameters": [{
                "name": "gain",
                "unit": "1",
                "scale": 1.0,
                "minimum": -1.0,
                "maximum": 1.0,
                "maximumRatePerSecond": 10.0,
            }],
            "residualGate": {
                "kind": "prior-telemetry-mode",
                "allowedModes": ["locomotion"],
                "requiredRuntimeState": {
                    "missionDisturbanceActive": 1.0
                },
            },
        }
        action, gate, _, applied = apply_program_residual_training_action(
            transform,
            prior,
            np.asarray([0.25], dtype=np.float64),
            {},
            0.0,
            0.0,
            0.02,
            {"missionDisturbanceActive": 1.0},
        )
        self.assertEqual(gate, 1.0)
        self.assertEqual(action.tolist(), [0.0])
        self.assertEqual(applied.tolist(), [0.25])
        self.assertEqual(prior.residual, {"gain": 0.25})

    def test_event_centered_training_warms_complete_program_state(self):
        class Result:
            def __init__(self, observation):
                self.observation = observation
                self.terminated = False
                self.truncated = False

        class Environment:
            def __init__(self):
                self.task = {
                    "durationSeconds": 1.0,
                    "missionPhases": [
                        {"id": "start"},
                        {"id": "impact"},
                    ],
                }
                self.control_dt = 0.1
                self.data = type("Data", (), {"time": 0.0})()
                self.steps = 0

            def mission_phase(self):
                return {
                    "id": "impact" if self.steps >= 2 else "start"
                }

            def runtime_state(self):
                return {
                    "missionDisturbanceActive": float(self.steps >= 2)
                }

            def step(self, action, motion_reference=None):
                np.testing.assert_allclose(action, np.asarray([0.5]))
                self.steps += 1
                self.data.time += self.control_dt
                return Result(
                    {"state": np.asarray([float(self.steps)])}
                )

        class Prior:
            def __init__(self):
                self.states = []

            def set_runtime_state(self, state):
                self.states.append(dict(state))

            def act(self, observation, time_seconds):
                self.last_observation = observation
                self.last_time = time_seconds
                return np.asarray([0.5])

            def telemetry(self):
                return {"motionReference": [0.2, 0.0, 0.0]}

        environment = Environment()
        prior = Prior()
        observation, warmup_steps = (
            warmup_program_prior_to_mission_phase(
                environment,
                prior,
                {"state": np.asarray([0.0])},
                "impact",
                np.asarray([-1.0]),
                np.asarray([1.0]),
            )
        )
        self.assertEqual(warmup_steps, 2)
        self.assertEqual(observation["state"].tolist(), [2.0])
        self.assertEqual(
            prior.states,
            [
                {"missionDisturbanceActive": 0.0},
                {"missionDisturbanceActive": 0.0},
            ],
        )
        self.assertAlmostEqual(environment.data.time, 0.2)

    def test_program_residual_gate_ramps_each_entry_and_exits_immediately(self):
        class Prior:
            def __init__(self):
                self.value = {"mode": "recovery"}

            def telemetry(self):
                return self.value

        prior = Prior()
        transform = {
            "residualGate": {
                "kind": "prior-telemetry-mode",
                "allowedModes": ["recovery"],
                "requiredObservation": {"outside-target": 1.0},
                "entryRampSeconds": 0.4,
            }
        }
        scale, target = advance_program_residual_gate_scale(
            transform,
            prior,
            {"outside-target": np.asarray([1.0])},
            0.0,
            0.02,
        )
        self.assertAlmostEqual(scale, 0.05)
        self.assertEqual(target, 1.0)
        scale, target = advance_program_residual_gate_scale(
            transform,
            prior,
            {"outside-target": np.asarray([0.0])},
            scale,
            0.02,
        )
        self.assertEqual(scale, 0.0)
        self.assertEqual(target, 0.0)
        scale, _ = advance_program_residual_gate_scale(
            transform,
            prior,
            {"outside-target": np.asarray([1.0])},
            scale,
            0.02,
        )
        self.assertAlmostEqual(scale, 0.05)
        prior.value = {"mode": "locomotion"}
        scale, target = advance_program_residual_gate_scale(
            transform,
            prior,
            {"outside-target": np.asarray([1.0])},
            scale,
            0.02,
        )
        self.assertEqual(scale, 0.0)
        self.assertEqual(target, 0.0)
        with self.assertRaisesRegex(RuntimeError, "entryRampSeconds"):
            advance_program_residual_gate_scale(
                {
                    "residualGate": {
                        **transform["residualGate"],
                        "entryRampSeconds": -0.1,
                    }
                },
                prior,
                {"outside-target": np.asarray([1.0])},
                0.0,
                0.02,
            )

    def test_quality_reward_is_explicit_normalized_and_neutral_when_omitted(self):
        info = {"minimumSelfCollisionMarginM": -0.004, "motionQuality": {
            "jointAccelerationMeanAbsRadPerSec2": 500.0,
            "bodyAngularAccelerationMeanAbsRadPerSec2": 50.0,
            "jointJerkMeanAbsRadPerSec3": 3750.0,
            "bodyAngularJerkMeanAbsRadPerSec3": 1500.0,
            "actionSlewMeanAbsPerSec": 400.0,
            "actuatorSaturationRate": 0.5,
            "footSlipMeanMps": 0.5,
            "footContactImpactMeanNPerSec": 10000.0,
        }}
        penalty, terms = quality_reward_penalty(info, {name: 1.0 for name in ["jointAcceleration", "bodyAngularAcceleration", "jointJerk", "bodyAngularJerk", "actionSlew", "actuatorSaturation", "footSlip", "footImpact"]})
        self.assertAlmostEqual(penalty, 4.0)
        self.assertEqual(
            terms,
            {
                **{
                    name: 0.5
                    for name in [
                        "jointAcceleration",
                        "bodyAngularAcceleration",
                        "jointJerk",
                        "bodyAngularJerk",
                        "actionSlew",
                        "actuatorSaturation",
                        "footSlip",
                        "footImpact",
                    ]
                },
                "selfCollisionClearance": 0.0,
            },
        )
        clearance_penalty, clearance_terms = quality_reward_penalty(
            info,
            {
                "selfCollisionClearance": {
                    "weight": 2.0,
                    "minimumMarginM": 0.008,
                    "penetrationWeight": 8.0,
                }
            },
        )
        self.assertAlmostEqual(clearance_penalty, 7.0)
        self.assertAlmostEqual(
            clearance_terms["selfCollisionClearance"], 7.0
        )
        self.assertEqual(quality_reward_penalty(info, None)[0], 0.0)

    def test_recovery_reward_requires_authority_and_rewards_stable_support(self):
        weights = {"upright": 4.0, "height": 2.0, "stillness": 3.0, "support": 1.0}
        info = {
            "height": 0.32,
            "baseLinearSpeedMps": 0.0,
            "baseAngularSpeedRadPerSec": 0.0,
        }
        telemetry = {
            "mode": "recovery",
            "bodyTiltRad": 0.0,
            "supportFeet": 4,
        }
        bonus, terms = recovery_reward_bonus(info, telemetry, weights, 0.08)
        self.assertAlmostEqual(bonus, 10.0)
        self.assertEqual(
            terms,
            {
                **weights,
                "tiltEscape": 0.0,
                "taskTargetProgress": 0.0,
                "taskTargetEntry": 0.0,
            },
        )
        self.assertEqual(recovery_reward_bonus(info, telemetry, weights, 0.0)[0], 0.0)
        self.assertEqual(
            recovery_reward_bonus(
                info,
                {**telemetry, "mode": "stand"},
                weights,
                0.08,
            )[0],
            0.0,
        )
        self.assertAlmostEqual(
            recovery_reward_bonus(
                info,
                {**telemetry, "mode": "stand"},
                {**weights, "allowedProgramModes": ["stand"]},
                0.08,
            )[0],
            10.0,
        )
        self.assertEqual(
            recovery_reward_bonus(
                info,
                {**telemetry, "bodyTiltRad": float("nan")},
                weights,
                0.08,
            )[0],
            0.0,
        )
        unstable, unstable_terms = recovery_reward_bonus(
            {
                **info,
                "height": 0.1,
                "baseLinearSpeedMps": 2.0,
                "baseAngularSpeedRadPerSec": 3.0,
            },
            {**telemetry, "bodyTiltRad": 1.0, "supportFeet": 1},
            weights,
            0.08,
        )
        self.assertLess(unstable, bonus)
        self.assertLess(unstable_terms["stillness"], 0.2)
        inverted, inverted_terms = recovery_reward_bonus(
            info,
            {**telemetry, "bodyTiltRad": np.pi, "supportFeet": 0},
            {
                **weights,
                "tiltEscape": 8.0,
                "stillnessMaximumTiltRad": 0.5,
            },
            1.0,
        )
        half_escaped, half_escaped_terms = recovery_reward_bonus(
            info,
            {**telemetry, "bodyTiltRad": np.pi / 2.0, "supportFeet": 0},
            {
                **weights,
                "tiltEscape": 8.0,
                "stillnessMaximumTiltRad": 0.5,
            },
            1.0,
        )
        self.assertEqual(inverted_terms["tiltEscape"], 0.0)
        self.assertEqual(inverted_terms["stillness"], 0.0)
        self.assertAlmostEqual(half_escaped_terms["tiltEscape"], 4.0)
        self.assertEqual(half_escaped_terms["stillness"], 0.0)
        self.assertGreater(half_escaped, inverted)

        target_bonus, target_terms = recovery_reward_bonus(
            {**info, "recoveryTargetSatisfied": True},
            telemetry,
            {**weights, "taskTargetEntry": 80.0},
            0.08,
        )
        self.assertAlmostEqual(target_bonus, bonus + 80.0)
        self.assertEqual(target_terms["taskTargetEntry"], 80.0)
        progress_bonus, progress_terms = recovery_reward_bonus(
            {**info, "recoveryTargetProgress": 0.75},
            telemetry,
            {**weights, "taskTargetProgress": 12.0},
            0.08,
        )
        self.assertAlmostEqual(progress_bonus, bonus + 9.0)
        self.assertEqual(progress_terms["taskTargetProgress"], 9.0)
        moving_bonus, moving_terms = recovery_reward_bonus(
            {
                **info,
                "baseLinearSpeedMps": 0.28,
                "baseAngularSpeedRadPerSec": 0.2,
                "recoveryTargetProgress": 0.75,
            },
            {
                **telemetry,
                "mode": "locomotion",
                "bodyTiltRad": 0.1,
                "supportFeet": 2,
            },
            {
                "upright": 10.0,
                "height": 2.0,
                "stillness": 0.0,
                "support": 4.0,
                "taskTargetProgress": 60.0,
                "allowedProgramModes": ["locomotion"],
            },
            0.08,
        )
        self.assertGreater(moving_bonus, 50.0)
        self.assertEqual(moving_terms["taskTargetProgress"], 45.0)
        self.assertEqual(
            recovery_reward_bonus(
                {**info, "recoveryTargetSatisfied": True},
                telemetry,
                {**weights, "taskTargetEntry": 80.0},
                0.0,
            )[0],
            0.0,
        )

    def test_residual_policy_updates_ignore_steps_without_action_authority(self):
        advantages = np.asarray([100.0, 2.0, 4.0, -100.0], dtype=np.float32)
        masks = np.asarray([0.0, 1.0, 1.0, 0.0], dtype=np.float32)
        normalized = normalize_masked_advantages(advantages, masks)
        np.testing.assert_allclose(normalized, [0.0, -1.0, 1.0, 0.0], atol=1e-6)
        self.assertEqual(
            float(masked_mean(torch.tensor([100.0, 2.0, 4.0]), torch.tensor([0.0, 1.0, 1.0]))),
            3.0,
        )
        inactive = torch.tensor([1.0, 2.0], requires_grad=True)
        inactive_mean = masked_mean(inactive, torch.zeros(2))
        inactive_mean.backward()
        np.testing.assert_allclose(inactive.grad.numpy(), [0.0, 0.0])

    def test_mission_ledger_exposes_response_latency_and_remaining_budget(self):
        task = {
            "id": "continuous-resilience",
            "durationSeconds": 20,
            "missionPhases": [
                {
                    "id": "impact",
                    "intent": "disturbance",
                    "exit": {"kind": "external-push-end", "timeoutSeconds": 0.5},
                },
                {
                    "id": "recover",
                    "intent": "recover",
                    "exit": {"kind": "recovery-stable", "timeoutSeconds": 6.0},
                },
            ],
        }
        sample = mission_outcome_sample(
            episode=1,
            curriculum_index=0,
            entry={
                "id": "complete",
                "role": "mission-progression",
                "task": task,
                "throughPhase": "recover",
            },
            scenario={"id": "impact-right", "actuatorDelaySteps": 1},
            environment_seed=1,
            domain_seed=2,
            domain_profile=None,
            domain_profile_hash=None,
            domain_sample={},
            global_step_start=0,
        )
        previous = record_mission_outcome_step(
            sample,
            {
                "missionIntent": "impact",
                "missionTransition": {"condition": "external-push-end"},
                "recoveryTargetSatisfied": False,
            },
            0.0,
            False,
            time_seconds=2.68,
            program_telemetry={"mode": "locomotion"},
        )
        previous = record_mission_outcome_step(
            sample,
            {
                "missionIntent": "recover",
                "missionPhaseEnteredAtSeconds": 2.68,
                "recoveryTargetSatisfied": False,
            },
            0.08,
            previous,
            time_seconds=6.06,
            program_telemetry={"mode": "recovery"},
        )
        record_mission_outcome_step(
            sample,
            {
                "missionIntent": "recover",
                "missionPhaseEnteredAtSeconds": 2.68,
                "recoveryTargetSatisfied": True,
            },
            0.0,
            previous,
            time_seconds=7.0,
            program_telemetry={"mode": "recovery"},
        )
        timing = summarize_intervention_timing([sample])[
            "complete:impact-right"
        ]
        self.assertAlmostEqual(sample["recoveryDeadlineAtSeconds"], 8.68)
        self.assertAlmostEqual(
            timing["programResponseLatencySeconds"]["mean"], 3.38
        )
        self.assertAlmostEqual(
            timing["actorResponseLatencySeconds"]["mean"], 3.38
        )
        self.assertAlmostEqual(
            timing["actorRecoveryBudgetRemainingSeconds"]["mean"], 2.62
        )
        self.assertEqual(timing["actorBeforeProgramEpisodes"], 0)
        self.assertEqual(
            sample["actorContributedRecoveryTargetEntryCount"], 1
        )
        self.assertEqual(sample["actorRecoveryTargetEntryCount"], 0)

    def test_domain_profile_sampling_is_separate_reproducible_and_applied_to_mujoco(self):
        profile = {"parameters": {
            "bodyMassScale": {"minimum": 0.9, "maximum": 1.1},
            "jointDampingScale": {"minimum": 0.8, "maximum": 1.2},
            "actuatorStrengthScale": {"minimum": 0.85, "maximum": 1.15},
            "frictionScale": {"minimum": 0.7, "maximum": 1.3},
            "observationNoiseStd": {"minimum": 0.001, "maximum": 0.003},
            "actuatorDelayJitterSteps": {"minimum": 1, "maximum": 2},
            "pushTimeOffsetSeconds": {"minimum": -0.2, "maximum": 0.2},
            "pushForceScale": {"minimum": 0.8, "maximum": 1.2},
            "pushDirectionJitterRad": {"minimum": -0.3, "maximum": 0.3},
        }}
        first = sample_domain_profile(profile, 19); second = sample_domain_profile(profile, 19)
        self.assertEqual(first, second)
        self.assertEqual(sample_domain_profile(None, 19), {})
        self.assertIn(first["actuatorDelayJitterSteps"], [1, 2])
        summary = summarize_domain_samples([
            {"parameters": {"bodyMassScale": 0.9, "actuatorDelayJitterSteps": 1}},
            {"parameters": {"bodyMassScale": 1.1, "actuatorDelayJitterSteps": 2}},
        ])
        self.assertEqual(summary["bodyMassScale"], {"minimum": 0.9, "mean": 1.0, "maximum": 1.1})

        outcomes = summarize_mission_outcomes([
            {
                "curriculum": "complete",
                "role": "mission",
                "task": "resilience",
                "scenario": "impact-left",
                "completed": True,
                "steps": 100,
                "activePolicySteps": 20,
                "actorAuthoritySum": 5.0,
                "recoveryTargetEntryCount": 2,
                "actorRecoveryTargetEntryCount": 1,
                "recoveryStableTransitionCount": 1,
                "recoveryRelapseCount": 1,
                "recoveryDeadlineExpired": False,
                "missionPhaseTimeoutCount": 0,
                "missionCompleted": True,
                "maximumRecoveryStableProgress": 1.0,
            },
            {
                "curriculum": "complete",
                "role": "mission",
                "task": "resilience",
                "scenario": "impact-left",
                "completed": False,
                "steps": 50,
                "activePolicySteps": 10,
                "actorAuthoritySum": 2.5,
                "recoveryTargetEntryCount": 0,
                "actorRecoveryTargetEntryCount": 0,
                "recoveryStableTransitionCount": 0,
                "recoveryRelapseCount": 0,
                "recoveryDeadlineExpired": True,
                "missionPhaseTimeoutCount": 1,
                "missionCompleted": False,
                "maximumRecoveryStableProgress": 0.5,
            },
        ])["complete:impact-left"]
        self.assertEqual(outcomes["episodesStarted"], 2)
        self.assertEqual(outcomes["episodesCompleted"], 1)
        self.assertEqual(outcomes["actorRecoveryTargetEntryCount"], 1)
        self.assertEqual(outcomes["episodesWithRecoveryStableTransition"], 1)
        self.assertEqual(outcomes["recoveryDeadlineExpiredEpisodes"], 1)
        self.assertEqual(outcomes["timeoutFreeMissionEpisodes"], 1)
        self.assertAlmostEqual(outcomes["activePolicyFraction"], 0.2)
        self.assertAlmostEqual(outcomes["meanActorAuthority"], 0.05)

        one_sided = deterministic_checkpoint_rank({"episodes": [
            {
                "completeMissionStage": False,
                "scenario": "prefix",
                "missionCompleted": True,
                "missionPhaseTimeoutCount": 0,
                "recoveryStableTransitionCount": 1,
                "actorRecoveryTargetEntryCount": 1,
                "recoveryRelapseCount": 0,
                "maximumRecoveryStableProgress": 1.0,
            },
            {
                "completeMissionStage": True,
                "scenario": "impact-left",
                "missionCompleted": False,
                "missionPhaseTimeoutCount": 1,
                "recoveryStableTransitionCount": 0,
                "actorRecoveryTargetEntryCount": 1,
                "recoveryRelapseCount": 0,
                "maximumRecoveryStableProgress": 1.0,
            },
            {
                "completeMissionStage": True,
                "scenario": "impact-right",
                "missionCompleted": False,
                "missionPhaseTimeoutCount": 1,
                "recoveryStableTransitionCount": 0,
                "actorRecoveryTargetEntryCount": 0,
                "recoveryRelapseCount": 0,
                "maximumRecoveryStableProgress": 0.4,
            },
        ]})
        balanced = deterministic_checkpoint_rank({"episodes": [
            {
                "completeMissionStage": True,
                "scenario": side,
                "missionCompleted": False,
                "missionPhaseTimeoutCount": 1,
                "recoveryStableTransitionCount": 0,
                "actorRecoveryTargetEntryCount": 1,
                "recoveryRelapseCount": 0,
                "maximumRecoveryStableProgress": 0.7,
            }
            for side in ("impact-left", "impact-right")
        ]})
        self.assertEqual(one_sided["episodes"], 2)
        self.assertEqual(one_sided["minimumActorTargetEntryEpisodesPerScenario"], 0)
        self.assertEqual(balanced["minimumActorTargetEntryEpisodesPerScenario"], 1)
        self.assertGreater(
            tuple(balanced["comparisonKey"]),
            tuple(one_sided["comparisonKey"]),
        )

        model, compiled = compiled_assembly("command-conditioned-history-3dof")
        task = json.loads((PROJECT / "tasks" / "stand.task.json").read_text())
        scenario = json.loads((PROJECT / "scenarios" / "mission-impact-left.scenario.json").read_text())
        nominal = RobotEnvironment(model, compiled, task, scenario, 7)
        sample = {
            "bodyMassScale": 1.1,
            "jointDampingScale": 0.5,
            "actuatorStrengthScale": 0.8,
            "frictionScale": 0.6,
            "observationNoiseStd": 0.002,
            "actuatorDelayJitterSteps": 2,
            "pushTimeOffsetSeconds": 0.15,
            "pushForceScale": 0.8,
            "pushDirectionJitterRad": np.pi / 2,
        }
        randomized = RobotEnvironment(model, compiled, task, scenario, 7, sample)
        self.assertAlmostEqual(float(randomized.model.body_mass.sum()), float(nominal.model.body_mass.sum()) * 1.1)
        np.testing.assert_allclose(randomized.model.body_inertia, nominal.model.body_inertia * 1.1)
        np.testing.assert_allclose(randomized.model.dof_damping, nominal.model.dof_damping * 0.5)
        np.testing.assert_allclose(randomized.model.actuator_gainprm[:, 0], nominal.model.actuator_gainprm[:, 0] * 0.8)
        np.testing.assert_allclose(randomized.model.geom_friction[:, 0], float(scenario["friction"]) * 0.6)
        self.assertEqual(randomized.scenario["actuatorDelaySteps"], int(scenario["actuatorDelaySteps"]) + 2)
        self.assertAlmostEqual(randomized.scenario["observationNoiseStd"], float(scenario["observationNoiseStd"]) + 0.002)
        self.assertAlmostEqual(randomized.external_push["timeSeconds"], 2.65)
        self.assertAlmostEqual(
            randomized.external_push["forceNewton"],
            float(scenario["externalPush"]["forceNewton"]) * sample["pushForceScale"],
        )
        np.testing.assert_allclose(randomized.external_push["directionXY"], [-1.0, 0.0], atol=1e-12)
        randomized.reset()
        self.assertEqual(randomized.events[0]["plant"]["actuatorDelaySteps"], int(scenario["actuatorDelaySteps"]) + 2)
        self.assertEqual(randomized.events[0]["disturbance"], randomized.external_push)

    def test_system_identification_recovers_an_independent_hidden_plant(self):
        hidden = {
            "bodyMassScale": 1.125,
            "jointDampingScale": 0.9,
            "actuatorStrengthScale": 1.175,
            "actuatorDelaySteps": 2,
        }
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            model = root / "pendulum.xml"
            model.write_text("""<mujoco model="calibration-pendulum">
  <option timestep="0.002" gravity="0 0 -9.81"/>
  <worldbody>
    <body name="link-1" pos="0 0 0">
      <joint name="joint-1" type="hinge" axis="0 1 0" damping="0.8"/>
      <geom name="link-1-geom" type="capsule" fromto="0 0 0 0 0 -0.45" size="0.035" density="700"/>
      <body name="link-2" pos="0 0 -0.45">
        <joint name="joint-2" type="hinge" axis="0 1 0" damping="0.5"/>
        <geom name="link-2-geom" type="capsule" fromto="0 0 0 0 0 -0.35" size="0.03" density="600"/>
      </body>
    </body>
  </worldbody>
  <actuator>
    <motor name="motor-1" joint="joint-1" gear="1" ctrllimited="true" ctrlrange="-8 8"/>
    <motor name="motor-2" joint="joint-2" gear="1" ctrllimited="true" ctrlrange="-8 8"/>
  </actuator>
</mujoco>
""")
            hidden_model = mujoco.MjModel.from_xml_path(str(model))
            hidden_model.body_mass[:] *= hidden["bodyMassScale"]
            hidden_model.body_inertia[:] *= hidden["bodyMassScale"]
            hidden_model.dof_damping[:] *= hidden["jointDampingScale"]
            hidden_model.actuator_gainprm[:, 0] *= hidden["actuatorStrengthScale"]
            sources = []
            for source_index, seed in enumerate([101, 202, 303]):
                data = mujoco.MjData(hidden_model)
                data.qpos[:] = [0.15 * (source_index + 1), -0.1 * (source_index + 1)]
                mujoco.mj_forward(hidden_model, data)
                rng = np.random.default_rng(seed)
                command_history = []
                rows = []
                action = np.zeros(hidden_model.nu)
                for step in range(80):
                    if step % 4 == 0:
                        action = rng.uniform(-4.0, 4.0, hidden_model.nu)
                    rows.append({
                        "episode": f"excitation-{source_index + 1}",
                        "step": step,
                        "time": step / 50.0,
                        "qpos": data.qpos.tolist(),
                        "qvel": data.qvel.tolist(),
                        "commandedAction": action.tolist(),
                    })
                    command_history.append(action.copy())
                    delayed = command_history[step - hidden["actuatorDelaySteps"]] if step >= hidden["actuatorDelaySteps"] else np.zeros(hidden_model.nu)
                    data.ctrl[:] = delayed
                    for _ in range(10):
                        mujoco.mj_step(hidden_model, data)
                rows.append({
                    "episode": f"excitation-{source_index + 1}",
                    "step": len(rows),
                    "time": len(rows) / 50.0,
                    "qpos": data.qpos.tolist(),
                    "qvel": data.qvel.tolist(),
                    "commandedAction": np.zeros(hidden_model.nu).tolist(),
                })
                path = root / f"capture-{source_index + 1}.ndjson"
                path.write_text("\n".join(json.dumps(row, separators=(",", ":")) for row in rows) + "\n")
                sources.append({"kind": "capture", "id": f"capture-{source_index + 1}", "path": str(path), "hash": hash_file(path)})
            definition = {
                "sources": [{}, {}, {}],
                "parameters": {
                    "bodyMassScale": {"minimum": 0.9, "maximum": 1.2},
                    "jointDampingScale": {"minimum": 0.6, "maximum": 1.2},
                    "actuatorStrengthScale": {"minimum": 0.8, "maximum": 1.3},
                    "actuatorDelaySteps": {"minimum": 0, "maximum": 3},
                },
                "optimizer": {"rounds": 3, "samplesPerAxis": 5, "validationSources": 1},
            }
            estimator = OneStepEstimator(model, 50.0, {"friction": 1.0, "payloadKg": 0.0}, sources)
            first = _fit(estimator, definition)
            second = _fit(estimator, definition)
            self.assertEqual(first["parameters"], second["parameters"])
            self.assertEqual(first["parameters"]["actuatorDelaySteps"], 2)
            self.assertLess(first["validation"]["loss"], 0.001)
            for name, expected in [
                ("bodyMassScale", 1.125),
                ("jointDampingScale", 0.9),
                ("actuatorStrengthScale", 1.175),
            ]:
                self.assertAlmostEqual(first["parameters"][name], expected, delta=0.02)
    def test_survival_is_measured_against_the_requested_episode(self):
        self.assertAlmostEqual(episode_survival_rate(56, 250), 0.224)
        self.assertAlmostEqual(episode_survival_rate(250, 250), 1.0)

    def test_motion_quality_uses_control_grid_applied_action_and_planted_foot_sites(self):
        positions = [
            np.zeros((4, 3)),
            np.tile([0.01, 0.0, 0.0], (4, 1)),
            np.tile([0.03, 0.0, 0.0], (4, 1)),
        ]
        rows = []
        for index, (joint_velocity, action, force) in enumerate([(0.0, 0.0, 2.0), (1.0, 0.5, 3.0), (3.0, 1.0, 1.0)]):
            qvel = np.zeros(8); qvel[3:6] = [0.0, 0.0, joint_velocity]; qvel[6:] = joint_velocity
            rows.append({"qvel": qvel.tolist(), "action": [action, action], "footPositionWorld": positions[index].tolist(), "footContactForce": [force] * 4})
        metrics = motion_quality_metrics(rows, 10, [-1, -1], [1, 1])
        self.assertTrue(metrics["motionQualityFootEvidenceAvailable"])
        self.assertAlmostEqual(metrics["meanJointJerkRadPerSec3"], 100.0)
        self.assertAlmostEqual(metrics["peakBodyAngularJerkRadPerSec3"], 100.0)
        self.assertAlmostEqual(metrics["meanActionSlewRatePerSec"], 5.0)
        self.assertAlmostEqual(metrics["actuatorSaturationRate"], 1.0 / 3.0)
        self.assertAlmostEqual(metrics["meanFootSlipSpeedMps"], 0.1)
        self.assertAlmostEqual(metrics["totalFootSlipDistanceM"], 0.04)
        self.assertAlmostEqual(metrics["peakFootContactImpactNPerSec"], 10.0)
        self.assertEqual(rows[2]["motionQuality"]["jointJerkRadPerSec3"], [100.0, 100.0])

    def test_motion_quality_marks_missing_foot_evidence_without_inventing_slip(self):
        rows = [{"qvel": [0.0] * 8, "action": [0.0, 0.0], "footPositionWorld": None, "footContactForce": None}]
        metrics = motion_quality_metrics(rows, 50, [-1, -1], [1, 1])
        self.assertFalse(metrics["motionQualityFootEvidenceAvailable"])
        self.assertEqual(metrics["meanFootSlipSpeedMps"], 0.0)
        self.assertIsNone(rows[0]["motionQuality"]["footSlipSpeedMps"])

    def test_command_phases_attribute_motion_quality_to_exact_mission_segments(self):
        task = {
            "version": 3,
            "durationSeconds": 0.6,
            "controlHz": 10,
            "motionCommandSchedule": [
                {
                    "atSeconds": 0.0,
                    "command": {
                        "frame": "world",
                        "linearVelocityMps": [0.1, 0.0],
                        "yawRateRadPerSec": 0.0,
                    },
                },
                {
                    "atSeconds": 0.3,
                    "command": {
                        "frame": "world",
                        "linearVelocityMps": [0.3, 0.0],
                        "yawRateRadPerSec": 0.0,
                    },
                },
            ],
        }
        rows = []
        joint_velocities = [0.0, 1.0, 3.0, 6.0, 12.0, 21.0]
        actions = [0.0, 0.1, 0.2, 0.4, 0.7, 1.0]
        forces = [0.0, 1.0, 3.0, 3.0, 7.0, 7.0]
        for index in range(6):
            qvel = np.zeros(8)
            qvel[6:] = joint_velocities[index]
            rows.append({
                "step": index + 1,
                "commandStep": index,
                "qpos": [
                    0.01 * index,
                    0.0,
                    0.3,
                    1.0,
                    0.0,
                    0.0,
                    0.0,
                ],
                "qvel": qvel.tolist(),
                "action": [actions[index], actions[index]],
                "motionCommand": [0.0, 0.0, 0.0],
                "footPositionWorld": np.zeros((2, 3)).tolist(),
                "footContactForce": [forces[index], forces[index]],
            })
        motion_quality_metrics(rows, 10, [-1, -1], [1, 1])
        phases = command_phase_metrics(rows, task)["commandPhases"]
        first = phases[0]["motionQuality"]
        second = phases[1]["motionQuality"]
        self.assertTrue(first["motionQualityEvidenceAvailable"])
        self.assertEqual(
            first["meanAbsoluteJointJerkByDofRadPerSec3"],
            [100.0, 100.0],
        )
        self.assertAlmostEqual(
            second["meanJointJerkRadPerSec3"],
            700.0 / 3.0,
        )
        self.assertEqual(
            second["peakAbsoluteJointJerkByDofRadPerSec3"],
            [300.0, 300.0],
        )
        self.assertAlmostEqual(
            second["meanActionSlewRatePerSec"],
            8.0 / 3.0,
        )
        self.assertAlmostEqual(
            second["meanFootContactImpactNPerSec"],
            40.0 / 3.0,
        )

    def test_pitch_uses_mujoco_wxyz_sign_and_radian_conventions(self):
        angle = 0.4
        positive = np.array([np.cos(angle / 2), 0.0, np.sin(angle / 2), 0.0])
        negative = np.array([np.cos(angle / 2), 0.0, -np.sin(angle / 2), 0.0])
        self.assertAlmostEqual(quaternion_pitch(np.array([1.0, 0.0, 0.0, 0.0])), 0.0)
        self.assertAlmostEqual(quaternion_pitch(positive), angle)
        self.assertAlmostEqual(quaternion_pitch(negative), -angle)

    def test_body_tilt_is_yaw_invariant_and_geometric_near_pitch_singularity(self):
        angle = 0.4
        yaw = np.array([np.cos(angle / 2), 0.0, 0.0, np.sin(angle / 2)])
        roll = np.array([np.cos(angle / 2), np.sin(angle / 2), 0.0, 0.0])
        pitch = np.array([np.cos(angle / 2), 0.0, np.sin(angle / 2), 0.0])
        near_horizontal = np.array([np.cos((np.pi / 2 - 1e-6) / 2), 0.0, np.sin((np.pi / 2 - 1e-6) / 2), 0.0])
        self.assertAlmostEqual(quaternion_body_tilt(yaw), 0.0)
        self.assertAlmostEqual(quaternion_body_tilt(roll), angle)
        self.assertAlmostEqual(quaternion_body_tilt(pitch), angle)
        self.assertAlmostEqual(quaternion_body_tilt(near_horizontal), np.pi / 2 - 1e-6)

    def test_yaw_uses_mujoco_wxyz_sign_and_radian_conventions(self):
        angle = 0.4
        positive = np.array([np.cos(angle / 2), 0.0, 0.0, np.sin(angle / 2)])
        negative = np.array([np.cos(angle / 2), 0.0, 0.0, -np.sin(angle / 2)])
        self.assertAlmostEqual(quaternion_yaw(np.array([1.0, 0.0, 0.0, 0.0])), 0.0)
        self.assertAlmostEqual(quaternion_yaw(positive), angle)
        self.assertAlmostEqual(quaternion_yaw(negative), -angle)

    def test_command_phase_metrics_reject_no_motion_and_phase_cancellation(self):
        task = {
            "version": 3,
            "durationSeconds": 4.0,
            "controlHz": 10,
            "motionCommandSchedule": [
                {"atSeconds": 0.0, "command": {"frame": "world", "linearVelocityMps": [0.1, 0.0], "yawRateRadPerSec": 0.0}},
                {"atSeconds": 1.0, "command": {"frame": "world", "linearVelocityMps": [-0.1, 0.0], "yawRateRadPerSec": 0.0}},
                {"atSeconds": 2.0, "command": {"frame": "world", "linearVelocityMps": [0.0, 0.0], "yawRateRadPerSec": 0.2}},
                {"atSeconds": 3.0, "command": {"frame": "world", "linearVelocityMps": [0.0, 0.0], "yawRateRadPerSec": 0.0}},
            ],
        }

        def quaternion(angle):
            return [np.cos(angle / 2), 0.0, 0.0, np.sin(angle / 2)]

        rows = []
        for step in range(40):
            # Forward works. Reverse is dead. Yaw reaches half its target.
            x = min(step + 1, 10) * 0.01
            yaw = max(0, min(step + 1 - 20, 10)) * 0.01
            rows.append({
                "step": step + 1,
                "commandStep": step,
                "qpos": [x, 0.0, 0.3, *quaternion(yaw)],
                "motionCommand": [0.1, 0.0, 0.0],
            })
        metrics = command_phase_metrics(rows, task)
        self.assertEqual(metrics["commandedPlanarPhaseCount"], 2)
        self.assertEqual(metrics["commandedYawPhaseCount"], 1)
        self.assertEqual(metrics["stopPhaseCount"], 1)
        self.assertAlmostEqual(metrics["commandPhases"][0]["planarProgress"], 0.9)
        self.assertAlmostEqual(metrics["commandPhases"][1]["planarProgress"], 0.0)
        self.assertAlmostEqual(metrics["minimumCommandedPlanarProgress"], 0.0)
        self.assertAlmostEqual(metrics["minimumCommandedYawProgress"], 0.5)

        stationary = [
            {
                "step": step + 1,
                "commandStep": step,
                "qpos": [0.0, 0.0, 0.3, *quaternion(0.0)],
                "motionCommand": [0.0, 0.0, 0.0],
            }
            for step in range(40)
        ]
        stationary_metrics = command_phase_metrics(stationary, task)
        self.assertEqual(stationary_metrics["minimumCommandedPlanarProgress"], 0.0)
        self.assertEqual(stationary_metrics["minimumCommandedYawProgress"], 0.0)

    def test_command_phase_metrics_expose_thrashing_efficiency_and_stop_excursion(self):
        task = {
            "version": 3,
            "durationSeconds": 2.0,
            "controlHz": 10,
            "motionCommandSchedule": [
                {"atSeconds": 0.0, "command": {"frame": "world", "linearVelocityMps": [0.1, 0.0], "yawRateRadPerSec": 0.0}},
                {"atSeconds": 1.0, "command": {"frame": "world", "linearVelocityMps": [0.0, 0.0], "yawRateRadPerSec": 0.0}},
            ],
        }
        rows = []
        positions = [0.04, 0.0] * 5 + [0.03, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]
        for step, x in enumerate(positions):
            rows.append({
                "step": step + 1,
                "commandStep": step,
                "qpos": [x, 0.0, 0.3, 1.0, 0.0, 0.0, 0.0],
                "motionCommand": [0.0, 0.0, 0.0],
            })
        metrics = command_phase_metrics(rows, task)
        self.assertLess(metrics["minimumCommandedPlanarPathEfficiency"], 0.05)
        self.assertAlmostEqual(metrics["maximumStopPlanarDriftM"], 0.03)

    def test_command_phase_metrics_prove_acceleration_and_deceleration(self):
        task = {
            "version": 3,
            "durationSeconds": 6.0,
            "controlHz": 10,
            "motionCommandSchedule": [
                {"atSeconds": 0.0, "command": {"frame": "world", "linearVelocityMps": [0.1, 0.0], "yawRateRadPerSec": 0.0}},
                {"atSeconds": 1.0, "command": {"frame": "world", "linearVelocityMps": [0.2, 0.0], "yawRateRadPerSec": 0.0}},
                {"atSeconds": 2.0, "command": {"frame": "world", "linearVelocityMps": [0.3, 0.0], "yawRateRadPerSec": 0.0}},
                {"atSeconds": 3.0, "command": {"frame": "world", "linearVelocityMps": [0.18, 0.0], "yawRateRadPerSec": 0.0}},
                {"atSeconds": 4.0, "command": {"frame": "world", "linearVelocityMps": [0.08, 0.0], "yawRateRadPerSec": 0.0}},
                {"atSeconds": 5.0, "command": {"frame": "world", "linearVelocityMps": [0.0, 0.0], "yawRateRadPerSec": 0.0}},
            ],
        }
        phase_speeds = [0.08, 0.16, 0.25, 0.15, 0.06, 0.0]
        rows = []
        x = 0.0
        for step in range(60):
            x += phase_speeds[step // 10] / 10.0
            rows.append({
                "step": step + 1,
                "commandStep": step,
                "qpos": [x, 0.0, 0.3, 1.0, 0.0, 0.0, 0.0],
                "motionCommand": [0.0, 0.0, 0.0],
            })
        metrics = command_phase_metrics(rows, task)
        self.assertEqual(metrics["accelerationTransitionCount"], 2)
        self.assertEqual(metrics["decelerationTransitionCount"], 2)
        self.assertAlmostEqual(
            metrics["maximumCommandedPhaseTerminalDirectedSpeedMps"],
            0.25,
        )
        self.assertAlmostEqual(
            metrics["minimumAccelerationTerminalDirectedSpeedGainMps"],
            0.08,
        )
        self.assertAlmostEqual(
            metrics["minimumDecelerationTerminalDirectedSpeedReductionMps"],
            0.09,
        )
        self.assertEqual(
            [item["kind"] for item in metrics["locomotionSpeedTransitions"]],
            ["acceleration", "acceleration", "deceleration", "deceleration"],
        )

    def test_command_phase_metrics_use_measured_contacts_for_running_evidence(self):
        task = {
            "version": 3,
            "durationSeconds": 3.0,
            "controlHz": 10,
            "motionCommandSchedule": [
                {"atSeconds": 0.0, "command": {"frame": "world", "linearVelocityMps": [0.1, 0.0], "yawRateRadPerSec": 0.0}},
                {"atSeconds": 1.0, "command": {"frame": "world", "linearVelocityMps": [0.3, 0.0], "yawRateRadPerSec": 0.0}},
                {"atSeconds": 2.0, "command": {"frame": "world", "linearVelocityMps": [0.0, 0.0], "yawRateRadPerSec": 0.0}},
            ],
        }
        rows = []
        x = 0.0
        for step in range(30):
            x += (0.08 if step < 10 else 0.25 if step < 20 else 0.0) / 10.0
            force = [8.0, 0.0, 0.0, 8.0]
            if step in (14, 15):
                force = [0.0, 0.0, 0.0, 0.0]
            rows.append({
                "step": step + 1,
                "commandStep": step,
                "qpos": [x, 0.0, 0.3, 1.0, 0.0, 0.0, 0.0],
                "motionCommand": [0.0, 0.0, 0.0],
                "footContactForce": force,
            })
        metrics = command_phase_metrics(rows, task)
        fast_phase = metrics["commandPhases"][1]
        self.assertTrue(fast_phase["physicalSupportEvidenceAvailable"])
        self.assertEqual(fast_phase["minimumPhysicalSupportCount"], 0)
        self.assertAlmostEqual(fast_phase["meanPhysicalSupportCount"], 1.6)
        self.assertEqual(fast_phase["airborneSampleCount"], 2)
        self.assertAlmostEqual(fast_phase["airborneFraction"], 0.2)
        self.assertEqual(fast_phase["airborneIntervalCount"], 1)
        self.assertAlmostEqual(
            fast_phase["maximumAirborneDurationSeconds"],
            0.2,
        )
        self.assertAlmostEqual(fast_phase["diagonalSupportFraction"], 0.8)
        self.assertEqual(metrics["peakSpeedPhaseCount"], 1)
        self.assertTrue(metrics["peakSpeedPhysicalSupportEvidenceAvailable"])
        self.assertEqual(metrics["peakSpeedAirbornePhaseCount"], 1)
        self.assertAlmostEqual(
            metrics["minimumPeakSpeedPhaseMaximumAirborneDurationSeconds"],
            0.2,
        )

    def test_command_phase_metrics_keep_disturbance_evidence_out_of_motion_gates(self):
        task = {
            "version": 8,
            "durationSeconds": 6.0,
            "controlHz": 10,
            "missionPhases": [
                {"id": "operate", "intent": "operate"},
                {"id": "impact", "intent": "disturbance"},
                {"id": "recover", "intent": "recover"},
                {"id": "resume-fast", "intent": "resume"},
                {"id": "resume-slow", "intent": "resume"},
                {"id": "stop", "intent": "stop"},
            ],
        }
        phases = [
            ("operate", [0.1, 0.0, 0.0], 0.08),
            # The force reverses the robot while the authored command remains
            # unchanged. This must remain visible without becoming the
            # ordinary command-progress minimum.
            ("impact", [0.1, 0.0, 0.0], -0.2),
            ("recover", [0.0, 0.0, 0.0], 0.15),
            ("resume-fast", [0.2, 0.0, 0.0], 0.18),
            ("resume-slow", [0.1, 0.0, 0.0], 0.08),
            ("stop", [0.0, 0.0, 0.0], 0.01),
        ]
        rows = []
        x = 0.0
        for phase_index, (stage, command, measured_speed) in enumerate(phases):
            for offset in range(10):
                x += measured_speed / 10.0
                step = phase_index * 10 + offset
                rows.append({
                    "step": step + 1,
                    "commandStep": step,
                    "qpos": [x, 0.0, 0.3, 1.0, 0.0, 0.0, 0.0],
                    "motionCommand": command,
                    "missionStage": stage,
                })
        metrics = command_phase_metrics(rows, task)
        self.assertEqual(len(metrics["commandPhases"]), 6)
        self.assertFalse(metrics["commandPhases"][1]["judgeEligible"])
        self.assertFalse(metrics["commandPhases"][2]["judgeEligible"])
        self.assertEqual(metrics["commandedPlanarPhaseCount"], 3)
        self.assertEqual(metrics["stopPhaseCount"], 1)
        self.assertGreater(metrics["minimumCommandedPlanarProgress"], 0.6)
        self.assertLess(metrics["maximumStopPlanarDriftM"], 0.02)
        self.assertEqual(metrics["accelerationTransitionCount"], 1)
        self.assertEqual(metrics["decelerationTransitionCount"], 1)
        self.assertEqual(
            [
                (item["fromPhaseIndex"], item["toPhaseIndex"])
                for item in metrics["locomotionSpeedTransitions"]
            ],
            [(0, 3), (3, 4)],
        )

    def test_command_phase_metrics_use_terminal_window_after_relaunch(self):
        task = {
            "version": 8,
            "durationSeconds": 6.0,
            "controlHz": 10,
            "missionPhases": [
                {"id": "operate", "intent": "operate"},
                {"id": "impact", "intent": "disturbance"},
                {"id": "recover", "intent": "recover"},
                {"id": "resume-fast", "intent": "resume"},
                {"id": "decelerate", "intent": "operate"},
                {"id": "stop", "intent": "stop"},
            ],
        }
        objective = {
            "transientMeasurement": {
                "planarToleranceMps": 0.12,
                "yawRateToleranceRadPerSec": 0.25,
                "averagingSeconds": 0.3,
                "holdSeconds": 0.2,
            },
        }
        phase_rows = [
            ("operate", [0.1, 0.0, 0.0], [0.08] * 10),
            ("impact", [0.1, 0.0, 0.0], [-0.2] * 10),
            ("recover", [0.0, 0.0, 0.0], [0.0] * 10),
            (
                "resume-fast",
                [0.25, 0.0, 0.0],
                [0.0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.25, 0.25, 0.25, 0.25],
            ),
            ("decelerate", [0.17, 0.0, 0.0], [0.17] * 10),
            ("stop", [0.0, 0.0, 0.0], [0.0] * 10),
        ]
        rows = []
        x = 0.0
        for phase_index, (stage, command, measured_speeds) in enumerate(phase_rows):
            for offset, measured_speed in enumerate(measured_speeds):
                x += measured_speed / 10.0
                step = phase_index * 10 + offset
                rows.append({
                    "step": step + 1,
                    "commandStep": step,
                    "qpos": [x, 0.0, 0.3, 1.0, 0.0, 0.0, 0.0],
                    "motionCommand": command,
                    "missionStage": stage,
                })

        metrics = command_phase_metrics(rows, task, objective)
        resume_phase = metrics["commandPhases"][3]
        self.assertLess(resume_phase["meanDirectedPlanarSpeedMps"], 0.2)
        self.assertAlmostEqual(
            resume_phase["terminalDirectedPlanarSpeedMps"],
            0.25,
        )
        self.assertAlmostEqual(
            metrics["minimumDecelerationTerminalDirectedSpeedReductionMps"],
            0.08,
        )

    def test_locomotion_score_requires_net_forward_progress(self):
        task = {"version": 2, "motionCommand": {"frame": "world", "linearVelocityMps": [0.2, 0.0], "yawRateRadPerSec": 0.0}, "durationSeconds": 3.0, "controlHz": 50}
        stationary = motion_metrics(np.zeros(3), np.array([0.03, 0.0, 0.0]), 0.1, task, 3.0)
        walking = motion_metrics(np.zeros(3), np.array([0.6, 0.02, 0.0]), 0.65, task, 3.0)
        self.assertAlmostEqual(stationary["forwardProgress"], 0.05)
        self.assertAlmostEqual(walking["forwardProgress"], 1.0)
        self.assertAlmostEqual(walking["lateralDrift"], 0.02)
        slipping = motion_metrics(np.zeros(3), np.array([-0.2, 0.01, 0.0]), 0.25, task, 3.0)
        self.assertAlmostEqual(slipping["signedForwardProgress"], -1.0 / 3.0)
        self.assertAlmostEqual(slipping["backwardDisplacement"], 0.2)
        objective = {"weights": {"survival": 0, "velocityTracking": 0, "forwardProgress": 35, "upright": 0, "lateralDrift": 5, "energy": 0, "smoothness": 0, "componentMass": 0, "sensorChannels": 0, "trainingSteps": 0}}
        base = {"survivalRate": 1, "meanVelocityTrackingError": 0, "meanUpright": 1, "meanEnergy": 0, "meanSmoothness": 0}
        compiled = {"totalMassKg": 0, "sensorChannelCount": 0}
        stationary_score = score_metrics({**base, **stationary}, objective, compiled)["total"]
        walking_score = score_metrics({**base, **walking}, objective, compiled)["total"]
        self.assertGreater(walking_score - stationary_score, 30)

    def test_scheduled_command_switches_on_the_exact_pre_action_boundary(self):
        model, compiled = compiled_assembly("command-conditioned-history-3dof")
        task = {"version": 3, "id": "boundary", "name": "Boundary", "durationSeconds": 0.06, "controlHz": 50, "healthyHeight": [0.19, 0.7], "terminateOnFall": True, "motionCommandSchedule": [
            {"atSeconds": 0.0, "command": {"frame": "world", "linearVelocityMps": [0.25, 0.0], "yawRateRadPerSec": 0.0}},
            {"atSeconds": 0.02, "command": {"frame": "world", "linearVelocityMps": [0.0, 0.0], "yawRateRadPerSec": 0.5}},
        ]}
        scenario = json.loads((PROJECT / "scenarios" / "nominal.scenario.json").read_text())
        environment = RobotEnvironment(model, compiled, task, scenario, 7)
        observation = environment.reset(); np.testing.assert_allclose(observation["motion-command"], [0.25, 0.0, 0.0])
        first = environment.step(np.zeros(environment.model.nu))
        self.assertEqual(first.info["commandStep"], 0); np.testing.assert_allclose(first.info["motionCommand"], [0.25, 0.0, 0.0])
        np.testing.assert_allclose(first.observation["motion-command"], [0.0, 0.0, 0.5])
        second = environment.step(np.zeros(environment.model.nu))
        self.assertEqual(second.info["commandStep"], 1); np.testing.assert_allclose(second.info["motionCommand"], [0.0, 0.0, 0.5])
        self.assertEqual(environment.events[-1], {"type": "motion-command.changed", "time": 0.02, "step": 1, "motionCommand": [0.0, 0.0, 0.5]})

    def test_transition_metrics_expose_settling_terminal_error_and_overshoot(self):
        task = {"version": 3, "durationSeconds": 2.0, "controlHz": 10, "motionCommandSchedule": [
            {"atSeconds": 0.0, "command": {"frame": "world", "linearVelocityMps": [0.5, 0.0], "yawRateRadPerSec": 0.0}},
            {"atSeconds": 1.0, "command": {"frame": "world", "linearVelocityMps": [0.0, 0.0], "yawRateRadPerSec": 0.0}},
        ]}
        objective = {"transientMeasurement": {"planarToleranceMps": 0.12, "yawRateToleranceRadPerSec": 0.1, "holdSeconds": 0.2}}
        rows = [{"step": step + 1, "commandStep": step, "measuredMotion": measured} for step, measured in [(10, [0.4, 0, 0]), (11, [0.11, 0, 0]), (12, [0.1, 0, 0]), (13, [-0.03, 0, 0])]]
        metrics = transition_response_metrics(rows, task, objective); transition = metrics["transitions"][0]
        self.assertEqual(compile_motion_command_schedule(task)[1]["atStep"], 10)
        self.assertAlmostEqual(transition["planarSettlingTimeSeconds"], 0.3)
        self.assertAlmostEqual(transition["terminalPlanarTrackingError"], 0.035)
        self.assertAlmostEqual(transition["planarOvershootMps"], 0.03)
        self.assertTrue(transition["planarSettled"])
        self.assertTrue(transition["planarBraking"])
        self.assertAlmostEqual(metrics["maximumPlanarBrakingSettlingTimeSeconds"], 0.3)

    def test_transition_metrics_average_periodic_gait_before_settling(self):
        task = {"version": 3, "durationSeconds": 3.0, "controlHz": 10, "motionCommandSchedule": [
            {"atSeconds": 0.0, "command": {"frame": "world", "linearVelocityMps": [0.0, 0.0], "yawRateRadPerSec": 0.0}},
            {"atSeconds": 1.0, "command": {"frame": "world", "linearVelocityMps": [0.1, 0.0], "yawRateRadPerSec": 0.0}},
        ]}
        objective = {"transientMeasurement": {"planarToleranceMps": 0.02, "yawRateToleranceRadPerSec": 0.1, "averagingSeconds": 1.0, "holdSeconds": 0.2}}
        rows = [
            {
                "step": step + 1,
                "commandStep": step,
                "measuredMotion": [0.0 if step % 2 == 0 else 0.2, 0.0, 0.0],
            }
            for step in range(10, 30)
        ]
        metrics = transition_response_metrics(rows, task, objective)
        transition = metrics["transitions"][0]
        self.assertAlmostEqual(metrics["transientAveragingSeconds"], 1.0)
        self.assertAlmostEqual(metrics["transientHoldSeconds"], 0.2)
        self.assertAlmostEqual(transition["terminalPlanarTrackingError"], 0.0)
        self.assertAlmostEqual(transition["planarSettlingTimeSeconds"], 1.0)
        self.assertTrue(transition["planarSettled"])

    def test_causal_recovery_uses_physical_target_not_command_settling_gate(self):
        task = {
            "version": 8,
            "durationSeconds": 1.5,
            "controlHz": 10,
            "missionPhases": [
                {"id": "approach", "intent": "operate"},
                {"id": "recover", "intent": "recover"},
                {"id": "resume", "intent": "resume"},
            ],
        }
        objective = {
            "transientMeasurement": {
                "planarToleranceMps": 0.02,
                "yawRateToleranceRadPerSec": 0.1,
                "averagingSeconds": 0.2,
                "holdSeconds": 0.2,
            }
        }
        rows = []
        for step in range(5):
            rows.append({
                "step": step + 1,
                "commandStep": step,
                "motionCommand": [0.1, 0.0, 0.0],
                "measuredMotion": [0.1, 0.0, 0.0],
                "missionStage": "approach",
            })
        for step in range(5, 10):
            rows.append({
                "step": step + 1,
                "commandStep": step,
                "motionCommand": [0.0, 0.0, 0.0],
                "measuredMotion": [0.3, 0.0, 0.2],
                "missionStage": "recover",
            })
        for step in range(10, 15):
            rows.append({
                "step": step + 1,
                "commandStep": step,
                "motionCommand": [0.1, 0.0, 0.0],
                "measuredMotion": [0.1, 0.0, 0.0],
                "missionStage": "resume",
            })
        metrics = transition_response_metrics(rows, task, objective)
        recovery, resume = metrics["transitions"]
        self.assertEqual(recovery["missionPhase"], "recover")
        self.assertEqual(recovery["missionIntent"], "recover")
        self.assertFalse(recovery["settlingEnforced"])
        self.assertFalse(recovery["planarSettled"])
        self.assertTrue(resume["settlingEnforced"])
        self.assertTrue(resume["planarSettled"])
        self.assertEqual(metrics["unsettledPlanarTransitionCount"], 0)
        self.assertEqual(metrics["unsettledYawRateTransitionCount"], 0)

    def test_causal_disturbance_preserves_transient_without_settling_gate(self):
        task = {
            "version": 8,
            "durationSeconds": 0.6,
            "controlHz": 10,
            "missionPhases": [
                {"id": "operate", "intent": "operate"},
                {"id": "impact", "intent": "disturbance"},
                {"id": "recover", "intent": "recover"},
                {"id": "resume", "intent": "resume"},
            ],
        }
        objective = {
            "transientMeasurement": {
                "planarToleranceMps": 0.02,
                "yawRateToleranceRadPerSec": 0.1,
                "averagingSeconds": 0.1,
                "holdSeconds": 0.1,
            }
        }
        rows = []
        phases = [
            ("operate", [0.1, 0.0, 0.0], [0.1, 0.0, 0.0]),
            ("impact", [0.1, 0.0, 0.0], [-0.4, 0.3, 0.2]),
            ("recover", [0.0, 0.0, 0.0], [0.2, 0.1, 0.2]),
            ("resume", [0.1, 0.0, 0.0], [0.1, 0.0, 0.0]),
        ]
        for phase_index, (stage, command, measured) in enumerate(phases):
            for offset in range(2):
                step = phase_index * 2 + offset
                rows.append({
                    "step": step + 1,
                    "commandStep": step,
                    "motionCommand": command,
                    "measuredMotion": measured,
                    "missionStage": stage,
                })
        metrics = transition_response_metrics(rows, task, objective)
        impact, recover, resume = metrics["transitions"]
        self.assertEqual(impact["missionIntent"], "disturbance")
        self.assertFalse(impact["settlingEnforced"])
        self.assertFalse(impact["planarSettled"])
        self.assertFalse(recover["settlingEnforced"])
        self.assertTrue(resume["settlingEnforced"])
        self.assertEqual(metrics["unsettledPlanarTransitionCount"], 0)

    def test_scenario_friction_applies_to_every_contact_geometry(self):
        model, compiled = compiled_assembly("baseline")
        task = json.loads((PROJECT / "tasks" / "stand.task.json").read_text())
        scenario = {**json.loads((PROJECT / "scenarios" / "nominal.scenario.json").read_text()), "friction": 0.37}
        environment = RobotEnvironment(model, compiled, task, scenario, 7)
        np.testing.assert_allclose(environment.model.geom_friction[:, 0], 0.37)

    def test_passive_joints_use_actuator_space_for_mechanical_power(self):
        model, compiled = compiled_assembly("solo12-recovery-spine-roll")
        task = json.loads(
            (PROJECT / "tasks" / "solo12-self-right.task.json").read_text()
        )
        scenario = json.loads(
            (PROJECT / "scenarios" / "solo12-fallen-left.scenario.json").read_text()
        )
        environment = RobotEnvironment(model, compiled, task, scenario, 1206)
        environment.reset()
        self.assertEqual(environment.model.nv - 6, 13)
        self.assertEqual(environment.model.nu, 12)

        result = environment.step(
            np.linspace(-0.5, 0.5, environment.model.nu, dtype=np.float64)
        )
        expected_power = float(
            np.sum(
                np.abs(
                    environment.data.actuator_force
                    * environment.data.actuator_velocity
                )
            )
        )
        self.assertAlmostEqual(result.info["energy"], expected_power)

    def test_recovery_task_applies_an_exact_fallen_pose_without_ordinary_fall_termination(self):
        model, compiled = compiled_assembly("self-righting-rigid-3dof")
        task = json.loads((PROJECT / "tasks" / "self-right.task.json").read_text())
        scenario = json.loads((PROJECT / "scenarios" / "fallen-left.scenario.json").read_text())
        environment = RobotEnvironment(model, compiled, task, scenario, 6103)
        observation = environment.reset()
        np.testing.assert_allclose(environment.data.qpos[:3], scenario["initialBasePose"]["positionM"])
        np.testing.assert_allclose(environment.data.qpos[3:7], scenario["initialBasePose"]["orientationWxyz"])
        np.testing.assert_allclose(observation["base-orientation"], scenario["initialBasePose"]["orientationWxyz"])
        self.assertEqual(environment.events[0]["initialBasePose"], scenario["initialBasePose"])
        self.assertEqual(compile_motion_command_schedule(task)[0]["command"].tolist(), [0.0, 0.0, 0.0])
        environment.data.qpos[2] = 0.01
        result = environment.step(np.zeros(environment.model.nu))
        self.assertFalse(result.terminated)

    def test_nominal_standing_records_stability_without_claiming_self_righting(self):
        model, compiled = compiled_assembly("solo12-informed")
        controller_root = PROJECT / "controllers" / "solo12-home-stand"
        controller = json.loads((controller_root / "controller.json").read_text())
        task = json.loads(
            (PROJECT / "tasks" / "solo12-disturbance-stand.task.json").read_text()
        )
        scenario = json.loads(
            (PROJECT / "scenarios" / "nominal.scenario.json").read_text()
        )
        objective = json.loads(
            (
                PROJECT
                / "objectives"
                / "solo12-disturbance-standing.objective.json"
            ).read_text()
        )
        result = simulate(
            {
                "runtimeVersion": "test-runtime",
                "runtimeSourceHash": "test-runtime-source",
                "evaluatorSourceHash": "test-evaluator-source",
                "projectDir": str(PROJECT),
                "modelPath": str(model),
                "compiled": compiled,
                "controller": controller,
                "controllerRoot": str(controller_root),
                "controllerHash": hash_directory(controller_root),
                "task": task,
                "scenario": scenario,
                "objective": objective,
                "seed": 1201,
            },
            persist=False,
        )
        self.assertFalse(result["metrics"]["recoveryTriggered"])
        self.assertEqual(result["metrics"]["selfRightingSuccess"], 0)
        self.assertEqual(
            result["metrics"]["stabilityEvaluationKind"],
            "standing",
        )
        self.assertTrue(result["metrics"]["stabilityTargetAchieved"])
        self.assertLess(
            result["metrics"]["maximumPlanarDisplacementM"],
            0.001,
        )
        self.assertAlmostEqual(
            result["metrics"]["timeToStableStandSeconds"],
            0,
            places=6,
        )
        self.assertGreaterEqual(
            result["metrics"]["stableStandingDwellSeconds"],
            2,
        )
        self.assertTrue(
            any(
                event["type"] == "robot.standing-stable"
                for event in result["events"]
            )
        )
        self.assertFalse(
            any(
                event["type"] == "robot.self-righted"
                for event in result["events"]
            )
        )

    def test_evaluation_cache_reuses_exact_run_key_and_rejects_corruption(self):
        model, compiled = compiled_assembly("baseline")
        controller_root = PROJECT / "controllers" / "baseline-gait"
        with tempfile.TemporaryDirectory() as directory:
            project = Path(directory)
            cache_identity = {
                "version": 2,
                "evaluatorSourceHash": "test-evaluator-source",
                "controllerHash": hash_directory(controller_root),
                "seed": 17,
            }
            cache_key_material = json.dumps(
                cache_identity,
                sort_keys=True,
                separators=(",", ":"),
            )
            request = {
                "runtimeVersion": "test-runtime",
                "runtimeSourceHash": "test-runtime-source",
                "evaluatorSourceHash": "test-evaluator-source",
                "projectDir": str(project),
                "modelPath": str(model),
                "compiled": compiled,
                "controller": json.loads(
                    (controller_root / "controller.json").read_text()
                ),
                "controllerRoot": str(controller_root),
                "controllerHash": hash_directory(controller_root),
                "task": json.loads(
                    (PROJECT / "tasks" / "stand.task.json").read_text()
                ),
                "scenario": json.loads(
                    (
                        PROJECT
                        / "scenarios"
                        / "nominal.scenario.json"
                    ).read_text()
                ),
                "objective": json.loads(
                    (
                        PROJECT
                        / "objectives"
                        / "locomotion.objective.json"
                    ).read_text()
                ),
                "seed": 17,
                "evaluationCache": {
                    "root": str(
                        project / ".mujica" / "evaluation-cache"
                    ),
                    "key": hash_json(cache_identity),
                    "keyMaterial": cache_key_material,
                    "identity": cache_identity,
                    "maximumEntries": 4,
                },
            }
            first = simulate(request, persist=False)
            second = simulate(request, persist=False)
            self.assertFalse(first["cached"])
            self.assertTrue(second["cached"])
            self.assertEqual(first["runKey"], second["runKey"])
            self.assertEqual(first["resultHash"], second["resultHash"])
            cache_result = Path(first["cachePath"]) / "result.json"
            corrupt = json.loads(cache_result.read_text())
            corrupt["score"]["total"] += 1
            cache_result.write_text(json.dumps(corrupt))
            with self.assertRaisesRegex(
                RuntimeError,
                "failed integrity verification",
            ):
                simulate(request, persist=False)

    def test_push_recovery_restores_stability_without_claiming_self_righting(self):
        model, compiled = compiled_assembly("solo12-informed")
        controller_root = PROJECT / "controllers" / "solo12-home-stand"
        result = simulate(
            {
                "runtimeVersion": "test-runtime",
                "runtimeSourceHash": "test-runtime-source",
                "evaluatorSourceHash": "test-evaluator-source",
                "projectDir": str(PROJECT),
                "modelPath": str(model),
                "compiled": compiled,
                "controller": json.loads(
                    (controller_root / "controller.json").read_text()
                ),
                "controllerRoot": str(controller_root),
                "controllerHash": hash_directory(controller_root),
                "task": json.loads(
                    (
                        PROJECT
                        / "tasks"
                        / "solo12-disturbance-stand.task.json"
                    ).read_text()
                ),
                "scenario": json.loads(
                    (
                        PROJECT
                        / "scenarios"
                        / "solo12-push-left.scenario.json"
                    ).read_text()
                ),
                "objective": json.loads(
                    (
                        PROJECT
                        / "objectives"
                        / "solo12-disturbance-standing.objective.json"
                    ).read_text()
                ),
                "seed": 1204,
            },
            persist=False,
        )
        self.assertTrue(result["metrics"]["recoveryTriggered"])
        self.assertFalse(result["metrics"]["selfRightingTask"])
        self.assertEqual(result["metrics"]["selfRightingSuccess"], 0)
        self.assertEqual(
            result["metrics"]["stabilityEvaluationKind"],
            "disturbance-recovery",
        )
        self.assertTrue(result["metrics"]["stabilityTargetAchieved"])
        self.assertTrue(
            any(
                event["type"] == "robot.stability-restored"
                for event in result["events"]
            )
        )
        self.assertFalse(
            any(
                event["type"] == "robot.self-righted"
                for event in result["events"]
            )
        )

    def test_scheduled_recovery_task_keeps_exact_post_recovery_command_boundary(self):
        task = json.loads((PROJECT / "tasks" / "recover-forward.task.json").read_text())
        schedule = compile_motion_command_schedule(task)
        self.assertEqual([segment["atStep"] for segment in schedule], [0])
        np.testing.assert_allclose(schedule[0]["command"], [0.2, 0.0, 0.0])
        self.assertEqual(task["mobilityMeasurementStartSeconds"], 5)
        metrics = motion_metrics(
            np.array([0.4, 0.0, 0.4]),
            np.array([0.8, 0.02, 0.4]),
            0.5,
            task,
            4.0,
            measurement_start_seconds=5.0,
        )
        self.assertAlmostEqual(metrics["targetDistance"], 0.8)
        self.assertAlmostEqual(metrics["forwardProgress"], 0.5)

    def test_integrated_mission_exposes_causal_no_reset_phase_evidence(self):
        task = json.loads((PROJECT / "tasks" / "integrated-resilience-mission.task.json").read_text())
        self.assertEqual(task["version"], 8)
        self.assertEqual(task["missionPhases"][0]["exit"]["kind"], "external-push-start")
        self.assertEqual(task["missionPhases"][1]["exit"]["kind"], "external-push-end")
        self.assertEqual(task["missionPhases"][2]["exit"]["kind"], "recovery-stable")
        self.assertEqual(task["recoveryRelapse"], {
            "minimumBaseHeightM": 0.24,
            "maximumBodyTiltRad": 0.7,
            "holdSeconds": 0.1,
        })

        rows = []
        for index, phase in enumerate(task["missionPhases"]):
            rows.append({
                "step": index + 1,
                "commandStep": index,
                "time": float(index + 1),
                "missionStage": phase["id"],
                "missionPhaseEnteredAtSeconds": float(index),
                "missionTransition": {
                    "condition": phase["exit"]["kind"],
                    "cause": phase["exit"]["kind"],
                    "conditionMet": True,
                    "timedOut": False,
                },
                "qpos": [float(index), 0.0, 0.35],
                "measuredMotion": [0.1, 0.0, 0.0],
                "motionCommand": [0.1, 0.0, 0.0],
                "bodyTiltRad": 0.1,
                "healthy": True,
                "recoveryTargetSatisfied": phase["intent"] in ("resume", "operate", "stop"),
                "controllerTelemetry": {"mode": "locomotion" if phase["intent"] != "recover" else "recovery"},
            })
        evidence = mission_phase_metrics(rows, task)
        self.assertEqual(evidence["kind"], "causal-continuous-mission")
        self.assertEqual(evidence["phaseAuthority"], "runtime-events")
        self.assertEqual(evidence["resetPolicy"], "no-reset-within-case")
        self.assertEqual(evidence["episodeResetCount"], 1)
        self.assertEqual(evidence["phaseCount"], 7)
        self.assertIn("self-righting", evidence["requiredCapabilities"])
        self.assertEqual(evidence["phases"][-1]["id"], "stop")
        self.assertEqual(evidence["phases"][-1]["controllerModes"], ["locomotion"])

    def test_recovery_relapse_requires_sustained_physical_failure_after_self_right(self):
        task = {
            "controlHz": 50,
            "recoveryRelapse": {
                "minimumBaseHeightM": 0.24,
                "maximumBodyTiltRad": 0.7,
                "holdSeconds": 0.1,
            },
        }
        rows = []

        def add(time_seconds, height=0.32, tilt=0.1, stage="resume"):
            rows.append({
                "time": time_seconds,
                "qpos": [0.0, 0.0, height],
                "bodyTiltRad": tilt,
                "missionStage": stage,
            })

        add(1.0, tilt=1.0)
        for index in range(4):
            add(1.02 + 0.02 * index, tilt=0.8)
        add(1.10)
        for index in range(5):
            add(1.12 + 0.02 * index, tilt=0.8)
        add(1.22)
        for index in range(5):
            add(1.24 + 0.02 * index, height=0.2, stage="redirect")

        events = recovery_relapse_events(rows, 1.0, task)
        self.assertEqual(len(events), 2)
        self.assertAlmostEqual(events[0]["enteredAt"], 1.12)
        self.assertAlmostEqual(events[0]["time"], 1.20)
        self.assertEqual(events[0]["breaches"], ["body-tilt"])
        self.assertEqual(events[0]["missionStage"], "resume")
        self.assertAlmostEqual(events[1]["enteredAt"], 1.24)
        self.assertEqual(events[1]["breaches"], ["base-height"])
        self.assertEqual(events[1]["missionStage"], "redirect")

    def test_online_recovery_relapse_tracker_matches_judge_event_semantics(self):
        task = {
            "controlHz": 50,
            "recoveryRelapse": {
                "minimumBaseHeightM": 0.24,
                "maximumBodyTiltRad": 0.7,
                "holdSeconds": 0.1,
            },
        }
        tracker = RecoveryRelapseTracker(task)
        tracker.mark_self_righted(1.0)
        for index in range(4):
            self.assertIsNone(tracker.observe(1.02 + 0.02 * index, 0.3, 0.8, "resume"))
        self.assertIsNone(tracker.observe(1.10, 0.3, 0.1, "resume"))
        event = None
        for index in range(5):
            event = tracker.observe(1.12 + 0.02 * index, 0.3, 0.8, "resume")
        self.assertIsNotNone(event)
        self.assertEqual(event["type"], "robot.recovery-relapsed")
        self.assertAlmostEqual(event["enteredAt"], 1.12)
        self.assertAlmostEqual(event["time"], 1.20)
        self.assertEqual(event["breaches"], ["body-tilt"])
        self.assertEqual(tracker.count, 1)

    def test_causal_mission_advances_from_disturbance_and_robot_state(self):
        model, compiled = compiled_assembly("force-sensing-3dof")
        command = {
            "frame": "world",
            "linearVelocityMps": [0.0, 0.0],
            "yawRateRadPerSec": 0.0,
        }
        task = {
            "version": 8,
            "id": "causal",
            "name": "Causal",
            "durationSeconds": 0.36,
            "controlHz": 50,
            "healthyHeight": [0.001, 0.8],
            "terminateOnFall": False,
            "missionPhases": [
                {"id": "approach", "name": "Approach", "intent": "operate", "requiredCapabilities": ["walking"], "command": command, "exit": {"kind": "external-push-start", "timeoutSeconds": 0.1}},
                {"id": "impact", "name": "Impact", "intent": "disturbance", "requiredCapabilities": ["impact"], "command": command, "exit": {"kind": "external-push-end", "timeoutSeconds": 0.1}},
                {"id": "recover", "name": "Recover", "intent": "recover", "requiredCapabilities": ["recovery"], "command": command, "exit": {"kind": "recovery-stable", "timeoutSeconds": 0.1}},
                {"id": "resume", "name": "Resume", "intent": "resume", "requiredCapabilities": ["resume"], "command": command, "exit": {"kind": "elapsed", "afterSeconds": 0.02}},
                {"id": "stop", "name": "Stop", "intent": "stop", "requiredCapabilities": ["stop"], "command": command, "exit": {"kind": "elapsed", "afterSeconds": 0.02}},
            ],
            "recoveryTarget": {
                "minimumBaseHeightM": 0.001,
                "maximumBodyTiltRad": np.pi,
                "maximumLinearSpeedMps": 100.0,
                "maximumAngularSpeedRadPerSec": 100.0,
                "holdSeconds": 0.04,
            },
        }
        scenario = {
            **json.loads((PROJECT / "scenarios" / "mission-impact-left.scenario.json").read_text()),
            "externalPush": {
                "timeSeconds": 0.04,
                "durationSeconds": 0.02,
                "forceNewton": 1.0,
                "directionXY": [0.0, 1.0],
            },
        }
        environment = RobotEnvironment(model, compiled, task, scenario, 42)
        environment.reset()
        phase_rows = []
        while True:
            result = environment.step(np.zeros(12))
            phase_rows.append((result.info["missionPhase"], result.info["missionTransition"]))
            if result.terminated or result.truncated:
                break
        transitions = [transition for _, transition in phase_rows if transition is not None]
        self.assertEqual([item["from"] for item in transitions], ["approach", "impact", "recover", "resume", "stop"])
        self.assertEqual([item["cause"] for item in transitions[:3]], ["external-push-start", "external-push-end", "recovery-stable"])
        self.assertTrue(all(not item["timedOut"] for item in transitions))
        self.assertTrue(environment.mission_completed)
        self.assertTrue(environment.recovery_stable_latched)
        self.assertAlmostEqual(
            environment.recovery_stable_at_seconds
            - environment.recovery_stable_since_seconds,
            0.02,
        )
        stable_event = next(
            event
            for event in environment.events
            if event["type"] == "robot.recovery-stable-latched"
        )
        self.assertEqual(stable_event["source"], "task-recovery-target")
        self.assertAlmostEqual(stable_event["requiredDwellSeconds"], 0.04)
        self.assertTrue(result.info["recoveryStableLatched"])
        self.assertEqual(result.info["recoveryStableProgress"], 1.0)
        self.assertEqual(result.info["recoveryTargetProgress"], 1.0)
        self.assertEqual(
            set(result.info["recoveryTargetProgressComponents"]),
            {"height", "tilt", "linearSpeed", "angularSpeed", "combined"},
        )
        approach_event = next(event for event in environment.events if event.get("from") == "approach")
        self.assertAlmostEqual(approach_event["time"], 0.06)

        prefix = RobotEnvironment(model, compiled, task, scenario, 42, episode_end_phase="impact")
        prefix.reset()
        while True:
            result = prefix.step(np.zeros(12))
            if result.terminated or result.truncated:
                break
        self.assertTrue(prefix.mission_prefix_completed)
        self.assertFalse(prefix.mission_completed)
        self.assertEqual(prefix.mission_phase()["id"], "recover")

        no_push = {**scenario, "externalPush": None}
        timed = RobotEnvironment(model, compiled, task, no_push, 42)
        timed.reset()
        for _ in range(5):
            result = timed.step(np.zeros(12))
        transition = result.info["missionTransition"]
        self.assertEqual(transition["from"], "approach")
        self.assertEqual(transition["cause"], "timeout")
        self.assertTrue(transition["timedOut"])

        state_model, state_compiled = compiled_assembly(
            "resilient-command-conditioned-waist-history-3dof"
        )
        noisy_scenario = {**scenario, "observationNoiseStd": 0.5}
        state_environment = RobotEnvironment(
            state_model, state_compiled, task, noisy_scenario, 42
        )
        state_observation = state_environment.reset()
        self.assertEqual(
            state_observation["recovery-stable-latched"].tolist(),
            [0.0],
        )
        self.assertEqual(
            state_observation["recovery-stable-progress"].tolist(),
            [0.0],
        )
        self.assertEqual(
            state_observation["recovery-deadline-expired"].tolist(),
            [0.0],
        )
        while True:
            state_result = state_environment.step(
                np.zeros(state_environment.model.nu)
            )
            if state_result.terminated or state_result.truncated:
                break
        self.assertEqual(
            state_result.observation["recovery-stable-latched"].tolist(),
            [1.0],
        )
        self.assertEqual(
            state_result.observation["recovery-stable-progress"].tolist(),
            [1.0],
        )
        self.assertEqual(
            state_result.observation["recovery-deadline-expired"].tolist(),
            [0.0],
        )

        timeout_task = {
            **task,
            "recoveryTarget": {
                **task["recoveryTarget"],
                "minimumBaseHeightM": 10.0,
            },
        }
        timeout_environment = RobotEnvironment(
            state_model, state_compiled, timeout_task, noisy_scenario, 42
        )
        timeout_environment.reset()
        while True:
            timeout_result = timeout_environment.step(
                np.zeros(timeout_environment.model.nu)
            )
            if timeout_result.terminated or timeout_result.truncated:
                break
        self.assertFalse(timeout_result.info["recoveryStableLatched"])
        self.assertTrue(timeout_result.info["recoveryDeadlineExpired"])
        self.assertEqual(
            timeout_result.observation["recovery-deadline-expired"].tolist(),
            [1.0],
        )
        deadline_event = next(
            event
            for event in timeout_environment.events
            if event["type"] == "robot.recovery-deadline-expired"
        )
        self.assertEqual(deadline_event["source"], "task-mission-exit")

    def test_measured_support_push_waits_for_force_dwell_and_fails_closed(self):
        model, compiled = compiled_assembly("force-sensing-3dof")
        command = {
            "frame": "world",
            "linearVelocityMps": [0.0, 0.0],
            "yawRateRadPerSec": 0.0,
        }
        task = {
            "version": 8,
            "id": "state-triggered-disturbance",
            "name": "State-triggered disturbance",
            "durationSeconds": 0.4,
            "controlHz": 50,
            "healthyHeight": [0.001, 0.8],
            "terminateOnFall": False,
            "missionPhases": [
                {"id": "approach", "name": "Approach", "intent": "operate", "requiredCapabilities": ["walking"], "command": command, "exit": {"kind": "external-push-start", "timeoutSeconds": 0.12}},
                {"id": "impact", "name": "Impact", "intent": "disturbance", "requiredCapabilities": ["impact"], "command": command, "exit": {"kind": "external-push-end", "timeoutSeconds": 0.08}},
                {"id": "recover", "name": "Recover", "intent": "recover", "requiredCapabilities": ["recovery"], "command": command, "exit": {"kind": "recovery-stable", "timeoutSeconds": 0.08}},
                {"id": "resume", "name": "Resume", "intent": "resume", "requiredCapabilities": ["resume"], "command": command, "exit": {"kind": "elapsed", "afterSeconds": 0.02}},
                {"id": "stop", "name": "Stop", "intent": "stop", "requiredCapabilities": ["stop"], "command": command, "exit": {"kind": "elapsed", "afterSeconds": 0.02}},
            ],
            "recoveryTarget": {
                "minimumBaseHeightM": 0.001,
                "maximumBodyTiltRad": np.pi,
                "maximumLinearSpeedMps": 100.0,
                "maximumAngularSpeedRadPerSec": 100.0,
                "holdSeconds": 0.02,
            },
        }
        base_scenario = json.loads(
            (
                PROJECT
                / "scenarios"
                / "mission-impact-left.scenario.json"
            ).read_text()
        )
        scenario = {
            **base_scenario,
            "version": 3,
            "externalPush": {
                "trigger": {
                    "kind": "measured-support",
                    "notBeforeSeconds": 0.02,
                    "timeoutSeconds": 0.08,
                    "minimumSupportingFeet": 2,
                    "contactForceThresholdNewton": 1.0,
                    "minimumTotalForceNewton": 10.0,
                    "minimumDwellSeconds": 0.04,
                },
                "durationSeconds": 0.02,
                "forceNewton": 1.0,
                "directionXY": [0.0, 1.0],
            },
        }
        environment = RobotEnvironment(model, compiled, task, scenario, 42)
        environment.reset()
        environment.foot_contact_forces = lambda: np.asarray(
            [6.0, 6.0, 0.0, 0.0],
            dtype=np.float64,
        )
        results = [environment.step(np.zeros(12)) for _ in range(4)]
        self.assertTrue(results[-1].info["pushing"])
        self.assertEqual(
            results[-1].info["missionTransition"]["cause"],
            "external-push-start",
        )
        trigger = results[-1].info["externalPushTrigger"]
        self.assertEqual(trigger["status"], "triggered")
        self.assertEqual(trigger["supportingFeet"], 2)
        self.assertAlmostEqual(trigger["totalSupportForceNewton"], 12.0)
        self.assertAlmostEqual(trigger["qualifyingSinceSeconds"], 0.02)
        self.assertAlmostEqual(trigger["qualifiedDwellSeconds"], 0.04)
        self.assertAlmostEqual(trigger["triggeredAtSeconds"], 0.06)
        trigger_event = next(
            event
            for event in environment.events
            if event["type"] == "scenario.push-triggered"
        )
        self.assertEqual(
            trigger_event["source"],
            "scenario-external-push-trigger",
        )
        self.assertAlmostEqual(trigger_event["time"], 0.06)

        timeout_scenario = {
            **scenario,
            "externalPush": {
                **scenario["externalPush"],
                "trigger": {
                    **scenario["externalPush"]["trigger"],
                    "timeoutSeconds": 0.04,
                    "minimumTotalForceNewton": 100.0,
                },
            },
        }
        timed = RobotEnvironment(
            model,
            compiled,
            task,
            timeout_scenario,
            42,
        )
        timed.reset()
        timed.foot_contact_forces = environment.foot_contact_forces
        timeout_results = [
            timed.step(np.zeros(12))
            for _ in range(4)
        ]
        self.assertTrue(
            all(not result.info["pushing"] for result in timeout_results)
        )
        self.assertTrue(timed.external_push_trigger_timed_out)
        timeout_event = next(
            event
            for event in timed.events
            if event["type"] == "scenario.push-trigger-timeout"
        )
        self.assertAlmostEqual(timeout_event["time"], 0.06)
        self.assertEqual(timeout_event["status"], "timed-out")
        self.assertEqual(timeout_event["supportingFeet"], 2)
        self.assertAlmostEqual(
            timeout_event["totalSupportForceNewton"],
            12.0,
        )

    def test_phased_self_right_controller_classifies_pose_and_exposes_phase_telemetry(self):
        root = PROJECT / "controllers" / "phased-self-right"
        definition = json.loads((root / "controller.json").read_text())
        controller = load_program_controller(root, definition)
        controller.reset(6101)
        observation = {
            "joint-position": np.zeros(12),
            "joint-velocity": np.zeros(12),
            "base-height": np.array([0.18]),
            "base-orientation": np.array([2 ** -0.5, 0.0, 2 ** -0.5, 0.0]),
            "base-velocity": np.zeros(6),
            "foot-contact-force": np.array([5.0, 5.0, 0.0, 0.0]),
        }
        self.assertEqual(controller.act(observation, 0.0).shape, (12,))
        self.assertEqual(read_controller_telemetry(controller), {
            "phase": "impulse",
            "fallenPose": "front",
            "supportFeet": 2,
            "recoveryTargetSatisfied": False,
            "targetStreakSteps": 0,
        })
        controller.act(observation, 0.9)
        self.assertEqual(read_controller_telemetry(controller)["phase"], "capture")
        controller.act(observation, 1.3)
        self.assertEqual(read_controller_telemetry(controller)["phase"], "rise")

    def test_articulated_supervisor_treats_stop_to_forward_as_fresh_locomotion(self):
        root = PROJECT / "controllers" / "articulated-behavior-supervisor"
        definition = json.loads((root / "controller.json").read_text())
        controller = load_program_controller(root, definition)
        controller.reset(7201)
        observation = {
            "joint-position": np.zeros(14),
            "joint-velocity": np.zeros(14),
            "base-height": np.array([0.42]),
            "base-orientation": np.array([1.0, 0.0, 0.0, 0.0]),
            "base-velocity": np.zeros(6),
            "imu-angular-velocity": np.zeros(3),
            "foot-contact-force": np.full(4, 15.0),
            "actuator-delay-steps": np.array([0.0]),
            "motion-command": np.array([0.2, 0.0, 0.0]),
        }
        self.assertEqual(controller.act(observation, 0.0).shape, (14,))
        observation["motion-command"] = np.zeros(3)
        controller.act(observation, 0.02)
        observation["motion-command"] = np.array([0.2, 0.0, 0.0])
        observation["base-velocity"] = np.array(
            [0.0, -0.42, 0.0, 0.0, 0.0, 0.0]
        )
        observation["imu-angular-velocity"] = np.array([2.4, -1.2, 0.3])
        controller.act(observation, 0.04)
        telemetry = read_controller_telemetry(controller)
        self.assertEqual(telemetry["commandRestartCount"], 1)
        self.assertEqual(telemetry["locomotionStrategy"], "legacy-forward")
        self.assertAlmostEqual(telemetry["absoluteLateralVelocityMps"], 0.42)
        self.assertAlmostEqual(telemetry["absoluteRollRateRadPerSec"], 2.4)
        self.assertAlmostEqual(
            telemetry["baseAngularSpeedRadPerSec"],
            float(np.linalg.norm([2.4, -1.2, 0.3])),
        )

    def test_behavior_supervisor_distinguishes_gait_excursion_from_resting_fall(self):
        root = PROJECT / "controllers" / "behavior-supervisor"
        definition = json.loads((root / "controller.json").read_text())
        controller = load_program_controller(root, definition)
        observation = {
            "joint-position": np.zeros(12),
            "joint-velocity": np.zeros(12),
            "base-height": np.array([0.44]),
            "base-orientation": np.array([1.0, 0.0, 0.0, 0.0]),
            "base-velocity": np.zeros(6),
            "imu-angular-velocity": np.zeros(3),
            "foot-contact-force": np.full(4, 5.0),
            "actuator-delay-steps": np.zeros(1),
            "motion-command": np.array([0.2, 0.0, 0.0]),
        }
        controller.reset(6201)
        controller.act(observation, 0.0)
        self.assertEqual(read_controller_telemetry(controller)["mode"], "locomotion")
        diagonal_tilt = {
            **observation,
            "base-height": np.array([0.25]),
            "base-orientation": np.array(
                [np.cos(0.45), np.sin(0.45) / np.sqrt(2), np.sin(0.45) / np.sqrt(2), 0.0]
            ),
        }
        for step in range(10):
            controller.act(diagonal_tilt, (step + 1) * 0.02)
        self.assertEqual(read_controller_telemetry(controller)["mode"], "locomotion")
        controller.reset(6201)
        dynamic_sagittal_fall = {
            **observation,
            "base-height": np.array([0.25]),
            "base-orientation": np.array([2 ** -0.5, 0.0, 2 ** -0.5, 0.0]),
        }
        controller.act(dynamic_sagittal_fall, 0.0)
        telemetry = read_controller_telemetry(controller)
        self.assertEqual(telemetry["mode"], "recovery")
        self.assertEqual(telemetry["fallDetector"], "dynamic-sagittal-fall")
        controller.reset(6201)
        resting_fall = {**diagonal_tilt, "base-height": np.array([0.18])}
        controller.act(resting_fall, 0.0)
        telemetry = read_controller_telemetry(controller)
        self.assertEqual(telemetry["mode"], "recovery")
        self.assertEqual(telemetry["phase"], "recovery.impulse")
        self.assertEqual(telemetry["fallDetector"], "resting-fall")
        controller.locomotion.config["hipAmplitude"] = 0.205
        controller.locomotion.config["kneeAmplitude"] = 0.07
        controller.reset(6202)
        self.assertEqual(controller.locomotion.config["hipAmplitude"], definition["config"]["locomotion"]["hipAmplitude"])
        self.assertEqual(controller.locomotion.config["kneeAmplitude"], definition["config"]["locomotion"]["kneeAmplitude"])
        controller.locomotion.config["hipAmplitude"] = 0.01
        fresh = load_program_controller(root, definition)
        self.assertEqual(
            fresh.locomotion.config["hipAmplitude"],
            definition["config"]["locomotion"]["hipAmplitude"],
        )

    def test_program_controller_can_compose_package_local_modules(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "helper.py").write_text(
                "import numpy as np\n"
                "class Child:\n"
                "    def reset(self, seed): self.seed = seed\n"
                "    def act(self, observation, time_seconds): return np.asarray([self.seed + time_seconds])\n"
            )
            (root / "controller.py").write_text(
                "from .helper import Child\n"
                "def create_controller(config): return Child()\n"
            )
            controller = load_program_controller(root, {
                "id": "composed",
                "entry": "controller.py",
                "config": {},
            })
            controller.reset(3)
            np.testing.assert_allclose(controller.act({}, 0.5), [3.5])

    def test_program_controller_runtime_owns_deterministic_multi_rate_schedule(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "controller.py").write_text(
                "import numpy as np\n"
                "class ScheduledController:\n"
                "    def reset(self, seed):\n"
                "        self.events = []\n"
                "        self.value = 0.0\n"
                "    def update_stage(self, stage_id, observation, time_seconds, tick):\n"
                "        self.events.append((tick['step'], stage_id, tick['invocation']))\n"
                "        try:\n"
                "            observation['sensor'][0] = -1.0\n"
                "        except ValueError:\n"
                "            pass\n"
                "        else:\n"
                "            raise RuntimeError('scheduled observation was writable')\n"
                "        self.value += {'estimator': 1.0, 'planner': 10.0, 'wbc': 100.0}[stage_id]\n"
                "    def act(self, observation, time_seconds):\n"
                "        return np.asarray([self.value])\n"
                "    def telemetry(self): return {'value': self.value}\n"
                "def create_controller(config): return ScheduledController()\n"
            )
            definition = {
                "id": "scheduled",
                "entry": "controller.py",
                "config": {},
                "execution": {
                    "kind": "deterministic-multi-rate-v1",
                    "stages": [
                        {
                            "id": "estimator",
                            "periodSteps": 1,
                            "phaseSteps": 0,
                        },
                        {
                            "id": "planner",
                            "periodSteps": 4,
                            "phaseSteps": 0,
                        },
                        {
                            "id": "wbc",
                            "periodSteps": 2,
                            "phaseSteps": 0,
                        },
                    ],
                },
            }
            controller = load_program_controller(root, definition)
            controller.reset(11)
            observation = {"sensor": np.asarray([7.0])}
            actions = [
                float(controller.act(observation, step * 0.001)[0])
                for step in range(5)
            ]
            self.assertEqual(
                controller.events,
                [
                    (0, "estimator", 0),
                    (0, "planner", 0),
                    (0, "wbc", 0),
                    (1, "estimator", 1),
                    (2, "estimator", 2),
                    (2, "wbc", 1),
                    (3, "estimator", 3),
                    (4, "estimator", 4),
                    (4, "planner", 1),
                    (4, "wbc", 2),
                ],
            )
            self.assertEqual(actions, [111.0, 112.0, 213.0, 214.0, 325.0])
            np.testing.assert_allclose(observation["sensor"], [7.0])
            telemetry = read_controller_telemetry(controller)
            self.assertEqual(
                telemetry["runtimeSchedule"]["completedStep"],
                4,
            )
            self.assertEqual(
                telemetry["runtimeSchedule"]["dueStages"],
                ["estimator", "planner", "wbc"],
            )
            self.assertEqual(
                [
                    stage["invocationCount"]
                    for stage in telemetry["runtimeSchedule"]["stages"]
                ],
                [5, 2, 3],
            )
            timing = controller.runtime_schedule_timing()
            performance = controller_performance_summary(
                [1_000_000] * 5,
                1000.0,
                timing,
            )
            self.assertEqual(
                [
                    stage["requestedRateHz"]
                    for stage in performance["runtimeSchedule"]["stages"]
                ],
                [1000.0, 250.0, 500.0],
            )
            self.assertEqual(
                [
                    stage["sampleCount"]
                    for stage in performance["runtimeSchedule"]["stages"]
                ],
                [5, 2, 3],
            )
            controller.reset(12)
            controller.act(observation, 99.0)
            self.assertEqual(
                controller.events[:3],
                [
                    (0, "estimator", 0),
                    (0, "planner", 0),
                    (0, "wbc", 0),
                ],
            )

    def test_scheduled_program_controller_fails_closed_on_invalid_contract(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "controller.py").write_text(
                "import numpy as np\n"
                "class Controller:\n"
                "    def reset(self, seed): pass\n"
                "    def act(self, observation, time_seconds): return np.zeros(1)\n"
                "def create_controller(config): return Controller()\n"
            )
            definition = {
                "id": "invalid-scheduled",
                "entry": "controller.py",
                "config": {},
                "execution": {
                    "kind": "deterministic-multi-rate-v1",
                    "stages": [{
                        "id": "wbc",
                        "periodSteps": 2,
                        "phaseSteps": 0,
                    }],
                },
            }
            with self.assertRaisesRegex(
                RuntimeError,
                "must provide update_stage",
            ):
                load_program_controller(root, definition)

    def test_program_controller_runtime_context_is_explicit_and_fail_closed(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "controller.py").write_text(
                "import numpy as np\n"
                "class ContextController:\n"
                "    def __init__(self, context): self.context = context\n"
                "    def reset(self, seed): self.seed = seed\n"
                "    def act(self, observation, time_seconds): return np.asarray([self.seed + time_seconds])\n"
                "def create_controller(config, context): return ContextController(context)\n"
            )
            definition = {
                "id": "context-aware",
                "entry": "controller.py",
                "interface": {"runtimeContext": "compiled-mujoco-v1"},
                "config": {},
            }
            with self.assertRaisesRegex(
                RuntimeError,
                "requires Runtime context 'compiled-mujoco-v1'",
            ):
                load_program_controller(root, definition)
            compiled = {
                "id": "test-assembly",
                "assemblyHash": "assembly",
                "executionHash": "execution",
                "modelHash": "model",
                "plantHash": "plant",
                "baseId": "robot",
                "baseHash": "base",
                "morphology": {"class": "legged"},
                "designProvenance": {"basis": "adapted"},
                "components": [],
                "observationContract": {"channels": []},
                "actionContract": {"channels": []},
            }
            context = compiled_mujoco_runtime_context(
                root / "model.xml",
                compiled,
            )
            controller = load_program_controller(root, definition, context)
            self.assertEqual(
                controller.context["assembly"]["plantHash"],
                "plant",
            )
            self.assertEqual(
                controller.context["modelPath"],
                str((root / "model.xml").resolve()),
            )

    def test_model_aware_solo12_contact_inverse_dynamics_executes(self):
        model_path, compiled = compiled_assembly("solo12-informed")
        root = PROJECT / "controllers" / "solo12-command-crawl"
        definition = json.loads((root / "controller.json").read_text())
        definition["config"]["planningMode"] = (
            "legacy-contact-inverse-dynamics"
        )
        definition["config"]["inverseDynamicsBlend"] = 0.15
        controller = load_program_controller(
            root,
            definition,
            compiled_mujoco_runtime_context(model_path, compiled),
        )
        task = json.loads(
            (PROJECT / "tasks" / "solo12-command-stand.task.json").read_text()
        )
        scenario = json.loads(
            (PROJECT / "scenarios" / "nominal.scenario.json").read_text()
        )
        environment = RobotEnvironment(
            model_path,
            compiled,
            task,
            scenario,
            1401,
        )
        observation = environment.reset()
        controller.reset(1401)
        action = controller.act(observation, 0.0)
        telemetry = read_controller_telemetry(controller)
        self.assertEqual(action.shape, (12,))
        self.assertTrue(np.all(np.isfinite(action)))
        self.assertLessEqual(float(np.max(np.abs(action))), 2.5)
        self.assertEqual(telemetry["plannedContacts"], [True] * 4)
        self.assertEqual(
            telemetry["executionArchitecture"],
            "runtime-multi-rate-filtered-wbc",
        )
        self.assertEqual(
            telemetry["runtimeSchedule"]["dueStages"],
            [
                "state-estimator",
                "command-planner",
                "whole-body-control",
            ],
        )
        self.assertEqual(
            [
                stage["invocationCount"]
                for stage in telemetry["runtimeSchedule"]["stages"]
            ],
            [1, 1, 1],
        )
        desired_forces = np.asarray(
            telemetry["desiredContactForcesN"],
            dtype=np.float64,
        )
        self.assertTrue(np.all(desired_forces[:, 2] > 0.0))
        self.assertTrue(
            np.all(
                np.isfinite(
                    np.asarray(
                        telemetry["inverseDynamicsTorqueNm"],
                        dtype=np.float64,
                    )
                )
            )
        )

    def test_self_righting_score_rewards_success_and_penalizes_slow_recovery(self):
        objective = {
            "weights": {
                "survival": 0, "velocityTracking": 0, "upright": 0, "energy": 0, "smoothness": 0,
                "componentMass": 0, "sensorChannels": 0, "trainingSteps": 0,
                "selfRighting": 100, "recoveryTime": 2, "jointLimitMargin": 1,
            },
        }
        base = {
            "survivalRate": 1, "meanVelocityTrackingError": 0, "forwardProgress": 1, "meanUpright": 0,
            "lateralDrift": 0, "meanEnergy": 0, "meanSmoothness": 0, "selfRightingSuccess": 1,
            "minimumJointLimitMarginRad": 0.1,
        }
        compiled = {"totalMassKg": 0, "sensorChannelCount": 0}
        fast = score_metrics({**base, "timeToStableStandSeconds": 1.5}, objective, compiled)["total"]
        slow = score_metrics({**base, "timeToStableStandSeconds": 4.0}, objective, compiled)["total"]
        failed = score_metrics({**base, "selfRightingSuccess": 0, "timeToStableStandSeconds": 6.0}, objective, compiled)["total"]
        self.assertGreater(fast, slow)
        self.assertGreater(slow, failed)

    def test_balance_score_can_reward_lower_peak_tilt(self):
        objective = {
            "weights": {
                "survival": 0, "velocityTracking": 0, "upright": 0, "peakTilt": 100,
                "energy": 0, "smoothness": 0, "componentMass": 0,
                "sensorChannels": 0, "trainingSteps": 0,
            },
        }
        base = {
            "survivalRate": 1, "meanVelocityTrackingError": 0,
            "forwardProgress": 1, "meanUpright": 1, "lateralDrift": 0,
            "meanEnergy": 0, "meanSmoothness": 0,
        }
        compiled = {"totalMassKg": 0, "sensorChannelCount": 0}
        stable = score_metrics(
            {**base, "maximumBodyTiltRad": 0.07},
            objective,
            compiled,
        )
        tilted = score_metrics(
            {**base, "maximumBodyTiltRad": 0.09},
            objective,
            compiled,
        )
        self.assertAlmostEqual(stable["terms"]["peakTilt"], -7.0)
        self.assertGreater(stable["total"], tilted["total"])

    def test_transition_controller_is_exact_for_an_unchanged_forward_command(self):
        baseline_root = PROJECT / "controllers" / "command-tracking-gait"; transition_root = PROJECT / "controllers" / "transition-aware-gait"
        baseline = load_program_controller(baseline_root, json.loads((baseline_root / "controller.json").read_text())); baseline.reset(7)
        transition = load_program_controller(transition_root, json.loads((transition_root / "controller.json").read_text())); transition.reset(7)
        observation = {
            "joint-position": np.linspace(-0.2, 0.2, 12), "joint-velocity": np.linspace(0.1, -0.1, 12),
            "base-velocity": np.array([0.2, 0.01, 0, 0, 0, 0]), "base-orientation": np.array([1.0, 0, 0, 0]),
            "imu-angular-velocity": np.zeros(3), "foot-contact-force": np.array([5, 10, 15, 20]),
            "actuator-delay-steps": np.array([2.0]), "motion-command": np.array([0.25, 0, 0]),
        }
        for time_seconds in [0.0, 0.02, 0.04]: np.testing.assert_array_equal(transition.act(observation, time_seconds), baseline.act(observation, time_seconds))

    def test_traction_controller_classifies_contact_loss_and_keeps_transition_yaw_damping_reachable(self):
        root = PROJECT / "controllers" / "traction-aware-gait"
        definition = json.loads((root / "controller.json").read_text())

        def observation(contact_force, command=(0.25, 0.0, 0.0), yaw_rate=0.0):
            return {
                "joint-position": np.linspace(-0.2, 0.2, 12), "joint-velocity": np.linspace(0.1, -0.1, 12),
                "base-velocity": np.array([0.1, 0.0, 0.0, 0.0, 0.0, yaw_rate]), "base-orientation": np.array([1.0, 0.0, 0.0, 0.0]),
                "imu-angular-velocity": np.zeros(3), "foot-contact-force": np.asarray(contact_force, dtype=np.float64),
                "actuator-delay-steps": np.array([3.0]), "motion-command": np.asarray(command, dtype=np.float64),
            }

        normal = load_program_controller(root, definition); normal.reset(7)
        slipping = load_program_controller(root, definition); slipping.reset(7)
        for controller in (normal, slipping):
            controller.act(observation(np.zeros(4)), 0.0)
            controller.act(observation(np.full(4, 12.0)), 0.02)
        normal.act(observation(np.full(4, 5.0)), 0.04)
        slipping.act(observation(np.zeros(4)), 0.04)
        self.assertTrue(normal.traction_classification_complete); self.assertFalse(normal.traction_recovery)
        self.assertTrue(slipping.traction_classification_complete); self.assertTrue(slipping.traction_recovery)
        self.assertEqual(normal.traction_control_blend, 1.0)
        self.assertEqual(slipping.traction_control_blend, 1.0)

        def transition_action(yaw_rate):
            controller = load_program_controller(root, definition); controller.reset(7)
            controller.act(observation(np.zeros(4)), 0.0)
            controller.act(observation(np.full(4, 12.0)), 0.02)
            controller.act(observation(np.zeros(4)), 0.04)
            action = controller.act(observation(np.zeros(4), (-0.15, 0.0, 0.0), yaw_rate), 0.06)
            self.assertAlmostEqual(controller.traction_transition_started_at, 0.06)
            return action

        self.assertFalse(np.allclose(transition_action(0.0), transition_action(0.2)))

    def test_bounded_traction_controller_latches_severity_from_deployable_pitch(self):
        root = PROJECT / "controllers" / "bounded-traction-gait"
        definition = json.loads((root / "controller.json").read_text())

        def observation(forward_velocity, pitch=0.0):
            return {
                "joint-position": np.linspace(-0.2, 0.2, 12), "joint-velocity": np.linspace(0.1, -0.1, 12),
                "base-velocity": np.array([forward_velocity, 0.0, 0.0, 0.0, 0.0, 0.0]),
                "base-orientation": np.array([np.cos(pitch / 2), 0.0, np.sin(pitch / 2), 0.0]),
                "imu-angular-velocity": np.zeros(3), "foot-contact-force": np.full(4, 5.0),
                "actuator-delay-steps": np.array([0.0]), "motion-command": np.array([0.25, 0.0, 0.0]),
            }

        mild = load_program_controller(root, definition); mild.reset(7)
        mild.act(observation(0.1), 0.0); mild.act(observation(0.1), 1.3)
        self.assertTrue(mild.traction_recovery); self.assertFalse(mild.traction_recovery_severe)
        mild.act(observation(0.1, -0.21), 1.32)
        self.assertTrue(mild.traction_recovery_severe)

        self.assertLess(definition["config"]["tractionRecoverySevereHipScale"], definition["config"]["tractionRecoveryHipScale"])

    def test_motion_command_is_explicit_controller_input_and_tracks_yaw_not_height(self):
        model, compiled = compiled_assembly("command-conditioned-history-3dof")
        task = {**json.loads((PROJECT / "tasks" / "stand.task.json").read_text()), "motionCommand": {"frame": "world", "linearVelocityMps": [0.1, -0.2], "yawRateRadPerSec": 0.3}}
        scenario = json.loads((PROJECT / "scenarios" / "nominal.scenario.json").read_text())
        environment = RobotEnvironment(model, compiled, task, scenario, 7)
        observation = environment.reset()
        np.testing.assert_allclose(observation["motion-command"], np.array([0.1, -0.2, 0.3]))
        environment.data.qvel[0] = 0.1; environment.data.qvel[1] = -0.2; environment.data.qvel[2] = 9.0; environment.data.qvel[5] = 0.3
        result = environment.step(np.zeros(environment.model.nu))
        self.assertLess(result.info["velocityError"], 0.1)
        self.assertLess(result.info["yawRateError"], 0.1)

    def test_command_channel_does_not_shift_existing_observation_noise(self):
        legacy_model, legacy_compiled = compiled_assembly("force-sensing-history-3dof")
        command_model, command_compiled = compiled_assembly("command-conditioned-history-3dof")
        task = json.loads((PROJECT / "tasks" / "forward-walk.task.json").read_text())
        scenario = {**json.loads((PROJECT / "scenarios" / "nominal.scenario.json").read_text()), "observationNoiseStd": 0.01}
        legacy = RobotEnvironment(legacy_model, legacy_compiled, task, scenario, 19); command = RobotEnvironment(command_model, command_compiled, task, scenario, 19)
        legacy_observation = legacy.reset(); command_observation = command.reset()
        for name, values in legacy_observation.items(): np.testing.assert_allclose(command_observation[name], values)
        np.testing.assert_allclose(command_observation["motion-command"], np.array([0.25, 0.0, 0.0]))

    def test_seeded_reset_perturbations_are_reproducible_and_distinct(self):
        model, compiled = compiled_assembly("baseline")
        task = json.loads((PROJECT / "tasks" / "stand.task.json").read_text())
        scenario = {**json.loads((PROJECT / "scenarios" / "nominal.scenario.json").read_text()), "initialJointPositionNoiseStd": 0.02, "initialJointVelocityNoiseStd": 0.05}
        first = RobotEnvironment(model, compiled, task, scenario, 7); first.reset()
        same = RobotEnvironment(model, compiled, task, scenario, 7); same.reset()
        other = RobotEnvironment(model, compiled, task, scenario, 8); other.reset()
        np.testing.assert_allclose(first.data.qpos, same.data.qpos)
        np.testing.assert_allclose(first.data.qvel, same.data.qvel)
        self.assertFalse(np.allclose(first.data.qpos, other.data.qpos))

    def test_residual_policy_transform_preserves_force_aware_pd_prior(self):
        observation = {
            "joint-position": np.array([0.28, -0.50] * 4),
            "joint-velocity": np.zeros(8),
            "foot-contact-force": np.zeros(4),
            "imu-angular-velocity": np.zeros(3),
        }
        transform = {"kind": "force-aware-pd-residual", "target": [0.29, -0.47] * 4, "kp": 32.0, "kd": 1.4, "contactGain": 0.02, "rollGain": 0.02, "residualScale": 0.5}
        prior = transform_policy_action(np.zeros(8), observation, transform)
        with_residual = transform_policy_action(np.ones(8), observation, transform)
        np.testing.assert_allclose(prior, np.array([0.32, 0.96] * 4), atol=1e-9)
        np.testing.assert_allclose(with_residual - prior, np.full(8, 0.5), atol=1e-9)

    def test_periodic_residual_prior_advances_with_simulation_time(self):
        observation = {
            "joint-position": np.array([0.29, -0.47] * 4), "joint-velocity": np.zeros(8),
            "foot-contact-force": np.zeros(4), "imu-angular-velocity": np.zeros(3),
        }
        transform = {
            "kind": "force-aware-gait-residual", "frequencyHz": 1.0, "neutralHip": 0.29, "neutralKnee": -0.47,
            "hipAmplitude": 0.25, "kneeAmplitude": 0.04, "leftRightPhase": 0.0, "frontRearPhase": np.pi,
            "kp": 32.0, "kd": 2.0, "contactGain": 0.02, "rollGain": 0.02, "residualScale": 0.5,
        }
        start = transform_policy_action(np.zeros(8), observation, transform, 0.0)
        quarter = transform_policy_action(np.zeros(8), observation, transform, 0.25)
        np.testing.assert_allclose(start, np.zeros(8), atol=1e-9)
        np.testing.assert_allclose(quarter[[0, 2]], np.full(2, 8.0), atol=1e-9)
        np.testing.assert_allclose(quarter[[4, 6]], np.full(2, -8.0), atol=1e-9)

    def test_spatial_residual_prior_matches_promoted_program_controller(self):
        root = PROJECT / "controllers" / "spatial-forward-gait"
        definition = json.loads((root / "controller.json").read_text())
        controller = load_program_controller(root, definition); controller.reset(7)
        config = definition["config"]
        observation = {
            "joint-position": np.array([0.1, 0.2, -0.3] * 4),
            "joint-velocity": np.linspace(-0.2, 0.2, 12),
            "foot-contact-force": np.array([0.0, 10.0, 20.0, 30.0]),
            "base-orientation": np.array([0.9998, 0.02, 0.0, 0.0]),
            "imu-angular-velocity": np.array([0.1, 0.0, 0.0]),
        }
        transform = {"kind": "spatial-gait-residual", **config, "orientationChannel": "base-orientation", "residualScale": 0.5}
        prior = transform_policy_action(np.zeros(12), observation, transform, 0.37)
        expected = controller.act(observation, 0.37)
        np.testing.assert_allclose(np.clip(prior, -8, 8), expected, atol=1e-9)
        np.testing.assert_allclose(transform_policy_action(np.ones(12), observation, transform, 0.37) - prior, np.full(12, 0.5), atol=1e-9)

    def test_spatial_prior_selects_phase_lead_from_calibrated_actuator_delay(self):
        observation = {
            "joint-position": np.zeros(12), "joint-velocity": np.zeros(12), "foot-contact-force": np.zeros(4),
            "base-orientation": np.array([1.0, 0.0, 0.0, 0.0]), "imu-angular-velocity": np.zeros(3), "actuator-delay-steps": np.array([3.0]),
        }
        common = {"kind": "spatial-gait-residual", "frequencyHz": 1.0, "phaseLeadSeconds": 0.12, "statePredictionSeconds": 0.02, "neutralAbduction": 0.2, "neutralHip": 0.34, "neutralKnee": -0.37, "hipAmplitude": 0.16, "kneeAmplitude": 0.05, "frontRearPhase": np.pi, "kpAbduction": 17.0, "kdAbduction": 3.3, "kpSagittal": 30.5, "kdSagittal": 2.2, "contactGain": 0.02, "rollPositionGain": 0.27, "rollRateGain": 0.13}
        calibrated = transform_policy_action(np.zeros(12), observation, {**common, "delayChannel": "actuator-delay-steps", "phaseLeadByDelaySteps": [0.12, 0.0075, 0.02, 0.225]}, 0.1)
        explicit = transform_policy_action(np.zeros(12), observation, {**common, "phaseLeadSeconds": 0.225}, 0.1)
        np.testing.assert_allclose(calibrated, explicit, atol=1e-9)

    def test_force_component_is_visible_in_observation(self):
        model, compiled = compiled_assembly("force-sensing")
        task = json.loads((PROJECT / "tasks" / "stand.task.json").read_text())
        scenario = json.loads((PROJECT / "scenarios" / "nominal.scenario.json").read_text())
        environment = RobotEnvironment(model, compiled, task, scenario, 42)
        observation = environment.reset()
        self.assertEqual(environment.vector(observation).shape, (37,))
        self.assertEqual(observation["foot-contact-force"].shape, (4,))
        self.assertEqual(environment.foot_positions_world().shape, (4, 3))
        self.assertEqual(environment.foot_contact_forces().shape, (4,))
        result = environment.step(np.zeros(environment.model.nu))
        self.assertTrue(result.info["motionQuality"]["footEvidenceAvailable"])

    def test_hexapod_contact_evidence_uses_all_six_compiled_points(self):
        model, compiled = compiled_assembly("hexapod", HEXAPOD)
        task = json.loads((HEXAPOD / "tasks" / "forward-walk.task.json").read_text())
        scenario = json.loads((HEXAPOD / "scenarios" / "nominal.scenario.json").read_text())
        environment = RobotEnvironment(model, compiled, task, scenario, 601)
        observation = environment.reset()
        self.assertEqual(compiled["morphology"]["limbCount"], 6)
        self.assertEqual(len(compiled["morphology"]["contactPoints"]), 6)
        self.assertEqual(observation["foot-contact-force"].shape, (6,))
        self.assertEqual(environment.foot_positions_world().shape, (6, 3))
        self.assertEqual(environment.foot_contact_forces().shape, (6,))
        self.assertTrue(environment.step(np.zeros(environment.model.nu)).info["motionQuality"]["footEvidenceAvailable"])

    def test_actuator_telemetry_exposes_commanded_and_delayed_actions(self):
        model, compiled = compiled_assembly("force-sensing-telemetry-3dof")
        task = json.loads((PROJECT / "tasks" / "forward-walk.task.json").read_text())
        scenario = json.loads((PROJECT / "scenarios" / "actuator-delay.scenario.json").read_text())
        environment = RobotEnvironment(model, compiled, task, scenario, 42); observation = environment.reset()
        self.assertEqual(environment.vector(observation).shape, (69,))
        command = np.linspace(-1, 1, 12); result = environment.step(command)
        np.testing.assert_allclose(result.observation["last-commanded-action"], command)
        np.testing.assert_allclose(result.observation["last-applied-action"], np.zeros(12))

    def test_actuator_history_is_oldest_to_newest_and_covers_delay_queue(self):
        model, compiled = compiled_assembly("force-sensing-history-3dof")
        task = json.loads((PROJECT / "tasks" / "forward-walk.task.json").read_text())
        scenario = json.loads((PROJECT / "scenarios" / "actuator-delay.scenario.json").read_text())
        environment = RobotEnvironment(model, compiled, task, scenario, 42); observation = environment.reset()
        self.assertEqual(environment.vector(observation).shape, (142,))
        np.testing.assert_allclose(observation["actuator-delay-steps"], np.array([2.0]))
        first = np.linspace(-1, 1, 12); observation = environment.step(first).observation
        np.testing.assert_allclose(observation["command-action-history"][-12:], first)
        np.testing.assert_allclose(observation["applied-action-history"], np.zeros(48))
        second = first * 2; observation = environment.step(second).observation
        np.testing.assert_allclose(observation["command-action-history"][-24:], np.concatenate([first, second]))

    def test_articulated_history_covers_all_actions_and_bounded_foot_contacts(self):
        model, compiled = compiled_assembly("resilient-command-conditioned-waist-history-3dof")
        task = json.loads((PROJECT / "tasks" / "integrated-resilience-mission.task.json").read_text())
        scenario = json.loads((PROJECT / "scenarios" / "mission-impact-left.scenario.json").read_text())
        environment = RobotEnvironment(model, compiled, task, scenario, 42)
        observation = environment.reset()
        self.assertEqual(observation["command-action-history"].shape, (56,))
        self.assertEqual(observation["applied-action-history"].shape, (56,))
        self.assertEqual(observation["foot-contact-history"].shape, (16,))
        command = np.linspace(-0.5, 0.5, 14)
        observation = environment.step(command).observation
        np.testing.assert_allclose(observation["command-action-history"][-14:], command)
        np.testing.assert_allclose(
            observation["foot-contact-history"][-4:],
            observation["foot-contact-force"],
        )

    def test_added_stable_history_does_not_shift_existing_noisy_observations(self):
        plain_model, plain_compiled = compiled_assembly("resilient-command-conditioned-waist-3dof")
        history_model, history_compiled = compiled_assembly("resilient-command-conditioned-waist-history-3dof")
        task = json.loads((PROJECT / "tasks" / "integrated-resilience-mission.task.json").read_text())
        scenario = json.loads((PROJECT / "scenarios" / "mission-impact-left-degraded.scenario.json").read_text())
        plain = RobotEnvironment(plain_model, plain_compiled, task, scenario, 7203)
        history = RobotEnvironment(history_model, history_compiled, task, scenario, 7203)
        plain_observation = plain.reset()
        history_observation = history.reset()
        shared_channels = set(plain_observation).intersection(history_observation)
        for name in shared_channels:
            np.testing.assert_allclose(plain_observation[name], history_observation[name])
        for step in range(3):
            action = np.linspace(-0.2, 0.2, 14) * (step + 1)
            plain_observation = plain.step(action).observation
            history_observation = history.step(action).observation
            for name in shared_channels:
                np.testing.assert_allclose(plain_observation[name], history_observation[name])

    def test_host_rejects_wrong_action_shape(self):
        model, compiled = compiled_assembly("baseline")
        task = json.loads((PROJECT / "tasks" / "stand.task.json").read_text())
        scenario = json.loads((PROJECT / "scenarios" / "nominal.scenario.json").read_text())
        environment = RobotEnvironment(model, compiled, task, scenario, 42)
        environment.reset()
        with self.assertRaisesRegex(RuntimeError, "expected 8 values"):
            environment.step(np.zeros(7))

    def test_hardware_capture_state_gate_rejects_tilt_height_and_joint_speed(self):
        model, _ = compiled_assembly("force-sensing-3dof")
        mujoco_model = mujoco.MjModel.from_xml_path(str(model))
        data = mujoco.MjData(mujoco_model)
        mujoco.mj_resetDataKeyframe(mujoco_model, data, 0)
        safety = {"maximumJointVelocityRadPerSec": 5.0, "minimumBaseHeightM": 0.2, "maximumBaseHeightM": 0.8, "maximumBodyTiltRad": 0.5}
        self.assertEqual(_state_safety_reasons(mujoco_model, data.qpos.copy(), data.qvel.copy(), safety), [])
        data.qvel[6] = 6.0
        data.qpos[2] = 0.1
        data.qpos[3:7] = np.array([np.cos(0.3), np.sin(0.3), 0.0, 0.0])
        reasons = _state_safety_reasons(mujoco_model, data.qpos, data.qvel, safety)
        self.assertTrue(any("joint velocity" in reason for reason in reasons))
        self.assertTrue(any("base height" in reason for reason in reasons))
        self.assertTrue(any("body tilt" in reason for reason in reasons))

    def test_hardware_capture_freshness_and_stop_acknowledgement_are_fail_closed(self):
        self.assertIsNone(_state_age_reason(None, None))
        self.assertEqual(_state_age_reason(None, 20.0), "state age telemetry is missing")
        self.assertIsNone(_state_age_reason(20.0, 20.0))
        self.assertIn("20.100000 ms exceeds maximum 20.000000 ms", _state_age_reason(20.1, 20.0))
        stopped = {"type": "stopped", "episode": "fit-a", "kind": "emergency-stop"}
        self.assertTrue(_stopped_acknowledged(stopped, "fit-a", "emergency-stop"))
        self.assertFalse(_stopped_acknowledged({**stopped, "kind": "safe-stop"}, "fit-a", "emergency-stop"))
        self.assertFalse(_stopped_acknowledged({**stopped, "episode": "fit-b"}, "fit-a", "emergency-stop"))
        rejected = {"type": "deadline-rejected", "episode": "fit-a", "step": 0, "observedDecisionLatencyMs": 20.1}
        self.assertEqual(_driver_deadline_rejection(rejected, "fit-a", 0), 20.1)
        self.assertIsNone(_driver_deadline_rejection({"type": "state"}, "fit-a", 0))
        with self.assertRaisesRegex(RuntimeError, "does not match"):
            _driver_deadline_rejection(rejected, "fit-a", 1)
        with self.assertRaisesRegex(RuntimeError, "finite nonnegative"):
            _driver_deadline_rejection({**rejected, "observedDecisionLatencyMs": float("nan")}, "fit-a", 0)

    def test_driver_command_lease_expiration_is_bounded_and_applies_emergency_action(self):
        health = {
            "motorTemperatureC": [40.0, 40.0],
            "motorCurrentA": [0.0, 0.0],
            "actuatorStates": ["ready", "ready"],
            "busVoltageV": 24.0,
            "faults": [],
            "estopEngaged": False,
            "watchdogHealthy": True,
        }
        expiration = {
            "type": "lease-expired",
            "episode": "host-loss",
            "lastAcceptedStep": 0,
            "commandLeaseMs": 100,
            "observedSilenceMs": 105.0,
            "stopLatched": True,
            "appliedAction": [0.0, 0.0],
            "deviceHealth": health,
        }
        parsed = _command_lease_expiration(expiration, "host-loss", 0, 100, 25.0, 2, np.zeros(2))
        self.assertEqual(parsed["lastAcceptedStep"], 0)
        self.assertEqual(parsed["appliedAction"], [0.0, 0.0])
        with self.assertRaisesRegex(RuntimeError, "before the frozen lease"):
            _command_lease_expiration({**expiration, "observedSilenceMs": 99.9}, "host-loss", 0, 100, 25.0, 2, np.zeros(2))
        with self.assertRaisesRegex(RuntimeError, "overrun bound"):
            _command_lease_expiration({**expiration, "observedSilenceMs": 125.1}, "host-loss", 0, 100, 25.0, 2, np.zeros(2))
        with self.assertRaisesRegex(RuntimeError, "emergency-stop Action"):
            _command_lease_expiration({**expiration, "appliedAction": [0.1, 0.0]}, "host-loss", 0, 100, 25.0, 2, np.zeros(2))

    def test_protocol_driver_rejects_control_after_autonomous_lease_stop(self):
        # Use the bounded checked-in protocol fixture rather than a current
        # Capture Plan's ignored, source-bound export history.
        bundle_root = PROJECT / "hardware-bundles" / "hardware-88bc821d0f5f137a"
        bundle = json.loads((bundle_root / "manifest.json").read_text())
        action_size = int(json.loads((bundle_root / "action-contract.json").read_text())["size"])
        target = bundle["target"]
        driver = PROJECT / "hardware-drivers" / "mujoco-protocol-simulator" / "driver.py"
        scenario = PROJECT / "scenarios" / "hardware-capture-hidden-plant.scenario.json"
        process = subprocess.Popen(
            [str(driver), "--scenario", str(scenario)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
            env={**os.environ, "MUJICA_HARDWARE_BUNDLE": str(bundle_root)},
        )
        self.assertIsNotNone(process.stdin)
        self.assertIsNotNone(process.stdout)

        def exchange(message):
            process.stdin.write(json.dumps(message, separators=(",", ":")) + "\n")
            process.stdin.flush()
            return json.loads(process.stdout.readline())

        try:
            hello = exchange({
                "type": "hello",
                "protocol": "stdio-jsonl-v1",
                "version": 1,
                "bundleHash": bundle["bundleHash"],
                "observationContractHash": bundle["observationContractHash"],
                "actionContractHash": bundle["actionContractHash"],
                "driverHash": bundle["driverExecutableHash"],
                "environment": target["environment"],
                "commandLeaseMs": target["safety"]["commandLeaseMs"],
            })
            self.assertIn("command-lease", hello["capabilities"])
            initial = exchange({
                "type": "start-episode",
                "episode": "direct-host-loss",
                "seed": 91,
                "steps": 2,
                "controlHz": target["controlHz"],
                "commandLeaseMs": target["safety"]["commandLeaseMs"],
            })
            self.assertEqual(initial["step"], 0)
            expired = json.loads(process.stdout.readline())
            self.assertEqual(expired["type"], "lease-expired")
            self.assertTrue(expired["stopLatched"])
            rejected = exchange({
                "type": "action",
                "episode": "direct-host-loss",
                "step": 0,
                "commandLeaseMs": target["safety"]["commandLeaseMs"],
                "action": [0.0] * action_size,
            })
            self.assertEqual(rejected["type"], "control-rejected")
            self.assertEqual(rejected["reason"], "stop-latched")
            health = exchange({"type": "health-check", "episode": "direct-host-loss", "sequence": 0})
            self.assertTrue(health["stopLatched"])
            self.assertEqual(exchange({"type": "close"})["type"], "completed")
            self.assertEqual(process.wait(timeout=2), 0)
        finally:
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=2)
            for stream in (process.stdin, process.stdout, process.stderr):
                if stream is not None:
                    stream.close()

    def test_hardware_capture_device_health_is_typed_and_fail_closed(self):
        healthy = {
            "motorTemperatureC": [40.0, 41.0],
            "motorCurrentA": [1.0, -2.0],
            "actuatorStates": ["ready", "ready"],
            "busVoltageV": 24.0,
            "faults": [],
            "estopEngaged": False,
            "watchdogHealthy": True,
        }
        parsed = _device_health(healthy, 2, "episode", 0, True)
        safety = {
            "requireDeviceHealth": True,
            "maximumMotorTemperatureC": 80,
            "maximumMotorCurrentA": 20,
            "minimumBusVoltageV": 20,
            "maximumBusVoltageV": 30,
        }
        self.assertEqual(_device_health_reasons(parsed, safety), [])
        unsafe = {
            **healthy,
            "motorTemperatureC": [81.0, 40.0],
            "motorCurrentA": [21.0, 0.0],
            "busVoltageV": 19.0,
            "faults": ["drive.overtemp"],
            "estopEngaged": True,
            "watchdogHealthy": False,
        }
        reasons = _device_health_reasons(_device_health(unsafe, 2, "episode", 0, True), safety)
        self.assertTrue(any("motor temperature" in reason for reason in reasons))
        self.assertTrue(any("motor current" in reason for reason in reasons))
        self.assertTrue(any("bus voltage" in reason for reason in reasons))
        self.assertTrue(any("drive.overtemp" in reason for reason in reasons))
        self.assertIn("physical E-stop is engaged", reasons)
        self.assertIn("driver watchdog is unhealthy", reasons)
        isolated = _device_health({**healthy, "actuatorStates": ["ready", "faulted"]}, 2, "episode", 0, True)
        self.assertEqual(_device_health_assessment(isolated, safety), {
            "reasons": ["actuator states are unsafe: 1:faulted"],
            "affectedActuatorIndices": [1],
            "scope": "actuator",
        })
        with self.assertRaisesRegex(RuntimeError, "lacks required"):
            _device_health(None, 2, "episode", 0, True)
        with self.assertRaisesRegex(RuntimeError, "safe nonempty codes"):
            _device_health({**healthy, "faults": ["bad fault\n"]}, 2, "episode", 0, True)
        with self.assertRaisesRegex(RuntimeError, "actuatorStates"):
            _device_health({**healthy, "actuatorStates": ["ready", "unknown"]}, 2, "episode", 0, True)

    def test_training_reward_exposes_benchmark_aligned_lateral_displacement(self):
        model, compiled = compiled_assembly("force-sensing-3dof")
        task = json.loads((PROJECT / "tasks" / "forward-walk.task.json").read_text())
        scenario = json.loads((PROJECT / "scenarios" / "nominal.scenario.json").read_text())
        environment = RobotEnvironment(model, compiled, task, scenario, 42); environment.reset()
        environment.data.qpos[1] += 0.1
        result = environment.step(np.zeros(12))
        self.assertGreater(result.info["lateralDisplacement"], 0.09)

    def test_integrated_mission_resets_lateral_reward_reference_at_each_phase(self):
        model, compiled = compiled_assembly("force-sensing-3dof")
        task = {
            "version": 8,
            "id": "phase-reference",
            "name": "Phase reference",
            "controlHz": 50,
            "healthyHeight": [0.05, 0.8],
            "terminateOnFall": False,
            "recoveryTarget": {
                "minimumBaseHeightM": 0.32,
                "maximumBodyTiltRad": 0.35,
                "maximumLinearSpeedMps": 0.2,
                "maximumAngularSpeedRadPerSec": 0.5,
                "holdSeconds": 0.02,
            },
            "missionPhases": [
                {"id": "first", "name": "First", "intent": "operate", "requiredCapabilities": ["walking"], "command": {"frame": "world", "linearVelocityMps": [0.2, 0], "yawRateRadPerSec": 0}, "exit": {"kind": "elapsed", "afterSeconds": 0.02}},
                {"id": "second", "name": "Second", "intent": "operate", "requiredCapabilities": ["walking"], "command": {"frame": "world", "linearVelocityMps": [0, 0.2], "yawRateRadPerSec": 0}, "exit": {"kind": "elapsed", "afterSeconds": 0.02}},
                {"id": "stop", "name": "Stop", "intent": "stop", "requiredCapabilities": ["controlled-stop"], "command": {"frame": "world", "linearVelocityMps": [0, 0], "yawRateRadPerSec": 0}, "exit": {"kind": "elapsed", "afterSeconds": 0.02}},
            ],
            "durationSeconds": 0.06,
        }
        scenario = json.loads((PROJECT / "scenarios" / "nominal.scenario.json").read_text())
        environment = RobotEnvironment(model, compiled, task, scenario, 42); environment.reset()
        environment.data.qpos[0] += 0.1
        first = environment.step(np.zeros(12))
        self.assertEqual(first.info["missionPhase"], "first")
        second = environment.step(np.zeros(12))
        self.assertEqual(second.info["missionPhase"], "second")
        self.assertLess(second.info["lateralDisplacement"], 0.02)
        self.assertEqual(second.info["missionPhaseEnteredAtSeconds"], 0.02)

    def test_causal_mission_can_require_recovery_while_tracking_motion(self):
        model, compiled = compiled_assembly("force-sensing-3dof")
        task = {
            "version": 8,
            "id": "moving-recovery",
            "name": "Moving recovery",
            "controlHz": 50,
            "healthyHeight": [0.05, 0.8],
            "terminateOnFall": False,
            "recoveryTarget": {
                "minimumBaseHeightM": 0.2,
                "maximumBodyTiltRad": 0.35,
                "maximumLinearSpeedMps": 0.4,
                "maximumAngularSpeedRadPerSec": 0.5,
                "maximumPlanarTrackingErrorMps": 0.05,
                "maximumYawRateTrackingErrorRadPerSec": 0.1,
                "holdSeconds": 0.02,
            },
            "missionPhases": [{
                "id": "recover",
                "name": "Recover while moving",
                "intent": "recover",
                "requiredCapabilities": ["in-motion-impact-rejection"],
                "command": {
                    "frame": "world",
                    "linearVelocityMps": [0.2, 0],
                    "yawRateRadPerSec": 0,
                },
                "exit": {"kind": "recovery-stable", "timeoutSeconds": 1},
            }],
            "durationSeconds": 1,
        }
        scenario = json.loads(
            (PROJECT / "scenarios" / "nominal.scenario.json").read_text()
        )
        environment = RobotEnvironment(
            model, compiled, task, scenario, 42
        )
        environment.reset()
        environment.data.qvel[0] = 0.2
        self.assertTrue(environment.recovery_target_satisfied())
        self.assertEqual(
            environment.runtime_state()["missionRecoveryActive"], 1.0
        )
        self.assertEqual(
            environment.runtime_state()["missionDisturbanceActive"], 0.0
        )
        environment.data.qvel[0] = 0.1
        self.assertFalse(environment.recovery_target_satisfied())
        environment.data.qvel[0] = 0.2
        environment.data.qvel[5] = 0.2
        self.assertFalse(environment.recovery_target_satisfied())

    def test_moving_recovery_window_filters_periodic_velocity_but_keeps_pose_safety_hard(self):
        model, compiled = compiled_assembly("force-sensing-3dof")
        command = {
            "frame": "world",
            "linearVelocityMps": [0.2, 0],
            "yawRateRadPerSec": 0,
        }
        task = {
            "version": 8,
            "id": "windowed-moving-recovery",
            "name": "Windowed moving recovery",
            "controlHz": 50,
            "healthyHeight": [0.05, 0.8],
            "terminateOnFall": False,
            "recoveryTarget": {
                "minimumBaseHeightM": 0.2,
                "maximumBodyTiltRad": 0.1,
                "maximumLinearSpeedMps": 0.4,
                "maximumAngularSpeedRadPerSec": 0.25,
                "maximumPlanarTrackingErrorMps": 0.05,
                "maximumYawRateTrackingErrorRadPerSec": 0.1,
                "measurementWindowSeconds": 0.04,
                "holdSeconds": 0.02,
            },
            "missionPhases": [{
                "id": "recover",
                "name": "Recover while moving",
                "intent": "recover",
                "requiredCapabilities": ["in-motion-impact-rejection"],
                "command": command,
                "exit": {"kind": "recovery-stable", "timeoutSeconds": 1},
            }],
            "durationSeconds": 1,
        }
        scenario = json.loads(
            (PROJECT / "scenarios" / "nominal.scenario.json").read_text()
        )
        environment = RobotEnvironment(
            model, compiled, task, scenario, 42
        )
        environment.reset()
        environment.recovery_measurement_history.clear()
        environment.data.qvel[:6] = [0.1, 0, 0, 1, 0, 0]
        environment._append_recovery_measurement()
        self.assertFalse(environment.recovery_target_satisfied())
        environment.data.qvel[:6] = [0.3, 0, 0, -1, 0, 0]
        environment._append_recovery_measurement()
        self.assertTrue(environment.recovery_target_satisfied())
        self.assertEqual(
            environment.recovery_target_progress()["measurementWindow"],
            1.0,
        )

        unsafe_roll = 0.2
        environment.data.qpos[3:7] = [
            np.cos(unsafe_roll / 2),
            np.sin(unsafe_roll / 2),
            0,
            0,
        ]
        environment.data.qvel[:6] = [0.2, 0, 0, 0, 0, 0]
        environment._append_recovery_measurement()
        environment.data.qpos[3:7] = [1, 0, 0, 0]
        environment._append_recovery_measurement()
        self.assertFalse(environment.recovery_target_satisfied())

    def test_mission_reward_is_signed_and_requires_actor_authority(self):
        info = {
            "missionPhase": "traverse",
            "missionIntent": "operate",
            "motionCommand": np.asarray([0.0, 0.15, 0.0]),
            "normalizedProgressRate": -0.5,
            "velocityError": 0.2,
        }
        weights = {
            "commandProgress": 3.0,
            "velocityTracking": 0.5,
            "stopStability": 1.0,
            "airborneRunning": {
                "weight": 2.0,
                "minimumCommandSpeedMps": 0.25,
            },
        }
        self.assertEqual(mission_reward_bonus(info, weights, 0.0)[0], 0.0)
        bonus, terms = mission_reward_bonus(info, weights, 0.1)
        self.assertLess(bonus, 0.0)
        self.assertEqual(terms["commandProgress"], -1.5)
        stop_bonus, stop_terms = mission_reward_bonus({
            **info, "missionPhase": "stop", "missionIntent": "stop",
            "motionCommand": np.zeros(3), "velocityError": 0.0,
        }, weights, 0.1)
        self.assertEqual(stop_bonus, 1.0)
        self.assertEqual(stop_terms["stopStability"], 1.0)
        flight_bonus, flight_terms = mission_reward_bonus({
            **info,
            "missionPhase": "fast-approach",
            "motionCommand": np.asarray([0.28, 0.0, 0.0]),
            "normalizedProgressRate": 1.0,
            "velocityError": 0.0,
            "upright": 1.0,
            "allFeetAirborne": True,
        }, weights, 0.1)
        self.assertEqual(flight_terms["airborneRunning"], 2.0)
        self.assertEqual(flight_bonus, 5.5)
        grounded_bonus, grounded_terms = mission_reward_bonus({
            **info,
            "missionPhase": "fast-approach",
            "motionCommand": np.asarray([0.28, 0.0, 0.0]),
            "normalizedProgressRate": 1.0,
            "velocityError": 0.0,
            "upright": 1.0,
            "allFeetAirborne": False,
        }, weights, 0.1)
        self.assertEqual(grounded_terms["airborneRunning"], 0.0)
        self.assertEqual(grounded_bonus, 3.5)
        causal_weights = {
            **weights,
            "recoverySuccess": 100.0,
            "recoveryRelapsePenalty": 300.0,
            "phaseTimeoutPenalty": 200.0,
            "timeoutFreeCompletion": 100.0,
        }
        timeout_bonus, timeout_terms = mission_reward_bonus({
            **info,
            "missionTransition": {
                "condition": "recovery-stable",
                "conditionMet": False,
                "timedOut": True,
                "to": "resume",
            },
        }, causal_weights, 0.0)
        self.assertEqual(timeout_bonus, -200.0)
        self.assertEqual(timeout_terms["phaseTimeoutPenalty"], -200.0)
        relapse_bonus, relapse_terms = mission_reward_bonus({
            **info,
            "recoveryRelapseEntered": True,
        }, causal_weights, 0.0)
        self.assertEqual(relapse_bonus, -300.0)
        self.assertEqual(relapse_terms["recoveryRelapsePenalty"], -300.0)
        completed_bonus, completed_terms = mission_reward_bonus({
            **info,
            "missionCompleted": True,
            "missionPhaseTimeoutCount": 0,
            "missionTransition": {
                "condition": "recovery-stable",
                "conditionMet": True,
                "timedOut": False,
                "to": None,
            },
        }, causal_weights, 0.0)
        self.assertEqual(completed_bonus, 200.0)
        self.assertEqual(completed_terms["recoverySuccess"], 100.0)
        self.assertEqual(completed_terms["timeoutFreeCompletion"], 100.0)

    def test_mission_reward_attributes_deceleration_and_transition_tracking(self):
        weights = {
            "decelerationTracking": 4.0,
            "transitionTracking": 20.0,
            "yawTracking": 1.0,
            "crossTrackPenalty": 3.0,
            "bodyTiltPenalty": 2.0,
        }
        info = {
            "missionPhase": "decelerate",
            "missionIntent": "operate",
            "motionCommand": np.asarray([0.18, 0.0, 0.0]),
            "planarVelocityError": 0.05,
            "yawRateError": 0.0,
            "lateralDisplacement": 0.08,
            "bodyTiltRad": 0.35,
            "velocityError": 0.05,
            "normalizedProgressRate": 1.0,
            "missionTransition": {
                "from": "decelerate",
                "to": "crawl",
            },
        }
        expected_scale = float(np.exp(-0.5))
        self.assertEqual(
            mission_reward_bonus(info, weights, 0.0)[0],
            0.0,
        )
        bonus, terms = mission_reward_bonus(info, weights, 1.0)
        self.assertAlmostEqual(
            terms["decelerationTracking"],
            4.0 * expected_scale,
        )
        self.assertAlmostEqual(
            terms["transitionTracking"],
            20.0 * expected_scale,
        )
        self.assertEqual(terms["yawTracking"], 1.0)
        self.assertEqual(terms["crossTrackPenalty"], -3.0)
        self.assertEqual(terms["bodyTiltPenalty"], -2.0)
        self.assertAlmostEqual(
            bonus,
            24.0 * expected_scale - 4.0,
        )

    def test_scheduled_command_reward_uses_the_same_active_command_without_mission_phases(self):
        weights = {
            "commandProgress": 3.0,
            "velocityTracking": 0.5,
            "stopStability": 1.0,
        }
        forward_bonus, forward_terms = mission_reward_bonus({
            "missionPhase": None,
            "missionIntent": None,
            "motionCommand": np.asarray([0.1, 0.0, 0.0]),
            "normalizedProgressRate": 0.5,
            "velocityError": 0.0,
        }, weights, 0.1)
        self.assertEqual(forward_terms["commandProgress"], 1.5)
        self.assertEqual(forward_terms["velocityTracking"], 0.5)
        self.assertEqual(forward_bonus, 2.0)

        yaw_bonus, yaw_terms = mission_reward_bonus({
            "missionPhase": None,
            "missionIntent": None,
            "motionCommand": np.asarray([0.0, 0.0, 0.25]),
            "normalizedProgressRate": 0.0,
            "velocityError": 0.0,
        }, weights, 0.1)
        self.assertEqual(yaw_terms["commandProgress"], 0.0)
        self.assertEqual(yaw_terms["velocityTracking"], 0.5)
        self.assertEqual(yaw_bonus, 0.5)

        stop_bonus, stop_terms = mission_reward_bonus({
            "missionPhase": None,
            "missionIntent": None,
            "motionCommand": np.zeros(3),
            "normalizedProgressRate": 0.0,
            "velocityError": 0.0,
        }, weights, 0.1)
        self.assertEqual(stop_terms["stopStability"], 1.0)
        self.assertEqual(stop_bonus, 1.0)

    def test_bilateral_symmetry_is_a_complete_compiled_abi_involution(self):
        observation_contract = {
            "size": 6,
            "channels": [
                {"name": "paired", "size": 4},
                {"name": "invariant", "size": 2},
            ],
        }
        symmetry = compile_bilateral_symmetry({
            "kind": "lateral-reflection-v1",
            "policyConsistencyCoefficient": 0.05,
            "augmentNormalizer": True,
            "mirrorEliteReplay": True,
            "identityObservationChannels": ["invariant"],
            "observationTransforms": {
                "paired": {
                    "permutation": [1, 0, 3, 2],
                    "signs": [-1, -1, 1, 1],
                },
            },
            "actionTransform": {
                "permutation": [1, 0],
                "signs": [-1, -1],
            },
        }, observation_contract, 2)
        self.assertIsNotNone(symmetry)
        observation = np.asarray([1, 2, 3, 4, 5, 6], dtype=np.float32)
        action = np.asarray([7, 8], dtype=np.float32)
        mirrored_observation = symmetry.mirror_observation(observation)
        mirrored_action = symmetry.mirror_action(action)
        np.testing.assert_array_equal(
            symmetry.mirror_observation(mirrored_observation), observation
        )
        np.testing.assert_array_equal(
            symmetry.mirror_action(mirrored_action), action
        )
        self.assertTrue(symmetry.contract["validatedInvolution"])
        with self.assertRaisesRegex(
            RuntimeError, "classify every Observation channel"
        ):
            compile_bilateral_symmetry({
                **symmetry.contract,
                "identityObservationChannels": [],
            }, observation_contract, 2)

    def test_lateral_impact_audit_does_not_call_unequal_loads_mirrored(self):
        scenarios = [
            json.loads(
                (PROJECT / "scenarios" / name).read_text()
            )
            for name in (
                "mission-impact-left-degraded.scenario.json",
                "mission-impact-right-degraded.scenario.json",
            )
        ]
        samples = [{
            "curriculum": "complete",
            "scenario": scenario["id"],
            "authoredLateralImpact": authored_lateral_impact(scenario),
            "authoredPlant": {
                "friction": scenario["friction"],
                "payloadKg": scenario["payloadKg"],
                "observationNoiseStd": scenario["observationNoiseStd"],
                "actuatorDelaySteps": scenario["actuatorDelaySteps"],
            },
        } for scenario in scenarios]
        audit = summarize_lateral_impact_pairs(samples)["complete"]
        self.assertEqual(audit["status"], "LOAD-MAGNITUDE-ASYMMETRIC")
        self.assertTrue(audit["oppositeDirections"])
        self.assertTrue(audit["samePlant"])
        self.assertFalse(audit["equalImpulseMagnitude"])
        self.assertEqual(
            sorted(abs(item["lateralImpulseNs"]) for item in audit["scenarios"]),
            [7.84, 9.6],
        )

    def test_ppo_performs_a_real_small_training_run(self):
        model, compiled = compiled_assembly("baseline")
        request = {
            "modelPath": str(model),
            "compiled": compiled,
            "task": json.loads((PROJECT / "tasks" / "velocity-track.task.json").read_text()),
            "scenarios": [json.loads((PROJECT / "scenarios" / "nominal.scenario.json").read_text())],
            "seed": 7,
            "reflexDistillation": {
                "search": "reflex-search-test",
                "evaluationHash": "evaluation-hash",
                "demonstrationsHash": "demonstrations-hash",
                "target": "pre-transform-actor-raw-action",
                "coefficient": 0.05,
                "minibatchSize": 2,
                "untilStep": 128,
                "dataPartition": {
                    "search": {"authority": "training-only"},
                    "judge": {"authority": "promotion-only"},
                },
                "demonstrations": [
                    {
                        "case": "training-case-a",
                        "side": "positive-y",
                        "role": "frozen-policy-anchor",
                        "gateScale": 0.5,
                        "observation": [0.0]
                        * compiled["observationContract"]["size"],
                        "rawAction": [0.25]
                        * compiled["actionContract"]["size"],
                    },
                    {
                        "case": "training-case-b",
                        "side": "negative-y",
                        "role": "counterfactual-teacher",
                        "gateScale": 0.5,
                        "observation": [0.1]
                        * compiled["observationContract"]["size"],
                        "rawAction": [-0.25]
                        * compiled["actionContract"]["size"],
                    },
                ],
            },
            "training": {
                "totalSteps": 64,
                "rolloutSteps": 32,
                "epochs": 1,
                "minibatchSize": 16,
                "learningRate": 0.0003,
                "gamma": 0.99,
                "gaeLambda": 0.95,
                "clipRatio": 0.2,
                "entropyCoefficient": 0.01,
                "eliteReplay": {
                    "trigger": "actor-recovery-target-entry",
                    "tailSteps": 8,
                    "capacity": 32,
                    "minibatchSize": 8,
                    "coefficient": 0.05,
                },
            },
        }
        with tempfile.TemporaryDirectory() as directory:
            action_size = compiled["actionContract"]["size"]
            result = PPOTrainer(
                hidden_sizes=[16],
                bilateral_symmetry={
                    "kind": "lateral-reflection-v1",
                    "policyConsistencyCoefficient": 0.05,
                    "augmentNormalizer": True,
                    "mirrorEliteReplay": True,
                    "identityObservationChannels": [
                        channel["name"]
                        for channel in compiled["observationContract"][
                            "channels"
                        ]
                    ],
                    "observationTransforms": {},
                    "actionTransform": {
                        "permutation": list(range(action_size)),
                        "signs": [1] * action_size,
                    },
                },
            ).train(request, Path(directory))
            self.assertEqual(result["totalSteps"], 64)
            self.assertEqual(result["updates"], 2)
            self.assertTrue((Path(directory) / "model.pt").exists())
            metrics = json.loads((Path(directory) / "training-metrics.json").read_text())
            self.assertEqual(metrics["totalSteps"], 64)
            self.assertEqual(
                metrics["eliteReplay"]["trigger"],
                "actor-recovery-target-entry",
            )
            self.assertLessEqual(
                metrics["eliteReplay"]["retainedTransitions"], 32
            )
            self.assertEqual(metrics["eliteReplay"]["admissionCoverage"], {})
            self.assertEqual(
                metrics["reflexDistillation"]["search"],
                "reflex-search-test",
            )
            self.assertEqual(metrics["reflexDistillation"]["demonstrations"], 2)
            self.assertEqual(
                metrics["reflexDistillation"]["roles"],
                {
                    "counterfactual-teacher": 1,
                    "frozen-policy-anchor": 1,
                },
            )
            self.assertEqual(
                metrics["reflexDistillation"]["searchAuthority"],
                "training-only",
            )
            self.assertTrue(
                all(
                    update["meanReflexDistillationLoss"] is not None
                    for update in metrics["updates"]
                )
            )
            self.assertTrue(
                metrics["bilateralSymmetry"]["validatedInvolution"]
            )
            self.assertEqual(
                metrics["bilateralSymmetry"][
                    "normalizerSamplesPerEnvironmentStep"
                ],
                2,
            )
            self.assertTrue(
                all(
                    update["meanBilateralSymmetryLoss"] == 0.0
                    for update in metrics["updates"]
                )
            )
            self.assertEqual(
                metrics["missionOutcomeActionMode"], "stochastic-sampled"
            )
            self.assertIsNone(metrics["deterministicMissionProbe"])

    def test_ppo_warm_start_preserves_parent_and_enforces_hard_kl_region(self):
        reference_mean = torch.tensor([[0.0, 0.5]], dtype=torch.float32)
        reference_log_std = torch.tensor([[0.0, -0.2]], dtype=torch.float32)
        self.assertTrue(torch.equal(
            diagonal_gaussian_reverse_kl(
                reference_mean,
                reference_log_std,
                reference_mean,
                reference_log_std,
            ),
            torch.zeros(1),
        ))
        self.assertGreater(float(diagonal_gaussian_reverse_kl(
            reference_mean,
            reference_log_std,
            reference_mean + 0.5,
            reference_log_std,
        ).item()), 0.0)

        model, compiled = compiled_assembly("baseline")
        base_request = {
            "modelPath": str(model),
            "compiled": compiled,
            "task": json.loads(
                (PROJECT / "tasks" / "velocity-track.task.json").read_text()
            ),
            "scenarios": [json.loads(
                (PROJECT / "scenarios" / "nominal.scenario.json").read_text()
            )],
            "seed": 71,
            "training": {
                "totalSteps": 64,
                "rolloutSteps": 32,
                "epochs": 1,
                "minibatchSize": 16,
                "learningRate": 0.001,
                "gamma": 0.99,
                "gaeLambda": 0.95,
                "clipRatio": 0.2,
                "entropyCoefficient": 0.01,
            },
        }
        with tempfile.TemporaryDirectory() as directory:
            project = Path(directory)
            parent = project / "policies" / "parent-policy"
            parent.mkdir(parents=True)
            PPOTrainer(hidden_sizes=[16]).train(base_request, parent)
            architecture = json.loads(
                (parent / "architecture.json").read_text()
            )
            normalizer = json.loads((parent / "normalizer.json").read_text())
            maximum_mean_kl = 0.0001
            warm_request = json.loads(json.dumps(base_request))
            warm_request["projectDir"] = str(project)
            warm_request["seed"] = 72
            warm_request["training"]["deterministicCheckpoint"] = {
                "scope": "curriculum-suite",
                "everySteps": 32,
                "minimumSteps": 32,
                "includeWarmStartPolicyBaseline": True,
            }
            warm_request["warmStart"] = {
                "policy": "parent-policy",
                "root": str(parent),
                "policyHash": hash_directory(parent),
                "modelHash": hash_file(parent / "model.pt"),
                "architectureHash": hash_json(architecture),
                "normalizerHash": hash_json(normalizer),
                "architecture": architecture,
                "normalizer": normalizer,
                "normalizerMode": "frozen",
                "trustRegion": {
                    "kind": "reverse-kl-to-frozen-policy",
                    "coefficient": 0.1,
                    "maximumMeanKl": maximum_mean_kl,
                },
                "createdByTrainingRun": "training-parent",
            }
            output = project / "warm-output"
            output.mkdir()
            result = PPOTrainer(hidden_sizes=[16]).train(
                warm_request, output
            )
            metrics = json.loads(
                (output / "training-metrics.json").read_text()
            )
            self.assertEqual(result["warmStartPolicy"], "parent-policy")
            checkpoint_selection = metrics[
                "deterministicCheckpointSelection"
            ]
            self.assertEqual(
                [
                    item["steps"]
                    for item in checkpoint_selection["candidates"]
                ],
                [0, 32, 64],
            )
            self.assertEqual(
                checkpoint_selection["initialWarmStartPolicy"][
                    "semantics"
                ],
                "immutable-warm-start-policy-head",
            )
            self.assertEqual(
                checkpoint_selection["warmStartSafeSelection"][
                    "baselineStep"
                ],
                0,
            )
            self.assertEqual(
                checkpoint_selection["initialProbeSource"],
                "warm-start-trust-region-anchor",
            )
            self.assertTrue(
                checkpoint_selection["candidates"][0][
                    "warmStartSafeAgainstInitial"
                ]["eligible"]
            )
            self.assertEqual(
                sum(
                    int(item["selected"])
                    for item in checkpoint_selection["candidates"]
                ),
                1,
            )
            self.assertTrue(metrics["warmStart"]["initialWeightsByteIdentical"])
            self.assertEqual(metrics["warmStart"]["normalizerMode"], "frozen")
            self.assertEqual(
                metrics["warmStart"]["trustRegion"]["kind"],
                "reverse-kl-to-frozen-policy",
            )
            self.assertEqual(
                metrics["warmStart"]["anchorDistribution"],
                "frozen-parent-deterministic-complete-mission-active-states",
            )
            self.assertGreater(
                metrics["warmStart"]["anchorObservationCount"],
                0,
            )
            self.assertLessEqual(
                metrics["warmStart"]["maximumObservedMeanKl"],
                maximum_mean_kl + 1e-9,
            )
            self.assertGreater(
                metrics["warmStart"]["acceptedOptimizerSteps"]
                + metrics["warmStart"]["rolledBackOptimizerSteps"],
                0,
            )
            self.assertEqual(
                hash_json(json.loads(
                    (output / "normalizer.json").read_text()
                )),
                hash_json(normalizer),
            )
            self.assertTrue(all(
                update["meanFrozenPolicyKl"] is not None
                and update["meanPolicyAnchorLoss"] is not None
                for update in metrics["updates"]
            ))

    def test_ppo_curriculum_records_skill_and_mission_exposure(self):
        model, compiled = compiled_assembly("baseline")
        scenario = json.loads((PROJECT / "scenarios" / "nominal.scenario.json").read_text())
        short_task = {
            "version": 2,
            "id": "short",
            "name": "Short",
            "durationSeconds": 0.04,
            "controlHz": 50,
            "healthyHeight": [0.05, 0.8],
            "terminateOnFall": False,
            "motionCommand": {
                "frame": "world",
                "linearVelocityMps": [0.0, 0.0],
                "yawRateRadPerSec": 0.0,
            },
        }
        mission_task = {
            **short_task,
            "version": 7,
            "id": "mission",
            "durationSeconds": 0.06,
            "motionCommandSchedule": [{
                "atSeconds": 0,
                "command": short_task["motionCommand"],
            }],
            "missionPhases": [
                {"id": "approach", "name": "Approach", "atSeconds": 0, "intent": "operate", "requiredCapabilities": ["walking"]},
                {"id": "recover", "name": "Recover", "atSeconds": 0.02, "intent": "recover", "requiredCapabilities": ["self-righting"]},
                {"id": "stop", "name": "Stop", "atSeconds": 0.04, "intent": "stop", "requiredCapabilities": ["controlled-stop"]},
            ],
        }
        request = {
            "modelPath": str(model),
            "compiled": compiled,
            "task": None,
            "scenarios": [],
            "curriculum": [
                {"id": "skill", "role": "skill", "weight": 0.5, "task": {**short_task, "id": "skill"}, "scenarios": [scenario]},
                {"id": "mission", "role": "mission", "weight": 0.5, "task": mission_task, "scenarios": [scenario]},
            ],
            "seed": 11,
            "training": {
                "curriculumSampling": "step-share",
                "totalSteps": 64,
                "rolloutSteps": 32,
                "epochs": 1,
                "minibatchSize": 16,
                "learningRate": 0.0003,
                "gamma": 0.99,
                "gaeLambda": 0.95,
                "clipRatio": 0.2,
                "entropyCoefficient": 0.01,
                "deterministicCheckpoint": {
                    "scope": "curriculum-suite",
                    "everySteps": 32,
                    "minimumSteps": 32,
                    "probesPerScenario": 2,
                    "actorExecution": {
                        "kind": "deterministic-actor-hold-v1",
                        "periodSteps": 4,
                        "phaseSteps": 0,
                        "hold": "zero-order-hold",
                    },
                },
            },
        }
        with tempfile.TemporaryDirectory() as directory:
            PPOTrainer(hidden_sizes=[16]).train(request, Path(directory))
            architecture = json.loads(
                (Path(directory) / "architecture.json").read_text()
            )
            self.assertEqual(
                architecture["actorExecution"],
                request["training"]["deterministicCheckpoint"][
                    "actorExecution"
                ],
            )
            metrics = json.loads((Path(directory) / "training-metrics.json").read_text())
            coverage = metrics["curriculumCoverage"]
            self.assertEqual(set(coverage), {"skill", "mission"})
            self.assertEqual(sum(item["steps"] for item in coverage.values()), 64)
            self.assertGreater(coverage["skill"]["episodesStarted"], 0)
            self.assertGreater(coverage["mission"]["episodesStarted"], 0)
            self.assertEqual({item["role"] for item in coverage.values()}, {"skill", "mission"})
            self.assertEqual(metrics["curriculumSampling"], "step-share")
            self.assertLess(abs(coverage["skill"]["actualStepShare"] - 0.5), 0.08)
            self.assertLess(abs(coverage["mission"]["actualStepShare"] - 0.5), 0.08)
            self.assertEqual(coverage["skill"]["activePolicySteps"], coverage["skill"]["steps"])
            self.assertEqual(coverage["mission"]["activePolicySteps"], coverage["mission"]["steps"])
            self.assertEqual(coverage["skill"]["activePolicyFraction"], 1.0)
            self.assertEqual(coverage["mission"]["meanActorAuthority"], 1.0)
            self.assertAlmostEqual(
                coverage["skill"]["stepShareDeviation"]
                + coverage["mission"]["stepShareDeviation"],
                0.0,
            )
            self.assertEqual(
                {item["phase"] for item in metrics["missionPhaseCoverage"].values()},
                {"approach", "recover", "stop"},
            )
            self.assertEqual(
                sum(item["steps"] for item in metrics["missionPhaseCoverage"].values()),
                coverage["mission"]["steps"],
            )
            outcomes = metrics["missionOutcomeCoverage"]
            self.assertEqual(
                {item["curriculum"] for item in outcomes.values()},
                {"skill", "mission"},
            )
            self.assertEqual(
                sum(item["steps"] for item in outcomes.values()),
                64,
            )
            self.assertIsNone(metrics["deterministicMissionProbe"])
            probe = metrics["deterministicCurriculumProbe"]
            self.assertFalse(probe["trainingBudgetCharged"])
            self.assertEqual(
                metrics["deterministicFinalProbeSource"],
                "selected-checkpoint-reuse",
            )
            self.assertEqual(
                probe["actorExecution"],
                architecture["actorExecution"],
            )
            self.assertEqual(len(probe["episodes"]), 4)
            self.assertEqual(
                probe["actorInferenceCount"],
                sum(
                    (item["steps"] + 3) // 4
                    for item in probe["episodes"]
                ),
            )
            self.assertEqual(
                probe["actorHeldStepCount"],
                sum(item["steps"] for item in probe["episodes"])
                - probe["actorInferenceCount"],
            )
            self.assertTrue(all(
                item["actorInferenceCount"] == (item["steps"] + 3) // 4
                and item["actorHeldStepCount"]
                == item["steps"] - item["actorInferenceCount"]
                for item in probe["episodes"]
            ))
            self.assertEqual(
                {item["probeRepeat"] for item in probe["episodes"]},
                {0, 1},
            )
            self.assertTrue(all(
                "taskProgressRatio" in item["curriculumValidation"]
                and "directedPathEfficiency" in item["curriculumValidation"]
                for item in probe["episodes"]
            ))
            checkpoint = metrics["deterministicCheckpointSelection"]
            self.assertEqual(checkpoint["scope"], "curriculum-suite")
            self.assertEqual(
                [item["steps"] for item in checkpoint["candidates"]],
                [32, 64],
            )
            self.assertEqual(
                sum(int(item["selected"]) for item in checkpoint["candidates"]),
                1,
            )
            for steps in (32, 64):
                checkpoint_root = (
                    Path(directory) / "checkpoints" / f"{steps:08d}"
                )
                self.assertTrue((checkpoint_root / "model.pt").exists())
                self.assertTrue((checkpoint_root / "normalizer.json").exists())
                evaluation = json.loads(
                    (checkpoint_root / "evaluation.json").read_text()
                )
                self.assertEqual(evaluation["steps"], steps)
                self.assertEqual(
                    evaluation["probe"]["actorExecution"],
                    architecture["actorExecution"],
                )
                self.assertEqual(
                    len(evaluation["probe"]["episodes"]),
                    4,
                )

    def test_step_share_curriculum_corrects_for_unequal_episode_lengths(self):
        weights = np.asarray([0.35, 0.65], dtype=np.float64)
        rng = np.random.default_rng(17)
        completed = np.zeros(2, dtype=np.int64)
        episode_lengths = np.asarray([450, 900], dtype=np.int64)
        selections = []
        while int(completed.sum()) < 8192:
            selected = select_curriculum_index(weights, completed, rng, "step-share")
            selections.append(selected)
            completed[selected] += min(
                int(episode_lengths[selected]), 8192 - int(completed.sum())
            )
        actual = completed / completed.sum()
        self.assertLess(abs(float(actual[0]) - 0.35), 0.04)
        self.assertLess(abs(float(actual[1]) - 0.65), 0.04)
        self.assertGreater(selections.count(0), 1)
        checkpoint_only_weights = np.asarray(
            [1.0, 0.0], dtype=np.float64
        )
        checkpoint_only_counts = np.zeros(2, dtype=np.int64)
        self.assertEqual(
            {
                select_curriculum_index(
                    checkpoint_only_weights,
                    checkpoint_only_counts,
                    rng,
                    "step-share",
                )
                for _ in range(20)
            },
            {0},
        )
        with self.assertRaisesRegex(RuntimeError, "Unsupported curriculum sampling"):
            select_curriculum_index(weights, completed, rng, "unknown")

    def test_mission_progression_expands_one_continuous_task_prefix(self):
        model, compiled = compiled_assembly("baseline")
        scenario = json.loads((PROJECT / "scenarios" / "nominal.scenario.json").read_text())
        zero_command = {
            "frame": "world",
            "linearVelocityMps": [0.0, 0.0],
            "yawRateRadPerSec": 0.0,
        }
        task = {
            "version": 7,
            "id": "mission",
            "name": "Mission",
            "durationSeconds": 0.06,
            "controlHz": 50,
            "healthyHeight": [0.05, 0.8],
            "terminateOnFall": False,
            "motionCommandSchedule": [{"atSeconds": 0, "command": zero_command}],
            "missionPhases": [
                {"id": "approach", "name": "Approach", "atSeconds": 0, "intent": "operate", "requiredCapabilities": ["walking"]},
                {"id": "recover", "name": "Recover", "atSeconds": 0.02, "intent": "recover", "requiredCapabilities": ["self-righting"]},
                {"id": "stop", "name": "Stop", "atSeconds": 0.04, "intent": "stop", "requiredCapabilities": ["controlled-stop"]},
            ],
        }
        exact = {
            "id": "exact",
            "parameters": {"bodyMassScale": {"minimum": 1.0, "maximum": 1.0}},
        }
        randomized = {
            "id": "randomized",
            "parameters": {
                "bodyMassScale": {"minimum": 1.1, "maximum": 1.1},
                "actuatorDelayJitterSteps": {"minimum": 1, "maximum": 1},
            },
        }
        progression = [
            {
                "id": "approach-prefix",
                "throughPhase": "approach",
                "untilStep": 32,
                "domainProfile": exact,
                "domainProfileHash": "a" * 64,
            },
            {
                "id": "complete-mission",
                "throughPhase": "stop",
                "untilStep": 64,
                "domainProfile": randomized,
                "domainProfileHash": "b" * 64,
            },
        ]
        prior_root = PROJECT / "controllers" / "baseline-gait"
        prior_controller = json.loads(
            (prior_root / "controller.json").read_text()
        )
        self.assertEqual(mission_prefix_end_seconds(task, "approach"), 0.02)
        self.assertEqual(mission_prefix_end_seconds(task, "stop"), 0.06)
        causal_task = json.loads((PROJECT / "tasks" / "integrated-resilience-mission.task.json").read_text())
        self.assertEqual(
            mission_progression_episode_limit(causal_task, "recover"),
            {"episodeEndSeconds": 20.0, "episodeEndPhase": "recover"},
        )
        self.assertEqual(select_progression_index(progression, 0), 0)
        self.assertEqual(select_progression_index(progression, 32), 1)
        request = {
            "modelPath": str(model),
            "compiled": compiled,
            "task": task,
            "scenarios": [scenario],
            "progression": progression,
            "priorController": prior_controller,
            "priorControllerRoot": str(prior_root),
            "priorControllerHash": hash_directory(prior_root),
            "seed": 13,
            "training": {
                "totalSteps": 64,
                "rolloutSteps": 32,
                "epochs": 1,
                "minibatchSize": 16,
                "learningRate": 0.0003,
                "gamma": 0.99,
                "gaeLambda": 0.95,
                "clipRatio": 0.2,
                "entropyCoefficient": 0.01,
                "deterministicCheckpoint": {
                    "scope": "complete-mission",
                    "everySteps": 32,
                    "minimumSteps": 32,
                    "includeInitialProgramPolicy": True,
                },
                "programReference": {
                    "scope": "complete-mission-active-states",
                    "maximumSamples": 16,
                    "coefficient": 0.1,
                    "maximumAppliedResidualRms": 0.000001,
                },
            },
        }
        with tempfile.TemporaryDirectory() as directory:
            result = PPOTrainer(
                hidden_sizes=[16],
                action_transform={
                    "kind": "program-controller-residual",
                    "residualScale": 1.0,
                },
            ).train(request, Path(directory))
            metrics = json.loads((Path(directory) / "training-metrics.json").read_text())
            stages = metrics["missionProgression"]
            self.assertEqual(metrics["trainingMode"], "mission-progression")
            self.assertEqual(metrics["progressionSampling"], "sequential")
            self.assertIsNone(metrics["curriculumCoverage"])
            self.assertEqual(stages["approach-prefix"]["episodeEndSeconds"], 0.02)
            self.assertEqual(stages["complete-mission"]["episodeEndSeconds"], 0.06)
            self.assertEqual(stages["approach-prefix"]["observedEndStep"], 32)
            self.assertEqual(stages["complete-mission"]["observedStartStep"], 32)
            self.assertEqual(stages["approach-prefix"]["domainProfileId"], "exact")
            self.assertEqual(stages["complete-mission"]["domainProfileId"], "randomized")
            self.assertEqual(
                {sample["domainProfileId"] for sample in metrics["domainSamples"]},
                {"exact", "randomized"},
            )
            self.assertEqual(
                {
                    item["phase"]
                    for item in metrics["missionPhaseCoverage"].values()
                    if item["curriculum"] == "approach-prefix"
                },
                {"approach"},
            )
            self.assertEqual(
                {
                    item["phase"]
                    for item in metrics["missionPhaseCoverage"].values()
                    if item["curriculum"] == "complete-mission"
                },
                {"approach", "recover", "stop"},
            )
            outcomes = metrics["missionOutcomeCoverage"]
            self.assertEqual(
                {item["curriculum"] for item in outcomes.values()},
                {"approach-prefix", "complete-mission"},
            )
            self.assertEqual(
                sum(item["steps"] for item in outcomes.values()),
                64,
            )
            delay_coverage = metrics["actuatorDelayCoverage"]
            self.assertEqual(set(delay_coverage), {"0", "1"})
            self.assertEqual(
                sum(item["episodesStarted"] for item in delay_coverage.values()),
                len(metrics["domainSamples"]),
            )
            self.assertGreater(
                delay_coverage["1"]["completeMissionEpisodes"], 0
            )
            self.assertEqual(delay_coverage["1"]["activePolicyFraction"], 1.0)
            probe = metrics["deterministicMissionProbe"]
            self.assertEqual(probe["actionMode"], "deterministic-actor-mean")
            self.assertFalse(probe["trainingBudgetCharged"])
            self.assertEqual(
                metrics["deterministicFinalProbeSource"],
                "selected-checkpoint-reuse",
            )
            self.assertEqual(len(probe["episodes"]), 2)
            self.assertEqual(
                {
                    sample["curriculum"]
                    for sample in probe["episodes"]
                },
                {"approach-prefix", "complete-mission"},
            )
            self.assertEqual(
                {
                    sample["curriculum"]: sample["completeMissionStage"]
                    for sample in probe["episodes"]
                },
                {
                    "approach-prefix": False,
                    "complete-mission": True,
                },
            )
            self.assertEqual(
                {
                    item["curriculum"]
                    for item in probe["missionOutcomeCoverage"].values()
                },
                {"approach-prefix", "complete-mission"},
            )
            self.assertEqual(
                set(probe["actuatorDelayCoverage"]), {"0", "1"}
            )
            self.assertTrue(
                all(
                    sample["environmentSeed"] >= 30_000_000
                    and sample["globalStepStart"] is None
                    for sample in probe["episodes"]
                )
            )
            checkpoint = metrics["deterministicCheckpointSelection"]
            self.assertFalse(checkpoint["trainingBudgetCharged"])
            self.assertEqual(checkpoint["latestTrainedSteps"], 64)
            self.assertEqual(checkpoint["selectedSteps"], 0)
            self.assertTrue(
                checkpoint["selectedProgramEquivalentInitialPolicy"]
            )
            self.assertEqual(
                checkpoint["initialProgramPolicy"],
                {
                    "included": True,
                    "step": 0,
                    "semantics": "program-controller-plus-zero-residual",
                    "programController": "baseline-gait",
                    "controllerHash": hash_directory(prior_root),
                    "maximumAbsoluteRawActorMean": 0.0,
                },
            )
            self.assertEqual(
                [candidate["steps"] for candidate in checkpoint["candidates"]],
                [0, 32, 64],
            )
            self.assertEqual(
                checkpoint["candidates"][0]["maximumAbsoluteRawActorMean"],
                0.0,
            )
            self.assertEqual(
                checkpoint["programSafeSelection"],
                {
                    "baselineStep": 0,
                    "rule": "bilateral-complete-mission-dominance-over-program-step-0",
                    "localActorEvidenceCanPromote": False,
                },
            )
            self.assertTrue(
                checkpoint["candidates"][0][
                    "programSafeAgainstInitial"
                ]["eligible"]
            )
            self.assertTrue(
                all(
                    not candidate["programSafeAgainstInitial"]["eligible"]
                    for candidate in checkpoint["candidates"][1:]
                )
            )
            self.assertEqual(
                sum(int(candidate["selected"]) for candidate in checkpoint["candidates"]),
                1,
            )
            self.assertEqual(
                checkpoint["selectedRank"],
                next(
                    candidate["rank"]
                    for candidate in checkpoint["candidates"]
                    if candidate["selected"]
                ),
            )
            self.assertEqual(metrics["totalSteps"], 64)
            self.assertTrue(result["selectedProgramEquivalentInitialPolicy"])
            program_reference = metrics["programReference"]
            self.assertEqual(
                program_reference["distribution"],
                "step-0-program-complete-mission-active-states",
            )
            self.assertEqual(
                program_reference["target"],
                "zero-pre-transform-residual-action",
            )
            self.assertFalse(program_reference["trainingBudgetCharged"])
            self.assertGreater(
                program_reference["observedActiveStates"],
                0,
            )
            self.assertGreater(
                program_reference["retainedActiveStates"],
                0,
            )
            self.assertLessEqual(
                program_reference["retainedActiveStates"],
                16,
            )
            self.assertGreater(
                program_reference["rolledBackOptimizerSteps"],
                0,
            )
            self.assertLessEqual(
                program_reference[
                    "maximumObservedAppliedResidualRms"
                ],
                0.000001,
            )
            self.assertGreaterEqual(
                program_reference[
                    "maximumAttemptedAppliedResidualRms"
                ],
                program_reference[
                    "maximumObservedAppliedResidualRms"
                ],
            )
            self.assertEqual(
                result[
                    "programReferenceMaximumObservedAppliedResidualRms"
                ],
                program_reference[
                    "maximumObservedAppliedResidualRms"
                ],
            )

        interleaved_request = json.loads(json.dumps(request))
        interleaved_request["training"].pop("deterministicCheckpoint")
        interleaved_request["training"].pop("programReference")
        interleaved_request["training"]["progressionSampling"] = (
            "interleaved-step-share"
        )
        with tempfile.TemporaryDirectory() as directory:
            PPOTrainer(
                hidden_sizes=[16],
                action_transform={
                    "kind": "program-controller-residual",
                    "residualScale": 1.0,
                },
            ).train(
                interleaved_request, Path(directory)
            )
            metrics = json.loads(
                (Path(directory) / "training-metrics.json").read_text()
            )
            stages = metrics["missionProgression"]
            self.assertEqual(
                metrics["progressionSampling"], "interleaved-step-share"
            )
            self.assertEqual(
                {stage["quotaSteps"] for stage in stages.values()}, {32}
            )
            self.assertTrue(
                all(
                    stage["scheduledStartStep"] is None
                    and stage["scheduledUntilStep"] is None
                    and stage["observedStartStep"] < 32
                    for stage in stages.values()
                )
            )
            self.assertAlmostEqual(
                sum(stage["actualStepShare"] for stage in stages.values()),
                1.0,
            )


if __name__ == "__main__":
    unittest.main()
