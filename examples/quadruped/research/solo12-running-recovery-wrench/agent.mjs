import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(
  await new Response(Bun.stdin.stream()).text(),
);
if (request.lab?.id !== "solo12-running-recovery-wrench") {
  throw new Error(
    "This researcher only accepts the Solo12 recovery-wrench Lab",
  );
}
const completedHistory = (Array.isArray(request.history) ? request.history : [])
  .filter((entry) => entry?.verdict !== "CRASH");
if (completedHistory.length > 0) {
  process.stdout.write("null");
  process.exit(0);
}

const run = async (argv) => {
  const child = Bun.spawn(argv, {
    cwd: request.workspace,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  if (exitCode !== 0) {
    throw new Error(
      `${argv.join(" ")} failed with ${exitCode}: ${stderr || stdout}`,
    );
  }
  return stdout;
};

const priorPatch = resolve(
  import.meta.dir,
  "../../research-runs/solo12-running-flight-transition/sessions/" +
    "session-c6b50bf9131378db/experiments/001-978663da2e5d/patch.diff",
);
await run(["git", "apply", "--check", "-p2", priorPatch]);
await run(["git", "apply", "-p2", priorPatch]);

const controllerPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.json",
);
const controller = JSON.parse(await readFile(controllerPath, "utf8"));
controller.config.locomotionGovernor.recoveryWrenchAllocator = {
  name: "measured-contact-planar-yaw-protected-v1",
  velocityTimeConstantSeconds: 0.55,
  maximumVelocityErrorMps: 0.20,
  maximumIncrementalContactForceNewton: 0.75,
  activationRampSeconds: 0.25,
};
await writeFile(controllerPath, `${JSON.stringify(controller, null, 2)}\n`);

const trajectoryPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/trajectory_trot.py",
);
let source = await readFile(trajectoryPath, "utf8");
const replaceOnce = (anchor, replacement, description) => {
  const first = source.indexOf(anchor);
  if (first < 0 || source.indexOf(anchor, first + 1) >= 0) {
    throw new Error(`Expected one ${description} anchor`);
  }
  source = source.slice(0, first) + replacement + source.slice(first + anchor.length);
};

replaceOnce(
  "from .controller import Solo12CommandCrawlController, quaternion_yaw\n\n\n",
  `from .controller import Solo12CommandCrawlController, quaternion_yaw


def _allocate_protected_contact_wrench(
    contact_wrench_map: np.ndarray,
    requested_task_wrench: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    \"\"\"Allocate Fx/Fy/Mz while exactly protecting Fz/Mx/My.\"\"\"

    protected_map = contact_wrench_map[[2, 3, 4], :]
    task_map = contact_wrench_map[[0, 1, 5], :]
    _, singular_values, vh = np.linalg.svd(
        protected_map,
        full_matrices=True,
    )
    singular_scale = (
        float(singular_values[0]) if singular_values.size else 0.0
    )
    rank_threshold = (
        max(protected_map.shape)
        * np.finfo(np.float64).eps
        * singular_scale
    )
    protected_rank = int(
        np.count_nonzero(singular_values > rank_threshold)
    )
    nullspace = vh[protected_rank:, :].T
    if nullspace.shape[1] == 0:
        return (
            np.zeros(contact_wrench_map.shape[1], dtype=np.float64),
            np.zeros(3, dtype=np.float64),
            np.zeros(3, dtype=np.float64),
        )
    reduced_task_map = task_map @ nullspace
    reduced_force, _, _, _ = np.linalg.lstsq(
        reduced_task_map,
        requested_task_wrench,
        rcond=None,
    )
    incremental_force = nullspace @ reduced_force
    protected_residual = protected_map @ incremental_force
    applied_task_wrench = task_map @ incremental_force
    return incremental_force, protected_residual, applied_task_wrench


`,
  "module import",
);

const forceConfigAnchor = `        self.flight_transition_maximum_nullspace_force = float(
            flight_transition[
                \"maximumIncrementalContactForceNewton\"
            ]
        )
`;
replaceOnce(
  forceConfigAnchor,
  `${forceConfigAnchor}        recovery_wrench = governor[\"recoveryWrenchAllocator\"]
        self.recovery_wrench_name = str(recovery_wrench[\"name\"])
        self.recovery_wrench_velocity_time_constant = float(
            recovery_wrench[\"velocityTimeConstantSeconds\"]
        )
        self.recovery_wrench_maximum_velocity_error = float(
            recovery_wrench[\"maximumVelocityErrorMps\"]
        )
        self.recovery_wrench_maximum_contact_force = float(
            recovery_wrench[\"maximumIncrementalContactForceNewton\"]
        )
        self.recovery_wrench_activation_ramp_seconds = float(
            recovery_wrench[\"activationRampSeconds\"]
        )
`,
  "recovery wrench configuration",
);

