from __future__ import annotations

import json
import gzip
import queue
import sys
import threading
import time
import uuid
from collections import deque
from pathlib import Path
from typing import Any

import mujoco
import numpy as np

from .controllers import (
    compiled_mujoco_runtime_context,
    load_policy_controller,
    load_program_controller,
)
from .environment import RobotEnvironment, controller_motion_reference
from .io import atomic_directory, hash_file, hash_json, write_json
from .simulation import read_controller_telemetry


PROTOCOL_VERSION = 1
TERMINAL_STATES = {"completed", "failed", "terminated"}


def _emit(message: dict[str, Any]) -> None:
    sys.stdout.write(
        json.dumps(message, separators=(",", ":"), ensure_ascii=False) + "\n"
    )
    sys.stdout.flush()


def _reader(commands: queue.Queue[dict[str, Any]]) -> None:
    for line in sys.stdin:
        try:
            value = json.loads(line)
            if not isinstance(value, dict):
                raise ValueError("command must be an object")
            commands.put(value)
        except Exception as error:  # pragma: no cover - malformed broker input
            commands.put({
                "version": PROTOCOL_VERSION,
                "id": "invalid-command",
                "kind": "invalid",
                "error": str(error),
            })


def _load_controller(request: dict[str, Any]) -> Any:
    definition = request["controller"]
    compiled = request["compiled"]
    model_path = Path(request["modelPath"])
    if definition["kind"] == "program":
        return load_program_controller(
            Path(request["controllerRoot"]),
            definition,
            compiled_mujoco_runtime_context(model_path, compiled),
        )
    return load_policy_controller(
        Path(request["projectDir"]),
        definition,
        compiled,
        request.get("policyResidualGateOverride"),
        model_path,
        request.get("policyCheckpoint"),
    )


