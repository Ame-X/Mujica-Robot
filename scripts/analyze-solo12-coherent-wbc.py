#!/usr/bin/env python3
"""Screen a dynamics-consistent contact WBC on immutable Solo12 Run frames.

This is a non-promoting analysis tool. It reconstructs the exact MuJoCo state
from a Run and solves one dense convex QP whose variables are generalized
acceleration, measured contact forces, and actuator torque. Dynamics, stance
acceleration, friction, force, torque, and reserved slew limits are constraints;
base and joint tracking share the same objective.
"""

from __future__ import annotations

import argparse
import json
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import mujoco
import numpy as np


LEG_NAMES = ("fl", "fr", "rl", "rr")


@dataclass(frozen=True)
class QpResult:
    x: np.ndarray
    iterations: int
    primal_residual: float
    dual_residual: float
    elapsed_ms: float


def _read_trajectory(path: Path) -> list[dict[str, Any]]:
    with path.open("r", encoding="utf-8") as source:
        return [json.loads(line) for line in source if line.strip()]


def _nearest_index(rows: list[dict[str, Any]], target: float) -> int:
    return min(
        range(len(rows)),
        key=lambda index: abs(float(rows[index]["time"]) - target),
    )


def _target_velocity(
    rows: list[dict[str, Any]], index: int
) -> np.ndarray:
    before = max(0, index - 2)
    after = min(len(rows) - 1, index + 2)
    before_target = np.asarray(
        rows[before]["controllerTelemetry"]["jointTargetsRad"],
        dtype=np.float64,
    ).reshape(-1)
    after_target = np.asarray(
        rows[after]["controllerTelemetry"]["jointTargetsRad"],
        dtype=np.float64,
    ).reshape(-1)
    elapsed = float(rows[after]["time"]) - float(rows[before]["time"])
    if elapsed <= 0.0:
        return np.zeros_like(before_target)
    return np.clip((after_target - before_target) / elapsed, -8.0, 8.0)


def _previous_wbc_action(
    rows: list[dict[str, Any]], index: int
) -> np.ndarray:
    action = np.asarray(rows[index]["action"], dtype=np.float64)
    for prior in range(index - 1, max(-1, index - 8), -1):
        candidate = np.asarray(rows[prior]["action"], dtype=np.float64)
        if not np.array_equal(candidate, action):
            return candidate
    return np.asarray(rows[max(0, index - 2)]["action"], dtype=np.float64)


def _constraint_violation(
    values: np.ndarray, lower: np.ndarray, upper: np.ndarray
) -> float:
    return float(
        max(
            np.max(np.maximum(lower - values, 0.0), initial=0.0),
            np.max(np.maximum(values - upper, 0.0), initial=0.0),
        )
    )