const validationAnchor = `            raise RuntimeError(
                \"Flight transition parameters exceed bounded authority\"
            )
`;
replaceOnce(
  validationAnchor,
  `${validationAnchor}        if not (
            0.10 <= self.recovery_wrench_velocity_time_constant <= 2.0
            and 0.01
            <= self.recovery_wrench_maximum_velocity_error
            <= 0.5
            and 0.0
            < self.recovery_wrench_maximum_contact_force
            <= 2.0
            and 0.0
            < self.recovery_wrench_activation_ramp_seconds
            <= 1.0
        ):
            raise RuntimeError(
                \"Recovery wrench parameters exceed bounded authority\"
            )
`,
  "recovery wrench validation",
);

const stateAnchor = `        self.last_nullspace_yaw_roll_pitch_residual = np.zeros(
            2, dtype=np.float64
        )
`;
replaceOnce(
  stateAnchor,
  `${stateAnchor}        self.last_recovery_wrench_requested = np.zeros(
            3, dtype=np.float64
        )
        self.last_recovery_wrench_applied = np.zeros(
            3, dtype=np.float64
        )
        self.last_recovery_wrench_protected_residual = np.zeros(
            3, dtype=np.float64
        )
        self.last_recovery_wrench_allocation_scale = 0.0
        self.last_recovery_wrench_active_contacts = np.zeros(
            4, dtype=bool
        )
        self.recovery_wrench_joint_torque = np.zeros(
            12, dtype=np.float64
        )
`,
  "recovery wrench state",
);

