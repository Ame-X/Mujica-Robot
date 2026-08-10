import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-torque-feasible-contact-solve") {
  throw new Error("This researcher only accepts the torque-feasible contact Lab");
}
const completedHistory = (Array.isArray(request.history) ? request.history : [])
  .filter((entry) => entry?.verdict !== "CRASH");
if (completedHistory.length > 0) {
  process.stdout.write("null");
  process.exit(0);
}

const priorAgent = resolve(
  import.meta.dir,
  "../solo12-running-coherent-contact-qp/agent.mjs",
);
const priorRequest = {
  ...request,
  lab: { ...request.lab, id: "solo12-running-coherent-contact-qp" },
  history: [],
};
const child = Bun.spawn(["bun", "run", priorAgent], {
  cwd: request.workspace,
  stdin: "pipe",
  stdout: "pipe",
  stderr: "pipe",
});
child.stdin.write(JSON.stringify(priorRequest));
child.stdin.end();
const [exitCode, stdout, stderr] = await Promise.all([
  child.exited,
  new Response(child.stdout).text(),
  new Response(child.stderr).text(),
]);
if (exitCode !== 0) {
  throw new Error(`Coherent contact composition failed: ${stderr || stdout}`);
}
JSON.parse(stdout);

const controllerPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.py",
);
let controller = await readFile(controllerPath, "utf8");
const replaceControllerOnce = (before, after, label) => {
  const first = controller.indexOf(before);
  if (first < 0 || controller.indexOf(before, first + before.length) >= 0) {
    throw new Error(`Expected exactly one ${label} anchor`);
  }
  controller = controller.slice(0, first) + after
    + controller.slice(first + before.length);
};

const stateAnchor = `        self.last_coherent_contact_qp_torque_residual_norm = 0.0
        self.last_coherent_contact_qp_maximum_torque_error_nm = 0.0
        self.last_disturbance_braking = False
`;
replaceControllerOnce(
  stateAnchor,
  `        self.last_coherent_contact_qp_torque_residual_norm = 0.0
        self.last_coherent_contact_qp_maximum_torque_error_nm = 0.0
        self.last_torque_feasible_contact_requested = False
        self.last_torque_feasible_contact_active = False
        self.last_torque_feasible_contact_infeasible = False
        self.last_torque_feasible_maximum_violation_nm = 0.0
        self.last_torque_feasible_minimum_margin_nm = 0.0
        self.last_torque_feasible_projection_cycles = 0
        self.last_disturbance_braking = False
`,
  "torque-feasible state",
);

const telemetryAnchor = `            "coherentContactQpMaximumTorqueErrorNm": (
                self.last_coherent_contact_qp_maximum_torque_error_nm
            ),
`;
replaceControllerOnce(
  telemetryAnchor,
  `${telemetryAnchor}            "torqueFeasibleContactRequested": (
                self.last_torque_feasible_contact_requested
            ),
            "torqueFeasibleContactActive": (
                self.last_torque_feasible_contact_active
            ),
            "torqueFeasibleContactInfeasible": (
                self.last_torque_feasible_contact_infeasible
            ),
            "torqueFeasibleMaximumViolationNm": (
                self.last_torque_feasible_maximum_violation_nm
            ),
            "torqueFeasibleMinimumMarginNm": (
                self.last_torque_feasible_minimum_margin_nm
            ),
            "torqueFeasibleProjectionCycles": (
                self.last_torque_feasible_projection_cycles
            ),
`,
  "torque-feasible telemetry",
);