def _solve_box_qp_admm(
    hessian: np.ndarray,
    gradient: np.ndarray,
    constraint: np.ndarray,
    lower: np.ndarray,
    upper: np.ndarray,
    *,
    variable_scale: np.ndarray | None = None,
    maximum_iterations: int = 2000,
    tolerance: float = 1e-6,
    rho: float = 1.0,
    sigma: float = 1e-7,
    relaxation: float = 1.6,
) -> QpResult:
    """Solve 0.5*x'Hx + g'x with l <= A*x <= u using dense ADMM."""

    scale = (
        np.ones(hessian.shape[0], dtype=np.float64)
        if variable_scale is None
        else np.asarray(variable_scale, dtype=np.float64)
    )
    scaled_hessian = scale[:, None] * hessian * scale[None, :]
    scaled_gradient = scale * gradient
    column_scaled_constraint = constraint * scale[None, :]
    row_norm = np.linalg.norm(column_scaled_constraint, axis=1)
    row_scale = np.where(row_norm > 1e-12, 1.0 / row_norm, 1.0)
    scaled_constraint = row_scale[:, None] * column_scaled_constraint
    scaled_lower = row_scale * lower
    scaled_upper = row_scale * upper

    def factor(current_rho: float) -> np.ndarray:
        system = (
            scaled_hessian
            + sigma * np.eye(hessian.shape[0], dtype=np.float64)
            + current_rho * scaled_constraint.T @ scaled_constraint
        )
        return np.linalg.inv(system)

    inverse_system = factor(rho)
    scaled_x = np.zeros(hessian.shape[0], dtype=np.float64)
    z = np.clip(scaled_constraint @ scaled_x, scaled_lower, scaled_upper)
    scaled_dual = np.zeros_like(z)
    primal_residual = float("inf")
    dual_residual = float("inf")
    started = time.perf_counter()

    for iteration in range(1, maximum_iterations + 1):
        previous_z = z.copy()
        rhs = (
            sigma * scaled_x
            - scaled_gradient
            + rho * scaled_constraint.T @ (z - scaled_dual)
        )
        scaled_x = inverse_system @ rhs
        applied = scaled_constraint @ scaled_x
        relaxed = relaxation * applied + (1.0 - relaxation) * previous_z
        z = np.clip(relaxed + scaled_dual, scaled_lower, scaled_upper)
        scaled_dual += relaxed - z
        primal_residual = float(
            np.linalg.norm(applied - z, ord=np.inf)
        )
        dual_residual = float(
            np.linalg.norm(
                rho * scaled_constraint.T @ (z - previous_z),
                ord=np.inf,
            )
        )
        if primal_residual <= tolerance and dual_residual <= tolerance:
            break
        if iteration % 50 == 0:
            old_rho = rho
            if primal_residual > 8.0 * max(dual_residual, 1e-12):
                rho = min(rho * 2.0, 1e6)
            elif dual_residual > 8.0 * max(primal_residual, 1e-12):
                rho = max(rho / 2.0, 1e-6)
            if rho != old_rho:
                scaled_dual *= old_rho / rho
                inverse_system = factor(rho)

    return QpResult(
        x=scale * scaled_x,
        iterations=iteration,
        primal_residual=primal_residual,
        dual_residual=dual_residual,
        elapsed_ms=(time.perf_counter() - started) * 1000.0,
    )


def _model_indices(model: mujoco.MjModel) -> tuple[np.ndarray, np.ndarray]:
    free_joints = [
        joint_id
        for joint_id in range(model.njnt)
        if model.jnt_type[joint_id] == mujoco.mjtJoint.mjJNT_FREE
    ]
    if len(free_joints) != 1:
        raise RuntimeError("Expected exactly one free joint")
    free_dof = int(model.jnt_dofadr[free_joints[0]])
    base_dofs = np.arange(free_dof, free_dof + 6, dtype=np.int64)
    actuated_dofs = np.asarray(
        [
            int(model.jnt_dofadr[int(model.actuator_trnid[index, 0])])
            for index in range(model.nu)
        ],
        dtype=np.int64,
    )
    return base_dofs, actuated_dofs


def _site_jacobians(
    model: mujoco.MjModel,
    data: mujoco.MjData,
    active_legs: np.ndarray,
) -> tuple[list[np.ndarray], list[np.ndarray]]:
    jacobians: list[np.ndarray] = []
    jacobian_dots: list[np.ndarray] = []
    for leg in active_legs:
        site_id = mujoco.mj_name2id(
            model,
            mujoco.mjtObj.mjOBJ_SITE,
            f"foot-{LEG_NAMES[int(leg)]}-site",
        )
        if site_id < 0:
            raise RuntimeError(f"Missing exact foot site for {LEG_NAMES[int(leg)]}")
        jacobian = np.zeros((3, model.nv), dtype=np.float64)
        rotational = np.zeros_like(jacobian)
        mujoco.mj_jacSite(model, data, jacobian, rotational, site_id)
        jacobian_dot = np.zeros_like(jacobian)
        rotational_dot = np.zeros_like(jacobian)
        mujoco.mj_jacDot(
            model,
            data,
            jacobian_dot,
            rotational_dot,
            np.asarray(data.site_xpos[site_id], dtype=np.float64),
            int(model.site_bodyid[site_id]),
        )
        jacobians.append(jacobian)
        jacobian_dots.append(jacobian_dot)
    return jacobians, jacobian_dots


