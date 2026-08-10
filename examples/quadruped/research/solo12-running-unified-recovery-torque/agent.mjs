import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-unified-recovery-torque") {
  throw new Error("This researcher only accepts the unified recovery-torque Lab");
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
  `${stateAnchor}        self.last_unified_recovery_torque_requested = False
        self.last_unified_recovery_torque_active = False
        self.last_unified_recovery_torque_authority = 0.0
`,
  "unified recovery-torque state",
);
const telemetryAnchor = `            "inverseDynamicsComposition": (
                self.inverse_dynamics_composition
            ),
`;
replaceOnce(
  telemetryAnchor,
  `${telemetryAnchor}            "unifiedRecoveryTorqueRequested": (
                self.last_unified_recovery_torque_requested
            ),
            "unifiedRecoveryTorqueActive": (
                self.last_unified_recovery_torque_active
            ),
            "unifiedRecoveryTorqueAuthority": (
                self.last_unified_recovery_torque_authority
            ),
`,
  "unified recovery-torque telemetry",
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
  `            unified_requested = bool(
                getattr(self, "recovery_gait_active", False)
                and self.runtime_state.get(
                    "missionRecoveryActive", 0.0
                )
                >= 0.5
            )
            unified_active = bool(
                unified_requested
                and getattr(
                    self,
                    "last_recovery_contact_wbc_active",
                    False,
                )
            )
            unified_elapsed = max(
                0.0,
                float(getattr(self, "recovery_contact_wbc_time", 0.0))
                - float(getattr(self, "recovery_contact_wbc_entered_at", 0.0)),
            )
            unified_progress = float(
                np.clip(unified_elapsed / 0.25, 0.0, 1.0)
            )
            unified_authority = (
                unified_progress
                * unified_progress
                * (3.0 - 2.0 * unified_progress)
                if unified_active
                else 0.0
            )
            self.last_unified_recovery_torque_requested = unified_requested
            self.last_unified_recovery_torque_active = unified_active
            self.last_unified_recovery_torque_authority = unified_authority
            if unified_active:
                torque = (
                    (1.0 - unified_authority) * pd_torque
                    + unified_authority * inverse_dynamics_torque
                )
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
  "unified recovery-torque composition",
);
const noIdAnchor = `        else:
            torque = pd_torque
            self.last_contact_forces[:] = 0.0
`;
replaceOnce(
  noIdAnchor,
  `        else:
            torque = pd_torque
            self.last_unified_recovery_torque_requested = False
            self.last_unified_recovery_torque_active = False
            self.last_unified_recovery_torque_authority = 0.0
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
  source.match(/"unifiedRecoveryTorqueAuthority":/g)?.length !== 1
  || source.match(/if unified_active:/g)?.length !== 1
  || !source.includes("unified_elapsed / 0.25")
) {
  throw new Error("Unified recovery-torque source probe failed");
}

process.stdout.write(JSON.stringify({
  strategy: "runtime-bounded-unified-whole-body-recovery-torque",
  hypothesis:
    "Additive composition double-counts joint tracking and turns higher WBC authority into torque disagreement. Making the contact-constrained inverse-dynamics solution the sole steady recovery torque should preserve one coherent joint/base objective and dissipate the impact faster.",
  expectedEffect:
    "Recover below 1.6 s without timeout, preserve two physical flight phases, settle within 1.5 s, reach unified authority 1.0 only with valid measured contacts during Runtime recovery, and retain exact ordinary additive control elsewhere.",
}));
