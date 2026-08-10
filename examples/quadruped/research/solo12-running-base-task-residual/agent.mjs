import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-base-task-residual") {
  throw new Error("This researcher only accepts the base-task residual Lab");
}
const completedHistory = (Array.isArray(request.history) ? request.history : [])
  .filter((entry) => entry?.verdict !== "CRASH");
if (completedHistory.length > 0) {
  process.stdout.write("null");
  process.exit(0);
}

const priorAgent = resolve(
  import.meta.dir,
  "../solo12-running-recovery-priority-wbc/agent.mjs",
);
const priorRequest = {
  ...request,
  lab: { ...request.lab, id: "solo12-running-recovery-priority-wbc" },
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
  throw new Error(`Recovery-priority WBC composition failed: ${stderr || stdout}`);
}
JSON.parse(stdout);

const controllerPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.py",
);
let source = await readFile(controllerPath, "utf8");
const replaceOnce = (before, after, label) => {
  const first = source.indexOf(before);
  if (first < 0 || source.indexOf(before, first + before.length) >= 0) {
    throw new Error(`Expected exactly one ${label} anchor`);
  }
  source = source.slice(0, first) + after + source.slice(first + before.length);
};

const stateAnchor = `        self.last_effective_inverse_dynamics_blend = (
            self.inverse_dynamics_blend
        )
`;
replaceOnce(
  stateAnchor,
  `${stateAnchor}        self.last_base_task_residual_requested = False
        self.last_base_task_residual_active = False
        self.last_base_task_residual_authority = 0.0
`,
  "base-task residual state",
);

const telemetryAnchor = `            "inverseDynamicsComposition": (
                self.inverse_dynamics_composition
            ),
`;
replaceOnce(
  telemetryAnchor,
  `${telemetryAnchor}            "baseTaskResidualRequested": (
                self.last_base_task_residual_requested
            ),
            "baseTaskResidualActive": (
                self.last_base_task_residual_active
            ),
            "baseTaskResidualAuthority": (
                self.last_base_task_residual_authority
            ),
`,
  "base-task residual telemetry",
);

const accelerationAnchor = `        desired_acceleration[self.actuated_dofs] = (
            self.inverse_dynamics_joint_kp
            * (target.reshape(-1) - position.reshape(-1))
            + self.inverse_dynamics_joint_kd
            * (target_velocity.reshape(-1) - velocity.reshape(-1))
        )
`;
replaceOnce(
  accelerationAnchor,
  `        base_task_residual_requested = bool(
            getattr(self, "recovery_gait_active", False)
            and self.runtime_state.get(
                "missionRecoveryActive", 0.0
            )
            >= 0.5
        )
        base_task_residual_active = bool(
            base_task_residual_requested
            and getattr(
                self,
                "last_recovery_contact_wbc_active",
                False,
            )
        )
        self.last_base_task_residual_requested = (
            base_task_residual_requested
        )
        self.last_base_task_residual_active = base_task_residual_active
        if not base_task_residual_active:
            desired_acceleration[self.actuated_dofs] = (
                self.inverse_dynamics_joint_kp
                * (target.reshape(-1) - position.reshape(-1))
                + self.inverse_dynamics_joint_kd
                * (target_velocity.reshape(-1) - velocity.reshape(-1))
            )
`,
  "joint-acceleration exclusion",
);

const compositionAnchor = `            if self.inverse_dynamics_composition == "additive":
                torque = (
                    pd_torque
                    + effective_inverse_dynamics_blend
                    * inverse_dynamics_torque
                )
            else:
                torque = (
                    (1.0 - effective_inverse_dynamics_blend) * pd_torque
                    + effective_inverse_dynamics_blend
                    * inverse_dynamics_torque
                )
`;
replaceOnce(
  compositionAnchor,
  `            residual_elapsed = max(
                0.0,
                float(getattr(self, "recovery_contact_wbc_time", 0.0))
                - float(getattr(self, "recovery_contact_wbc_entered_at", 0.0)),
            )
            residual_progress = float(
                np.clip(residual_elapsed / 0.25, 0.0, 1.0)
            )
            residual_authority = (
                residual_progress
                * residual_progress
                * (3.0 - 2.0 * residual_progress)
                if self.last_base_task_residual_active
                else 0.0
            )
            self.last_base_task_residual_authority = residual_authority
            if self.last_base_task_residual_active:
                torque = pd_torque + residual_authority * inverse_dynamics_torque
            elif self.inverse_dynamics_composition == "additive":
                torque = (
                    pd_torque
                    + effective_inverse_dynamics_blend
                    * inverse_dynamics_torque
                )
            else:
                torque = (
                    (1.0 - effective_inverse_dynamics_blend) * pd_torque
                    + effective_inverse_dynamics_blend * inverse_dynamics_torque
                )
`,
  "base-task residual composition",
);

const noIdAnchor = `        else:
            torque = pd_torque
            self.last_contact_forces[:] = 0.0
`;
replaceOnce(
  noIdAnchor,
  `        else:
            torque = pd_torque
            self.last_base_task_residual_requested = False
            self.last_base_task_residual_active = False
            self.last_base_task_residual_authority = 0.0
            self.last_contact_forces[:] = 0.0
`,
  "non-inverse-dynamics reset",
);

await writeFile(controllerPath, source);
const compile = Bun.spawn(["python3", "-m", "py_compile", controllerPath], {
  cwd: request.workspace,
  stdout: "pipe",
  stderr: "pipe",
});
if (await compile.exited !== 0) {
  throw new Error(await new Response(compile.stderr).text());
}
if (
  source.match(/"baseTaskResidualAuthority":/g)?.length !== 1
  || source.match(/if self\.last_base_task_residual_active:/g)?.length !== 1
  || !source.includes("if not base_task_residual_active:")
  || !source.includes("pd_torque + residual_authority * inverse_dynamics_torque")
) {
  throw new Error("Base-task residual source probe failed");
}

process.stdout.write(JSON.stringify({
  strategy: "runtime-bounded-contact-constrained-base-task-residual",
  hypothesis:
    "PD should remain the sole joint-space tracking objective while a contact-constrained inverse-dynamics residual owns only base motion, gravity/bias, and measured support during recovery.",
  expectedEffect:
    "Recover below 1.6 s without timeout, preserve two physical flight phases, settle within 1.5 s, reach residual authority 1.0 only with valid measured contacts during Runtime recovery, and retain exact ordinary additive control elsewhere.",
}));
