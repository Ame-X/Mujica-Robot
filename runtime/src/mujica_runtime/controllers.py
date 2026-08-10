from __future__ import annotations

import importlib.util
import hashlib
import json
import re
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

import numpy as np
import torch

from .io import hash_directory, hash_file, hash_json


POLICY_WARMUP_PASSES = 2


class Controller(Protocol):
    def reset(self, seed: int) -> None: ...
    def act(self, observation: dict[str, np.ndarray], time_seconds: float) -> np.ndarray: ...
    # Program Controllers may also expose telemetry() -> dict[str, Any].
    # A Program used by a parameter-residual Policy must additionally expose
    # set_policy_parameter_residual(dict[str, float]).  The Runtime discovers
    # both optional interfaces dynamically and fails closed when a declared
    # parameter surface is absent.
    # The Runtime discovers it dynamically so existing Controllers and frozen
    # Policy adapters keep the same action ABI.


def _positive_schedule_integer(value: Any, name: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        raise RuntimeError(f"Controller execution {name} must be a positive integer")
    if value > 1_000_000:
        raise RuntimeError(f"Controller execution {name} exceeds 1000000")
    return value


def _schedule_stages(execution: Any) -> list[dict[str, Any]]:
    if not isinstance(execution, dict):
        raise RuntimeError("Controller execution must be an object")
    if set(execution) != {"kind", "stages"}:
        raise RuntimeError("Controller execution contains unsupported fields")
    if execution.get("kind") != "deterministic-multi-rate-v1":
        raise RuntimeError(
            "Unsupported Controller execution kind "
            f"'{execution.get('kind')}'"
        )
    raw_stages = execution.get("stages")
    if (
        not isinstance(raw_stages, list)
        or not raw_stages
        or len(raw_stages) > 16
    ):
        raise RuntimeError("Controller execution requires 1 to 16 stages")
    stages: list[dict[str, Any]] = []
    identifiers: set[str] = set()
    for raw_stage in raw_stages:
        if not isinstance(raw_stage, dict) or set(raw_stage) != {
            "id",
            "periodSteps",
            "phaseSteps",
        }:
            raise RuntimeError(
                "Controller execution stage must contain only id, "
                "periodSteps, and phaseSteps"
            )
        identifier = raw_stage["id"]
        if (
            not isinstance(identifier, str)
            or re.fullmatch(r"[a-z0-9][a-z0-9-]*", identifier) is None
        ):
            raise RuntimeError(
                "Controller execution stage id must be kebab-case"
            )
        if identifier in identifiers:
            raise RuntimeError(
                f"Controller execution stage id '{identifier}' is duplicated"
            )
        identifiers.add(identifier)
        period_steps = _positive_schedule_integer(
            raw_stage["periodSteps"],
            f"stage '{identifier}' periodSteps",
        )
        phase_steps = raw_stage["phaseSteps"]
        if (
            isinstance(phase_steps, bool)
            or not isinstance(phase_steps, int)
            or phase_steps < 0
            or phase_steps >= period_steps
        ):
            raise RuntimeError(
                f"Controller execution stage '{identifier}' phaseSteps "
                "must be a non-negative integer smaller than periodSteps"
            )
        stages.append({
            "id": identifier,
            "periodSteps": period_steps,
            "phaseSteps": phase_steps,
        })
    return stages


def policy_actor_execution_contract(execution: Any) -> dict[str, Any]:
    if execution is None:
        return {
            "kind": "deterministic-actor-hold-v1",
            "periodSteps": 1,
            "phaseSteps": 0,
            "hold": "zero-order-hold",
        }
    if not isinstance(execution, dict) or set(execution) != {
        "kind",
        "periodSteps",
        "phaseSteps",
        "hold",
    }:
        raise RuntimeError(
            "Policy actor execution must contain only kind, periodSteps, "
            "phaseSteps, and hold"
        )
    if execution.get("kind") != "deterministic-actor-hold-v1":
        raise RuntimeError(
            "Unsupported Policy actor execution kind "
            f"'{execution.get('kind')}'"
        )
    period_steps = _positive_schedule_integer(
        execution.get("periodSteps"),
        "Policy actor periodSteps",
    )
    if execution.get("phaseSteps") != 0:
        raise RuntimeError(
            "Policy actor phaseSteps must be zero so reset has an Action"
        )
    if execution.get("hold") != "zero-order-hold":
        raise RuntimeError(
            "Policy actor execution supports only zero-order-hold"
        )
    return {
        "kind": "deterministic-actor-hold-v1",
        "periodSteps": period_steps,
        "phaseSteps": 0,
        "hold": "zero-order-hold",
    }


class DeterministicMultiRateController:
    """Runtime-owned integer-step scheduler around one Program Controller.

    The wrapped Controller receives due stage callbacks in manifest order and
    still returns one Action on every actuator callback. Scheduling depends
    only on the callback count since reset; host time never changes behavior.
    """

    def __init__(self, implementation: Any, execution: dict[str, Any]):
        if not hasattr(implementation, "update_stage"):
            raise RuntimeError(
                "Scheduled Program controller must provide "
                "update_stage(stage_id, observation, time_seconds, tick)"
            )
        self._implementation = implementation
        self._stages = _schedule_stages(execution)
        self._step = 0
        self._last_completed_step = -1
        self._last_due_stages: list[str] = []
        self._invocation_counts = {
            stage["id"]: 0 for stage in self._stages
        }
        self._stage_durations_ns: dict[str, list[int]] = {
            stage["id"]: [] for stage in self._stages
        }

    def __getattr__(self, name: str) -> Any:
        return getattr(self._implementation, name)

    def reset(self, seed: int) -> None:
        self._implementation.reset(seed)
        self._step = 0
        self._last_completed_step = -1
        self._last_due_stages = []
        for identifier in self._invocation_counts:
            self._invocation_counts[identifier] = 0
            self._stage_durations_ns[identifier] = []

    def act(
        self,
        observation: dict[str, np.ndarray],
        time_seconds: float,
    ) -> np.ndarray:
        snapshot: dict[str, np.ndarray] = {}
        for name, values in observation.items():
            frozen = np.array(values, copy=True)
            frozen.setflags(write=False)
            snapshot[name] = frozen
        due_stages = [
            stage
            for stage in self._stages
            if self._step >= stage["phaseSteps"]
            and (
                self._step - stage["phaseSteps"]
            ) % stage["periodSteps"] == 0
        ]
        due_ids = [stage["id"] for stage in due_stages]
        for stage in due_stages:
            tick = {
                "version": 1,
                "kind": "deterministic-multi-rate-v1",
                "step": self._step,
                "stage": stage["id"],
                "periodSteps": stage["periodSteps"],
                "phaseSteps": stage["phaseSteps"],
                "invocation": self._invocation_counts[stage["id"]],
                "dueStages": due_ids.copy(),
            }
            started_ns = time.perf_counter_ns()
            self._implementation.update_stage(
                stage["id"],
                snapshot,
                float(time_seconds),
                tick,
            )
            self._stage_durations_ns[stage["id"]].append(
                time.perf_counter_ns() - started_ns
            )
            self._invocation_counts[stage["id"]] += 1
        action = self._implementation.act(snapshot, float(time_seconds))
        self._last_completed_step = self._step
        self._last_due_stages = due_ids
        self._step += 1
        return action

    def telemetry(self) -> dict[str, Any]:
        provider = getattr(self._implementation, "telemetry", None)
        telemetry = provider() if provider is not None else {}
        if not isinstance(telemetry, dict):
            raise RuntimeError("Controller telemetry() must return an object")
        if "runtimeSchedule" in telemetry:
            raise RuntimeError(
                "Controller telemetry key 'runtimeSchedule' is Runtime-owned"
            )
        return {
            **telemetry,
            "runtimeSchedule": {
                "kind": "deterministic-multi-rate-v1",
                "completedStep": self._last_completed_step,
                "nextStep": self._step,
                "dueStages": self._last_due_stages.copy(),
                "stages": [
                    {
                        **stage,
                        "invocationCount": self._invocation_counts[
                            stage["id"]
                        ],
                    }
                    for stage in self._stages
                ],
            },
        }

    def runtime_schedule_timing(self) -> dict[str, Any]:
        return {
            "kind": "deterministic-multi-rate-v1",
            "stages": [
                {
                    **stage,
                    "durationsNs": self._stage_durations_ns[
                        stage["id"]
                    ].copy(),
                }
                for stage in self._stages
            ],
        }


def load_python_module(path: Path, name: str, package_root: Path | None = None):
    spec = importlib.util.spec_from_file_location(
        name,
        path,
        submodule_search_locations=[str(package_root)] if package_root is not None else None,
    )
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Cannot load Python module: {path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    try:
        spec.loader.exec_module(module)
    except Exception:
        sys.modules.pop(name, None)
        raise
    return module


def compiled_mujoco_runtime_context(
    model_path: Path,
    compiled: dict[str, Any],
) -> dict[str, Any]:
    """Build the frozen, JSON-shaped model facts available to opted-in Controllers."""

    return {
        "kind": "compiled-mujoco-v1",
        "modelPath": str(model_path.resolve()),
        "assembly": {
            "id": compiled["id"],
            "assemblyHash": compiled["assemblyHash"],
            "executionHash": compiled["executionHash"],
            "modelHash": compiled["modelHash"],
            "plantHash": compiled["plantHash"],
            "baseId": compiled["baseId"],
            "baseHash": compiled["baseHash"],
        },
        "morphology": json.loads(json.dumps(compiled.get("morphology", {}))),
        "designProvenance": json.loads(
            json.dumps(compiled.get("designProvenance", {}))
        ),
        "components": json.loads(json.dumps(compiled.get("components", []))),
        "observationContract": json.loads(
            json.dumps(compiled["observationContract"])
        ),
        "actionContract": json.loads(json.dumps(compiled["actionContract"])),
    }


def load_program_controller(
    root: Path,
    definition: dict[str, Any],
    runtime_context: dict[str, Any] | None = None,
) -> Controller:
    entry = (root / definition["entry"]).resolve()
    if root.resolve() not in entry.parents:
        raise RuntimeError("Controller entry escapes package")
    package_key = hashlib.sha256(str(root.resolve()).encode()).hexdigest()[:12]
    module = load_python_module(
        entry,
        f"mujica_controller_{definition['id'].replace('-', '_')}_{package_key}",
        root.resolve(),
    )
    required_context = definition.get("interface", {}).get("runtimeContext")
    if required_context is not None:
        if (
            runtime_context is None
            or runtime_context.get("kind") != required_context
        ):
            raise RuntimeError(
                "Program controller "
                f"'{definition['id']}' requires Runtime context "
                f"'{required_context}'"
            )
        controller = module.create_controller(
            dict(definition.get("config", {})),
            json.loads(json.dumps(runtime_context)),
        )
    else:
        controller = module.create_controller(dict(definition.get("config", {})))
    if not hasattr(controller, "reset") or not hasattr(controller, "act"):
        raise RuntimeError("Program controller must provide reset(seed) and act(observation, time_seconds)")
    execution = definition.get("execution")
    if execution is not None:
        controller = DeterministicMultiRateController(controller, execution)
    return controller


class PolicyNetwork(torch.nn.Module):
    def __init__(self, observation_size: int, action_size: int, hidden_sizes: list[int]):
        super().__init__()
        layers: list[torch.nn.Module] = []
        size = observation_size
        for hidden in hidden_sizes:
            layers.extend([torch.nn.Linear(size, hidden), torch.nn.Tanh()])
            size = hidden
        self.body = torch.nn.Sequential(*layers)
        self.actor = torch.nn.Linear(size, action_size)
        self.critic = torch.nn.Linear(size, 1)
        self.log_std = torch.nn.Parameter(torch.full((action_size,), -0.5))

    def forward(self, observation: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        latent = self.body(observation)
        return self.actor(latent), self.critic(latent).squeeze(-1), self.log_std.expand(observation.shape[:-1] + self.log_std.shape)


class HistoryPolicyNetwork(torch.nn.Module):
    def __init__(self, observation_size: int, action_size: int, hidden_sizes: list[int], history: dict[str, Any]):
        super().__init__()
        if "channels" in history:
            self.history_channels = [
                (int(channel["start"]), int(channel["steps"]), int(channel["size"]))
                for channel in history["channels"]
            ]
        else:
            steps = int(history["steps"])
            history_action_size = int(history["actionSize"])
            self.history_channels = [
                (int(history["commandStart"]), steps, history_action_size),
                (int(history["appliedStart"]), steps, history_action_size),
            ]
        history_steps = {steps for _, steps, _ in self.history_channels}
        if len(history_steps) != 1:
            raise RuntimeError("History encoder channels must use one shared bounded window")
        self.steps = next(iter(history_steps))
        occupied = {
            index
            for start, steps, size in self.history_channels
            for index in range(start, start + steps * size)
        }
        self.register_buffer("current_indices", torch.tensor([index for index in range(observation_size) if index not in occupied], dtype=torch.long), persistent=False)
        recurrent_size = int(history["recurrentSize"])
        self.history_encoder = torch.nn.GRU(
            sum(size for _, _, size in self.history_channels),
            recurrent_size,
            batch_first=True,
        )
        layers: list[torch.nn.Module] = []; size = len(self.current_indices) + recurrent_size
        for hidden in hidden_sizes:
            layers.extend([torch.nn.Linear(size, hidden), torch.nn.Tanh()]); size = hidden
        self.body = torch.nn.Sequential(*layers)
        self.actor = torch.nn.Linear(size, action_size); self.critic = torch.nn.Linear(size, 1)
        self.log_std = torch.nn.Parameter(torch.full((action_size,), -0.5))

    def forward(self, observation: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        sequence = torch.cat([
            observation[..., start:start + steps * size].reshape(
                *observation.shape[:-1],
                steps,
                size,
            )
            for start, steps, size in self.history_channels
        ], dim=-1)
        _, hidden = self.history_encoder(sequence)
        current = observation.index_select(-1, self.current_indices)
        latent = self.body(torch.cat([current, hidden[-1]], dim=-1))
        return self.actor(latent), self.critic(latent).squeeze(-1), self.log_std.expand(observation.shape[:-1] + self.log_std.shape)


class CommandMixturePolicyNetwork(torch.nn.Module):
    """Command-routed actor experts with a shared whole-state critic.

    Routing is analytic and continuous: forward, reverse, lateral, and yaw
    magnitudes form normalized mixture weights. Atomic commands therefore
    update one expert, while genuinely combined commands blend experts without
    introducing a learned gate that can collapse or ignore the Task contract.
    """

    def __init__(
        self,
        observation_size: int,
        action_size: int,
        hidden_sizes: list[int],
        command_mixture: dict[str, Any],
    ):
        super().__init__()
        expert_names = list(command_mixture["experts"])
        if expert_names != ["forward", "reverse", "lateral", "yaw"]:
            raise RuntimeError(
                "Command mixture experts must be forward, reverse, lateral, yaw"
            )
        self.command_start = int(command_mixture["commandStart"])
        self.command_size = int(command_mixture["commandSize"])
        if self.command_size != 3:
            raise RuntimeError("Command mixture requires one planar/yaw vector")
        if (
            self.command_start < 0
            or self.command_start + self.command_size > observation_size
        ):
            raise RuntimeError("Command mixture slice escapes Observation ABI")
        self.experts = torch.nn.ModuleList([
            self._actor(observation_size, action_size, hidden_sizes)
            for _ in expert_names
        ])
        critic_layers: list[torch.nn.Module] = []
        size = observation_size
        for hidden in hidden_sizes:
            critic_layers.extend([
                torch.nn.Linear(size, hidden),
                torch.nn.Tanh(),
            ])
            size = hidden
        self.critic_body = torch.nn.Sequential(*critic_layers)
        self.critic = torch.nn.Linear(size, 1)
        self.log_std = torch.nn.Parameter(
            torch.full((action_size,), -0.5)
        )

    @staticmethod
    def _actor(
        observation_size: int,
        action_size: int,
        hidden_sizes: list[int],
    ) -> torch.nn.Sequential:
        layers: list[torch.nn.Module] = []
        size = observation_size
        for hidden in hidden_sizes:
            layers.extend([
                torch.nn.Linear(size, hidden),
                torch.nn.Tanh(),
            ])
            size = hidden
        layers.append(torch.nn.Linear(size, action_size))
        return torch.nn.Sequential(*layers)

    def routing_weights(self, observation: torch.Tensor) -> torch.Tensor:
        command = observation[
            ..., self.command_start : self.command_start + self.command_size
        ]
        magnitudes = torch.stack([
            torch.relu(command[..., 0]),
            torch.relu(-command[..., 0]),
            torch.abs(command[..., 1]),
            torch.abs(command[..., 2]),
        ], dim=-1)
        total = magnitudes.sum(dim=-1, keepdim=True)
        return torch.where(
            total > 1e-12,
            magnitudes / torch.clamp(total, min=1e-12),
            torch.zeros_like(magnitudes),
        )

    def zero_actor_output(self) -> None:
        for expert in self.experts:
            output = expert[-1]
            if not isinstance(output, torch.nn.Linear):
                raise RuntimeError("Command mixture expert has no linear output")
            torch.nn.init.zeros_(output.weight)
            torch.nn.init.zeros_(output.bias)

    def forward(
        self,
        observation: torch.Tensor,
    ) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        weights = self.routing_weights(observation)
        expert_actions = torch.stack(
            [expert(observation) for expert in self.experts],
            dim=-2,
        )
        actor = torch.sum(expert_actions * weights.unsqueeze(-1), dim=-2)
        critic_latent = self.critic_body(observation)
        return (
            actor,
            self.critic(critic_latent).squeeze(-1),
            self.log_std.expand(
                observation.shape[:-1] + self.log_std.shape
            ),
        )


def zero_policy_actor_output(network: torch.nn.Module) -> None:
    zero_actor = getattr(network, "zero_actor_output", None)
    if callable(zero_actor):
        zero_actor()
        return
    actor = getattr(network, "actor", None)
    if not isinstance(actor, torch.nn.Linear):
        raise RuntimeError("Policy network has no zeroable actor output")
    torch.nn.init.zeros_(actor.weight)
    torch.nn.init.zeros_(actor.bias)


def create_policy_network(architecture: dict[str, Any]) -> torch.nn.Module:
    if architecture.get("kind") == "history-gru-actor-critic":
        return HistoryPolicyNetwork(architecture["observationSize"], architecture["actionSize"], architecture["hiddenSizes"], architecture["history"])
    if architecture.get("kind") == "command-mixture-actor-critic":
        return CommandMixturePolicyNetwork(
            architecture["observationSize"],
            architecture["actionSize"],
            architecture["hiddenSizes"],
            architecture["commandMixture"],
        )
    return PolicyNetwork(architecture["observationSize"], architecture["actionSize"], architecture["hiddenSizes"])


def program_policy_feature_contract(
    raw_contract: Any,
    physical_observation_size: int,
) -> dict[str, Any] | None:
    """Validate causal Program-derived Policy inputs separately from sensors.

    These features are frozen Policy inputs, not Robot Observation channels.
    Their source is the Program telemetry produced by the previous control
    step, so deployment and Training share one explicit causal boundary.
    """
    if raw_contract is None:
        return None
    if (
        not isinstance(raw_contract, dict)
        or set(raw_contract) != {
            "kind",
            "physicalObservationSize",
            "features",
        }
        or raw_contract.get("kind")
        != "compiled-plus-causal-program-features-v1"
        or raw_contract.get("physicalObservationSize")
        != physical_observation_size
    ):
        raise RuntimeError("Policy Program feature contract is malformed")
    raw_features = raw_contract.get("features")
    if (
        not isinstance(raw_features, list)
        or not raw_features
        or len(raw_features) > 32
    ):
        raise RuntimeError(
            "Policy Program feature contract requires 1 to 32 features"
        )
    names: set[str] = set()
    features: list[dict[str, Any]] = []
    for raw in raw_features:
        if (
            not isinstance(raw, dict)
            or set(raw)
            != {
                "name",
                "telemetryField",
                "size",
                "minimum",
                "maximum",
                "default",
                "sampleAgeSteps",
                "normalization",
            }
        ):
            raise RuntimeError("Policy Program feature entry is malformed")
        name = raw.get("name")
        telemetry_field = raw.get("telemetryField")
        size = raw.get("size")
        if (
            not isinstance(name, str)
            or re.fullmatch(r"[a-z0-9][a-z0-9-]*", name) is None
            or name in names
            or not isinstance(telemetry_field, str)
            or re.fullmatch(r"[A-Za-z][A-Za-z0-9]*", telemetry_field) is None
            or isinstance(size, bool)
            or not isinstance(size, int)
            or size <= 0
            or size > 64
            or raw.get("sampleAgeSteps") != 1
            or raw.get("normalization") not in {"running", "identity"}
        ):
            raise RuntimeError("Policy Program feature entry is invalid")
        minimum = raw.get("minimum")
        maximum = raw.get("maximum")
        default = raw.get("default")
        if (
            isinstance(minimum, bool)
            or not isinstance(minimum, (int, float))
            or not np.isfinite(float(minimum))
            or isinstance(maximum, bool)
            or not isinstance(maximum, (int, float))
            or not np.isfinite(float(maximum))
            or float(maximum) < float(minimum)
            or not isinstance(default, list)
            or len(default) != size
        ):
            raise RuntimeError("Policy Program feature bounds are invalid")
        default_array = np.asarray(default, dtype=np.float64)
        if (
            not np.all(np.isfinite(default_array))
            or np.any(default_array < float(minimum))
            or np.any(default_array > float(maximum))
        ):
            raise RuntimeError("Policy Program feature default is out of bounds")
        names.add(name)
        features.append({
            "name": name,
            "telemetryField": telemetry_field,
            "size": size,
            "minimum": float(minimum),
            "maximum": float(maximum),
            "default": default_array.tolist(),
            "sampleAgeSteps": 1,
            "normalization": raw["normalization"],
        })
    return {
        "kind": "compiled-plus-causal-program-features-v1",
        "physicalObservationSize": physical_observation_size,
        "features": features,
    }


def policy_observation_vector(
    observation: dict[str, np.ndarray],
    observation_channels: list[dict[str, Any]],
    program_prior: Controller | None,
    program_feature_contract: dict[str, Any] | None,
) -> np.ndarray:
    physical = np.concatenate([
        observation[channel["name"]]
        for channel in observation_channels
    ]).astype(np.float32)
    contract = program_policy_feature_contract(
        program_feature_contract,
        physical.size,
    )
    if contract is None:
        return physical
    if program_prior is None:
        raise RuntimeError(
            "Policy Program features require a serialized Program prior"
        )
    provider = getattr(program_prior, "telemetry", None)
    telemetry = provider() if callable(provider) else None
    if not isinstance(telemetry, dict):
        telemetry = {}
    derived: list[np.ndarray] = []
    for feature in contract["features"]:
        raw_value = telemetry.get(
            feature["telemetryField"],
            feature["default"],
        )
        value = np.asarray(raw_value, dtype=np.float64).reshape(-1)
        if (
            value.size != int(feature["size"])
            or not np.all(np.isfinite(value))
            or np.any(value < float(feature["minimum"]))
            or np.any(value > float(feature["maximum"]))
        ):
            raise RuntimeError(
                "Program telemetry field "
                f"'{feature['telemetryField']}' violates Policy feature "
                f"'{feature['name']}'"
            )
        derived.append(value.astype(np.float32))
    return np.concatenate([physical, *derived]).astype(np.float32)


def transform_policy_action(raw_action: np.ndarray, observation: dict[str, np.ndarray], transform: dict[str, Any] | None, time_seconds: float = 0.0) -> np.ndarray:
    if not transform or transform.get("kind") == "identity":
        return raw_action
    if transform.get("kind") not in {"force-aware-pd-residual", "force-aware-gait-residual", "spatial-gait-residual"}:
        raise RuntimeError(f"Unsupported policy action transform '{transform.get('kind')}'")
    joint_position = observation[str(transform.get("jointPositionChannel", "joint-position"))]
    joint_velocity = observation[str(transform.get("jointVelocityChannel", "joint-velocity"))]
    contacts = np.tanh(observation[str(transform.get("contactChannel", "foot-contact-force"))] / float(transform.get("contactScale", 20.0)))
    if transform["kind"] == "spatial-gait-residual":
        joint_position = joint_position.reshape(4, 3)
        joint_velocity = joint_velocity.reshape(4, 3)
        prediction = float(transform["statePredictionSeconds"])
        phase_lead = float(transform["phaseLeadSeconds"])
        if "phaseLeadByDelaySteps" in transform:
            delay_steps = int(round(float(observation[str(transform.get("delayChannel", "actuator-delay-steps"))][0])))
            leads = transform["phaseLeadByDelaySteps"]
            phase_lead = float(leads[min(max(delay_steps, 0), len(leads) - 1)])
        phase = 2.0 * np.pi * float(transform["frequencyHz"]) * (time_seconds + phase_lead)
        offsets = np.array([0.0, 0.0, float(transform.get("frontRearPhase", np.pi)), float(transform.get("frontRearPhase", np.pi))])
        side = np.array([1.0, -1.0, 1.0, -1.0])
        quaternion = observation[str(transform.get("orientationChannel", "base-orientation"))]
        w, x, y, z = quaternion
        roll = float(np.arctan2(2.0 * (w * x + y * z), 1.0 - 2.0 * (x * x + y * y)))
        roll_rate = float(observation[str(transform.get("angularVelocityChannel", "imu-angular-velocity"))][0])
        correction = np.clip(float(transform["rollPositionGain"]) * (roll + prediction * roll_rate) + float(transform["rollRateGain"]) * roll_rate, -0.16, 0.16)
        target = np.empty((4, 3), dtype=np.float64)
        for leg in range(4):
            wave = np.sin(phase + offsets[leg])
            target[leg, 0] = side[leg] * float(transform["neutralAbduction"]) - correction
            target[leg, 1] = float(transform["neutralHip"]) + float(transform["hipAmplitude"]) * wave
            target[leg, 2] = float(transform["neutralKnee"]) - float(transform["kneeAmplitude"]) * max(0.0, wave) - float(transform.get("contactGain", 0.0)) * contacts[leg]
        predicted = joint_position + prediction * joint_velocity
        prior = np.empty((4, 3), dtype=np.float64)
        prior[:, 0] = float(transform["kpAbduction"]) * (target[:, 0] - predicted[:, 0]) - float(transform["kdAbduction"]) * joint_velocity[:, 0]
        prior[:, 1:] = float(transform["kpSagittal"]) * (target[:, 1:] - predicted[:, 1:]) - float(transform["kdSagittal"]) * joint_velocity[:, 1:]
        return prior.reshape(-1) + float(transform.get("residualScale", 1.0)) * raw_action
    if transform["kind"] == "force-aware-gait-residual":
        phase = 2.0 * np.pi * float(transform["frequencyHz"]) * time_seconds
        left_right = float(transform.get("leftRightPhase", 0.0))
        front_rear = float(transform.get("frontRearPhase", np.pi))
        offsets = np.array([0.0, left_right, front_rear, front_rear + left_right])
        target = np.empty(8, dtype=np.float64)
        for leg in range(4):
            wave = np.sin(phase + offsets[leg])
            target[2 * leg] = float(transform["neutralHip"]) + float(transform["hipAmplitude"]) * wave
            target[2 * leg + 1] = float(transform["neutralKnee"]) - float(transform["kneeAmplitude"]) * max(0.0, wave)
    else:
        target = np.asarray(transform["target"], dtype=np.float64).copy()
    contact_gain = float(transform.get("contactGain", 0.0))
    target[1::2] -= contact_gain * contacts
    roll_rate = float(observation[str(transform.get("angularVelocityChannel", "imu-angular-velocity"))][0])
    roll_correction = np.clip(float(transform.get("rollGain", 0.0)) * roll_rate, -0.08, 0.08)
    target[[1, 5]] += roll_correction; target[[3, 7]] -= roll_correction
    prior = float(transform["kp"]) * (target - joint_position) - float(transform["kd"]) * joint_velocity
    return prior + float(transform.get("residualScale", 1.0)) * raw_action


def _program_residual_gate_route_matches(
    route: dict[str, Any],
    telemetry: dict[str, Any],
    observation: dict[str, np.ndarray] | None,
    runtime_state: dict[str, float] | None,
) -> bool:
    """Evaluate one auditable physical authority route and fail closed."""
    allowed_modes = route.get("allowedModes", [])
    if telemetry.get("mode") not in allowed_modes:
        return False
    for field, expected in route.get("requiredTelemetry", {}).items():
        if telemetry.get(field) != expected:
            return False
    allowed_telemetry = route.get("allowedTelemetry", {})
    if not isinstance(allowed_telemetry, dict):
        return False
    for field, allowed in allowed_telemetry.items():
        if (
            not isinstance(allowed, list)
            or not allowed
            or telemetry.get(field) not in allowed
        ):
            return False
    for channel, expected in route.get("requiredObservation", {}).items():
        if (
            observation is None
            or channel not in observation
            or isinstance(expected, bool)
            or not isinstance(expected, (int, float))
            or not np.isfinite(float(expected))
        ):
            return False
        value = np.asarray(observation[channel]).reshape(-1)
        if (
            value.size != 1
            or not np.isfinite(float(value[0]))
            or float(value[0]) != float(expected)
        ):
            return False
    for field, expected in route.get("requiredRuntimeState", {}).items():
        if (
            runtime_state is None
            or field not in runtime_state
            or isinstance(expected, bool)
            or not isinstance(expected, (int, float))
            or not np.isfinite(float(expected))
        ):
            return False
        value = runtime_state[field]
        if (
            isinstance(value, bool)
            or not isinstance(value, (int, float))
            or not np.isfinite(float(value))
            or float(value) != float(expected)
        ):
            return False
    for bounds_key, compare in (
        ("minimumTelemetry", lambda value, bound: value >= bound),
        ("maximumTelemetry", lambda value, bound: value <= bound),
    ):
        bounds = route.get(bounds_key, {})
        if not isinstance(bounds, dict):
            return False
        for field, raw_bound in bounds.items():
            raw_value = telemetry.get(field)
            if (
                isinstance(raw_bound, bool)
                or not isinstance(raw_bound, (int, float))
                or not np.isfinite(float(raw_bound))
                or isinstance(raw_value, bool)
                or not isinstance(raw_value, (int, float))
                or not np.isfinite(float(raw_value))
                or not compare(float(raw_value), float(raw_bound))
            ):
                return False
    return True


def program_residual_gate_scale(
    transform: dict[str, Any],
    program_prior: Controller,
    observation: dict[str, np.ndarray] | None = None,
    runtime_state: dict[str, float] | None = None,
) -> float:
    """Fail closed when a learned residual is outside every declared route."""
    gate = transform.get("residualGate")
    if gate is None:
        return 1.0
    if gate.get("kind") != "prior-telemetry-mode":
        raise RuntimeError(
            f"Unsupported program residual gate '{gate.get('kind')}'"
        )
    telemetry_provider = getattr(program_prior, "telemetry", None)
    if telemetry_provider is None:
        return 0.0
    telemetry = telemetry_provider()
    if not isinstance(telemetry, dict):
        return 0.0
    additional_routes = gate.get("additionalRoutes", [])
    if not isinstance(additional_routes, list) or any(
        not isinstance(route, dict) for route in additional_routes
    ):
        return 0.0
    routes = [gate, *additional_routes]
    if not any(
        _program_residual_gate_route_matches(
            route, telemetry, observation, runtime_state
        )
        for route in routes
    ):
        return 0.0
    ramp_seconds = float(gate.get("rampSeconds", 0.0))
    if ramp_seconds <= 0.0:
        return 1.0
    dwell_seconds = float(telemetry.get("modeDwellSeconds", 0.0))
    if not np.isfinite(dwell_seconds):
        return 0.0
    return float(np.clip(dwell_seconds / ramp_seconds, 0.0, 1.0))


def program_residual_scale_vector(
    transform: dict[str, Any],
    action_size: int,
) -> np.ndarray:
    """Resolve a scalar or per-actuator residual authority envelope."""
    if transform.get("kind") == "program-controller-parameter-residual":
        parameters = program_parameter_residual_contract(transform)
        if len(parameters) != action_size:
            raise RuntimeError(
                "Program parameter residual Action size differs from its "
                "parameter contract"
            )
        return np.asarray(
            [parameter["scale"] for parameter in parameters],
            dtype=np.float64,
        )
    per_action = transform.get("residualScaleByAction")
    if per_action is None:
        raw_scale = transform.get("residualScale", 1.0)
        if (
            isinstance(raw_scale, bool)
            or not isinstance(raw_scale, (int, float))
            or not np.isfinite(float(raw_scale))
            or float(raw_scale) < 0.0
        ):
            raise RuntimeError("Program residualScale must be finite and nonnegative")
        return np.full(action_size, float(raw_scale), dtype=np.float64)
    if not isinstance(per_action, list) or len(per_action) != action_size:
        raise RuntimeError(
            f"Program residualScaleByAction must contain exactly {action_size} values"
        )
    scale = np.asarray(per_action)
    if (
        any(isinstance(value, bool) for value in per_action)
        or
        scale.dtype.kind not in ("i", "u", "f")
        or not np.all(np.isfinite(scale))
        or np.any(scale < 0.0)
    ):
        raise RuntimeError(
            "Program residualScaleByAction values must be finite and nonnegative"
        )
    return scale.astype(np.float64)


PROGRAM_CONTROLLER_RESIDUAL_KINDS = {
    "program-controller-residual",
    "program-controller-parameter-residual",
}


def is_program_controller_residual(
    transform: dict[str, Any] | None,
) -> bool:
    return bool(
        transform
        and transform.get("kind") in PROGRAM_CONTROLLER_RESIDUAL_KINDS
    )


def program_parameter_residual_contract(
    transform: dict[str, Any],
) -> list[dict[str, Any]]:
    """Validate a small, named and unit-bearing Program parameter surface."""
    if transform.get("kind") != "program-controller-parameter-residual":
        raise RuntimeError(
            "Parameter residual contract requires "
            "program-controller-parameter-residual"
        )
    raw_parameters = transform.get("parameters")
    if (
        not isinstance(raw_parameters, list)
        or not raw_parameters
        or len(raw_parameters) > 16
    ):
        raise RuntimeError(
            "Program parameter residual requires 1 to 16 parameters"
        )
    parameters: list[dict[str, Any]] = []
    names: set[str] = set()
    required_keys = {"name", "unit", "scale", "minimum", "maximum"}
    allowed_keys = {*required_keys, "maximumRatePerSecond"}
    for raw in raw_parameters:
        if (
            not isinstance(raw, dict)
            or not required_keys.issubset(raw)
            or not set(raw).issubset(allowed_keys)
        ):
            raise RuntimeError(
                "Each Program parameter residual must contain name, unit, "
                "scale, minimum, and maximum, with only an optional "
                "maximumRatePerSecond"
            )
        name = raw["name"]
        unit = raw["unit"]
        if (
            not isinstance(name, str)
            or re.fullmatch(r"[a-z][a-z0-9-]*", name) is None
            or name in names
        ):
            raise RuntimeError(
                "Program parameter residual names must be unique kebab-case"
            )
        if not isinstance(unit, str) or not unit.strip():
            raise RuntimeError(
                f"Program parameter residual '{name}' requires a unit"
            )
        numeric: dict[str, float] = {}
        for key in ("scale", "minimum", "maximum"):
            value = raw[key]
            if (
                isinstance(value, bool)
                or not isinstance(value, (int, float))
                or not np.isfinite(float(value))
            ):
                raise RuntimeError(
                    f"Program parameter residual '{name}' {key} must be finite"
                )
            numeric[key] = float(value)
        if numeric["scale"] <= 0.0:
            raise RuntimeError(
                f"Program parameter residual '{name}' scale must be positive"
            )
        if numeric["minimum"] > 0.0 or numeric["maximum"] < 0.0:
            raise RuntimeError(
                f"Program parameter residual '{name}' bounds must contain zero"
            )
        if numeric["minimum"] >= numeric["maximum"]:
            raise RuntimeError(
                f"Program parameter residual '{name}' bounds are empty"
            )
        maximum_rate = raw.get("maximumRatePerSecond")
        if (
            maximum_rate is not None
            and (
                isinstance(maximum_rate, bool)
                or not isinstance(maximum_rate, (int, float))
                or not np.isfinite(float(maximum_rate))
                or float(maximum_rate) <= 0.0
            )
        ):
            raise RuntimeError(
                f"Program parameter residual '{name}' "
                "maximumRatePerSecond must be finite and positive"
            )
        names.add(name)
        parameters.append({
            "name": name,
            "unit": unit,
            **numeric,
            "maximumRatePerSecond": (
                float(maximum_rate)
                if maximum_rate is not None
                else None
            ),
        })
    return parameters


def program_residual_action_size(
    transform: dict[str, Any] | None,
    plant_action_size: int,
) -> int:
    if (
        transform
        and transform.get("kind")
        == "program-controller-parameter-residual"
    ):
        return len(program_parameter_residual_contract(transform))
    return plant_action_size


def apply_program_parameter_residual(
    transform: dict[str, Any],
    program_prior: Controller,
    raw_action: np.ndarray,
    gate_scale: float,
    previous_applied: np.ndarray | None = None,
    elapsed_seconds: float | None = None,
) -> np.ndarray:
    """Inject bounded and optionally rate-limited physical parameter deltas."""
    parameters = program_parameter_residual_contract(transform)
    raw = np.asarray(raw_action, dtype=np.float64).reshape(-1)
    if raw.size != len(parameters):
        raise RuntimeError(
            "Program parameter residual actor output differs from its contract"
        )
    if not np.isfinite(raw).all() or not np.isfinite(gate_scale):
        raise RuntimeError("Program parameter residual contains non-finite values")
    target = np.asarray(
        [
            np.clip(
                float(gate_scale) * parameter["scale"] * raw[index],
                parameter["minimum"],
                parameter["maximum"],
            )
            for index, parameter in enumerate(parameters)
        ],
        dtype=np.float64,
    )
    applied = target.copy()
    if gate_scale <= 0.0:
        applied.fill(0.0)
    elif previous_applied is not None:
        previous = np.asarray(
            previous_applied, dtype=np.float64
        ).reshape(-1)
        if previous.size != applied.size or not np.isfinite(previous).all():
            raise RuntimeError(
                "Previous Program parameter residual differs from its contract"
            )
        if (
            elapsed_seconds is None
            or not np.isfinite(float(elapsed_seconds))
            or float(elapsed_seconds) < 0.0
        ):
            raise RuntimeError(
                "Program parameter residual elapsed time must be "
                "finite and nonnegative"
            )
        for index, parameter in enumerate(parameters):
            maximum_rate = parameter["maximumRatePerSecond"]
            if maximum_rate is None:
                continue
            maximum_delta = (
                float(maximum_rate) * float(elapsed_seconds)
            )
            applied[index] = previous[index] + np.clip(
                target[index] - previous[index],
                -maximum_delta,
                maximum_delta,
            )
    setter = getattr(program_prior, "set_policy_parameter_residual", None)
    if not callable(setter):
        raise RuntimeError(
            "Program parameter residual Policy requires its prior Controller "
            "to implement set_policy_parameter_residual"
        )
    setter({
        parameter["name"]: float(applied[index])
        for index, parameter in enumerate(parameters)
    })
    return applied


def advance_program_residual_gate_scale(
    transform: dict[str, Any],
    program_prior: Controller,
    observation: dict[str, np.ndarray] | None,
    previous_scale: float,
    elapsed_seconds: float,
    runtime_state: dict[str, float] | None = None,
) -> tuple[float, float]:
    """Rise smoothly on gate entry while every unsafe exit still fails closed."""
    target = program_residual_gate_scale(
        transform,
        program_prior,
        observation,
        runtime_state,
    )
    gate = transform.get("residualGate") or {}
    entry_ramp_seconds = float(gate.get("entryRampSeconds", 0.0))
    if not np.isfinite(entry_ramp_seconds) or entry_ramp_seconds < 0.0:
        raise RuntimeError(
            "Program residual entryRampSeconds must be finite and nonnegative"
        )
    if target <= previous_scale or entry_ramp_seconds <= 0.0:
        return target, target
    if not np.isfinite(elapsed_seconds) or elapsed_seconds < 0.0:
        return 0.0, target
    scale = min(
        target,
        max(0.0, float(previous_scale))
        + float(elapsed_seconds) / entry_ramp_seconds,
    )
    return float(scale), target


@dataclass
class FrozenPolicyController:
    network: PolicyNetwork
    observation_channels: list[dict[str, Any]]
    mean: np.ndarray
    variance: np.ndarray
    action_low: np.ndarray
    action_high: np.ndarray
    deterministic: bool
    action_transform: dict[str, Any] | None
    actor_execution: dict[str, Any]
    program_prior: Controller | None = None
    program_feature_contract: dict[str, Any] | None = None
    warmup_passes: int = 0
    diagnostic_checkpoint_steps: int | None = None
    diagnostic_checkpoint_hash: str | None = None
    last_residual_gate_scale: float = 0.0
    residual_gate_target_scale: float = 0.0
    last_action_time_seconds: float | None = None
    runtime_state: dict[str, float] | None = None
    last_actor_mean: np.ndarray | None = None
    last_raw_action: np.ndarray | None = None
    last_applied_residual: np.ndarray | None = None
    actor_step: int = 0
    last_actor_completed_step: int = -1
    last_actor_due: bool = False
    actor_inference_count: int = 0
    actor_inference_durations_ns: list[int] | None = None
    def reset(self, seed: int) -> None:
        torch.manual_seed(seed)
        if self.program_prior is not None: self.program_prior.reset(seed)
        self.last_residual_gate_scale = 0.0
        self.residual_gate_target_scale = 0.0
        self.last_action_time_seconds = None
        self.runtime_state = None
        self.last_actor_mean = None
        self.last_raw_action = None
        self.last_applied_residual = None
        self.actor_step = 0
        self.last_actor_completed_step = -1
        self.last_actor_due = False
        self.actor_inference_count = 0
        self.actor_inference_durations_ns = []

    def set_runtime_state(self, state: dict[str, float]) -> None:
        """Receive Runtime-owned supervisor facts outside the neural input ABI."""
        self.runtime_state = dict(state)
        if self.program_prior is not None:
            provider = getattr(
                self.program_prior,
                "set_runtime_state",
                None,
            )
            if provider is not None:
                provider(self.runtime_state)

    def actor_mean(self, observation: dict[str, np.ndarray]) -> np.ndarray:
        """Return the frozen deterministic actor mean before Action transform."""
        vector = policy_observation_vector(
            observation,
            self.observation_channels,
            self.program_prior,
            self.program_feature_contract,
        )
        normalized = (vector - self.mean) / np.sqrt(self.variance + 1e-8)
        with torch.no_grad():
            mean, _, _ = self.network(torch.from_numpy(normalized).unsqueeze(0))
        return mean[0].numpy().copy()

    def act_with_raw_delta(
        self,
        observation: dict[str, np.ndarray],
        time_seconds: float,
        raw_delta: np.ndarray | None,
    ) -> np.ndarray:
        """Execute the frozen Policy while changing only its pre-transform actor Action."""
        actor_due = (
            self.actor_step % int(self.actor_execution["periodSteps"]) == 0
        )
        if actor_due:
            inference_started_ns = time.perf_counter_ns()
            actor_mean = self.actor_mean(observation)
            with torch.no_grad():
                if self.deterministic:
                    raw_action = actor_mean
                else:
                    vector = policy_observation_vector(
                        observation,
                        self.observation_channels,
                        self.program_prior,
                        self.program_feature_contract,
                    )
                    normalized = (
                        (vector - self.mean)
                        / np.sqrt(self.variance + 1e-8)
                    )
                    mean, _, log_std = self.network(
                        torch.from_numpy(normalized).unsqueeze(0)
                    )
                    raw_action = torch.distributions.Normal(
                        mean, log_std.exp()
                    ).sample()[0].numpy()
            if raw_delta is not None:
                delta = np.asarray(
                    raw_delta, dtype=np.float64
                ).reshape(-1)
                if delta.size != actor_mean.size:
                    raise RuntimeError(
                        f"Actor raw delta expected {actor_mean.size} values, "
                        f"got {delta.size}"
                    )
                if not np.isfinite(delta).all():
                    raise RuntimeError(
                        "Actor raw delta contains non-finite values"
                    )
                raw_action = np.clip(
                    np.asarray(raw_action, dtype=np.float64) + delta,
                    -4.0,
                    4.0,
                )
            else:
                raw_action = np.asarray(raw_action, dtype=np.float64)
            self.last_actor_mean = actor_mean
            self.last_raw_action = raw_action.copy()
            if self.actor_inference_durations_ns is None:
                self.actor_inference_durations_ns = []
            self.actor_inference_durations_ns.append(
                time.perf_counter_ns() - inference_started_ns
            )
            self.actor_inference_count += 1
        elif self.last_raw_action is None:
            raise RuntimeError(
                "Policy actor hold has no step-zero inference result"
            )
        raw_action = np.asarray(
            self.last_raw_action, dtype=np.float64
        ).copy()
        elapsed_seconds = (
            0.0
            if self.last_action_time_seconds is None
            else max(0.0, time_seconds - self.last_action_time_seconds)
        )
        if is_program_controller_residual(self.action_transform):
            if self.program_prior is None: raise RuntimeError("Frozen Policy is missing its serialized program prior")
            if (
                self.action_transform.get("kind")
                == "program-controller-parameter-residual"
            ):
                (
                    self.last_residual_gate_scale,
                    self.residual_gate_target_scale,
                ) = advance_program_residual_gate_scale(
                    self.action_transform,
                    self.program_prior,
                    observation,
                    self.last_residual_gate_scale,
                    elapsed_seconds,
                    self.runtime_state,
                )
                self.last_applied_residual = (
                    apply_program_parameter_residual(
                        self.action_transform,
                        self.program_prior,
                        raw_action,
                        self.last_residual_gate_scale,
                        self.last_applied_residual,
                        elapsed_seconds,
                    )
                )
                action = self.program_prior.act(observation, time_seconds)
            else:
                prior_action = self.program_prior.act(
                    observation, time_seconds
                )
                (
                    self.last_residual_gate_scale,
                    self.residual_gate_target_scale,
                ) = advance_program_residual_gate_scale(
                    self.action_transform,
                    self.program_prior,
                    observation,
                    self.last_residual_gate_scale,
                    elapsed_seconds,
                    self.runtime_state,
                )
                self.last_applied_residual = (
                    self.last_residual_gate_scale
                    * program_residual_scale_vector(
                        self.action_transform, raw_action.size
                    )
                    * raw_action
                )
                action = prior_action + self.last_applied_residual
        else:
            self.last_residual_gate_scale = 1.0
            self.residual_gate_target_scale = 1.0
            self.last_applied_residual = None
            action = transform_policy_action(raw_action, observation, self.action_transform, time_seconds)
        self.last_actor_completed_step = self.actor_step
        self.last_actor_due = actor_due
        self.actor_step += 1
        self.last_action_time_seconds = time_seconds
        return np.clip(action, self.action_low, self.action_high)

    def act(self, observation: dict[str, np.ndarray], time_seconds: float) -> np.ndarray:
        return self.act_with_raw_delta(observation, time_seconds, None)

    def telemetry(self) -> dict[str, Any]:
        telemetry: dict[str, Any] = {}
        if self.program_prior is not None:
            provider = getattr(self.program_prior, "telemetry", None)
            if provider is not None:
                prior_telemetry = provider()
                if isinstance(prior_telemetry, dict):
                    telemetry.update(prior_telemetry)
        telemetry["policyResidualGateScale"] = self.last_residual_gate_scale
        telemetry["policyResidualGateTargetScale"] = self.residual_gate_target_scale
        telemetry["policyActorMeanL2"] = (
            float(np.linalg.norm(self.last_actor_mean))
            if self.last_actor_mean is not None
            else 0.0
        )
        telemetry["policyRawActionL2"] = (
            float(np.linalg.norm(self.last_raw_action))
            if self.last_raw_action is not None
            else 0.0
        )
        telemetry["policyAppliedResidualL2"] = (
            float(np.linalg.norm(self.last_applied_residual))
            if self.last_applied_residual is not None
            else 0.0
        )
        telemetry["policyActorExecution"] = {
            **self.actor_execution,
            "completedStep": self.last_actor_completed_step,
            "nextStep": self.actor_step,
            "due": self.last_actor_due,
            "inferenceCount": self.actor_inference_count,
        }
        if self.diagnostic_checkpoint_steps is not None:
            telemetry["policyCheckpointSteps"] = (
                self.diagnostic_checkpoint_steps
            )
            telemetry["policyCheckpointDiagnostic"] = True
        return telemetry

    def runtime_schedule_timing(self) -> dict[str, Any] | None:
        """Preserve the serialized Program's multi-rate timing evidence."""
        if self.program_prior is None:
            return None
        provider = getattr(
            self.program_prior, "runtime_schedule_timing", None
        )
        if not callable(provider):
            return None
        timing = provider()
        return timing if isinstance(timing, dict) else None

    def runtime_actor_timing(self) -> dict[str, Any]:
        """Return host-only actor timing outside deterministic Run identity."""
        return {
            **self.actor_execution,
            "durationsNs": (
                self.actor_inference_durations_ns or []
            ).copy(),
        }


def load_policy_controller(
    project_dir: Path,
    definition: dict[str, Any],
    compiled: dict[str, Any],
    residual_gate_override: dict[str, Any] | None = None,
    model_path: Path | None = None,
    checkpoint_selection: dict[str, Any] | None = None,
) -> FrozenPolicyController:
    policy_dir = (project_dir / "policies" / definition["policy"]).resolve()
    if (project_dir / "policies").resolve() not in policy_dir.parents:
        raise RuntimeError("Policy path escapes project")
    manifest = json.loads((policy_dir / "manifest.json").read_text())
    if "executionHash" in manifest:
        if manifest["executionHash"] != compiled["executionHash"]:
            raise RuntimeError("Policy execution hash does not match compiled assembly")
    else:
        if manifest["assemblyHash"] != compiled["assemblyHash"]:
            raise RuntimeError("Policy assembly hash does not match compiled assembly")
        if manifest["catalogHash"] != compiled["catalogHash"]:
            raise RuntimeError("Policy component catalog does not match compiled assembly")
    if manifest["observationContractHash"] != compiled["observationContractHash"]:
        raise RuntimeError("Policy observation contract does not match compiled assembly")
    if manifest["actionContractHash"] != compiled["actionContractHash"]:
        raise RuntimeError("Policy action contract does not match compiled assembly")
    architecture = json.loads((policy_dir / "architecture.json").read_text())
    policy_artifact_hash_kind = manifest.get("policyArtifactHashKind")
    expected_architecture_hash = (
        hash_file(policy_dir / "architecture.json")
        if policy_artifact_hash_kind == "file-bytes-v1"
        else hash_json(architecture)
    )
    if (
        manifest.get("architectureHash") is not None
        and manifest["architectureHash"] != expected_architecture_hash
    ):
        raise RuntimeError("Policy architecture hash does not match manifest")
    physical_observation_size = sum(
        int(channel["size"])
        for channel in compiled["observationContract"]["channels"]
    )
    program_feature_definition = program_policy_feature_contract(
        architecture.get("policyObservation"),
        physical_observation_size,
    )
    if program_feature_definition is not None:
        policy_observation_path = (
            policy_dir / "policy-observation-contract.json"
        )
        if not policy_observation_path.is_file():
            raise RuntimeError(
                "Policy Program feature contract file is missing"
            )
        persisted_policy_observation = json.loads(
            policy_observation_path.read_text()
        )
        if (
            hash_json(persisted_policy_observation)
            != hash_json(program_feature_definition)
        ):
            raise RuntimeError(
                "Policy Program feature contract differs from architecture"
            )
    if (
        manifest.get("policyObservationHash") is not None
        and manifest["policyObservationHash"]
        != (
            (
                hash_file(policy_dir / "policy-observation-contract.json")
                if policy_artifact_hash_kind == "file-bytes-v1"
                else hash_json(program_feature_definition)
            )
            if program_feature_definition is not None
            else None
        )
    ):
        raise RuntimeError(
            "Policy Program feature contract hash does not match manifest"
        )
    expected_policy_observation_size = physical_observation_size + sum(
        int(feature["size"])
        for feature in (
            program_feature_definition or {"features": []}
        )["features"]
    )
    if int(architecture["observationSize"]) != expected_policy_observation_size:
        raise RuntimeError(
            "Policy architecture size differs from its Policy Observation "
            "contract"
        )
    controller_actor_execution = policy_actor_execution_contract(
        definition.get("execution")
    )
    artifact_actor_execution = architecture.get("actorExecution")
    if artifact_actor_execution is not None:
        artifact_actor_execution = policy_actor_execution_contract(
            artifact_actor_execution
        )
        if controller_actor_execution != artifact_actor_execution:
            raise RuntimeError(
                "Policy Controller actor execution does not match frozen "
                "Policy architecture"
            )
    else:
        # Completed Policies created before actor cadence became part of the
        # architecture retain their Controller-authored execution contract.
        artifact_actor_execution = controller_actor_execution
    policy_model_path = policy_dir / "model.pt"
    normalizer_path = policy_dir / "normalizer.json"
    checkpoint_steps: int | None = None
    checkpoint_hash: str | None = None
    if checkpoint_selection is not None:
        if not isinstance(checkpoint_selection, dict):
            raise RuntimeError("Policy checkpoint selection must be an object")
        expected_keys = {
            "version",
            "kind",
            "policy",
            "policyHash",
            "steps",
            "modelHash",
            "normalizerHash",
            "evaluationHash",
            "checkpointHash",
            "authorityBoundary",
        }
        if set(checkpoint_selection) != expected_keys:
            raise RuntimeError(
                "Policy checkpoint selection contains unsupported fields"
            )
        checkpoint_steps = checkpoint_selection.get("steps")
        if (
            isinstance(checkpoint_steps, bool)
            or not isinstance(checkpoint_steps, int)
            or checkpoint_steps < 0
        ):
            raise RuntimeError(
                "Policy checkpoint steps must be a nonnegative integer"
            )
        authority = checkpoint_selection.get("authorityBoundary")
        if authority != {
            "kind": "diagnostic-checkpoint",
            "promotionAuthority": False,
            "hardwareExecutionAuthority": False,
        }:
            raise RuntimeError(
                "Policy checkpoint selection must be diagnostic-only"
            )
        if (
            checkpoint_selection.get("version") != 1
            or checkpoint_selection.get("kind")
                != "diagnostic-policy-checkpoint"
            or checkpoint_selection.get("policy") != definition["policy"]
            or checkpoint_selection.get("policyHash")
                != hash_directory(policy_dir)
        ):
            raise RuntimeError(
                "Policy checkpoint selection does not match its frozen Policy"
            )
        checkpoint_root = (
            policy_dir
            / "checkpoints"
            / f"{checkpoint_steps:08d}"
        ).resolve()
        if (
            policy_dir.resolve() not in checkpoint_root.parents
            or not checkpoint_root.is_dir()
            or checkpoint_root.is_symlink()
        ):
            raise RuntimeError(
                f"Policy checkpoint {checkpoint_steps} is not a safe directory"
            )
        policy_model_path = checkpoint_root / "model.pt"
        normalizer_path = checkpoint_root / "normalizer.json"
        evaluation_path = checkpoint_root / "evaluation.json"
        for checkpoint_file in (
            policy_model_path,
            normalizer_path,
            evaluation_path,
        ):
            if (
                not checkpoint_file.is_file()
                or checkpoint_file.is_symlink()
            ):
                raise RuntimeError(
                    f"Policy checkpoint {checkpoint_steps} contains an unsafe file"
                )
        identity = {
            "policy": definition["policy"],
            "policyHash": checkpoint_selection["policyHash"],
            "steps": checkpoint_steps,
            "modelHash": hash_file(policy_model_path),
            "normalizerHash": hash_file(normalizer_path),
            "evaluationHash": hash_file(evaluation_path),
        }
        if (
            identity["modelHash"]
                != checkpoint_selection.get("modelHash")
            or identity["normalizerHash"]
                != checkpoint_selection.get("normalizerHash")
            or identity["evaluationHash"]
                != checkpoint_selection.get("evaluationHash")
            or hash_json(identity)
                != checkpoint_selection.get("checkpointHash")
        ):
            raise RuntimeError(
                f"Policy checkpoint {checkpoint_steps} failed integrity verification"
            )
        evaluation = json.loads(evaluation_path.read_text())
        if (
            evaluation.get("version") != 1
            or evaluation.get("steps") != checkpoint_steps
        ):
            raise RuntimeError(
                f"Policy checkpoint {checkpoint_steps} evaluation does not match"
            )
        checkpoint_hash = checkpoint_selection["checkpointHash"]
    normalizer = json.loads(normalizer_path.read_text())
    if (
        len(normalizer.get("mean", []))
        != expected_policy_observation_size
        or len(normalizer.get("variance", []))
        != expected_policy_observation_size
    ):
        raise RuntimeError(
            "Policy normalizer size differs from Policy Observation contract"
        )
    network = create_policy_network(architecture)
    network.load_state_dict(torch.load(policy_model_path, map_location="cpu", weights_only=True))
    network.eval()
    with torch.no_grad():
        warmup_observation = torch.zeros((1, int(architecture["observationSize"])), dtype=torch.float32)
        for _ in range(POLICY_WARMUP_PASSES):
            network(warmup_observation)
    lows = np.array(compiled["actionLow"], dtype=np.float32)
    highs = np.array(compiled["actionHigh"], dtype=np.float32)
    action_transform = architecture.get("actionTransform")
    if residual_gate_override is not None:
        if (
            not isinstance(action_transform, dict)
            or not is_program_controller_residual(action_transform)
            or not isinstance(residual_gate_override, dict)
            or residual_gate_override.get("kind") != "prior-telemetry-mode"
        ):
            raise RuntimeError(
                "Residual gate override requires a typed Program residual Policy"
            )
        action_transform = json.loads(json.dumps(action_transform))
        action_transform["residualGate"] = residual_gate_override
    program_prior = None
    if is_program_controller_residual(action_transform):
        prior_root = (policy_dir / "prior").resolve()
        if policy_dir.resolve() not in prior_root.parents or not (prior_root / "controller.json").exists():
            raise RuntimeError("Serialized program prior is missing from Policy Artifact")
        prior_definition = json.loads((prior_root / "controller.json").read_text())
        controller_hash = action_transform.get("controllerHash")
        if controller_hash and hash_directory(prior_root) != controller_hash:
            raise RuntimeError("Serialized program prior hash does not match Policy architecture")
        requested_runtime_context = prior_definition.get(
            "interface", {}
        ).get("runtimeContext")
        runtime_context = (
            compiled_mujoco_runtime_context(model_path, compiled)
            if model_path is not None
            and requested_runtime_context is not None
            else None
        )
        program_prior = load_program_controller(
            prior_root,
            prior_definition,
            runtime_context,
        )
    return FrozenPolicyController(
        network=network,
        observation_channels=compiled["observationContract"]["channels"],
        mean=np.array(normalizer["mean"], dtype=np.float32),
        variance=np.array(normalizer["variance"], dtype=np.float32),
        action_low=lows,
        action_high=highs,
        deterministic=bool(definition.get("deterministic", True)),
        action_transform=action_transform,
        actor_execution=artifact_actor_execution,
        program_prior=program_prior,
        program_feature_contract=program_feature_definition,
        warmup_passes=POLICY_WARMUP_PASSES,
        diagnostic_checkpoint_steps=checkpoint_steps,
        diagnostic_checkpoint_hash=checkpoint_hash,
    )