const methodAnchor = `    def _inverse_dynamics_action(
`;
replaceControllerOnce(
  methodAnchor,
  `    def _project_torque_feasible_contact_force(
        self,
        force: np.ndarray,
        active_legs: np.ndarray,
        joint_force_map: np.ndarray,
        required_joint_force: np.ndarray,
        torque_lower: np.ndarray,
        torque_upper: np.ndarray,
    ) -> tuple[np.ndarray, bool, float, float, int]:
        projected = np.asarray(force, dtype=np.float64).copy()
        tolerance = 1e-5
        cycles = 0
        for cycles in range(1, 97):
            for contact_index in range(active_legs.size):
                contact_slice = slice(
                    3 * contact_index, 3 * contact_index + 3
                )
                projected[contact_slice] = self._project_contact_force(
                    projected[contact_slice]
                )
            for joint_index in range(joint_force_map.shape[0]):
                row = joint_force_map[joint_index]
                row_norm_squared = float(row @ row)
                contact_torque = float(row @ projected)
                minimum_contact_torque = float(
                    required_joint_force[joint_index]
                    - torque_upper[joint_index]
                )
                maximum_contact_torque = float(
                    required_joint_force[joint_index]
                    - torque_lower[joint_index]
                )
                if row_norm_squared <= 1e-12:
                    continue
                if contact_torque < minimum_contact_torque:
                    projected += (
                        (minimum_contact_torque - contact_torque)
                        / row_norm_squared
                    ) * row
                elif contact_torque > maximum_contact_torque:
                    projected -= (
                        (contact_torque - maximum_contact_torque)
                        / row_norm_squared
                    ) * row

            torque = required_joint_force - joint_force_map @ projected
            torque_violation = float(
                max(
                    np.max(torque_lower - torque),
                    np.max(torque - torque_upper),
                    0.0,
                )
            )
            contact_violation = 0.0
            for contact_index in range(active_legs.size):
                contact_slice = slice(
                    3 * contact_index, 3 * contact_index + 3
                )
                contact_force = projected[contact_slice]
                contact_violation = max(
                    contact_violation,
                    float(
                        np.max(
                            np.abs(
                                contact_force
                                - self._project_contact_force(contact_force)
                            )
                        )
                    ),
                )
            if max(torque_violation, contact_violation) <= tolerance:
                break

        torque = required_joint_force - joint_force_map @ projected
        maximum_violation = float(
            max(
                np.max(torque_lower - torque),
                np.max(torque - torque_upper),
                0.0,
            )
        )
        contact_violation = 0.0
        for contact_index in range(active_legs.size):
            contact_slice = slice(
                3 * contact_index, 3 * contact_index + 3
            )
            contact_force = projected[contact_slice]
            contact_violation = max(
                contact_violation,
                float(
                    np.max(
                        np.abs(
                            contact_force
                            - self._project_contact_force(contact_force)
                        )
                    )
                ),
            )
        feasible = bool(
            np.all(np.isfinite(projected))
            and maximum_violation <= tolerance
            and contact_violation <= tolerance
        )
        minimum_margin = float(
            min(
                np.min(torque - torque_lower),
                np.min(torque_upper - torque),
            )
        )
        return (
            projected,
            feasible,
            maximum_violation,
            minimum_margin,
            cycles,
        )

${methodAnchor}`,
  "torque-feasible projection method",
);

const hessianAnchor = `        hessian = (
            weighted_force_map.T @ weighted_force_map
            + (
                weighted_joint_force_map.T @ weighted_joint_force_map
                if coherent_qp_active
                else 0.0
            )
            + self.contact_force_regularization * np.eye(force.size)
        )
`;
replaceControllerOnce(
  hessianAnchor,
  `        hessian = (
            weighted_force_map.T @ weighted_force_map
            + self.contact_force_regularization * np.eye(force.size)
        )
`,
  "base-only Hessian",
);

const gradientAnchor = `            if coherent_qp_active:
                gradient += (
                    weighted_joint_force_map.T
                    @ (
                        weighted_joint_force_map @ force
                        - weighted_target_joint_contact_force
                    )
                )
`;
replaceControllerOnce(
  gradientAnchor,
  "",
  "soft torque objective",
);

