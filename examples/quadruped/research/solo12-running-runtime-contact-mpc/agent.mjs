import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-runtime-contact-mpc") {
  throw new Error("This researcher only accepts the Runtime contact-MPC Lab");
}
const completed = (Array.isArray(request.history) ? request.history : [])
  .filter((entry) => entry?.verdict !== "CRASH");
if (completed.some((entry) =>
  entry?.strategy === "runtime-backed-local-contact-mpc-v3"
)) {
  process.stdout.write("null");
  process.exit(0);
}

const packageRoot = resolve(
  request.workspace,
  "controllers/solo12-running-analytic",
);
const controllerPath = resolve(packageRoot, "controller.py");
const trajectoryPath = resolve(packageRoot, "trajectory_trot.py");
const definitionPath = resolve(packageRoot, "controller.json");
const solverPath = resolve(packageRoot, "local_contact_mpc.py");

const replaceOnce = (source, before, after, label) => {
  const first = source.indexOf(before);
  if (first < 0 || source.indexOf(before, first + before.length) >= 0) {
    throw new Error(`Expected exactly one ${label} anchor`);
  }
  return source.slice(0, first) + after + source.slice(first + before.length);
};

const definition = JSON.parse(await readFile(definitionPath, "utf8"));
definition.config.locomotionGovernor.localContactMpc = {
  name: "runtime-finite-difference-teacher-residual-v2",
  slewReserveFraction: 0.8,
  maximumTeacherResidualTorqueNm: 0.005,
  finiteDifferenceTorqueNm: 0.01,
  maximumIterations: 128,
  convergenceTolerance: 1e-9,
  baseTaskWeights: [0.75, 0.75, 2.5, 4.0, 4.0, 5.0],
  baseAccelerationScales: [20.0, 20.0, 30.0, 80.0, 80.0, 50.0],
  jointAccelerationScale: 80.0,
  torqueRegularization: 0.001,
  minimumBaseErrorImprovement: 1e-6,
};
await writeFile(definitionPath, `${JSON.stringify(definition, null, 2)}\n`);