const allocationStart = source.indexOf(
  "        self.last_nullspace_yaw_requested_moment = 0.0",
  source.indexOf("    def _inverse_dynamics_action("),
);
const allocationEnd = source.indexOf("\n\n    def act(", allocationStart);
if (allocationStart < 0 || allocationEnd < 0) {
  throw new Error("Cannot locate the prior null-space allocator");
}
const allocation = `        self.last_nullspace_yaw_requested_moment = 0.0
        self.last_nullspace_yaw_applied_moment = 0.0
        self.last_nullspace_yaw_allocation_scale = 0.0
        self.last_nullspace_yaw_active_contacts = (
            np.asarray(force_contacts, dtype=bool).copy()
        )
        self.last_nullspace_yaw_net_force_residual[:] = 0.0
        self.last_nullspace_yaw_roll_pitch_residual[:] = 0.0
        self.last_recovery_wrench_requested[:] = 0.0
        self.last_recovery_wrench_applied[:] = 0.0
        self.last_recovery_wrench_protected_residual[:] = 0.0
        self.last_recovery_wrench_allocation_scale = 0.0
        self.last_recovery_wrench_active_contacts[:] = False
        self.recovery_wrench_joint_torque[:] = 0.0

        measured_planned_contacts = np.asarray(
            force_contacts & measured_contacts,
            dtype=bool,
        )
        recovery_wrench_active = bool(
            recovery_active
            and int(np.count_nonzero(measured_planned_contacts))
            >= self.recovery_contact_wbc_minimum_contacts
        )
        allocator_contacts = (
            measured_planned_contacts
            if recovery_wrench_active
            else np.asarray(force_contacts, dtype=bool)
        )
        active_legs = np.flatnonzero(allocator_contacts)
        yaw_rate_correction = float(
            self.locomotion_wbc_yaw_rate_correction
        )
        if (
            active_legs.size < 2
            or (
                not recovery_wrench_active
                and abs(yaw_rate_correction) <= 1e-12
            )
        ):
            return nominal_action

        mass_matrix = np.zeros(
            (self.model.nv, self.model.nv),
            dtype=np.float64,
        )
        mujoco.mj_fullM(self.model, self.model_data, mass_matrix)
        yaw_dof = int(self.base_dofs[5])
        requested_yaw_moment = float(
            mass_matrix[yaw_dof, yaw_dof]
            * self.yaw_rate_kp
            * yaw_rate_correction
        )
        effective_inverse_dynamics_blend = float(
            self.inverse_dynamics_blend
            + self.last_recovery_reflex_activation
            * (
                self.recovery_reflex_inverse_dynamics_blend
                - self.inverse_dynamics_blend
            )
        )
        requested_yaw_moment *= effective_inverse_dynamics_blend
        self.last_nullspace_yaw_requested_moment = requested_yaw_moment

        requested_planar_force = np.zeros(2, dtype=np.float64)
        if recovery_wrench_active:
            velocity_error = np.clip(
                body_planar_command - base_velocity[:2],
                -self.recovery_wrench_maximum_velocity_error,
                self.recovery_wrench_maximum_velocity_error,
            )
            recovery_elapsed = max(
                0.0,
                self.recovery_contact_wbc_time
                - self.recovery_contact_wbc_entered_at,
            )
            recovery_activation = self._smootherstep(
                recovery_elapsed
                / self.recovery_wrench_activation_ramp_seconds
            )
            requested_planar_force = (
                float(np.sum(self.model.body_mass))
                * velocity_error
                / self.recovery_wrench_velocity_time_constant
                * recovery_activation
            )
        requested_task_wrench = np.asarray(
            [
                requested_planar_force[0],
                requested_planar_force[1],
                requested_yaw_moment,
            ],
            dtype=np.float64,
        )
        self.last_recovery_wrench_requested = requested_task_wrench.copy()
        self.last_recovery_wrench_active_contacts = allocator_contacts.copy()

        jacobians = []
        for leg in active_legs:
            jacobian_position = np.zeros(
                (3, self.model.nv),
                dtype=np.float64,
            )
            jacobian_rotation = np.zeros_like(jacobian_position)
            mujoco.mj_jacSite(
                self.model,
                self.model_data,
                jacobian_position,
                jacobian_rotation,
                int(self.foot_site_ids[leg]),
            )
            jacobians.append(jacobian_position)
        base_force_map = np.concatenate(
            [
                jacobian[:, self.base_dofs].T
                for jacobian in jacobians
            ],
            axis=1,
        )
        (
            incremental_force,
            protected_residual,
            unconstrained_task_wrench,
        ) = _allocate_protected_contact_wrench(
            base_force_map,
            requested_task_wrench,
        )

        incremental_by_contact = incremental_force.reshape(-1, 3)
        maximum_increment = max(
            float(np.linalg.norm(force))
            for force in incremental_by_contact
        )
        allocation_scale = min(
            1.0,
            (
                self.recovery_wrench_maximum_contact_force
                if recovery_wrench_active
                else self.flight_transition_maximum_nullspace_force
            )
            / max(maximum_increment, 1e-12),
        )

        def allocation_feasible(scale: float) -> bool:
            for contact_index, leg in enumerate(active_legs):
                candidate_force = (
                    self.last_contact_forces[leg]
                    + scale * incremental_by_contact[contact_index]
                )
                vertical_force = float(candidate_force[2])
                tangent_bound = self.contact_friction * vertical_force
                if (
                    vertical_force < -1e-9
                    or vertical_force
                    > self.maximum_contact_force + 1e-9
                    or abs(float(candidate_force[0]))
                    > tangent_bound + 1e-9
                    or abs(float(candidate_force[1]))
                    > tangent_bound + 1e-9
                ):
                    return False
            return True

        if not allocation_feasible(allocation_scale):
            lower = 0.0
            upper = allocation_scale
            for _ in range(24):
                middle = 0.5 * (lower + upper)
                if allocation_feasible(middle):
                    lower = middle
                else:
                    upper = middle
            allocation_scale = lower
        applied_force = allocation_scale * incremental_force
        protected_residual = allocation_scale * protected_residual
        applied_task_wrench = allocation_scale * unconstrained_task_wrench
        applied_yaw_moment = float(applied_task_wrench[2])
        self.last_nullspace_yaw_applied_moment = applied_yaw_moment
        self.last_nullspace_yaw_allocation_scale = allocation_scale
        self.last_nullspace_yaw_net_force_residual = np.asarray(
            [
                applied_task_wrench[0],
                applied_task_wrench[1],
                protected_residual[0],
            ],
            dtype=np.float64,
        )
        self.last_nullspace_yaw_roll_pitch_residual = (
            protected_residual[1:3].copy()
        )
        self.last_recovery_wrench_applied = applied_task_wrench.copy()
        self.last_recovery_wrench_protected_residual = (
            protected_residual.copy()
        )
        self.last_recovery_wrench_allocation_scale = allocation_scale
        if float(np.linalg.norm(protected_residual, ord=np.inf)) > 1e-9:
            raise RuntimeError(
                \"Recovery wrench allocation leaked into Fz/Mx/My\"
            )

        generalized_contact_force = np.zeros(
            self.model.nv,
            dtype=np.float64,
        )
        applied_by_contact = applied_force.reshape(-1, 3)
        for contact_index, leg in enumerate(active_legs):
            contact_force = applied_by_contact[contact_index]
            generalized_contact_force += (
                jacobians[contact_index].T @ contact_force
            )
            self.last_contact_forces[leg] += contact_force
        self.recovery_wrench_joint_torque = (
            -generalized_contact_force[self.actuated_dofs]
        )
        return nominal_action`;
