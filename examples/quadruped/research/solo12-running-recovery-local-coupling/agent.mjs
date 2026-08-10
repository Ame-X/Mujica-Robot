import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(
  await new Response(Bun.stdin.stream()).text(),
);
if (request.lab?.id !== "solo12-running-recovery-local-coupling") {
  throw new Error(
    "This researcher only accepts the recovery-local coupling Lab",
  );
}
const completedHistory = (Array.isArray(request.history) ? request.history : [])
  .filter((entry) => entry?.verdict !== "CRASH");
if (completedHistory.length > 0) {
  process.stdout.write("null");
  process.exit(0);
}

const run = async (argv, input = null) => {
  const child = Bun.spawn(argv, {
    cwd: request.workspace,
    stdin: input === null ? undefined : new Blob([JSON.stringify(input)]),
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

// Reuse the already-probed source composer, then replace only its allocation
// geometry. The child reconstructs the same immutable prior and does not
// touch any path outside the Lab's editable Controller package.
const composerRequest = structuredClone(request);
composerRequest.lab = {
  ...composerRequest.lab,
  id: "solo12-running-planar-recovery",
};
composerRequest.history = [];
await run(
  [
    "bun",
    resolve(
      import.meta.dir,
      "../solo12-running-planar-recovery/agent.mjs",
    ),
  ],
  composerRequest,
);

const controllerPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.json",
);
const controller = JSON.parse(await readFile(controllerPath, "utf8"));
controller.config.locomotionGovernor.recoveryPlanarWrenchAllocator.name =
  "recovery-local-planar-yaw-coupled-v1";
await writeFile(controllerPath, `${JSON.stringify(controller, null, 2)}\n`);

const trajectoryPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/trajectory_trot.py",
);
let source = await readFile(trajectoryPath, "utf8");

const helperStart = source.indexOf(
  "def _allocate_yaw_protected_planar_wrench(",
);
const helperEnd = source.indexOf(
  "\n\nclass Solo12TrajectoryTrotController",
  helperStart,
);
if (helperStart < 0 || helperEnd < 0) {
  throw new Error("Cannot locate the composed planar allocator helper");
}
const helper = `def _allocate_recovery_coupled_wrench(
    contact_wrench_map: np.ndarray,
    requested_task_wrench: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, int]:
    \"\"\"Allocate Fx/Fy/Mz while protecting Fz/Mx/My exactly.\"\"\"

    protected_map = contact_wrench_map[[2, 3, 4], :]
    task_map = contact_wrench_map[[0, 1, 5], :]
    _, protected_singular_values, protected_vh = np.linalg.svd(
        protected_map,
        full_matrices=True,
    )
    protected_scale = (
        float(protected_singular_values[0])
        if protected_singular_values.size
        else 0.0
    )
    protected_threshold = (
        max(protected_map.shape)
        * np.finfo(np.float64).eps
        * protected_scale
    )
    protected_rank = int(
        np.count_nonzero(
            protected_singular_values > protected_threshold
        )
    )
    nullspace = protected_vh[protected_rank:, :].T
    if nullspace.shape[1] == 0:
        return (
            np.zeros(contact_wrench_map.shape[1], dtype=np.float64),
            np.zeros(3, dtype=np.float64),
            np.zeros(3, dtype=np.float64),
            0,
        )
    reduced_task_map = task_map @ nullspace
    task_singular_values = np.linalg.svd(
        reduced_task_map,
        compute_uv=False,
    )
    task_scale = (
        float(task_singular_values[0])
        if task_singular_values.size
        else 0.0
    )
    task_threshold = (
        max(reduced_task_map.shape)
        * np.finfo(np.float64).eps
        * task_scale
    )
    task_rank = int(
        np.count_nonzero(task_singular_values > task_threshold)
    )
    reduced_force, _, _, _ = np.linalg.lstsq(
        reduced_task_map,
        requested_task_wrench,
        rcond=task_threshold if task_threshold > 0.0 else None,
    )
    incremental_force = nullspace @ reduced_force
    return (
        incremental_force,
        protected_map @ incremental_force,
        task_map @ incremental_force,
        task_rank,
    )`;
source = source.slice(0, helperStart) + helper + source.slice(helperEnd);

source = source.replace(
  `        self.last_recovery_planar_wrench_protected_residual = np.zeros(
            4, dtype=np.float64
        )`,
  `        self.last_recovery_planar_wrench_protected_residual = np.zeros(
            3, dtype=np.float64
        )
        self.last_recovery_planar_wrench_induced_yaw_moment = 0.0`,
);

const methodStart = source.indexOf(
  "    def _recovery_planar_wrench_torque(",
);
const methodEnd = source.indexOf("\n\n    def act(", methodStart);
if (methodStart < 0 || methodEnd < 0) {
  throw new Error("Cannot locate the composed planar recovery method");
}
const method = `    def _recovery_planar_wrench_torque(
        self,
        base_velocity: np.ndarray,
        world_planar_reference: np.ndarray,
        measured_foot_forces: np.ndarray,
    ) -> np.ndarray:
        self.last_recovery_planar_wrench_requested[:] = 0.0
        self.last_recovery_planar_wrench_applied[:] = 0.0
        self.last_recovery_planar_wrench_projection_error[:] = 0.0
        self.last_recovery_planar_wrench_protected_residual[:] = 0.0
        self.last_recovery_planar_wrench_induced_yaw_moment = 0.0
        self.last_recovery_planar_wrench_rank = 0
        self.last_recovery_planar_wrench_allocation_scale = 0.0
        self.last_recovery_planar_wrench_active_contacts[:] = False
        recovery_active = bool(
            self.runtime_state.get(
                \"missionRecoveryActive\", 0.0
            )
            >= 0.5
        )
        measured_contacts = (
            measured_foot_forces >= self.recovery_contact_wbc_onset
        )
        active_contacts = np.asarray(
            self.last_planned_contacts & measured_contacts,
            dtype=bool,
        )
        active_legs = np.flatnonzero(active_contacts)
        if (
            not recovery_active
            or active_legs.size
            < self.recovery_contact_wbc_minimum_contacts
        ):
            return np.zeros(12, dtype=np.float64)

        velocity_error = np.clip(
            world_planar_reference - base_velocity[:2],
            -self.recovery_planar_wrench_maximum_velocity_error,
            self.recovery_planar_wrench_maximum_velocity_error,
        )
        recovery_elapsed = max(
            0.0,
            self.recovery_contact_wbc_time
            - self.recovery_contact_wbc_entered_at,
        )
        activation = self._smootherstep(
            recovery_elapsed
            / self.recovery_planar_wrench_activation_ramp_seconds
        )
        requested_planar_force = (
            float(np.sum(self.model.body_mass))
            * velocity_error
            / self.recovery_planar_wrench_velocity_time_constant
            * activation
        )
        requested_task_wrench = np.asarray(
            [
                requested_planar_force[0],
                requested_planar_force[1],
                0.0,
            ],
            dtype=np.float64,
        )
        self.last_recovery_planar_wrench_requested = (
            requested_planar_force.copy()
        )
        self.last_recovery_planar_wrench_active_contacts = (
            active_contacts.copy()
        )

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
            projected_task_wrench,
            task_rank,
        ) = _allocate_recovery_coupled_wrench(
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
            self.recovery_planar_wrench_maximum_contact_force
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
        applied_task_wrench = allocation_scale * projected_task_wrench
        protected_residual = allocation_scale * protected_residual
        self.last_recovery_planar_wrench_applied = (
            applied_task_wrench[:2].copy()
        )
        self.last_recovery_planar_wrench_projection_error = (
            requested_planar_force - applied_task_wrench[:2]
        )
        self.last_recovery_planar_wrench_induced_yaw_moment = float(
            applied_task_wrench[2]
        )
        self.last_recovery_planar_wrench_protected_residual = (
            protected_residual.copy()
        )
        self.last_recovery_planar_wrench_rank = task_rank
        self.last_recovery_planar_wrench_allocation_scale = (
            allocation_scale
        )
        if float(np.linalg.norm(protected_residual, ord=np.inf)) > 1e-9:
            raise RuntimeError(
                \"Recovery-local wrench leaked into Fz/Mx/My\"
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
        return -generalized_contact_force[self.actuated_dofs]`;
source = source.slice(0, methodStart) + method + source.slice(methodEnd);

const appliedTelemetry = `            \"locomotionRecoveryPlanarWrenchAppliedFxFy\": (
                self.last_recovery_planar_wrench_applied.tolist()
            ),
`;
if (!source.includes(appliedTelemetry)) {
  throw new Error("Cannot locate composed planar telemetry");
}
source = source.replace(
  appliedTelemetry,
  `${appliedTelemetry}            \"locomotionRecoveryPlanarWrenchInducedYawMomentNm\": (
                self.last_recovery_planar_wrench_induced_yaw_moment
            ),
`,
);
source = source.replace(
  "locomotionRecoveryPlanarWrenchProtectedFzMxMyMzResidual",
  "locomotionRecoveryPlanarWrenchProtectedFzMxMyResidual",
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
def contact_map(points):
    blocks = []
    for x, y, z in points:
        cross = np.array([[0,-z,y],[z,0,-x],[-y,x,0]], dtype=float)
        blocks.append(np.vstack([np.eye(3), cross]))
    return np.concatenate(blocks, axis=1)
requested = np.array([1.2,-.7,0.])
four = np.array([[.2,.1,-.2],[.2,-.1,-.2],[-.2,.1,-.2],[-.2,-.1,-.2]])
_, protected4, applied4, rank4 = module._allocate_recovery_coupled_wrench(contact_map(four), requested)
assert rank4 == 3, rank4
assert np.max(np.abs(protected4)) < 1e-9, protected4
assert np.max(np.abs(applied4-requested)) < 1e-9, (applied4, requested)
diagonal = np.array([[.2,.1,-.2],[-.2,-.1,-.2]])
_, protected2, applied2, rank2 = module._allocate_recovery_coupled_wrench(contact_map(diagonal), requested)
assert rank2 == 2, rank2
assert np.max(np.abs(protected2)) < 1e-9, protected2
assert np.all(np.isfinite(applied2)), applied2
`;
await run([
  resolve(import.meta.dir, "../../../../runtime/.venv/bin/python"),
  "-c",
  algebraProbe,
]);

process.stdout.write(
  JSON.stringify({
    strategy: "recovery-only-planar-yaw-coupling",
    hypothesis:
      "The prior coupled wrench cleared recovery but regressed deceleration because its implementation replaced yaw allocation outside recovery. Keeping the proven yaw path untouched and allowing the extra coupled wrench only during Runtime recovery should retain the recovery gain with exact ordinary-gait zero authority.",
    expectedEffect:
      "Pass recovery, timeout, flight, and all planar settling gates while telemetry proves zero added wrench outside recovery and bounded induced yaw only inside recovery.",
  }),
);