const solver = `from __future__ import annotations

import mujoco
import numpy as np


class RuntimeContactMpc:
    """One-step torque optimizer against the exact compiled MuJoCo plant."""

    def __init__(
        self,
        model,
        base_dofs,
        actuated_dofs,
        maximum_torque,
        config,
    ):
        self.model = model
        self.base_dofs = np.asarray(base_dofs, dtype=np.int64)
        self.actuated_dofs = np.asarray(actuated_dofs, dtype=np.int64)
        self.maximum_torque = float(maximum_torque)
        self.name = str(config["name"])
        self.slew_reserve_fraction = float(
            config["slewReserveFraction"]
        )
        self.maximum_teacher_residual_torque = float(
            config["maximumTeacherResidualTorqueNm"]
        )
        self.finite_difference_torque = float(
            config["finiteDifferenceTorqueNm"]
        )
        self.maximum_iterations = int(config["maximumIterations"])
        self.convergence_tolerance = float(
            config["convergenceTolerance"]
        )
        self.base_task_weights = np.asarray(
            config["baseTaskWeights"], dtype=np.float64
        )
        self.base_acceleration_scales = np.asarray(
            config["baseAccelerationScales"], dtype=np.float64
        )
        self.joint_acceleration_scale = float(
            config["jointAccelerationScale"]
        )
        self.torque_regularization = float(
            config["torqueRegularization"]
        )
        self.minimum_base_error_improvement = float(
            config["minimumBaseErrorImprovement"]
        )
        if (
            self.base_task_weights.shape != (6,)
            or self.base_acceleration_scales.shape != (6,)
            or np.any(self.base_task_weights <= 0.0)
            or np.any(self.base_acceleration_scales <= 0.0)
            or not 0.0 < self.slew_reserve_fraction < 1.0
            or self.maximum_teacher_residual_torque <= 0.0
            or self.finite_difference_torque <= 0.0
            or self.maximum_iterations <= 0
            or self.convergence_tolerance <= 0.0
            or self.joint_acceleration_scale <= 0.0
            or self.torque_regularization < 0.0
            or self.minimum_base_error_improvement < 0.0
        ):
            raise RuntimeError("Runtime contact MPC configuration is invalid")
        self.reset()

    def reset(self):
        self.requested = False
        self.active = False
        self.active_contacts = 0
        self.correction_applied = False
        self.iterations = 0
        self.reserved_slew_nm = 0.0
        self.remaining_step_slew_nm = 0.0
        self.previous_torque = np.zeros(self.model.nu, dtype=np.float64)
        self.reference_torque = np.zeros(self.model.nu, dtype=np.float64)
        self.selected_torque = np.zeros(self.model.nu, dtype=np.float64)
        self.selected_residual_torque = np.zeros(
            self.model.nu, dtype=np.float64
        )
        self.reference_base_error = 0.0
        self.selected_base_error = 0.0
        self.reference_joint_error = 0.0
        self.selected_joint_error = 0.0
        self.reference_combined_error = 0.0
        self.selected_combined_error = 0.0
        self.linearization_error = 0.0

    def mark_inactive(self, requested, active_contacts):
        self.requested = bool(requested)
        self.active = False
        self.active_contacts = int(active_contacts)
        self.correction_applied = False
        self.iterations = 0
        self.reserved_slew_nm = 0.0
        self.remaining_step_slew_nm = 0.0

    def _task_error(self, acceleration, desired):
        base_error = float(
            np.linalg.norm(
                self.base_task_weights
                * (
                    acceleration[self.base_dofs]
                    - desired[self.base_dofs]
                )
                / self.base_acceleration_scales
            )
        )
        joint_error = float(
            np.sqrt(
                np.mean(
                    (
                        acceleration[self.actuated_dofs]
                        - desired[self.actuated_dofs]
                    )
                    ** 2
                )
            )
        )
        selected_dofs = np.concatenate(
            [self.base_dofs, self.actuated_dofs]
        )
        weights = np.concatenate(
            [
                self.base_task_weights / self.base_acceleration_scales,
                np.full(
                    self.model.nu,
                    1.0 / self.joint_acceleration_scale,
                    dtype=np.float64,
                ),
            ]
        )
        combined = float(
            np.linalg.norm(
                weights
                * (acceleration[selected_dofs] - desired[selected_dofs])
            )
        )
        return base_error, joint_error, combined

    def solve(
        self,
        data,
        desired_acceleration,
        teacher_torque,
        previous_torque,
        maximum_slew_nm,
        active_contacts,
    ):
        desired = np.asarray(
            desired_acceleration, dtype=np.float64
        ).reshape(self.model.nv)
        teacher = np.asarray(
            teacher_torque, dtype=np.float64
        ).reshape(self.model.nu)
        previous = np.asarray(
            previous_torque, dtype=np.float64
        ).reshape(self.model.nu)
        reserved_slew = (
            float(maximum_slew_nm) * self.slew_reserve_fraction
        )
        slew_lower = np.maximum(
            -self.maximum_torque, previous - reserved_slew
        )
        slew_upper = np.minimum(
            self.maximum_torque, previous + reserved_slew
        )
        reference = np.clip(teacher, slew_lower, slew_upper)
        data.ctrl[:] = reference
        mujoco.mj_forward(self.model, data)
        reference_acceleration = data.qacc.copy()
        torque_map = np.zeros(
            (self.model.nv, self.model.nu), dtype=np.float64
        )
        for actuator_index in range(self.model.nu):
            data.ctrl[:] = reference
            probe_delta = min(
                self.finite_difference_torque,
                self.maximum_torque - reference[actuator_index],
            )
            if probe_delta <= 1e-12:
                probe_delta = -min(
                    self.finite_difference_torque,
                    reference[actuator_index] + self.maximum_torque,
                )
            data.ctrl[actuator_index] += probe_delta
            mujoco.mj_forward(self.model, data)
            torque_map[:, actuator_index] = (
                data.qacc - reference_acceleration
            ) / probe_delta

        selected_dofs = np.concatenate(
            [self.base_dofs, self.actuated_dofs]
        )
        weights = np.concatenate(
            [
                self.base_task_weights / self.base_acceleration_scales,
                np.full(
                    self.model.nu,
                    1.0 / self.joint_acceleration_scale,
                    dtype=np.float64,
                ),
            ]
        )
        weighted_map = weights[:, None] * torque_map[selected_dofs]
        weighted_error = weights * (
            reference_acceleration[selected_dofs] - desired[selected_dofs]
        )
        regularization = (
            self.torque_regularization
            / (self.maximum_teacher_residual_torque**2)
        )
        hessian = (
            weighted_map.T @ weighted_map
            + regularization
            * np.eye(self.model.nu, dtype=np.float64)
        )
        gradient_offset = weighted_map.T @ weighted_error
        lipschitz = max(float(np.linalg.norm(hessian, ord=2)), 1e-12)
        lower = np.maximum(
            slew_lower,
            reference - self.maximum_teacher_residual_torque,
        )
        upper = np.minimum(
            slew_upper,
            reference + self.maximum_teacher_residual_torque,
        )
        delta = np.zeros(self.model.nu, dtype=np.float64)
        for iteration in range(1, self.maximum_iterations + 1):
            old_delta = delta.copy()
            delta = np.clip(
                delta - (hessian @ delta + gradient_offset) / lipschitz,
                lower - reference,
                upper - reference,
            )
            if (
                np.linalg.norm(delta - old_delta, ord=np.inf)
                <= self.convergence_tolerance
            ):
                break
        selected = reference + delta
        predicted_acceleration = reference_acceleration + torque_map @ delta
        data.ctrl[:] = selected
        mujoco.mj_forward(self.model, data)
        actual_acceleration = data.qacc.copy()
        reference_error = self._task_error(
            reference_acceleration, desired
        )
        selected_error = self._task_error(actual_acceleration, desired)
        correction_applied = bool(
            selected_error[0]
            <= reference_error[0] - self.minimum_base_error_improvement
            and selected_error[2] <= reference_error[2]
        )
        if not correction_applied:
            selected = reference.copy()
            actual_acceleration = reference_acceleration
            selected_error = reference_error
            predicted_acceleration = reference_acceleration
        data.ctrl[:] = selected
        mujoco.mj_forward(self.model, data)
        self.requested = True
        self.active = True
        self.active_contacts = int(active_contacts)
        self.correction_applied = correction_applied
        self.iterations = int(iteration)
        self.reserved_slew_nm = reserved_slew
        self.remaining_step_slew_nm = float(
            maximum_slew_nm - np.max(np.abs(selected - previous))
        )
        self.previous_torque = previous.copy()
        self.reference_torque = reference.copy()
        self.selected_torque = selected.copy()
        self.selected_residual_torque = selected - reference
        self.reference_base_error = reference_error[0]
        self.selected_base_error = selected_error[0]
        self.reference_joint_error = reference_error[1]
        self.selected_joint_error = selected_error[1]
        self.reference_combined_error = reference_error[2]
        self.selected_combined_error = selected_error[2]
        self.linearization_error = float(
            np.linalg.norm(
                actual_acceleration - predicted_acceleration,
                ord=np.inf,
            )
        )
        return selected
`;
await writeFile(solverPath, solver);

