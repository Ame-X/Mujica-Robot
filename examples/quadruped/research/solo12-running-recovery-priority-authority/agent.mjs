import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-recovery-priority-authority") {
  throw new Error("This researcher only accepts the recovery-priority authority Lab");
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
  "controllers/solo12-running-analytic/controller.json",
);
const controller = JSON.parse(await readFile(controllerPath, "utf8"));
const recoveryWbc = controller.config?.locomotionGovernor?.recoveryMeasuredContactWbc;
if (recoveryWbc?.inverseDynamicsBlend !== 0.02) {
  throw new Error(`Expected 0.02 recovery WBC blend, received ${recoveryWbc?.inverseDynamicsBlend}`);
}
recoveryWbc.inverseDynamicsBlend = 0.06;
await writeFile(controllerPath, `${JSON.stringify(controller, null, 2)}\n`);

process.stdout.write(JSON.stringify({
  strategy: "recovery-priority-wbc-bounded-actuator-authority",
  hypothesis:
    "The recovery-priority wrench is feasible and accurately allocated, but a two-percent inverse-dynamics blend is too weak to dissipate body yaw before the Runtime deadline. A single bounded threefold authority increase should convert achieved model wrench into physical recovery.",
  expectedEffect:
    "Recover below 1.6 s without timeout, preserve two physical flight phases, settle within 1.5 s, and keep exact 0.04 nominal inverse-dynamics blend outside Runtime recovery.",
}));
