from __future__ import annotations

import numpy as np


class MinimumJerkVelocityProfile:
    """Replayable vector velocity reference with continuous acceleration/jerk.

    A new motion intent replans one quintic segment from the current
    velocity, acceleration, and jerk to the requested velocity with zero
    terminal acceleration and jerk.  Segment duration is expanded until the
    authored acceleration and jerk bounds are satisfied on every axis.
    """

    def __init__(self, size: int, minimum_duration_seconds: float) -> None:
        if size <= 0:
            raise RuntimeError("Motion profile size must be positive")
        if not 0.0 < minimum_duration_seconds <= 1.0:
            raise RuntimeError(
                "Motion profile minimum duration must be inside (0, 1]"
            )
        self.size = int(size)
        self.minimum_duration_seconds = float(minimum_duration_seconds)
        self.reset()

    def reset(self) -> None:
        self.start_time_seconds = 0.0
        self.duration_seconds = 0.0
        self.coefficients = np.zeros((self.size, 6), dtype=np.float64)
        self.target = np.zeros(self.size, dtype=np.float64)
        self.value = np.zeros(self.size, dtype=np.float64)
        self.acceleration = np.zeros(self.size, dtype=np.float64)
        self.jerk = np.zeros(self.size, dtype=np.float64)
        self.active = False

    @staticmethod
    def _coefficients(
        initial_value: np.ndarray,
        initial_acceleration: np.ndarray,
        initial_jerk: np.ndarray,
        target: np.ndarray,
        duration_seconds: float,
    ) -> np.ndarray:
        duration = float(duration_seconds)
        coefficients = np.zeros((initial_value.size, 6), dtype=np.float64)
        coefficients[:, 0] = initial_value
        coefficients[:, 1] = initial_acceleration
        coefficients[:, 2] = 0.5 * initial_jerk
        matrix = np.asarray(
            [
                [duration**3, duration**4, duration**5],
                [
                    3.0 * duration**2,
                    4.0 * duration**3,
                    5.0 * duration**4,
                ],
                [
                    6.0 * duration,
                    12.0 * duration**2,
                    20.0 * duration**3,
                ],
            ],
            dtype=np.float64,
        )
        known_terminal_value = (
            coefficients[:, 0]
            + coefficients[:, 1] * duration
            + coefficients[:, 2] * duration**2
        )
        known_terminal_acceleration = (
            coefficients[:, 1]
            + 2.0 * coefficients[:, 2] * duration
        )
        known_terminal_jerk = 2.0 * coefficients[:, 2]
        right_hand_side = np.column_stack(
            (
                target - known_terminal_value,
                -known_terminal_acceleration,
                -known_terminal_jerk,
            )
        )
        coefficients[:, 3:] = np.linalg.solve(
            matrix,
            right_hand_side.T,
        ).T
        return coefficients

    @staticmethod
    def _sample_coefficients(
        coefficients: np.ndarray,
        elapsed_seconds: np.ndarray,
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        time = np.asarray(elapsed_seconds, dtype=np.float64).reshape(-1, 1)
        value = (
            coefficients[:, 0]
            + time * coefficients[:, 1]
            + time**2 * coefficients[:, 2]
            + time**3 * coefficients[:, 3]
            + time**4 * coefficients[:, 4]
            + time**5 * coefficients[:, 5]
        )
        acceleration = (
            coefficients[:, 1]
            + 2.0 * time * coefficients[:, 2]
            + 3.0 * time**2 * coefficients[:, 3]
            + 4.0 * time**3 * coefficients[:, 4]
            + 5.0 * time**4 * coefficients[:, 5]
        )
        jerk = (
            2.0 * coefficients[:, 2]
            + 6.0 * time * coefficients[:, 3]
            + 12.0 * time**2 * coefficients[:, 4]
            + 20.0 * time**3 * coefficients[:, 5]
        )
        return value, acceleration, jerk

    def plan(
        self,
        target: np.ndarray,
        time_seconds: float,
        acceleration_limit: np.ndarray,
        jerk_limit: np.ndarray,
    ) -> None:
        target = np.asarray(target, dtype=np.float64).reshape(-1)
        acceleration_limit = np.asarray(
            acceleration_limit, dtype=np.float64
        ).reshape(-1)
        jerk_limit = np.asarray(jerk_limit, dtype=np.float64).reshape(-1)
        if (
            target.shape != (self.size,)
            or acceleration_limit.shape != (self.size,)
            or jerk_limit.shape != (self.size,)
            or not np.all(np.isfinite(target))
            or not np.all(np.isfinite(acceleration_limit))
            or not np.all(np.isfinite(jerk_limit))
            or np.any(acceleration_limit <= 0.0)
            or np.any(jerk_limit <= 0.0)
        ):
            raise RuntimeError(
                "Motion profile target and limits must be finite vectors "
                "with positive bounds"
            )
        now = float(time_seconds)
        self.sample(now)
        initial_value = self.value.copy()
        initial_acceleration = self.acceleration.copy()
        initial_jerk = self.jerk.copy()
        delta = np.abs(target - initial_value)
        duration = max(
            self.minimum_duration_seconds,
            float(np.max(1.875 * delta / acceleration_limit)),
            float(np.max(np.sqrt(5.8 * delta / jerk_limit))),
            float(np.max(2.0 * np.abs(initial_acceleration) / jerk_limit)),
        )
        sample_fraction = np.linspace(0.0, 1.0, 257)
        for _ in range(80):
            coefficients = self._coefficients(
                initial_value,
                initial_acceleration,
                initial_jerk,
                target,
                duration,
            )
            _, acceleration, jerk = self._sample_coefficients(
                coefficients,
                sample_fraction * duration,
            )
            if (
                np.all(
                    np.max(np.abs(acceleration), axis=0)
                    <= acceleration_limit + 1e-9
                )
                and np.all(
                    np.max(np.abs(jerk), axis=0)
                    <= jerk_limit + 1e-9
                )
            ):
                break
            duration *= 1.12
        else:
            raise RuntimeError(
                "Motion profile could not satisfy acceleration/jerk bounds"
            )
        self.start_time_seconds = now
        self.duration_seconds = float(duration)
        self.coefficients = coefficients
        self.target = target.copy()
        self.active = bool(
            np.max(np.abs(target - initial_value)) > 1e-12
            or np.max(np.abs(initial_acceleration)) > 1e-12
            or np.max(np.abs(initial_jerk)) > 1e-12
        )
        self.value = initial_value
        self.acceleration = initial_acceleration
        self.jerk = initial_jerk

    def sample(self, time_seconds: float) -> np.ndarray:
        if not self.active:
            return self.value.copy()
        elapsed = max(0.0, float(time_seconds) - self.start_time_seconds)
        if elapsed + 1e-12 >= self.duration_seconds:
            self.value = self.target.copy()
            self.acceleration.fill(0.0)
            self.jerk.fill(0.0)
            self.active = False
            return self.value.copy()
        value, acceleration, jerk = self._sample_coefficients(
            self.coefficients,
            np.asarray([elapsed], dtype=np.float64),
        )
        self.value = value[0].copy()
        self.acceleration = acceleration[0].copy()
        self.jerk = jerk[0].copy()
        return self.value.copy()

    def progress(self, time_seconds: float) -> float:
        if not self.active:
            return 1.0
        return float(
            np.clip(
                (float(time_seconds) - self.start_time_seconds)
                / max(self.duration_seconds, 1e-12),
                0.0,
                1.0,
            )
        )
