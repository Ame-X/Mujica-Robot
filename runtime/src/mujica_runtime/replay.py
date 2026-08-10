from __future__ import annotations

import json
import struct
import zlib
from pathlib import Path
from typing import Any

import mujoco
import numpy as np

from .io import atomic_directory, canonical_json, hash_file, hash_json, write_json


RENDERER_ID = "mujica-studio-webgl-scene-v1"


def _is_sha256(value: Any) -> bool:
    return (
        isinstance(value, str)
        and len(value) == 64
        and all(character in "0123456789abcdef" for character in value)
    )


def _png_chunk(kind: bytes, payload: bytes) -> bytes:
    checksum = zlib.crc32(kind + payload) & 0xFFFFFFFF
    return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", checksum)


def write_rgb_png(path: Path, pixels: np.ndarray) -> None:
    if pixels.dtype != np.uint8 or pixels.ndim != 3 or pixels.shape[2] != 3:
        raise RuntimeError("Replay renderer expected one uint8 RGB image")
    height, width, _ = pixels.shape
    scanlines = b"".join(b"\x00" + pixels[row].tobytes() for row in range(height))
    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    path.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", header)
        + _png_chunk(b"IDAT", zlib.compress(scanlines, 6))
        + _png_chunk(b"IEND", b"")
    )


def _assert_complete_replay(target: Path, scene_hash: Any) -> None:
    scene = target / "scene.js"
    if not scene.is_file():
        raise RuntimeError(f"Replay at '{target}' is incomplete")
    if not _is_sha256(scene_hash) or hash_file(scene) != scene_hash:
        raise RuntimeError(f"Replay at '{target}' failed scene integrity verification")


def _rounded(values: np.ndarray) -> list[Any]:
    """Keep browser scene payloads compact without changing visible geometry."""
    return np.round(np.asarray(values, dtype=np.float64), 9).tolist()


def _scene_model(model: mujoco.MjModel) -> dict[str, Any]:
    return {
        "geoms": [
            {
                "id": index,
                "name": mujoco.mj_id2name(
                    model,
                    mujoco.mjtObj.mjOBJ_GEOM,
                    index,
                ) or f"geom-{index}",
                "type": int(model.geom_type[index]),
                "size": _rounded(model.geom_size[index]),
                "rgba": _rounded(model.geom_rgba[index]),
            }
            for index in range(model.ngeom)
        ],
    }


def _all_feet_airborne(row: dict[str, Any], threshold_newton: float) -> bool:
    forces = row.get("footContactForce")
    if not isinstance(forces, list) or not forces:
        return False
    try:
        parsed = np.asarray(forces, dtype=np.float64)
    except (TypeError, ValueError):
        return False
    return bool(
        parsed.ndim == 1
        and np.all(np.isfinite(parsed))
        and np.all(parsed < threshold_newton)
    )


def _semantic_signature(
    row: dict[str, Any],
    threshold_newton: float,
) -> tuple[str, ...]:
    telemetry = row.get("controllerTelemetry")
    telemetry = telemetry if isinstance(telemetry, dict) else {}
    values = [
        row.get("healthy"),
        row.get("missionStage"),
        row.get("missionTransition"),
        row.get("controllerPhase"),
        row.get("recoveryEvaluationActive"),
        row.get("recoveryTargetSatisfied"),
        row.get("recoveryStableLatched"),
        row.get("recoveryDeadlineExpired"),
        row.get("disallowedSelfContact"),
        telemetry.get("mode"),
        telemetry.get("phase"),
        telemetry.get("locomotionRegime"),
        telemetry.get("disturbanceBraking"),
        _all_feet_airborne(row, threshold_newton),
    ]
    return tuple(
        json.dumps(value, sort_keys=True, separators=(",", ":"))
        for value in values
    )