source = source.slice(0, allocationStart) + allocation + source.slice(allocationEnd);

const actionAnchor = `        self.last_landing_torque_scales = landing_torque_scales
`;
replaceOnce(
  actionAnchor,
  `        raw_action = np.clip(
            np.asarray(raw_action, dtype=np.float64)
            + self.recovery_wrench_joint_torque,
            -self.maximum_torque,
            self.maximum_torque,
        )
${actionAnchor}`,
  "direct recovery torque application",
);

const telemetryAnchor = `            \"locomotionNullspaceYawRollPitchResidualNm\": (
                self.last_nullspace_yaw_roll_pitch_residual.tolist()
            ),
`;
replaceOnce(
  telemetryAnchor,
  `${telemetryAnchor}            \"locomotionRecoveryWrenchAllocator\": (
                self.recovery_wrench_name
            ),
            \"locomotionRecoveryWrenchRequestedFxFyMz\": (
                self.last_recovery_wrench_requested.tolist()
            ),
            \"locomotionRecoveryWrenchAppliedFxFyMz\": (
                self.last_recovery_wrench_applied.tolist()
            ),
            \"locomotionRecoveryWrenchProtectedFzMxMyResidual\": (
                self.last_recovery_wrench_protected_residual.tolist()
            ),
            \"locomotionRecoveryWrenchAllocationScale\": (
                self.last_recovery_wrench_allocation_scale
            ),
            \"locomotionRecoveryWrenchActiveContacts\": (
                self.last_recovery_wrench_active_contacts.tolist()
            ),
`,
  "recovery wrench telemetry",
);
await writeFile(trajectoryPath, source);

await run([
  "uv",
  "run",
  "--project",
  "runtime",
  "python",
  "-m",
  "py_compile",
  trajectoryPath,
]);
const algebraProbe = `import importlib.util, pathlib, sys, types
import numpy as np
root = pathlib.Path(${JSON.stringify(resolve(request.workspace, "controllers/solo12-running-analytic"))})
pkg = types.ModuleType("probe")
pkg.__path__ = [str(root)]
sys.modules["probe"] = pkg
for name in ("motion_profile", "controller"):
    spec = importlib.util.spec_from_file_location(f"probe.{name}", root / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[f"probe.{name}"] = module
    spec.loader.exec_module(module)
spec = importlib.util.spec_from_file_location("probe.trajectory_trot", root / "trajectory_trot.py")
module = importlib.util.module_from_spec(spec)
sys.modules["probe.trajectory_trot"] = module
spec.loader.exec_module(module)
points = np.array([[.2,.1,-.2],[.2,-.1,-.2],[-.2,.1,-.2],[-.2,-.1,-.2]])
blocks = []
for x, y, z in points:
    cross = np.array([[0,-z,y],[z,0,-x],[-y,x,0]], dtype=float)
    blocks.append(np.vstack([np.eye(3), cross]))
contact_map = np.concatenate(blocks, axis=1)
requested = np.array([1.2,-.7,.15])
_, protected, applied = module._allocate_protected_contact_wrench(contact_map, requested)
assert np.max(np.abs(protected)) < 1e-9, protected
assert np.max(np.abs(applied-requested)) < 1e-9, (applied, requested)
`;
await run([
  resolve(import.meta.dir, "../../../../runtime/.venv/bin/python"),
  "-c",
  algebraProbe,
]);

process.stdout.write(
  JSON.stringify({
    strategy: "phase-aware-protected-recovery-wrench",
    hypothesis:
      "The strongest flight candidate exits measured-contact recovery after attitude settles while large planar and yaw momentum remains. A direct, measured-and-planned-contact allocator can reject that momentum without changing Fz, roll moment, pitch moment, gait timing, or the existing WBC latch.",
    expectedEffect:
      "Reduce planar settling and stable-stand time below their locked limits while preserving both physical-flight phases, forward progress, bounded cross-track motion, braking, final stop, and every passing regression gate.",
  }),
);