const resultAnchor = `        achieved_base_wrench = base_force_map @ force
`;
replaceControllerOnce(
  resultAnchor,
  `        self.last_torque_feasible_contact_requested = coherent_qp_active
        self.last_torque_feasible_contact_active = False
        self.last_torque_feasible_contact_infeasible = False
        self.last_torque_feasible_maximum_violation_nm = 0.0
        self.last_torque_feasible_minimum_margin_nm = 0.0
        self.last_torque_feasible_projection_cycles = 0
        if coherent_qp_active:
            torque_lower = -torque_limits.copy()
            torque_upper = torque_limits.copy()
            previous_action = getattr(self, "last_teacher_action", None)
            current_delta_seconds = float(
                getattr(self, "current_teacher_delta_seconds", 0.0)
            )
            maximum_torque_slew = float(
                getattr(self, "maximum_torque_slew", 0.0)
            )
            if (
                previous_action is not None
                and maximum_torque_slew > 0.0
                and current_delta_seconds > 0.0
            ):
                reachable_delta = (
                    maximum_torque_slew * current_delta_seconds
                )
                previous_action = np.asarray(
                    previous_action, dtype=np.float64
                ).reshape(-1)
                torque_lower = np.maximum(
                    torque_lower, previous_action - reachable_delta
                )
                torque_upper = np.minimum(
                    torque_upper, previous_action + reachable_delta
                )
            (
                feasible_force,
                torque_feasible,
                maximum_violation,
                minimum_margin,
                projection_cycles,
            ) = self._project_torque_feasible_contact_force(
                force,
                active_legs,
                joint_force_map,
                required_generalized_force[self.actuated_dofs],
                torque_lower,
                torque_upper,
            )
            self.last_torque_feasible_contact_active = torque_feasible
            self.last_torque_feasible_contact_infeasible = not torque_feasible
            self.last_torque_feasible_maximum_violation_nm = (
                maximum_violation
            )
            self.last_torque_feasible_minimum_margin_nm = minimum_margin
            self.last_torque_feasible_projection_cycles = projection_cycles
            coherent_qp_active = torque_feasible
            self.last_coherent_contact_qp_active = torque_feasible
            if torque_feasible:
                force = feasible_force

${resultAnchor}`,
  "hard torque-feasibility result",
);

await writeFile(controllerPath, controller);

const trajectoryPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/trajectory_trot.py",
);
let trajectory = await readFile(trajectoryPath, "utf8");
const trajectoryAnchor = `        predicted_phase = float(
`;
const firstTrajectoryAnchor = trajectory.indexOf(trajectoryAnchor);
if (
  firstTrajectoryAnchor < 0
  || trajectory.indexOf(
    trajectoryAnchor,
    firstTrajectoryAnchor + trajectoryAnchor.length,
  ) >= 0
) {
  throw new Error("Expected exactly one current-delta anchor");
}
trajectory = trajectory.slice(0, firstTrajectoryAnchor)
  + `        self.current_teacher_delta_seconds = delta_seconds\n`
  + trajectory.slice(firstTrajectoryAnchor);
await writeFile(trajectoryPath, trajectory);

for (const path of [controllerPath, trajectoryPath]) {
  const compile = Bun.spawn(["python3", "-m", "py_compile", path], {
    cwd: request.workspace,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (await compile.exited !== 0) {
    throw new Error(await new Response(compile.stderr).text());
  }
}
if (
  controller.match(/def _project_torque_feasible_contact_force\(/g)?.length !== 1
  || controller.match(/"torqueFeasibleContactActive":/g)?.length !== 1
  || controller.includes("weighted_joint_force_map.T @ weighted_joint_force_map")
  || controller.includes("gradient += (\n                    weighted_joint_force_map.T")
  || !controller.includes("coherent_qp_active = torque_feasible")
  || trajectory.match(/self\.current_teacher_delta_seconds = delta_seconds/g)?.length !== 1
) {
  throw new Error("Torque-feasible contact source probe failed");
}

process.stdout.write(JSON.stringify({
  strategy: "runtime-hard-torque-feasible-contact-projection",
  hypothesis:
    "A contact solve that enforces actuator and per-step slew reachability before emitting torque can preserve the recovery-priority base task without downstream clipping invalidating its dynamics.",
  expectedEffect:
    "Recover below 1.6 s without timeout, preserve two physical flight phases, settle within 1.5 s, remain upright, and report zero hard torque-bound violation whenever strict authority is active.",
}));