let base = await readFile(controllerPath, "utf8");
base = replaceOnce(
  base,
  `        self.last_inverse_dynamics_torque = np.zeros(12, dtype=np.float64)\n`,
  `        self.last_inverse_dynamics_torque = np.zeros(12, dtype=np.float64)\n        self.last_desired_acceleration = np.zeros(\n            self.model.nv, dtype=np.float64\n        )\n`,
  "desired-acceleration reset",
);
base = replaceOnce(
  base,
  `        mass_matrix = np.zeros(\n            (self.model.nv, self.model.nv),\n            dtype=np.float64,\n        )\n`,
  `        self.last_desired_acceleration = desired_acceleration.copy()\n        mass_matrix = np.zeros(\n            (self.model.nv, self.model.nv),\n            dtype=np.float64,\n        )\n`,
  "desired-acceleration publication",
);
await writeFile(controllerPath, base);

let trajectory = await readFile(trajectoryPath, "utf8");
trajectory = replaceOnce(
  trajectory,
  `from .controller import Solo12CommandCrawlController, quaternion_yaw\n`,
  `from .controller import Solo12CommandCrawlController, quaternion_yaw\nfrom .local_contact_mpc import RuntimeContactMpc\n`,
  "Runtime contact-MPC import",
);
trajectory = replaceOnce(
  trajectory,
  `        self.maximum_torque_slew = float(\n            teacher.get("maximumTorqueSlewNmPerSec", 0.0)\n        )\n        governor = config["locomotionGovernor"]\n`,
  `        self.maximum_torque_slew = float(\n            teacher.get("maximumTorqueSlewNmPerSec", 0.0)\n        )\n        governor = config["locomotionGovernor"]\n        self.local_contact_mpc = RuntimeContactMpc(\n            self.model,\n            self.base_dofs,\n            self.actuated_dofs,\n            self.maximum_torque,\n            governor["localContactMpc"],\n        )\n`,
  "Runtime contact-MPC initialization",
);
trajectory = replaceOnce(
  trajectory,
  `        super().reset(seed)\n        self.last_teacher_action = None\n`,
  `        super().reset(seed)\n        self.last_teacher_action = None\n        self.last_applied_action = None\n        self.local_contact_mpc.reset()\n`,
  "Runtime contact-MPC reset",
);
trajectory = replaceOnce(
  trajectory,
  `        self.last_landing_torque_scales = landing_torque_scales\n        self.last_recovery_body_planar_velocity = body_planar_velocity\n`,
  `        if (\n            self.maximum_torque_slew > 0.0\n            and self.last_teacher_action is not None\n            and delta_seconds > 0.0\n        ):\n            teacher_maximum_delta = (\n                self.maximum_torque_slew * delta_seconds\n            )\n            teacher_action = self.last_teacher_action + np.clip(\n                raw_action - self.last_teacher_action,\n                -teacher_maximum_delta,\n                teacher_maximum_delta,\n            )\n        else:\n            teacher_action = np.asarray(\n                raw_action, dtype=np.float64\n            ).copy()\n        raw_action = teacher_action\n        mpc_requested = bool(\n            self.runtime_state.get("missionRecoveryActive", 0.0) >= 0.5\n        )\n        mpc_contacts = int(\n            np.count_nonzero(\n                self.recovery_contact_wbc_forces\n                >= self.recovery_contact_wbc_onset\n            )\n        )\n        mpc_qualified = bool(\n            mpc_requested\n            and mpc_contacts >= 1\n            and self.last_applied_action is not None\n            and (\n                self.recovery_contact_wbc_time\n                - self.recovery_contact_wbc_entered_at\n            )\n            >= self.recovery_contact_wbc_debounce_seconds\n            and delta_seconds > 0.0\n        )\n        if mpc_qualified:\n            raw_action = self.local_contact_mpc.solve(\n                self.model_data,\n                self.last_desired_acceleration,\n                teacher_action,\n                self.last_applied_action,\n                self.maximum_torque_slew * delta_seconds,\n                mpc_contacts,\n            )\n        else:\n            self.local_contact_mpc.mark_inactive(\n                mpc_requested, mpc_contacts\n            )\n        self.last_landing_torque_scales = landing_torque_scales\n        self.last_recovery_body_planar_velocity = body_planar_velocity\n`,
  "Runtime contact-MPC authority",
);
trajectory = replaceOnce(
  trajectory,
  `        if (\n            self.maximum_torque_slew > 0.0\n            and self.last_teacher_action is not None\n            and delta_seconds > 0.0\n        ):\n            maximum_delta = self.maximum_torque_slew * delta_seconds\n            action = self.last_teacher_action + np.clip(\n                raw_action - self.last_teacher_action,\n                -maximum_delta,\n                maximum_delta,\n            )\n        else:\n            action = raw_action\n        self.last_teacher_action = np.asarray(\n            action, dtype=np.float64\n        ).copy()\n        return action\n`,
  `        if (\n            self.maximum_torque_slew > 0.0\n            and self.last_applied_action is not None\n            and delta_seconds > 0.0\n        ):\n            maximum_delta = self.maximum_torque_slew * delta_seconds\n            action = self.last_applied_action + np.clip(\n                raw_action - self.last_applied_action,\n                -maximum_delta,\n                maximum_delta,\n            )\n        else:\n            action = raw_action\n        self.last_teacher_action = np.asarray(\n            teacher_action, dtype=np.float64\n        ).copy()\n        self.last_applied_action = np.asarray(\n            action, dtype=np.float64\n        ).copy()\n        return action\n`,
  "independent teacher and applied Action state",
);
const telemetryAnchor = `            "trajectoryMaximumTorqueSlewNmPerSec": (\n                self.maximum_torque_slew\n            ),\n`;
trajectory = replaceOnce(
  trajectory,
  telemetryAnchor,
  `${telemetryAnchor}            "locomotionLocalContactMpcName": (\n                self.local_contact_mpc.name\n            ),\n            "locomotionLocalContactMpcRequested": (\n                self.local_contact_mpc.requested\n            ),\n            "locomotionLocalContactMpcActive": (\n                self.local_contact_mpc.active\n            ),\n            "locomotionLocalContactMpcActiveContacts": (\n                self.local_contact_mpc.active_contacts\n            ),\n            "locomotionLocalContactMpcIterations": (\n                self.local_contact_mpc.iterations\n            ),\n            "locomotionLocalContactMpcSolveMilliseconds": (\n                self.local_contact_mpc.solve_milliseconds\n            ),\n            "locomotionLocalContactMpcReservedSlewNm": (\n                self.local_contact_mpc.reserved_slew_nm\n            ),\n            "locomotionLocalContactMpcRemainingStepSlewNm": (\n                self.local_contact_mpc.remaining_step_slew_nm\n            ),\n            "locomotionLocalContactMpcPreviousTorqueNm": (\n                self.local_contact_mpc.previous_torque.tolist()\n            ),\n            "locomotionLocalContactMpcSelectedTorqueNm": (\n                self.local_contact_mpc.selected_torque.tolist()\n            ),\n            "locomotionLocalContactMpcReferenceBaseError": (\n                self.local_contact_mpc.reference_base_error\n            ),\n            "locomotionLocalContactMpcSelectedBaseError": (\n                self.local_contact_mpc.selected_base_error\n            ),\n            "locomotionLocalContactMpcReferenceJointError": (\n                self.local_contact_mpc.reference_joint_error\n            ),\n            "locomotionLocalContactMpcSelectedJointError": (\n                self.local_contact_mpc.selected_joint_error\n            ),\n            "locomotionLocalContactMpcReferenceCombinedError": (\n                self.local_contact_mpc.reference_combined_error\n            ),\n            "locomotionLocalContactMpcSelectedCombinedError": (\n                self.local_contact_mpc.selected_combined_error\n            ),\n            "locomotionLocalContactMpcLinearizationError": (\n                self.local_contact_mpc.linearization_error\n            ),\n`,
  "Runtime contact-MPC telemetry",
);
trajectory = replaceOnce(
  trajectory,
  `            "locomotionLocalContactMpcSolveMilliseconds": (\n                self.local_contact_mpc.solve_milliseconds\n            ),\n`,
  `            "locomotionLocalContactMpcCorrectionApplied": (\n                self.local_contact_mpc.correction_applied\n            ),\n`,
  "deterministic Runtime contact-MPC activation telemetry",
);
trajectory = replaceOnce(
  trajectory,
  `            "locomotionLocalContactMpcPreviousTorqueNm": (\n                self.local_contact_mpc.previous_torque.tolist()\n            ),\n            "locomotionLocalContactMpcSelectedTorqueNm": (\n                self.local_contact_mpc.selected_torque.tolist()\n            ),\n`,
  `            "locomotionLocalContactMpcPreviousTorqueNm": (\n                self.local_contact_mpc.previous_torque.tolist()\n            ),\n            "locomotionLocalContactMpcReferenceTorqueNm": (\n                self.local_contact_mpc.reference_torque.tolist()\n            ),\n            "locomotionLocalContactMpcSelectedTorqueNm": (\n                self.local_contact_mpc.selected_torque.tolist()\n            ),\n            "locomotionLocalContactMpcSelectedResidualTorqueNm": (\n                self.local_contact_mpc.selected_residual_torque.tolist()\n            ),\n`,
  "teacher-anchored Runtime contact-MPC torque telemetry",
);
await writeFile(trajectoryPath, trajectory);

for (const path of [controllerPath, trajectoryPath, solverPath]) {
  const compile = Bun.spawn(["python3", "-m", "py_compile", path], {
    cwd: request.workspace,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    compile.exited,
    new Response(compile.stdout).text(),
    new Response(compile.stderr).text(),
  ]);
  if (exitCode !== 0) {
    throw new Error(`Python compile failed: ${stderr || stdout}`);
  }
}

process.stdout.write(JSON.stringify({
  strategy: "runtime-backed-local-contact-mpc-v3",
  hypothesis: "A Runtime-local optimizer can safely assist the readable gait only when its torque is anchored to the current teacher Action and nonlinear acceptance gives base stabilization priority over joint-task reduction.",
  expectedEffect: "Apply a non-accumulating bounded torque residual during recovery, never accept an instantaneous base-error regression, preserve deterministic behavior identity, and leave twenty percent of each slew step unused.",
}));