def _desired_acceleration(
    model: mujoco.MjModel,
    data: mujoco.MjData,
    row: dict[str, Any],
    target_velocity: np.ndarray,
    base_dofs: np.ndarray,
    actuated_dofs: np.ndarray,
) -> np.ndarray:
    telemetry = row["controllerTelemetry"]
    target = np.asarray(telemetry["jointTargetsRad"], dtype=np.float64).reshape(-1)
    qpos_indices = np.asarray(
        [
            int(model.jnt_qposadr[int(model.actuator_trnid[index, 0])])
            for index in range(model.nu)
        ],
        dtype=np.int64,
    )
    desired = np.zeros(model.nv, dtype=np.float64)
    desired[actuated_dofs] = (
        80.0 * (target - data.qpos[qpos_indices])
        + 8.0 * (target_velocity - data.qvel[actuated_dofs])
    )

    desired_wrench_raw = telemetry.get("rankPriorityDesiredWrench")
    if desired_wrench_raw is not None:
        mass_matrix = np.zeros((model.nv, model.nv), dtype=np.float64)
        mujoco.mj_fullM(model, data, mass_matrix)
        target_wrench = np.asarray(desired_wrench_raw, dtype=np.float64)
        coupled_joint_force = (
            mass_matrix[np.ix_(base_dofs, actuated_dofs)]
            @ desired[actuated_dofs]
        )
        desired[base_dofs] = np.linalg.solve(
            mass_matrix[np.ix_(base_dofs, base_dofs)],
            target_wrench - data.qfrc_bias[base_dofs] - coupled_joint_force,
        )
        return desired

    command = np.asarray(
        telemetry.get("filteredMotionCommand", row["motionReference"]),
        dtype=np.float64,
    )
    desired[base_dofs[:2]] = 14.0 * (command[:2] - data.qvel[base_dofs[:2]])
    desired[base_dofs[2]] = (
        80.0 * (0.235 - data.qpos[2]) - 16.0 * data.qvel[base_dofs[2]]
    )
    quaternion = data.qpos[3:7]
    w, x, y, z = quaternion
    roll = np.arctan2(2.0 * (w * x + y * z), 1.0 - 2.0 * (x * x + y * y))
    pitch = np.arcsin(np.clip(2.0 * (w * y - z * x), -1.0, 1.0))
    desired[base_dofs[3]] = -65.0 * roll - 11.0 * data.qvel[base_dofs[3]]
    desired[base_dofs[4]] = -65.0 * pitch - 11.0 * data.qvel[base_dofs[4]]
    desired[base_dofs[5]] = 10.0 * (command[2] - data.qvel[base_dofs[5]])
    return desired