class LiveRuntimeSession:
    def __init__(self, request: dict[str, Any]):
        self.request = request
        self.session_id = str(request.get("sessionId") or f"live-{uuid.uuid4().hex[:16]}")
        self.display_hz = float(request.get("displayHz", 30.0))
        if not 1.0 <= self.display_hz <= 120.0:
            raise RuntimeError("Live Studio displayHz must be within [1, 120]")
        self.status = "created"
        self.attempt = 1
        self.sequence = 0
        self.command_queue: queue.Queue[dict[str, Any]] = queue.Queue()
        self.controller = _load_controller(request)
        self.environment = RobotEnvironment(
            Path(request["modelPath"]),
            request["compiled"],
            request["task"],
            request["scenario"],
            int(request["seed"]),
        )
        self.authored_motion_command = self.environment.motion_command
        self.live_motion_command_override: np.ndarray | None = None
        # Install the live-only command seam on this Environment instance. The
        # ordinary evaluation/deployment Environment source and behavior stay
        # unchanged when Live Studio is not running.
        self.environment.motion_command = self._motion_command
        self.controller.reset(int(request["seed"]))
        self.observation = self.environment.reset()
        self.last_info: dict[str, Any] = {
            "motionCommand": self.environment.motion_command().tolist(),
            "measuredMotion": [0.0, 0.0, 0.0],
            "healthy": True,
        }
        self.event_cursor = 0
        self.last_display_step = -1
        self.pending_single_step = False
        self.wall_attempt_started_at = time.monotonic()
        self.compact_frames: list[dict[str, Any]] = []
        self.event_log: list[dict[str, Any]] = []
        self.command_log: list[dict[str, Any]] = []
        self.diagnostic_trace_enabled = bool(request.get("diagnosticTrace", False))
        maximum_trace_steps = max(
            1,
            round(float(request["task"]["controlHz"]) * 5.0),
        )
        self.diagnostic_trace: deque[dict[str, Any]] = deque(
            maxlen=maximum_trace_steps
        )
        self.finalized_path: str | None = None
        self.executed_steps = 0
        self.healthy_steps = 0
        self.cumulative_reward = 0.0
        self.minimum_base_height = float(self.environment.data.qpos[2])
        self.maximum_body_tilt = float(self.environment.body_tilt())
        self.maximum_planar_tracking_error = 0.0
        self.attempt_initial_xy = self.environment.data.qpos[:2].copy()

    def _motion_command(self, step_index: int | None = None) -> np.ndarray:
        if self.live_motion_command_override is not None:
            return self.live_motion_command_override.copy()
        return self.authored_motion_command(step_index)

    def _set_motion_command(self, command: list[float]) -> None:
        value = np.asarray(command, dtype=np.float64).reshape(-1)
        if value.shape != (3,) or not np.all(np.isfinite(value)):
            raise RuntimeError(
                "Live motion command must contain three finite values"
            )
        if (
            abs(float(value[0])) > 1.0
            or abs(float(value[1])) > 1.0
            or abs(float(value[2])) > 2.0
        ):
            raise RuntimeError("Live motion command exceeds simulation bounds")
        self.live_motion_command_override = value.copy()

    def _state(self, message: str | None = None) -> None:
        value: dict[str, Any] = {
            "version": PROTOCOL_VERSION,
            "kind": "state",
            "sessionId": self.session_id,
            "status": self.status,
            "attempt": self.attempt,
            "step": self.environment.step_index,
            "simulationTimeSeconds": float(self.environment.data.time),
        }
        if message is not None:
            value["message"] = message
        _emit(value)

    def _model(self) -> None:
        model = self.environment.model
        geoms = []
        for geom_id in range(model.ngeom):
            name = mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_GEOM, geom_id)
            geoms.append({
                "id": geom_id,
                "name": name or f"geom-{geom_id}",
                "type": int(model.geom_type[geom_id]),
                "size": np.asarray(model.geom_size[geom_id], dtype=np.float64).tolist(),
                "rgba": np.asarray(model.geom_rgba[geom_id], dtype=np.float64).tolist(),
            })
        _emit({
            "version": PROTOCOL_VERSION,
            "kind": "model",
            "sessionId": self.session_id,
            "project": self.request["project"],
            "subject": {
                "assembly": self.request["compiled"]["id"],
                "controller": self.request["controller"]["id"],
                "task": self.request["task"]["id"],
                "scenario": self.request["scenario"]["id"],
                "seed": int(self.request["seed"]),
            },
            "controlHz": float(self.request["task"]["controlHz"]),
            "displayHz": self.display_hz,
            "diagnosticTrace": self.diagnostic_trace_enabled,
            "horizonSeconds": float(self.environment.episode_end_seconds),
            "horizonSteps": int(self.environment.max_steps),
            "geoms": geoms,
        })

    def _events(self) -> None:
        events = self.environment.events
        while self.event_cursor < len(events):
            _emit({
                "version": PROTOCOL_VERSION,
                "kind": "event",
                "sessionId": self.session_id,
                "attempt": self.attempt,
                "event": events[self.event_cursor],
            })
            self.event_log.append({
                "attempt": self.attempt,
                **events[self.event_cursor],
            })
            self.event_cursor += 1

    def _frame(self, force: bool = False) -> None:
        control_hz = float(self.request["task"]["controlHz"])
        stride = max(1, round(control_hz / self.display_hz))
        step = self.environment.step_index
        if not force and step - self.last_display_step < stride:
            return
        # A Program may initialize finite telemetry only on its first act().
        # The reset pose is still a valid visual frame, but it must not weaken
        # the ordinary finite-JSON telemetry contract merely to populate it.
        telemetry = (
            {}
            if self.environment.step_index == 0
            else (read_controller_telemetry(self.controller) or {})
        )
        foot_forces = self.environment.foot_contact_forces()
        self.sequence += 1
        message = {
            "version": PROTOCOL_VERSION,
            "kind": "frame",
            "sessionId": self.session_id,
            "status": self.status,
            "attempt": self.attempt,
            "sequence": self.sequence,
            "step": step,
            "time": float(self.environment.data.time),
            "qpos": self.environment.data.qpos.tolist(),
            "qvel": self.environment.data.qvel.tolist(),
            "motionCommand": np.asarray(
                self.last_info.get("motionCommand", self.environment.motion_command()),
                dtype=np.float64,
            ).tolist(),
            "measuredMotion": np.asarray(
                self.last_info.get("measuredMotion", [0.0, 0.0, 0.0]),
                dtype=np.float64,
            ).tolist(),
            "healthy": bool(self.last_info.get("healthy", True)),
            "controllerPhase": telemetry.get("phase"),
            "controllerMode": telemetry.get("mode"),
            "footContactForce": None if foot_forces is None else foot_forces.tolist(),
            "geomPositions": self.environment.data.geom_xpos.tolist(),
            "geomMatrices": self.environment.data.geom_xmat.tolist(),
            "coalescedPhysicsSteps": max(0, step - self.last_display_step - 1),
        }
        _emit(message)
        compact = {
            "attempt": self.attempt,
            "sequence": self.sequence,
            "step": step,
            "time": round(float(self.environment.data.time), 7),
            "qpos": np.round(self.environment.data.qpos, 7).tolist(),
            "qvel": np.round(self.environment.data.qvel, 7).tolist(),
            "motionCommand": np.round(np.asarray(message["motionCommand"]), 7).tolist(),
            "measuredMotion": np.round(np.asarray(message["measuredMotion"]), 7).tolist(),
            "healthy": message["healthy"],
            "controllerPhase": message["controllerPhase"],
            "controllerMode": message["controllerMode"],
            "footContactForce": (
                None
                if foot_forces is None
                else np.round(foot_forces, 5).tolist()
            ),
            "geomPositions": np.round(self.environment.data.geom_xpos, 7).tolist(),
            "geomMatrices": np.round(self.environment.data.geom_xmat, 7).tolist(),
        }
        if (
            self.compact_frames
            and self.compact_frames[-1]["attempt"] == self.attempt
            and self.compact_frames[-1]["step"] == step
        ):
            self.compact_frames[-1] = compact
        else:
            self.compact_frames.append(compact)
        self.last_display_step = step

    def _receipt(
        self,
        command: dict[str, Any],
        accepted: bool,
        reason: str | None = None,
    ) -> None:
        value = self._receipt_value(command, accepted, reason)
        self.command_log.append(dict(value))
        _emit(value)

    def _receipt_value(
        self,
        command: dict[str, Any],
        accepted: bool,
        reason: str | None = None,
    ) -> dict[str, Any]:
        value: dict[str, Any] = {
            "version": PROTOCOL_VERSION,
            "kind": "receipt",
            "commandId": str(command.get("id", "invalid-command")),
            "command": str(command.get("kind", "invalid")),
            "request": dict(command),
            "accepted": accepted,
            "status": self.status,
            "attempt": self.attempt,
            "step": self.environment.step_index,
            "simulationTimeSeconds": float(self.environment.data.time),
        }
        if reason is not None:
            value["reason"] = reason
        return value

    def _finalize(self, command: dict[str, Any]) -> dict[str, Any]:
        if self.status == "running":
            raise RuntimeError("pause or complete the session before finalizing")
        if self.finalized_path is not None:
            self._receipt(command, True)
            return {"path": self.finalized_path, "cached": True}
        root = Path(self.request["liveSessionRoot"])
        target = root / self.session_id
        finalize_receipt = self._receipt_value(command, True)
        self.command_log.append(dict(finalize_receipt))
        recipe = {
            "version": 1,
            "kind": "mujica-live-session-recipe",
            "sessionId": self.session_id,
            "runtimeVersion": self.request["runtimeVersion"],
            "runtimeSourceHash": self.request["runtimeSourceHash"],
            "evaluatorSourceHash": self.request["evaluatorSourceHash"],
            "assemblyHash": self.request["compiled"]["assemblyHash"],
            "modelHash": self.request["compiled"]["modelHash"],
            "controllerHash": self.request["controllerHash"],
            "assembly": self.request["compiled"]["id"],
            "controller": self.request["controller"],
            "task": self.request["task"],
            "scenario": self.request["scenario"],
            "objective": self.request["objective"],
            "seed": int(self.request["seed"]),
            "mujocoVersion": mujoco.__version__,
            "displayHz": self.display_hz,
            "storageProfile": (
                "compact-with-diagnostic-window"
                if self.diagnostic_trace_enabled
                else "compact"
            ),
        }
        summary = {
            "version": 1,
            "kind": "mujica-live-session-summary",
            "sessionId": self.session_id,
            "status": self.status,
            "attempts": self.attempt,
            "finalAttempt": self.attempt,
            "steps": self.environment.step_index,
            "durationSeconds": float(self.environment.data.time),
            "healthy": bool(self.last_info.get("healthy", True)),
            "finalBasePosition": self.environment.data.qpos[:3].tolist(),
            "compactFrameCount": len(self.compact_frames),
            "eventCount": len(self.event_log),
            "commandReceiptCount": len(self.command_log),
            "diagnosticTraceSteps": len(self.diagnostic_trace),
            "provisionalMetrics": {
                "scope": "all-executed-attempts-except-final-displacement",
                "executedSteps": self.executed_steps,
                "healthyFraction": (
                    float(self.healthy_steps / self.executed_steps)
                    if self.executed_steps > 0
                    else 1.0
                ),
                "cumulativeRuntimeReward": self.cumulative_reward,
                "minimumBaseHeightM": self.minimum_base_height,
                "maximumBodyTiltRad": self.maximum_body_tilt,
                "maximumPlanarTrackingErrorMps": (
                    self.maximum_planar_tracking_error
                ),
                "finalAttemptDisplacementXYM": (
                    self.environment.data.qpos[:2] - self.attempt_initial_xy
                ).tolist(),
            },
            "score": None,
            "scoreStatus": "not-evaluated-live-session",
            "authority": {
                "judgeAuthority": False,
                "promotionAuthority": False,
                "hardwareAuthority": False,
            },
        }

        def writer(directory: Path) -> None:
            write_json(directory / "recipe.json", recipe)
            write_json(directory / "summary.json", summary)
            with (directory / "compact-replay.ndjson").open("w") as stream:
                for frame in self.compact_frames:
                    stream.write(json.dumps(frame, separators=(",", ":")) + "\n")
            with (directory / "events.ndjson").open("w") as stream:
                for event in self.event_log:
                    stream.write(json.dumps(event, separators=(",", ":")) + "\n")
            with (directory / "commands.ndjson").open("w") as stream:
                for receipt in self.command_log:
                    stream.write(json.dumps(receipt, separators=(",", ":")) + "\n")
            if self.diagnostic_trace_enabled:
                with gzip.open(
                    directory / "diagnostic-trace.ndjson.gz",
                    "wt",
                    encoding="utf8",
                    compresslevel=1,
                ) as stream:
                    for row in self.diagnostic_trace:
                        stream.write(json.dumps(row, separators=(",", ":")) + "\n")
            files = {
                path.name: hash_file(path)
                for path in directory.iterdir()
                if path.is_file() and path.name != "manifest.json"
            }
            write_json(directory / "manifest.json", {
                "version": 1,
                "kind": "mujica-live-session",
                "id": self.session_id,
                "completed": True,
                "recipeHash": hash_json(recipe),
                "summaryHash": hash_json(summary),
                "files": files,
            })

        if target.exists():
            self.command_log.pop()
            raise RuntimeError(f"Live session artifact already exists: {target}")
        try:
            atomic_directory(target, writer)
        except Exception:
            self.command_log.pop()
            raise
        self.finalized_path = str(target)
        _emit(finalize_receipt)
        total_bytes = sum(
            path.stat().st_size for path in target.iterdir() if path.is_file()
        )
        event = {
            "type": "studio.session-finalized",
            "time": float(self.environment.data.time),
            "step": self.environment.step_index,
            "artifactPath": str(target),
            "storageProfile": recipe["storageProfile"],
            "logicalBytes": total_bytes,
        }
        self.environment.events.append(event)
        self._events()
        return {"path": str(target), "cached": False, "logicalBytes": total_bytes}

    def _reset(self) -> None:
        self.attempt += 1
        self.controller.reset(int(self.request["seed"]))
        self.live_motion_command_override = None
        self.observation = self.environment.reset()
        self.last_info = {
            "motionCommand": self.environment.motion_command().tolist(),
            "measuredMotion": [0.0, 0.0, 0.0],
            "healthy": True,
        }
        self.event_cursor = 0
        self.last_display_step = -1
        self.pending_single_step = False
        self.status = "paused"
        self.wall_attempt_started_at = time.monotonic()
        self.attempt_initial_xy = self.environment.data.qpos[:2].copy()

    def _disturbance(self, command: dict[str, Any]) -> None:
        direction = np.asarray(command["directionXY"], dtype=np.float64)
        direction /= float(np.linalg.norm(direction))
        now = float(self.environment.data.time)
        self.environment.external_push = {
            "trigger": {"kind": "time", "timeSeconds": now},
            "timeSeconds": now,
            "durationSeconds": float(command["durationSeconds"]),
            "forceNewton": float(command["forceNewton"]),
            "directionXY": direction.tolist(),
        }
        self.environment.external_push_started_at_seconds = None
        self.environment.external_push_trigger_timed_out = False
        self.environment.external_push_trigger_state = None
        self.environment.events.append({
            "type": "studio.disturbance-requested",
            "time": now,
            "step": self.environment.step_index,
            "commandId": command["id"],
            "forceNewton": float(command["forceNewton"]),
            "directionXY": direction.tolist(),
            "durationSeconds": float(command["durationSeconds"]),
        })

    def _handle(self, command: dict[str, Any]) -> None:
        kind = command.get("kind")
        if self.status in TERMINAL_STATES and kind not in ("reset", "terminate", "finalize"):
            self._receipt(command, False, f"session is {self.status}")
            return
        try:
            if kind == "resume":
                self.status = "running"
                self.pending_single_step = False
                self.wall_attempt_started_at = (
                    time.monotonic() - float(self.environment.data.time)
                )
            elif kind == "pause":
                self.status = "paused"
                self.pending_single_step = False
            elif kind == "step":
                self.status = "paused"
                self.pending_single_step = True
            elif kind == "reset":
                self._reset()
            elif kind == "terminate":
                self.status = "terminated"
                self.pending_single_step = False
            elif kind == "finalize":
                self._finalize(command)
            elif kind == "motion-command":
                self._set_motion_command(command["value"])
                self.last_info["motionCommand"] = (
                    self.environment.motion_command().copy()
                )
                self.environment.events.append({
                    "type": "studio.motion-command-applied",
                    "time": float(self.environment.data.time),
                    "step": self.environment.step_index,
                    "commandId": command["id"],
                    "motionCommand": self.environment.motion_command().tolist(),
                })
                self.observation = self.environment.observation()
            elif kind == "disturbance":
                self._disturbance(command)
            else:
                raise RuntimeError(f"unsupported command '{kind}'")
            if kind != "finalize":
                self._receipt(command, True)
            self._state()
            self._events()
            self._frame(force=True)
        except Exception as error:
            self._receipt(command, False, str(error))

    def _step(self) -> None:
        runtime_state_provider = getattr(self.controller, "set_runtime_state", None)
        if runtime_state_provider is not None:
            runtime_state_provider(self.environment.runtime_state())
        action = self.controller.act(
            {name: values.copy() for name, values in self.observation.items()},
            float(self.environment.data.time),
        )
        telemetry = read_controller_telemetry(self.controller)
        result = self.environment.step(
            action,
            motion_reference=controller_motion_reference(telemetry),
        )
        self.observation = result.observation
        self.last_info = result.info
        self.executed_steps += 1
        self.healthy_steps += int(bool(result.info["healthy"]))
        self.cumulative_reward += float(result.reward)
        self.minimum_base_height = min(
            self.minimum_base_height,
            float(result.info["height"]),
        )
        self.maximum_body_tilt = max(
            self.maximum_body_tilt,
            float(result.info["bodyTiltRad"]),
        )
        self.maximum_planar_tracking_error = max(
            self.maximum_planar_tracking_error,
            float(result.info["planarVelocityError"]),
        )
        if self.diagnostic_trace_enabled:
            self.diagnostic_trace.append({
                "attempt": self.attempt,
                "step": self.environment.step_index,
                "time": float(self.environment.data.time),
                "qpos": self.environment.data.qpos.tolist(),
                "qvel": self.environment.data.qvel.tolist(),
                "action": np.asarray(result.info["appliedAction"]).tolist(),
                "motionCommand": np.asarray(result.info["motionCommand"]).tolist(),
                "measuredMotion": np.asarray(result.info["measuredMotion"]).tolist(),
                "controllerTelemetry": read_controller_telemetry(self.controller),
                "healthy": bool(result.info["healthy"]),
            })
        self._events()
        self._frame()
        if result.terminated or result.truncated:
            self.status = "completed"
            self._state()
            self._frame(force=True)

    def run(self) -> None:
        threading.Thread(
            target=_reader,
            args=(self.command_queue,),
            name="mujica-live-command-reader",
            daemon=True,
        ).start()
        self._model()
        self.status = "ready"
        self._state()
        self._events()
        self._frame(force=True)
        while self.status != "terminated":
            while True:
                try:
                    self._handle(self.command_queue.get_nowait())
                except queue.Empty:
                    break
            if self.status == "running" or self.pending_single_step:
                single_step = self.pending_single_step
                self.pending_single_step = False
                self._step()
                if single_step and self.status not in TERMINAL_STATES:
                    self.status = "paused"
                    self._state()
                    self._frame(force=True)
                if self.status == "running":
                    target = (
                        self.wall_attempt_started_at
                        + float(self.environment.data.time)
                    )
                    remaining = target - time.monotonic()
                    if remaining > 0.0002:
                        time.sleep(min(remaining, 0.01))
            else:
                try:
                    self._handle(self.command_queue.get(timeout=0.1))
                except queue.Empty:
                    pass


def run_live_session(request: dict[str, Any]) -> None:
    try:
        LiveRuntimeSession(request).run()
    except Exception as error:
        _emit({
            "version": PROTOCOL_VERSION,
            "kind": "state",
            "sessionId": str(request.get("sessionId", "unknown")),
            "status": "failed",
            "attempt": 0,
            "step": 0,
            "simulationTimeSeconds": 0.0,
            "message": str(error),
        })
        raise
