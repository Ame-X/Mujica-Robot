import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-coordinated-recovery-wbc") {
  throw new Error("This researcher only accepts the coordinated recovery-WBC Lab");
}
const completedHistory = (Array.isArray(request.history) ? request.history : [])
  .filter((entry) => entry?.verdict !== "CRASH");
if (completedHistory.length > 0) {
  process.stdout.write("null");
  process.exit(0);
}

const gaitAgent = resolve(
  import.meta.dir,
  "../solo12-running-coordinated-recovery-gait/agent.mjs",
);
const gaitRequest = {
  ...request,
  lab: { ...request.lab, id: "solo12-running-coordinated-recovery-gait" },
  history: [],
};
const child = Bun.spawn(["bun", "run", gaitAgent], {
  cwd: request.workspace,
  stdin: "pipe",
  stdout: "pipe",
  stderr: "pipe",
});
child.stdin.write(JSON.stringify(gaitRequest));
child.stdin.end();
const [exitCode, stdout, stderr] = await Promise.all([
  child.exited,
  new Response(child.stdout).text(),
  new Response(child.stderr).text(),
]);
if (exitCode !== 0) {
  throw new Error(`Coordinated-gait composition failed: ${stderr || stdout}`);
}
JSON.parse(stdout);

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

const latchAnchor = `            and not self.recovery_contact_wbc_latched_off
            and elapsed
`;
replaceOnce(
  latchAnchor,
  `            and not self.recovery_contact_wbc_latched_off
            and not self.recovery_gait_active
            and elapsed
`,
  "recovery-WBC stability latch",
);

const telemetryAnchor = `            "locomotionRecoveryGaitActive": self.recovery_gait_active,
`;
replaceOnce(
  telemetryAnchor,
  `${telemetryAnchor}            "locomotionRecoveryGaitWbcHoldActive": bool(
                self.recovery_gait_active
                and self.runtime_state.get(
                    "missionRecoveryActive", 0.0
                )
                >= 0.5
                and not self.recovery_contact_wbc_latched_off
            ),
`,
  "recovery-gait WBC-hold telemetry",
);

await writeFile(trajectoryPath, source);
const compile = Bun.spawn(
  ["python3", "-m", "py_compile", trajectoryPath],
  { cwd: request.workspace, stdout: "pipe", stderr: "pipe" },
);
const compileExit = await compile.exited;
if (compileExit !== 0) {
  throw new Error(await new Response(compile.stderr).text());
}
const exactLatchHold = `            and not self.recovery_contact_wbc_latched_off
            and not self.recovery_gait_active
            and elapsed
`;
if (
  source.split(exactLatchHold).length !== 2
  || source.match(/"locomotionRecoveryGaitWbcHoldActive":/g)?.length !== 1
) {
  throw new Error("Recovery-gait WBC hold source probe failed");
}

process.stdout.write(JSON.stringify({
  strategy: "coordinated-recovery-gait-measured-contact-wbc-hold",
  hypothesis:
    "The coordinated contact graph supplies three-foot support opportunities, but its yaw/planar authority disappears when the existing recovery WBC latches off early. Holding that same WBC only through authored Runtime recovery should dissipate residual motion without changing gait geometry or ordinary locomotion.",
  expectedEffect:
    "Recover below 1.6 s without timeout, preserve both physical flight phases, settle within 1.5 s, and retain all previously passing gates with zero recovery-WBC authority after Runtime recovery ends.",
}));