def _analyze_frame(
    model: mujoco.MjModel,
    rows: list[dict[str, Any]],
    index: int,
    *,
    contact_threshold: float,
    maximum_force: float,
    friction: float,
    maximum_torque: float,
    maximum_slew_per_update: float,
    slew_reserve_fraction: float,
) -> dict[str, Any]:
    row = rows[index]
    data = mujoco.MjData(model)
    data.qpos[:] = np.asarray(row["qpos"], dtype=np.float64)
    data.qvel[:] = np.asarray(row["qvel"], dtype=np.float64)
    mujoco.mj_forward(model, data)
    base_dofs, actuated_dofs = _model_indices(model)
    measured_forces = np.asarray(row["footContactForce"], dtype=np.float64)
    active_legs = np.flatnonzero(measured_forces >= contact_threshold)
    if active_legs.size == 0:
        raise RuntimeError(f"Frame {row['step']} has no measured contact")
    jacobians, jacobian_dots = _site_jacobians(
        model, data, active_legs
    )
    target_velocity = _target_velocity(rows, index)
    desired_qacc = _desired_acceleration(
        model,
        data,
        row,
        target_velocity,
        base_dofs,
        actuated_dofs,
    )
    previous_action = _previous_wbc_action(rows, index)

    qacc_start = 0
    force_start = model.nv
    torque_start = force_start + 3 * active_legs.size
    variable_count = torque_start + model.nu
    mass_matrix = np.zeros((model.nv, model.nv), dtype=np.float64)
    mujoco.mj_fullM(model, data, mass_matrix)

    hessian = np.eye(variable_count, dtype=np.float64) * 1e-9
    gradient = np.zeros(variable_count, dtype=np.float64)
    task_weights_raw = row["controllerTelemetry"].get("rankPriorityTaskWeights")
    base_weights = (
        np.asarray(task_weights_raw, dtype=np.float64)
        if task_weights_raw is not None
        else np.asarray([0.5, 0.5, 2.0, 3.0, 3.0, 4.0])
    )
    base_scales = np.asarray([20.0, 20.0, 30.0, 80.0, 80.0, 50.0])
    base_diagonal = (base_weights / base_scales) ** 2
    joint_diagonal = np.full(model.nu, 1.0 / (20.0**2), dtype=np.float64)
    hessian[base_dofs, base_dofs] += base_diagonal
    gradient[base_dofs] -= base_diagonal * desired_qacc[base_dofs]
    hessian[actuated_dofs, actuated_dofs] += joint_diagonal
    gradient[actuated_dofs] -= joint_diagonal * desired_qacc[actuated_dofs]
    force_slice = slice(force_start, torque_start)
    torque_slice = slice(torque_start, variable_count)
    force_diagonal = np.full(3 * active_legs.size, 1e-4 / (maximum_force**2))
    torque_diagonal = np.full(model.nu, 0.02 / (maximum_torque**2))
    hessian[force_slice, force_slice] += force_diagonal
    hessian[torque_slice, torque_slice] += torque_diagonal
    gradient[torque_slice] -= torque_diagonal * previous_action

    contact_stabilization = 20.0
    tangential_task_diagonal = 0.25 / (30.0**2)
    normal_task_diagonal = 1.0 / (10.0**2)
    for jacobian, jacobian_dot in zip(jacobians, jacobian_dots, strict=True):
        contact_target = -(
            jacobian_dot @ data.qvel
            + contact_stabilization * (jacobian @ data.qvel)
        )
        for axes, diagonal in (
            (slice(0, 2), tangential_task_diagonal),
            (slice(2, 3), normal_task_diagonal),
        ):
            task_map = jacobian[axes]
            task_target = contact_target[axes]
            hessian[: model.nv, : model.nv] += (
                diagonal * task_map.T @ task_map
            )
            gradient[: model.nv] -= diagonal * task_map.T @ task_target

    constraint_rows: list[np.ndarray] = []
    lower: list[float] = []
    upper: list[float] = []

    dynamics = np.zeros((model.nv, variable_count), dtype=np.float64)
    dynamics[:, qacc_start:force_start] = mass_matrix
    for contact_index, jacobian in enumerate(jacobians):
        dynamics[
            :,
            force_start + 3 * contact_index : force_start + 3 * contact_index + 3,
        ] = -jacobian.T
    for actuator_index, dof in enumerate(actuated_dofs):
        dynamics[dof, torque_start + actuator_index] = -1.0
    for row_index in range(model.nv):
        constraint_rows.append(dynamics[row_index])
        target = -float(data.qfrc_bias[row_index])
        lower.append(target)
        upper.append(target)

    for contact_index in range(active_legs.size):
        fx = force_start + 3 * contact_index
        fy = fx + 1
        fz = fx + 2
        for tangent, sign in ((fx, 1.0), (fx, -1.0), (fy, 1.0), (fy, -1.0)):
            constraint_row = np.zeros(variable_count, dtype=np.float64)
            constraint_row[tangent] = sign
            constraint_row[fz] = -friction
            constraint_rows.append(constraint_row)
            lower.append(-np.inf)
            upper.append(0.0)
        normal_row = np.zeros(variable_count, dtype=np.float64)
        normal_row[fz] = 1.0
        constraint_rows.append(normal_row)
        lower.append(0.0)
        upper.append(maximum_force)

    reserved_slew = maximum_slew_per_update * slew_reserve_fraction
    torque_lower = np.maximum(-maximum_torque, previous_action - reserved_slew)
    torque_upper = np.minimum(maximum_torque, previous_action + reserved_slew)
    for actuator_index in range(model.nu):
        constraint_row = np.zeros(variable_count, dtype=np.float64)
        constraint_row[torque_start + actuator_index] = 1.0
        constraint_rows.append(constraint_row)
        lower.append(float(torque_lower[actuator_index]))
        upper.append(float(torque_upper[actuator_index]))

    constraint = np.asarray(constraint_rows, dtype=np.float64)
    lower_array = np.asarray(lower, dtype=np.float64)
    upper_array = np.asarray(upper, dtype=np.float64)
    result = _solve_box_qp_admm(
        hessian,
        gradient,
        constraint,
        lower_array,
        upper_array,
        variable_scale=np.concatenate(
            [
                np.asarray([20.0, 20.0, 30.0, 80.0, 80.0, 50.0]),
                np.full(model.nv - 6, 150.0, dtype=np.float64),
                np.full(3 * active_legs.size, maximum_force, dtype=np.float64),
                np.full(model.nu, maximum_torque, dtype=np.float64),
            ]
        ),
    )
    qacc = result.x[: model.nv]
    forces = result.x[force_slice].reshape(-1, 3)
    torque = result.x[torque_slice]
    dynamics_residual = dynamics @ result.x + data.qfrc_bias
    normal_contact_residuals = np.asarray(
        [
            (
                jacobian @ qacc
                + jacobian_dot @ data.qvel
                + contact_stabilization * (jacobian @ data.qvel)
            )[2]
            for jacobian, jacobian_dot in zip(
                jacobians, jacobian_dots, strict=True
            )
        ],
        dtype=np.float64,
    )
    tangential_contact_residuals = np.concatenate(
        [
            (
                jacobian @ qacc
                + jacobian_dot @ data.qvel
                + contact_stabilization * (jacobian @ data.qvel)
            )[:2]
            for jacobian, jacobian_dot in zip(
                jacobians, jacobian_dots, strict=True
            )
        ]
    )
    tangential_margin = min(
        (
            friction * force[2] - max(abs(force[0]), abs(force[1]))
            for force in forces
        ),
        default=0.0,
    )
    maximum_slew = float(np.max(np.abs(torque - previous_action)))
    return {
        "timeSeconds": float(row["time"]),
        "step": int(row["step"]),
        "activeLegs": [LEG_NAMES[int(leg)] for leg in active_legs],
        "activeContactCount": int(active_legs.size),
        "iterations": result.iterations,
        "solveMilliseconds": result.elapsed_ms,
        "scaledPrimalResidual": result.primal_residual,
        "scaledDualResidual": result.dual_residual,
        "maximumConstraintViolation": _constraint_violation(
            constraint @ result.x, lower_array, upper_array
        ),
        "maximumDynamicsResidualNewton": float(
            np.linalg.norm(dynamics_residual, ord=np.inf)
        ),
        "maximumContactAccelerationResidual": float(
            np.linalg.norm(normal_contact_residuals, ord=np.inf)
        ),
        "contactAccelerationAuthority": "soft-compliant-task",
        "tangentialContactAccelerationResidualRms": float(
            np.sqrt(np.mean(tangential_contact_residuals**2))
        ),
        "minimumFrictionMarginNewton": float(tangential_margin),
        "minimumNormalForceMarginNewton": float(
            min(np.min(forces[:, 2]), maximum_force - np.max(forces[:, 2]))
        ),
        "minimumTorqueMarginNm": float(
            maximum_torque - np.max(np.abs(torque))
        ),
        "maximumSlewNm": maximum_slew,
        "reservedSlewLimitNm": reserved_slew,
        "remainingStepSlewNm": float(maximum_slew_per_update - maximum_slew),
        "weightedBaseAccelerationError": float(
            np.linalg.norm(
                base_weights
                * (qacc[base_dofs] - desired_qacc[base_dofs])
                / base_scales
            )
        ),
        "jointAccelerationErrorRms": float(
            np.sqrt(
                np.mean(
                    (qacc[actuated_dofs] - desired_qacc[actuated_dofs]) ** 2
                )
            )
        ),
        "desiredBaseAcceleration": desired_qacc[base_dofs].tolist(),
        "achievedBaseAcceleration": qacc[base_dofs].tolist(),
        "desiredJointAccelerationRms": float(
            np.sqrt(np.mean(desired_qacc[actuated_dofs] ** 2))
        ),
        "achievedJointAccelerationRms": float(
            np.sqrt(np.mean(qacc[actuated_dofs] ** 2))
        ),
        "previousTorqueNm": previous_action.tolist(),
        "forceNewton": forces.tolist(),
        "torqueNm": torque.tolist(),
    }


