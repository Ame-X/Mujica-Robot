from __future__ import annotations

import numpy as np


def quaternion_pitch(quaternion: np.ndarray) -> float:
    """Return intrinsic Y pitch in radians for a MuJoCo wxyz quaternion."""
    w, x, y, z = np.asarray(quaternion, dtype=np.float64)
    return float(
        np.arcsin(
            np.clip(2.0 * (w * y - z * x), -1.0, 1.0)
        )
    )


def quaternion_body_tilt(quaternion: np.ndarray) -> float:
    """Return the yaw-invariant body-up/world-up angle in radians."""
    _, x, y, _ = np.asarray(quaternion, dtype=np.float64)
    world_up_dot_body_up = 1.0 - 2.0 * (x * x + y * y)
    return float(
        np.arccos(
            np.clip(world_up_dot_body_up, -1.0, 1.0)
        )
    )


def quaternion_yaw(quaternion: np.ndarray) -> float:
    """Return intrinsic Z yaw in radians for a MuJoCo wxyz quaternion."""
    w, x, y, z = np.asarray(quaternion, dtype=np.float64)
    return float(
        np.arctan2(
            2.0 * (w * z + x * y),
            1.0 - 2.0 * (y * y + z * z),
        )
    )
