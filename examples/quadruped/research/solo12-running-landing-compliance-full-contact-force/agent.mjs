import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-landing-compliance-full-contact-force") {
  throw new Error("This researcher only accepts the landing-compliance ablation Lab");
}
const completedHistory = (Array.isArray(request.history) ? request.history : [])
  .filter((entry) => entry?.verdict !== "CRASH");
if (completedHistory.length > 0) {
  process.stdout.write("null");
  process.exit(0);
}

const childRequest = {
  ...request,
  lab: {
    ...request.lab,
    id: "solo12-running-continuous-contact-load-transfer",
  },
  history: [],
};
const child = Bun.spawn(
  [
    "bun",
    resolve(
      import.meta.dir,
      "../solo12-running-continuous-contact-load-transfer/agent.mjs",
    ),
  ],
  {
    cwd: request.workspace,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  },
);
child.stdin.write(JSON.stringify(childRequest));
child.stdin.end();
const [childCode, childOut, childErr] = await Promise.all([
  child.exited,
  new Response(child.stdout).text(),
  new Response(child.stderr).text(),
]);
if (childCode !== 0) {
  throw new Error(
    `Continuous-load mechanism installation failed with ${childCode}: ${childErr || childOut}`,
  );
}

const controllerPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.json",
);
const controller = JSON.parse(await readFile(controllerPath, "utf8"));
controller.config.locomotionGovernor.recoveryContinuousContactLoad.name =
  "landing-compliance-full-force-after-measured-debounce-v1";
controller.config.locomotionGovernor.recoveryContinuousContactLoad.forceAuthorityMode =
  "full-after-measured-debounce";
await writeFile(controllerPath, `${JSON.stringify(controller, null, 2)}\n`);

const trajectoryPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/trajectory_trot.py",
);
let source = await readFile(trajectoryPath, "utf8");
const before = `        if use_measured_contacts:\n            self.inverse_dynamics_contact_activation = np.where(\n                force_contacts,\n                self.recovery_continuous_load_activation,\n                0.0,\n            )\n        else:\n            self.inverse_dynamics_contact_activation = np.asarray(\n                force_contacts, dtype=np.float64\n            )\n`;
const after = `        self.inverse_dynamics_contact_activation = np.asarray(\n            force_contacts, dtype=np.float64\n        )\n`;
const first = source.indexOf(before);
if (first < 0 || source.indexOf(before, first + before.length) >= 0) {
  throw new Error("Expected exactly one continuous force-authority anchor");
}
source = source.slice(0, first) + after + source.slice(first + before.length);
const telemetryAnchor = `            "locomotionRecoveryContinuousLoadActive": (\n                self.last_recovery_continuous_load_active\n            ),\n`;
const telemetry = `${telemetryAnchor}            "locomotionRecoveryForceAuthorityMode": (\n                "full-after-measured-debounce"\n            ),\n`;
const telemetryIndex = source.indexOf(telemetryAnchor);
if (
  telemetryIndex < 0
  || source.indexOf(telemetryAnchor, telemetryIndex + telemetryAnchor.length) >= 0
) {
  throw new Error("Expected exactly one force-authority telemetry anchor");
}
source = source.slice(0, telemetryIndex)
  + telemetry
  + source.slice(telemetryIndex + telemetryAnchor.length);
await writeFile(trajectoryPath, source);

const compile = Bun.spawn(
  ["python3", "-m", "py_compile", trajectoryPath],
  { cwd: request.workspace, stdout: "pipe", stderr: "pipe" },
);
const [compileCode, compileOut, compileErr] = await Promise.all([
  compile.exited,
  new Response(compile.stdout).text(),
  new Response(compile.stderr).text(),
]);
if (compileCode !== 0) {
  throw new Error(`Landing-compliance source failed to compile: ${compileErr || compileOut}`);
}
if (
  !source.includes("inverse_dynamics_contact_activation = np.asarray")
  || !source.includes("shared_torque_scale")
  || !source.includes("recovery_continuous_load_activation")
  || source.includes("force_contacts,\n                self.recovery_continuous_load_activation")
) {
  throw new Error("Landing-compliance/full-force source probe failed");
}

process.stdout.write(JSON.stringify({
  strategy: "continuous-landing-compliance-with-full-gated-contact-force",
  hypothesis:
    "The lateral gain is produced by compliant landing torque, while scaling the constrained-force ceiling by instantaneous measured load causes the loaded regression.",
  expectedEffect:
    "Retain sub-1.6-second lateral recovery and two qualifying flight phases while restoring the loaded Case's progress, tilt, transition, deceleration, and stable-stand gates.",
}));
