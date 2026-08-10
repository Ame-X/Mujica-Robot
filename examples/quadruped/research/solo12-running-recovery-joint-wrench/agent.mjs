import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(
  await new Response(Bun.stdin.stream()).text(),
);
if (request.lab?.id !== "solo12-running-recovery-joint-wrench") {
  throw new Error(
    "This researcher only accepts the recovery-local joint-wrench Lab",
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

// Compose the already-probed recovery-local allocator, then make its task
// wrench jointly own yaw while suppressing the old yaw increment only during
// Runtime recovery.
const composerRequest = structuredClone(request);
composerRequest.lab = {
  ...composerRequest.lab,
  id: "solo12-running-recovery-local-coupling",
};
composerRequest.history = [];
await run(
  [
    "bun",
    resolve(
      import.meta.dir,
      "../solo12-running-recovery-local-coupling/agent.mjs",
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
  "recovery-local-joint-fx-fy-mz-v1";
await writeFile(controllerPath, `${JSON.stringify(controller, null, 2)}\n`);

const trajectoryPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/trajectory_trot.py",
);
let source = await readFile(trajectoryPath, "utf8");
const replaceOnce = (before, after, label) => {
  const first = source.indexOf(before);
  if (first < 0 || source.indexOf(before, first + before.length) >= 0) {
    throw new Error(`Expected exactly one ${label} anchor`);
  }
  source = source.slice(0, first) + after + source.slice(first + before.length);
};

replaceOnce(
  `        yaw_rate_correction = float(
            self.locomotion_wbc_yaw_rate_correction
        )`,
  `        yaw_rate_correction = (
            0.0
            if recovery_active
            else float(self.locomotion_wbc_yaw_rate_correction)
        )`,
  "ordinary yaw recovery gate",
);

for (const field of ["requested", "applied", "projection_error"]) {
  replaceOnce(
    `        self.last_recovery_planar_wrench_${field} = np.zeros(
            2, dtype=np.float64
        )`,
    `        self.last_recovery_planar_wrench_${field} = np.zeros(
            3, dtype=np.float64
        )`,
    `${field} task-wrench state`,
  );
}

replaceOnce(
  `        requested_task_wrench = np.asarray(
            [
                requested_planar_force[0],
                requested_planar_force[1],
                0.0,
            ],
            dtype=np.float64,
        )`,
  `        mass_matrix = np.zeros(
            (self.model.nv, self.model.nv),
            dtype=np.float64,
        )
        mujoco.mj_fullM(self.model, self.model_data, mass_matrix)
        yaw_dof = int(self.base_dofs[5])
        effective_inverse_dynamics_blend = float(
            self.inverse_dynamics_blend
            + self.last_recovery_reflex_activation
            * (
                self.recovery_reflex_inverse_dynamics_blend
                - self.inverse_dynamics_blend
            )
        )
        requested_yaw_moment = float(
            mass_matrix[yaw_dof, yaw_dof]
            * self.yaw_rate_kp
            * self.locomotion_wbc_yaw_rate_correction
            * effective_inverse_dynamics_blend
        )
        requested_task_wrench = np.asarray(
            [
                requested_planar_force[0],
                requested_planar_force[1],
                requested_yaw_moment,
            ],
            dtype=np.float64,
        )`,
  "joint task-wrench request",
);

replaceOnce(
  `        self.last_recovery_planar_wrench_requested = (
            requested_planar_force.copy()
        )`,
  `        self.last_recovery_planar_wrench_requested = (
            requested_task_wrench.copy()
        )`,
  "joint request telemetry",
);
replaceOnce(
  `        self.last_recovery_planar_wrench_applied = (
            applied_task_wrench[:2].copy()
        )
        self.last_recovery_planar_wrench_projection_error = (
            requested_planar_force - applied_task_wrench[:2]
        )`,
  `        self.last_recovery_planar_wrench_applied = (
            applied_task_wrench.copy()
        )
        self.last_recovery_planar_wrench_projection_error = (
            requested_task_wrench - applied_task_wrench
        )`,
  "joint applied telemetry",
);

source = source
  .replaceAll(
    "locomotionRecoveryPlanarWrench",
    "locomotionRecoveryJointWrench",
  )
  .replace(
    "locomotionRecoveryJointWrenchRequestedFxFy",
    "locomotionRecoveryJointWrenchRequestedFxFyMz",
  )
  .replace(
    "locomotionRecoveryJointWrenchAppliedFxFy",
    "locomotionRecoveryJointWrenchAppliedFxFyMz",
  )
  .replace(
    "locomotionRecoveryJointWrenchProjectionErrorFxFy",
    "locomotionRecoveryJointWrenchProjectionErrorFxFyMz",
  );

if (
  !source.includes("recovery-local-joint-fx-fy-mz-v1")
  && controller.config.locomotionGovernor.recoveryPlanarWrenchAllocator.name !==
    "recovery-local-joint-fx-fy-mz-v1"
) {
  throw new Error("Joint-wrench identity was not composed");
}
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

const sourceProbe = `import pathlib
p = pathlib.Path(${JSON.stringify(trajectoryPath)})
s = p.read_text()
assert "if recovery_active" in s
assert "requested_yaw_moment" in s
assert "locomotionRecoveryJointWrenchRequestedFxFyMz" in s
assert "locomotionRecoveryJointWrenchAppliedFxFyMz" in s
assert s.count("def _allocate_recovery_coupled_wrench(") == 1
`;
await run([
  resolve(import.meta.dir, "../../../../runtime/.venv/bin/python"),
  "-c",
  sourceProbe,
]);

process.stdout.write(
  JSON.stringify({
    strategy: "recovery-local-joint-fx-fy-mz-switch",
    hypothesis:
      "The global coupled allocator recovered quickly but regressed ordinary deceleration, while an additive recovery layer competed with the old yaw allocator. Switching to one joint Fx/Fy/Mz solve only during Runtime recovery should retain the former recovery response and the latter's ordinary-gait equivalence.",
    expectedEffect:
      "Clear recovery and timeout gates, preserve both physical-flight phases and every transition gate, and prove that joint-wrench authority is zero outside recovery while the original yaw allocator remains active there.",
  }),
);
