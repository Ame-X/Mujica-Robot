import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-recovery-priority-wbc") {
  throw new Error("This researcher only accepts the recovery-priority WBC Lab");
}
const completedHistory = (Array.isArray(request.history) ? request.history : [])
  .filter((entry) => entry?.verdict !== "CRASH");
if (completedHistory.length > 1) {
  process.stdout.write("null");
  process.exit(0);
}

const composedAgent = resolve(
  import.meta.dir,
  "../solo12-running-coordinated-recovery-wbc/agent.mjs",
);
const composedRequest = {
  ...request,
  lab: { ...request.lab, id: "solo12-running-coordinated-recovery-wbc" },
  history: [],
};
const child = Bun.spawn(["bun", "run", composedAgent], {
  cwd: request.workspace,
  stdin: "pipe",
  stdout: "pipe",
  stderr: "pipe",
});
child.stdin.write(JSON.stringify(composedRequest));
child.stdin.end();
const [exitCode, stdout, stderr] = await Promise.all([
  child.exited,
  new Response(child.stdout).text(),
  new Response(child.stderr).text(),
]);
if (exitCode !== 0) {
  throw new Error(`Recovery-WBC composition failed: ${stderr || stdout}`);
}
JSON.parse(stdout);

const replaceExactlyOnce = (source, before, after, label) => {
  const first = source.indexOf(before);
  if (first < 0 || source.indexOf(before, first + before.length) >= 0) {
    throw new Error(`Expected exactly one ${label} anchor`);
  }
  return source.slice(0, first) + after + source.slice(first + before.length);
};

const basePath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.py",
);
let base = await readFile(basePath, "utf8");
const stateAnchor = `        self.last_contact_forces = np.zeros((4, 3), dtype=np.float64)
`;
base = replaceExactlyOnce(
  base,
  stateAnchor,
  `${stateAnchor}        self.last_base_wrench_task_weights = np.ones(6, dtype=np.float64)
        self.last_desired_base_wrench = np.zeros(6, dtype=np.float64)
        self.last_achieved_base_wrench = np.zeros(6, dtype=np.float64)
        self.last_base_wrench_residual = np.zeros(6, dtype=np.float64)
        self.last_weighted_base_wrench_residual_norm = 0.0
        self.last_base_wrench_active_contacts = 0
`,
  "base-wrench state",
);
const telemetryAnchor = `            "desiredContactForcesN": self.last_contact_forces.tolist(),
`;
base = replaceExactlyOnce(
  base,
  telemetryAnchor,
  `${telemetryAnchor}            "baseWrenchTaskWeights": self.last_base_wrench_task_weights.tolist(),
            "desiredBaseWrench": self.last_desired_base_wrench.tolist(),
            "achievedBaseWrench": self.last_achieved_base_wrench.tolist(),
            "baseWrenchResidual": self.last_base_wrench_residual.tolist(),
            "weightedBaseWrenchResidualNorm": (
                self.last_weighted_base_wrench_residual_norm
            ),
            "baseWrenchActiveContacts": self.last_base_wrench_active_contacts,
`,
  "base-wrench telemetry",
);
const methodAnchor = `    def _inverse_dynamics_action(
`;
base = replaceExactlyOnce(
  base,
  methodAnchor,
  `    def _base_wrench_task_weights(self) -> np.ndarray:
        return np.ones(6, dtype=np.float64)

${methodAnchor}`,
  "base-wrench task-weight method",
);
const targetAnchor = `        target_base_force = required_generalized_force[self.base_dofs]
        force = np.zeros(3 * active_legs.size, dtype=np.float64)
`;
base = replaceExactlyOnce(
  base,
  targetAnchor,
  `        target_base_force = required_generalized_force[self.base_dofs]
        task_weights = np.asarray(
            self._base_wrench_task_weights(), dtype=np.float64
        )
        if (
            task_weights.shape != (6,)
            or not np.all(np.isfinite(task_weights))
            or np.any(task_weights <= 0.0)
        ):
            raise RuntimeError("Base-wrench task weights must be six positive finite values")
        self.last_base_wrench_task_weights = task_weights.copy()
        self.last_desired_base_wrench = target_base_force.copy()
        self.last_base_wrench_active_contacts = int(active_legs.size)
        weighted_force_map = task_weights[:, None] * base_force_map
        weighted_target_base_force = task_weights * target_base_force
        force = np.zeros(3 * active_legs.size, dtype=np.float64)
`,
  "weighted base-wrench target",
);
base = replaceExactlyOnce(
  base,
  `            base_force_map.T @ base_force_map
`,
  `            weighted_force_map.T @ weighted_force_map
`,
  "weighted Hessian",
);
base = replaceExactlyOnce(
  base,
  `                base_force_map.T
                @ (base_force_map @ force - target_base_force)
`,
  `                weighted_force_map.T
                @ (
                    weighted_force_map @ force
                    - weighted_target_base_force
                )
`,
  "weighted gradient",
);
const residualAnchor = `        generalized_contact_force = np.zeros(
            self.model.nv,
            dtype=np.float64,
        )
`;
base = replaceExactlyOnce(
  base,
  residualAnchor,
  `        achieved_base_wrench = base_force_map @ force
        self.last_achieved_base_wrench = achieved_base_wrench.copy()
        self.last_base_wrench_residual = (
            target_base_force - achieved_base_wrench
        )
        self.last_weighted_base_wrench_residual_norm = float(
            np.linalg.norm(
                task_weights * self.last_base_wrench_residual
            )
        )
${residualAnchor}`,
  "base-wrench residual",
);
await writeFile(basePath, base);

const trajectoryPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/trajectory_trot.py",
);
let trajectory = await readFile(trajectoryPath, "utf8");
const inverseAnchor = `    def _inverse_dynamics_action(
`;
trajectory = replaceExactlyOnce(
  trajectory,
  inverseAnchor,
  `    def _base_wrench_task_weights(self) -> np.ndarray:
        recovery_priority_active = bool(
            self.recovery_gait_active
            and self.runtime_state.get(
                "missionRecoveryActive", 0.0
            )
            >= 0.5
        )
        if recovery_priority_active:
            return np.asarray(
                [0.35, 0.35, 1.0, 1.5, 1.5, 2.0],
                dtype=np.float64,
            )
        return super()._base_wrench_task_weights()

${inverseAnchor}`,
  "recovery-priority task weights",
);
const gaitTelemetryAnchor = `            "locomotionRecoveryGaitWbcHoldActive": bool(
`;
trajectory = replaceExactlyOnce(
  trajectory,
  gaitTelemetryAnchor,
  `            "locomotionRecoveryWrenchPriorityActive": bool(
                self.recovery_gait_active
                and self.runtime_state.get(
                    "missionRecoveryActive", 0.0
                )
                >= 0.5
            ),
${gaitTelemetryAnchor}`,
  "recovery-priority telemetry",
);
await writeFile(trajectoryPath, trajectory);

for (const path of [basePath, trajectoryPath]) {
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
  base.match(/"weightedBaseWrenchResidualNorm":/g)?.length !== 1
  || base.match(/weighted_force_map\.T @ weighted_force_map/g)?.length !== 1
  || trajectory.match(/"locomotionRecoveryWrenchPriorityActive":/g)?.length !== 1
  || !trajectory.includes("[0.35, 0.35, 1.0, 1.5, 1.5, 2.0]")
) {
  throw new Error("Recovery-priority WBC source probe failed");
}

process.stdout.write(JSON.stringify({
  strategy: "observable-recovery-priority-six-axis-contact-wbc",
  hypothesis:
    "The coordinated gait provides support opportunities, but the ordinary equal-weight constrained solve spends scarce contact authority on planar tracking while yaw and tilt remain unstable. Explicit recovery-only wrench priorities should expose and reduce that mismatch.",
  expectedEffect:
    "Recover below 1.6 s without timeout, preserve two physical flight phases, settle within 1.5 s, and publish finite desired/achieved/residual six-axis wrench evidence with all-one weights outside Runtime recovery.",
}));
