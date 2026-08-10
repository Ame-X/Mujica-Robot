import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(
  await new Response(Bun.stdin.stream()).text(),
);
if (request.lab?.id !== "solo12-running-planar-recovery") {
  throw new Error(
    "This researcher only accepts the Solo12 planar-recovery Lab",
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
controller.config.locomotionGovernor.recoveryPlanarWrenchAllocator = {
  name: "measured-planned-yaw-protected-planar-v1",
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


def _allocate_yaw_protected_planar_wrench(
    contact_wrench_map: np.ndarray,
    requested_planar_force: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, int]:
    \"\"\"Project Fx/Fy into the null space of Fz/Mx/My/Mz.\"\"\"

    protected_map = contact_wrench_map[[2, 3, 4, 5], :]
    planar_map = contact_wrench_map[[0, 1], :]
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
            np.zeros(4, dtype=np.float64),
            np.zeros(2, dtype=np.float64),
            0,
        )
    reduced_planar_map = planar_map @ nullspace
    planar_singular_values = np.linalg.svd(
        reduced_planar_map,
        compute_uv=False,
    )
    planar_scale = (
        float(planar_singular_values[0])
        if planar_singular_values.size
        else 0.0
    )
    planar_threshold = (
        max(reduced_planar_map.shape)
        * np.finfo(np.float64).eps
        * planar_scale
    )
    planar_rank = int(
        np.count_nonzero(planar_singular_values > planar_threshold)
    )
    reduced_force, _, _, _ = np.linalg.lstsq(
        reduced_planar_map,
        requested_planar_force,
        rcond=planar_threshold if planar_threshold > 0.0 else None,
    )
    incremental_force = nullspace @ reduced_force
    return (
        incremental_force,
        protected_map @ incremental_force,
        planar_map @ incremental_force,
        planar_rank,
    )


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
  `${forceConfigAnchor}        recovery_planar_wrench = governor[
            \"recoveryPlanarWrenchAllocator\"
        ]
        self.recovery_planar_wrench_name = str(
            recovery_planar_wrench[\"name\"]
        )
        self.recovery_planar_wrench_velocity_time_constant = float(
            recovery_planar_wrench[\"velocityTimeConstantSeconds\"]
        )
        self.recovery_planar_wrench_maximum_velocity_error = float(
            recovery_planar_wrench[\"maximumVelocityErrorMps\"]
        )
        self.recovery_planar_wrench_maximum_contact_force = float(
            recovery_planar_wrench[
                \"maximumIncrementalContactForceNewton\"
            ]
        )
        self.recovery_planar_wrench_activation_ramp_seconds = float(
            recovery_planar_wrench[\"activationRampSeconds\"]
        )
`,
  "planar recovery configuration",
);

const validationAnchor = `            raise RuntimeError(
                \"Flight transition parameters exceed bounded authority\"
            )
`;
replaceOnce(
  validationAnchor,
  `${validationAnchor}        if not (
            0.10
            <= self.recovery_planar_wrench_velocity_time_constant
            <= 2.0
            and 0.01
            <= self.recovery_planar_wrench_maximum_velocity_error
            <= 0.5
            and 0.0
            < self.recovery_planar_wrench_maximum_contact_force
            <= 2.0
            and 0.0
            < self.recovery_planar_wrench_activation_ramp_seconds
            <= 1.0
        ):
            raise RuntimeError(
                \"Planar recovery wrench parameters exceed bounded authority\"
            )
`,
  "planar recovery validation",
);

const stateAnchor = `        self.last_nullspace_yaw_roll_pitch_residual = np.zeros(
            2, dtype=np.float64
        )
`;
replaceOnce(
  stateAnchor,
  `${stateAnchor}        self.last_recovery_planar_wrench_requested = np.zeros(
            2, dtype=np.float64
        )
        self.last_recovery_planar_wrench_applied = np.zeros(
            2, dtype=np.float64
        )
        self.last_recovery_planar_wrench_projection_error = np.zeros(
            2, dtype=np.float64
        )
        self.last_recovery_planar_wrench_protected_residual = np.zeros(
            4, dtype=np.float64
        )
        self.last_recovery_planar_wrench_rank = 0
        self.last_recovery_planar_wrench_allocation_scale = 0.0
        self.last_recovery_planar_wrench_active_contacts = np.zeros(
            4, dtype=bool
        )
`,
  "planar recovery state",
);

const actAnchor = "\n\n    def act(self, observation, time_seconds: float):\n";
const method = `

    def _recovery_planar_wrench_torque(
        self,
        base_velocity: np.ndarray,
        world_planar_reference: np.ndarray,
        measured_foot_forces: np.ndarray,
    ) -> np.ndarray:
        self.last_recovery_planar_wrench_requested[:] = 0.0
        self.last_recovery_planar_wrench_applied[:] = 0.0
        self.last_recovery_planar_wrench_projection_error[:] = 0.0
        self.last_recovery_planar_wrench_protected_residual[:] = 0.0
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
            projected_planar_force,
            planar_rank,
        ) = _allocate_yaw_protected_planar_wrench(
            base_force_map,
            requested_planar_force,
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
        applied_planar_force = (
            allocation_scale * projected_planar_force
        )
        protected_residual = allocation_scale * protected_residual
        self.last_recovery_planar_wrench_applied = (
            applied_planar_force.copy()
        )
        self.last_recovery_planar_wrench_projection_error = (
            requested_planar_force - applied_planar_force
        )
        self.last_recovery_planar_wrench_protected_residual = (
            protected_residual.copy()
        )
        self.last_recovery_planar_wrench_rank = planar_rank
        self.last_recovery_planar_wrench_allocation_scale = (
            allocation_scale
        )
        if float(np.linalg.norm(protected_residual, ord=np.inf)) > 1e-9:
            raise RuntimeError(
                \"Planar recovery allocation leaked into Fz/Mx/My/Mz\"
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
        return -generalized_contact_force[self.actuated_dofs]
`;
replaceOnce(actAnchor, `${method}${actAnchor}`, "act method");

const actionAnchor = `        self.last_landing_torque_scales = landing_torque_scales
`;
replaceOnce(
  actionAnchor,
  `        recovery_planar_torque = (
            self._recovery_planar_wrench_torque(
                base_velocity,
                np.asarray(
                    observation[\"motion-command\"],
                    dtype=np.float64,
                )[:2],
                measured_foot_forces,
            )
        )
        raw_action = np.clip(
            np.asarray(raw_action, dtype=np.float64)
            + recovery_planar_torque,
            -self.maximum_torque,
            self.maximum_torque,
        )
${actionAnchor}`,
  "planar recovery torque application",
);

const telemetryAnchor = `            \"locomotionNullspaceYawRollPitchResidualNm\": (
                self.last_nullspace_yaw_roll_pitch_residual.tolist()
            ),
`;
replaceOnce(
  telemetryAnchor,
  `${telemetryAnchor}            \"locomotionRecoveryPlanarWrenchAllocator\": (
                self.recovery_planar_wrench_name
            ),
            \"locomotionRecoveryPlanarWrenchRequestedFxFy\": (
                self.last_recovery_planar_wrench_requested.tolist()
            ),
            \"locomotionRecoveryPlanarWrenchAppliedFxFy\": (
                self.last_recovery_planar_wrench_applied.tolist()
            ),
            \"locomotionRecoveryPlanarWrenchProjectionErrorFxFy\": (
                self.last_recovery_planar_wrench_projection_error.tolist()
            ),
            \"locomotionRecoveryPlanarWrenchProtectedFzMxMyMzResidual\": (
                self.last_recovery_planar_wrench_protected_residual.tolist()
            ),
            \"locomotionRecoveryPlanarWrenchRank\": (
                self.last_recovery_planar_wrench_rank
            ),
            \"locomotionRecoveryPlanarWrenchAllocationScale\": (
                self.last_recovery_planar_wrench_allocation_scale
            ),
            \"locomotionRecoveryPlanarWrenchActiveContacts\": (
                self.last_recovery_planar_wrench_active_contacts.tolist()
            ),
`,
  "planar recovery telemetry",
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
requested = np.array([1.2,-.7])
four = np.array([[.2,.1,-.2],[.2,-.1,-.2],[-.2,.1,-.2],[-.2,-.1,-.2]])
_, protected4, applied4, rank4 = module._allocate_yaw_protected_planar_wrench(contact_map(four), requested)
assert rank4 == 2, rank4
assert np.max(np.abs(protected4)) < 1e-9, protected4
assert np.max(np.abs(applied4-requested)) < 1e-9, (applied4, requested)
diagonal = np.array([[.2,.1,-.2],[-.2,-.1,-.2]])
_, protected2, applied2, rank2 = module._allocate_yaw_protected_planar_wrench(contact_map(diagonal), requested)
assert rank2 == 1, rank2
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
    strategy: "rank-aware-yaw-protected-planar-recovery",
    hypothesis:
      "The prior direct recovery wrench succeeded physically but coupled unattainable two-contact planar targets into yaw. Preserving the proven yaw allocator and projecting only Fx/Fy while protecting Fz/Mx/My/Mz should retain fast recovery without the later deceleration regression.",
    expectedEffect:
      "Clear recovery time and timeout gates, retain both physical-flight phases, and bring every planar transition below 1.5 seconds without changing nominal yaw, gait timing, or accepted safety gates.",
  }),
);