def _semantic_frame_indices(
    rows: list[dict[str, Any]],
    candidate_indices: list[int],
    threshold_newton: float,
) -> list[int]:
    """Preserve short discrete evidence that uniform display sampling can miss."""
    selected = {candidate_indices[0], candidate_indices[-1]}
    signatures = [
        _semantic_signature(rows[index], threshold_newton)
        for index in candidate_indices
    ]
    for position in range(1, len(candidate_indices)):
        if signatures[position] != signatures[position - 1]:
            selected.add(candidate_indices[position - 1])
            selected.add(candidate_indices[position])

    position = 0
    while position < len(candidate_indices):
        if not _all_feet_airborne(
            rows[candidate_indices[position]],
            threshold_newton,
        ):
            position += 1
            continue
        start = position
        while (
            position + 1 < len(candidate_indices)
            and _all_feet_airborne(
                rows[candidate_indices[position + 1]],
                threshold_newton,
            )
        ):
            position += 1
        end = position
        selected.add(candidate_indices[start])
        selected.add(candidate_indices[(start + end) // 2])
        selected.add(candidate_indices[end])
        position += 1
    return sorted(selected)


def _evenly_spaced_subset(values: list[int], count: int) -> list[int]:
    if count <= 0:
        return []
    if count >= len(values):
        return list(values)
    if count == 1:
        return [values[len(values) // 2]]
    positions = np.linspace(0, len(values) - 1, count)
    return [values[int(round(position))] for position in positions]


def select_replay_rows(
    rows: list[dict[str, Any]],
    settings: dict[str, Any],
) -> tuple[list[dict[str, Any]], list[int], dict[str, Any]]:
    """Select human-display frames without changing the authoritative trajectory."""
    stride = int(settings["stride"])
    if stride < 1:
        raise RuntimeError("Replay stride must be positive")
    if not rows:
        raise RuntimeError("Replay trajectory has no frames")

    candidate_indices = list(range(0, len(rows), stride))
    if candidate_indices[-1] != len(rows) - 1:
        candidate_indices.append(len(rows) - 1)
    display_sampling = settings.get("displaySampling")
    if display_sampling is None:
        return (
            [rows[index] for index in candidate_indices],
            candidate_indices,
            {
                "kind": "fixed-source-stride-v1",
                "sourceStride": stride,
                "candidateFrameCount": len(candidate_indices),
                "selectedFrameCount": len(candidate_indices),
            },
        )
    if not isinstance(display_sampling, dict):
        raise RuntimeError("Replay displaySampling must be an object")
    if display_sampling.get("kind") != "deterministic-time-semantic-v2":
        raise RuntimeError("Replay displaySampling kind is unsupported")

    target_fps = float(display_sampling.get("targetFramesPerSecond"))
    maximum_frames = int(display_sampling.get("maximumFrames"))
    contact_threshold_newton = float(
        display_sampling.get("footContactThresholdNewton")
    )
    if not np.isfinite(target_fps) or not 1 <= target_fps <= 240:
        raise RuntimeError("Replay display frame rate must be between 1 and 240 Hz")
    if not 2 <= maximum_frames <= 10_000:
        raise RuntimeError("Replay maximum display frames must be between 2 and 10000")
    if (
        not np.isfinite(contact_threshold_newton)
        or contact_threshold_newton <= 0
    ):
        raise RuntimeError("Replay foot-contact threshold must be positive")

    source_times = np.asarray([float(row["time"]) for row in rows], dtype=np.float64)
    if not np.all(np.isfinite(source_times)):
        raise RuntimeError("Replay trajectory contains a non-finite time")
    if np.any(np.diff(source_times) < 0):
        raise RuntimeError("Replay trajectory times must be nondecreasing")
    candidate_times = source_times[candidate_indices]
    duration = float(candidate_times[-1] - candidate_times[0])
    if len(candidate_indices) == 1:
        desired_count = 1
    else:
        desired_count = min(
            len(candidate_indices),
            maximum_frames,
            max(2, int(np.ceil(duration * target_fps)) + 1),
        )

    targets = np.linspace(candidate_times[0], candidate_times[-1], desired_count)
    selected_candidate_positions: list[int] = []
    for target_index, target in enumerate(targets):
        if target_index == 0:
            position = 0
        elif target_index == len(targets) - 1:
            position = len(candidate_times) - 1
        else:
            right = int(np.searchsorted(candidate_times, target, side="left"))
            if right <= 0:
                position = 0
            elif right >= len(candidate_times):
                position = len(candidate_times) - 1
            else:
                left = right - 1
                position = (
                    left
                    if target - candidate_times[left] <= candidate_times[right] - target
                    else right
                )
        if not selected_candidate_positions or selected_candidate_positions[-1] != position:
            selected_candidate_positions.append(position)
    if selected_candidate_positions[0] != 0:
        selected_candidate_positions.insert(0, 0)
    if selected_candidate_positions[-1] != len(candidate_indices) - 1:
        selected_candidate_positions.append(len(candidate_indices) - 1)

    uniform_indices = [
        candidate_indices[position]
        for position in selected_candidate_positions
    ]
    semantic_indices = _semantic_frame_indices(
        rows,
        candidate_indices,
        contact_threshold_newton,
    )
    if len(semantic_indices) > desired_count:
        raise RuntimeError(
            "Replay semantic witnesses exceed the bounded display-frame "
            f"budget ({len(semantic_indices)} > {desired_count}); increase "
            "maximumFrames or diagnose the discrete-state chatter"
        )
    semantic_set = set(semantic_indices)
    remaining_uniform = [
        index for index in uniform_indices
        if index not in semantic_set
    ]
    selected_indices = sorted(
        semantic_indices
        + _evenly_spaced_subset(
            remaining_uniform,
            desired_count - len(semantic_indices),
        )
    )
    return (
        [rows[index] for index in selected_indices],
        selected_indices,
        {
            "kind": "deterministic-time-semantic-v2",
            "sourceStride": stride,
            "targetFramesPerSecond": target_fps,
            "maximumFrames": maximum_frames,
            "footContactThresholdNewton": contact_threshold_newton,
            "candidateFrameCount": len(candidate_indices),
            "selectedFrameCount": len(selected_indices),
            "semanticCandidateFrameCount": len(semantic_indices),
            "semanticSelectedFrameCount": len(semantic_indices),
            "semanticDroppedFrameCount": 0,
        },
    )


def render_replay(request: dict[str, Any]) -> dict[str, Any]:
    model_path = Path(request["modelPath"]).resolve()
    trajectory_path = Path(request["trajectoryPath"]).resolve()
    output_root = Path(request["outputRoot"]).resolve()
    if not model_path.is_file(): raise RuntimeError(f"Replay model is missing: {model_path}")
    if not trajectory_path.is_file(): raise RuntimeError(f"Replay trajectory is missing: {trajectory_path}")
    if hash_file(model_path) != request["modelHash"]: raise RuntimeError("Replay model hash differs from its immutable source")
    if hash_file(trajectory_path) != request["trajectoryHash"]: raise RuntimeError("Replay trajectory hash differs from its immutable source")

    settings = request["settings"]
    width = int(settings["width"]); height = int(settings["height"]); stride = int(settings["stride"])
    if not 160 <= width <= 1920 or not 120 <= height <= 1080: raise RuntimeError("Replay resolution is outside the supported range")
    if stride < 1: raise RuntimeError("Replay stride must be positive")

    source = request.get("source")
    if source is None:
        # A simulation replay is a derived visual cache. Its bytes depend on
        # the renderer, MuJoCo, frozen model, trajectory, and settings—not on
        # which Run/Objective happened to reference those exact inputs.
        identity = {
            "renderer": RENDERER_ID,
            "mujocoVersion": mujoco.__version__,
            "modelHash": request["modelHash"],
            "trajectoryHash": request["trajectoryHash"],
            "settings": settings,
        }
        manifest_kind = "mujica-simulation-replay"
        manifest_version = 4
    else:
        source_kind = source.get("kind")
        if source_kind == "hardware-capture-episode":
            required = ["captureId", "captureHash", "bundleId", "bundleHash", "episodeId", "episodeHash"]
            if any(not isinstance(source.get(key), str) or not source[key] for key in required):
                raise RuntimeError("Hardware Capture replay source identity is incomplete")
            if any(not _is_sha256(source[key]) for key in ["captureHash", "bundleHash", "episodeHash"]):
                raise RuntimeError("Hardware Capture replay source hashes are invalid")
            if source["episodeHash"] != request["trajectoryHash"]:
                raise RuntimeError("Hardware Capture episode hash differs from replay trajectory")
            manifest_kind = "mujica-hardware-capture-replay"
            manifest_version = 4
        elif source_kind == "digital-twin-audit-prediction":
            required = ["auditId", "auditHash", "captureId", "captureHash", "bundleId", "bundleHash", "episodeId", "episodeHash", "predictionHash"]
            if any(not isinstance(source.get(key), str) or not source[key] for key in required):
                raise RuntimeError("Digital Twin prediction replay source identity is incomplete")
            if any(not _is_sha256(source[key]) for key in ["auditHash", "captureHash", "bundleHash", "episodeHash", "predictionHash"]):
                raise RuntimeError("Digital Twin prediction replay source hashes are invalid")
            if source["predictionHash"] != request["trajectoryHash"]:
                raise RuntimeError("Digital Twin prediction hash differs from replay trajectory")
            manifest_kind = "mujica-digital-twin-prediction-replay"
            manifest_version = 4
        else:
            raise RuntimeError("Replay source kind is unsupported")
        identity = {
            "renderer": RENDERER_ID,
            "runtimeVersion": request["runtimeVersion"],
            "runtimeSourceHash": request["runtimeSourceHash"],
            "mujocoVersion": mujoco.__version__,
            "source": source,
            "assemblyHash": request["assemblyHash"],
            "modelHash": request["modelHash"],
            "trajectoryHash": request["trajectoryHash"],
            "settings": settings,
        }
    replay_id = f"replay-{hash_json(identity)[:16]}"
    target = output_root / replay_id
    rows = [json.loads(line) for line in trajectory_path.read_text().splitlines() if line.strip()]
    selected, source_frame_indices, sampling = select_replay_rows(rows, settings)

    manifest = {
        "version": manifest_version,
        "id": replay_id,
        "kind": manifest_kind,
        **identity,
        "frameCount": len(selected),
        "sourceFrameCount": len(rows),
        "sourceFrameIndices": source_frame_indices,
        "sampling": sampling,
        "renderMode": "webgl-scene-v1",
        "sceneScript": "scene.js",
        "frameTimes": [float(row["time"]) for row in selected],
        "completed": True,
    }
    manifest_path = target / "manifest.json"
    if manifest_path.exists():
        existing = json.loads(manifest_path.read_text())
        existing_core = {key: value for key, value in existing.items() if key != "sceneHash"}
        if existing_core != manifest: raise RuntimeError(f"Replay identity collision at {target}")
        _assert_complete_replay(target, existing.get("sceneHash"))
        return {"id": replay_id, "path": str(target), "manifest": existing, "cached": True}

    model = mujoco.MjModel.from_xml_path(str(model_path))
    data = mujoco.MjData(model)

    def writer(directory: Path) -> None:
        scene_frames = []
        for index, row in enumerate(selected):
            qpos = np.asarray(row["qpos"], dtype=np.float64)
            if qpos.shape != (model.nq,):
                raise RuntimeError(f"Replay frame {index} has qpos size {qpos.size}; model expects {model.nq}")
            data.qpos[:] = qpos
            mujoco.mj_forward(model, data)
            scene_frames.append({
                "qpos": _rounded(qpos[:3]),
                "geomPositions": _rounded(data.geom_xpos),
                "geomMatrices": _rounded(data.geom_xmat),
            })
        scene = {
            "version": 1,
            "kind": "mujica-webgl-replay-scene",
            "replayId": replay_id,
            "model": _scene_model(model),
            "frames": scene_frames,
        }
        scene_script = (
            "window.__MUJICA_STUDIO_REPLAY_SCENES__="
            "window.__MUJICA_STUDIO_REPLAY_SCENES__||{};"
            f"window.__MUJICA_STUDIO_REPLAY_SCENES__[{json.dumps(replay_id)}]="
            f"{canonical_json(scene)};\n"
        )
        scene_path = directory / "scene.js"
        scene_path.write_text(scene_script)
        write_json(directory / "manifest.json", {
            **manifest,
            "sceneHash": hash_file(scene_path),
        })

    atomic_directory(target, writer)
    published = json.loads((target / "manifest.json").read_text())
    _assert_complete_replay(target, published.get("sceneHash"))
    return {"id": replay_id, "path": str(target), "manifest": published, "cached": False}