def _analyze_local_contact_mpc(
    model: mujoco.MjModel,
    rows: list[dict[str, Any]],
    index: int,
    *,
    contact_threshold: float,
    maximum_torque: float,
    maximum_slew_per_update: float,
    slew_reserve_fraction: float,
) -> dict[str, Any]:
    """Linearize the exact MuJoCo contact plant and optimize actuator torque."""

    started = time.perf_counter()
    row = rows[index]
    data = mujoco.MjData(model)
    data.qpos[:] = np.asarray(row["qpos"], dtype=np.float64)
    data.qvel[:] = np.asarray(row["qvel"], dtype=np.float64)
    base_dofs, actuated_dofs = _model_indices(model)
    target_velocity = _target_velocity(rows, index)
    previous_action = _previous_wbc_action(rows, index)
    data.ctrl[:] = previous_action
    mujoco.mj_forward(model, data)
    desired_qacc = _desired_acceleration(
        model,
        data,
        row,
        target_velocity,
        base_dofs,
        actuated_dofs,
    )
    reference_qacc = data.qacc.copy()
    finite_difference = 0.01
    torque_map = np.zeros((model.nv, model.nu), dtype=np.float64)
    for actuator_index in range(model.nu):
        data.ctrl[:] = previous_action
        data.ctrl[actuator_index] += finite_difference
        mujoco.mj_forward(model, data)
        torque_map[:, actuator_index] = (
            data.qacc - reference_qacc
        ) / finite_difference

    telemetry = row["controllerTelemetry"]
    task_weights_raw = telemetry.get("rankPriorityTaskWeights")
    base_weights = (
        np.asarray(task_weights_raw, dtype=np.float64)
        if task_weights_raw is not None
        else np.asarray([0.5, 0.5, 2.0, 3.0, 3.0, 4.0])
    )
    base_scales = np.asarray([20.0, 20.0, 30.0, 80.0, 80.0, 50.0])
    selected_dofs = np.concatenate([base_dofs, actuated_dofs])
    selected_weights = np.concatenate(
        [base_weights / base_scales, np.full(model.nu, 1.0 / 20.0)]
    )
    weighted_map = selected_weights[:, None] * torque_map[selected_dofs]
    weighted_error = selected_weights * (
        reference_qacc[selected_dofs] - desired_qacc[selected_dofs]
    )
    torque_regularization = 0.02 / (maximum_torque**2)
    hessian = (
        weighted_map.T @ weighted_map
        + torque_regularization * np.eye(model.nu, dtype=np.float64)
    )
    gradient_offset = weighted_map.T @ weighted_error
    lipschitz = max(float(np.linalg.norm(hessian, ord=2)), 1e-12)
    reserved_slew = maximum_slew_per_update * slew_reserve_fraction
    lower = np.maximum(-maximum_torque, previous_action - reserved_slew)
    upper = np.minimum(maximum_torque, previous_action + reserved_slew)
    delta_lower = lower - previous_action
    delta_upper = upper - previous_action
    delta = np.zeros(model.nu, dtype=np.float64)
    iterations = 0
    for iterations in range(1, 257):
        previous_delta = delta.copy()
        gradient = hessian @ delta + gradient_offset
        delta = np.clip(
            delta - gradient / lipschitz,
            delta_lower,
            delta_upper,
        )
        if np.linalg.norm(delta - previous_delta, ord=np.inf) <= 1e-9:
            break

    torque = previous_action + delta
    predicted_qacc = reference_qacc + torque_map @ delta
    data.ctrl[:] = torque
    mujoco.mj_forward(model, data)
    actual_qacc = data.qacc.copy()
    active_legs = np.flatnonzero(
        np.asarray(row["footContactForce"], dtype=np.float64)
        >= contact_threshold
    )

    def task_error(acceleration: np.ndarray) -> tuple[float, float, float]:
        base_error = float(
            np.linalg.norm(
                base_weights
                * (acceleration[base_dofs] - desired_qacc[base_dofs])
                / base_scales
            )
        )
        joint_error = float(
            np.sqrt(
                np.mean(
                    (
                        acceleration[actuated_dofs]
                        - desired_qacc[actuated_dofs]
                    )
                    ** 2
                )
            )
        )
        combined = float(
            np.linalg.norm(
                selected_weights
                * (acceleration[selected_dofs] - desired_qacc[selected_dofs])
            )
        )
        return base_error, joint_error, combined

    reference_error = task_error(reference_qacc)
    predicted_error = task_error(predicted_qacc)
    actual_error = task_error(actual_qacc)
    return {
        "timeSeconds": float(row["time"]),
        "step": int(row["step"]),
        "activeLegs": [LEG_NAMES[int(leg)] for leg in active_legs],
        "activeContactCount": int(active_legs.size),
        "iterations": iterations,
        "solveMilliseconds": (time.perf_counter() - started) * 1000.0,
        "minimumTorqueMarginNm": float(
            maximum_torque - np.max(np.abs(torque))
        ),
        "maximumSlewNm": float(np.max(np.abs(delta))),
        "reservedSlewLimitNm": reserved_slew,
        "remainingStepSlewNm": float(
            maximum_slew_per_update - np.max(np.abs(delta))
        ),
        "referenceWeightedBaseAccelerationError": reference_error[0],
        "predictedWeightedBaseAccelerationError": predicted_error[0],
        "actualWeightedBaseAccelerationError": actual_error[0],
        "referenceJointAccelerationErrorRms": reference_error[1],
        "predictedJointAccelerationErrorRms": predicted_error[1],
        "actualJointAccelerationErrorRms": actual_error[1],
        "referenceCombinedTaskError": reference_error[2],
        "predictedCombinedTaskError": predicted_error[2],
        "actualCombinedTaskError": actual_error[2],
        "linearizationErrorInf": float(
            np.linalg.norm(actual_qacc - predicted_qacc, ord=np.inf)
        ),
        "desiredBaseAcceleration": desired_qacc[base_dofs].tolist(),
        "referenceBaseAcceleration": reference_qacc[base_dofs].tolist(),
        "actualBaseAcceleration": actual_qacc[base_dofs].tolist(),
        "previousTorqueNm": previous_action.tolist(),
        "torqueNm": torque.tolist(),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("run", type=Path)
    parser.add_argument(
        "--times",
        default="6.42,6.55,6.64,7.80,8.00,8.40",
        help="Comma-separated Run times in seconds",
    )
    parser.add_argument("--contact-threshold", type=float, default=1.5)
    parser.add_argument("--maximum-force", type=float, default=30.0)
    parser.add_argument("--friction", type=float, default=0.6)
    parser.add_argument("--maximum-torque", type=float, default=2.5)
    parser.add_argument("--maximum-slew-per-update", type=float, default=0.05)
    parser.add_argument("--slew-reserve-fraction", type=float, default=0.8)
    parser.add_argument(
        "--method",
        choices=("coherent-contact-qp", "local-contact-mpc"),
        default="coherent-contact-qp",
    )
    arguments = parser.parse_args()

    run = arguments.run.resolve()
    model = mujoco.MjModel.from_xml_path(str(run / "inputs" / "model.xml"))
    rows = _read_trajectory(run / "trajectory.ndjson")
    times = [float(value) for value in arguments.times.split(",")]
    analyzer = (
        _analyze_frame
        if arguments.method == "coherent-contact-qp"
        else _analyze_local_contact_mpc
    )
    frames = [
        analyzer(
            model,
            rows,
            _nearest_index(rows, target_time),
            contact_threshold=arguments.contact_threshold,
            maximum_torque=arguments.maximum_torque,
            maximum_slew_per_update=arguments.maximum_slew_per_update,
            slew_reserve_fraction=arguments.slew_reserve_fraction,
            **(
                {
                    "maximum_force": arguments.maximum_force,
                    "friction": arguments.friction,
                }
                if arguments.method == "coherent-contact-qp"
                else {}
            ),
        )
        for target_time in times
    ]
    feasible = (
        all(
            frame["maximumConstraintViolation"] <= 1e-3
            and frame["maximumDynamicsResidualNewton"] <= 1e-3
            for frame in frames
        )
        if arguments.method == "coherent-contact-qp"
        else all(
            frame["actualCombinedTaskError"]
            <= frame["referenceCombinedTaskError"] + 1e-9
            and frame["minimumTorqueMarginNm"] >= -1e-9
            and frame["maximumSlewNm"]
            <= frame["reservedSlewLimitNm"] + 1e-9
            for frame in frames
        )
    )
    print(
        json.dumps(
            {
                "version": 1,
                "kind": "mujica-coherent-wbc-frame-analysis",
                "authority": "derived-non-promoting",
                "run": run.name,
                "solver": (
                    "dense-compliant-contact-box-qp-admm-v1"
                    if arguments.method == "coherent-contact-qp"
                    else "mujoco-local-contact-mpc-v1"
                ),
                "slewReserveFraction": arguments.slew_reserve_fraction,
                "feasible": feasible,
                "frames": frames,
            },
            indent=2,
            sort_keys=True,
        )
    )


if __name__ == "__main__":
    main()
