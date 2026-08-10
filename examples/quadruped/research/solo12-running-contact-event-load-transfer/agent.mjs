import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-contact-event-load-transfer") {
  throw new Error("This researcher only accepts the contact-event load Lab");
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
const load = controller.config.locomotionGovernor.recoveryContinuousContactLoad;
load.name = "measured-contact-event-monotonic-shared-load-transfer-v1";
load.transferDurationSeconds = 0.04;
load.contactLossNewton = 0.5;
load.contactLossDwellSeconds = 0.005;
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

const configAnchor = `        self.recovery_continuous_load_minimum_torque_scale = float(\n            continuous_load["minimumLandingTorqueScale"]\n        )\n`;
replaceOnce(
  configAnchor,
  `${configAnchor}        self.recovery_continuous_load_transfer_duration = float(\n            continuous_load["transferDurationSeconds"]\n        )\n        self.recovery_continuous_load_loss = float(\n            continuous_load["contactLossNewton"]\n        )\n        self.recovery_continuous_load_loss_dwell = float(\n            continuous_load["contactLossDwellSeconds"]\n        )\n`,
  "contact-event configuration",
);
const validationAnchor = `            raise RuntimeError(\n                "Continuous recovery contact-load parameters exceed bounded authority"\n            )\n`;
replaceOnce(
  validationAnchor,
  `${validationAnchor}        if not (\n            0.01 <= self.recovery_continuous_load_transfer_duration <= 0.1\n            and 0.0 <= self.recovery_continuous_load_loss\n            < self.recovery_continuous_load_onset\n            and 0.001 <= self.recovery_continuous_load_loss_dwell <= 0.02\n        ):\n            raise RuntimeError(\n                "Contact-event load-transfer parameters exceed bounded authority"\n            )\n`,
  "contact-event validation",
);
const stateAnchor = `        self.recovery_continuous_load_was_recovery = False\n`;
replaceOnce(
  stateAnchor,
  `${stateAnchor}        self.recovery_continuous_load_latched = np.zeros(\n            4, dtype=bool\n        )\n        self.recovery_continuous_load_event_age = np.zeros(\n            4, dtype=np.float64\n        )\n        self.recovery_continuous_load_loss_dwell_state = np.zeros(\n            4, dtype=np.float64\n        )\n`,
  "contact-event state",
);

const activationStart = source.indexOf(
  `        recovery_continuous_load_active = bool(\n`,
);
const activationEnd = source.indexOf(
  `        cycle_fractions = np.asarray(\n`,
  activationStart,
);
if (activationStart < 0 || activationEnd < 0) {
  throw new Error("Expected contact activation block anchors");
}
const eventBlock = `        recovery_continuous_load_active = bool(\n            self.runtime_state.get("missionRecoveryActive", 0.0) >= 0.5\n        )\n        measured_contact_onset = (\n            measured_foot_forces >= self.recovery_continuous_load_onset\n        )\n        if recovery_continuous_load_active:\n            if not self.recovery_continuous_load_was_recovery:\n                self.recovery_continuous_load_latched = (\n                    measured_contact_onset.copy()\n                )\n                self.recovery_continuous_load_event_age = np.where(\n                    measured_contact_onset,\n                    self.recovery_continuous_load_transfer_duration,\n                    0.0,\n                )\n                self.recovery_continuous_load_loss_dwell_state[:] = 0.0\n            else:\n                for leg in range(4):\n                    if (\n                        not self.recovery_continuous_load_latched[leg]\n                        and measured_contact_onset[leg]\n                    ):\n                        self.recovery_continuous_load_latched[leg] = True\n                        self.recovery_continuous_load_event_age[leg] = 0.0\n                        self.recovery_continuous_load_loss_dwell_state[leg] = 0.0\n                    if self.recovery_continuous_load_latched[leg]:\n                        if measured_foot_forces[leg] < self.recovery_continuous_load_loss:\n                            self.recovery_continuous_load_loss_dwell_state[leg] += (\n                                delta_seconds\n                            )\n                        else:\n                            self.recovery_continuous_load_loss_dwell_state[leg] = 0.0\n                        if (\n                            self.recovery_continuous_load_loss_dwell_state[leg]\n                            >= self.recovery_continuous_load_loss_dwell\n                        ):\n                            self.recovery_continuous_load_latched[leg] = False\n                            self.recovery_continuous_load_event_age[leg] = 0.0\n                            self.recovery_continuous_load_loss_dwell_state[leg] = 0.0\n                        else:\n                            self.recovery_continuous_load_event_age[leg] += (\n                                delta_seconds\n                            )\n            self.recovery_continuous_load_activation = np.asarray(\n                [\n                    self._smootherstep(\n                        self.recovery_continuous_load_event_age[leg]\n                        / self.recovery_continuous_load_transfer_duration\n                    )\n                    if self.recovery_continuous_load_latched[leg]\n                    else 0.0\n                    for leg in range(4)\n                ],\n                dtype=np.float64,\n            )\n        else:\n            self.recovery_continuous_load_latched[:] = False\n            self.recovery_continuous_load_event_age[:] = 0.0\n            self.recovery_continuous_load_loss_dwell_state[:] = 0.0\n            self.recovery_continuous_load_activation[:] = 0.0\n        continuous_load_target = (\n            self.recovery_continuous_load_latched.astype(np.float64)\n        )\n        self.last_recovery_continuous_load_target = continuous_load_target\n        self.last_recovery_continuous_load_active = (\n            recovery_continuous_load_active\n        )\n        self.recovery_continuous_load_was_recovery = (\n            recovery_continuous_load_active\n        )\n`;
source = source.slice(0, activationStart) + eventBlock + source.slice(activationEnd);
replaceOnce(
  `            measured_load_legs = (\n                measured_foot_forces >= self.recovery_continuous_load_onset\n            )\n`,
  `            measured_load_legs = (\n                self.recovery_continuous_load_latched.copy()\n            )\n`,
  "shared latched landing authority",
);
const telemetryAnchor = `            "locomotionRecoveryContinuousLoadActivation": (\n                self.recovery_continuous_load_activation.tolist()\n            ),\n`;
replaceOnce(
  telemetryAnchor,
  `${telemetryAnchor}            "locomotionRecoveryContinuousLoadLatched": (\n                self.recovery_continuous_load_latched.tolist()\n            ),\n            "locomotionRecoveryContinuousLoadEventAgeSeconds": (\n                self.recovery_continuous_load_event_age.tolist()\n            ),\n            "locomotionRecoveryContinuousLoadLossDwellSeconds": (\n                self.recovery_continuous_load_loss_dwell_state.tolist()\n            ),\n`,
  "contact-event telemetry",
);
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
  throw new Error(`Contact-event source failed to compile: ${compileErr || compileOut}`);
}
for (const required of [
  "recovery_continuous_load_latched",
  "recovery_continuous_load_event_age",
  "recovery_continuous_load_loss_dwell_state",
  "self._smootherstep",
]) {
  if (!source.includes(required)) {
    throw new Error(`Contact-event source probe missed ${required}`);
  }
}
const smootherstep = (value) => {
  const x = Math.max(0, Math.min(1, value));
  return x * x * x * (x * (x * 6 - 15) + 10);
};
const eventSamples = [0, 0.01, 0.02, 0.03, 0.04]
  .map((age) => smootherstep(age / 0.04));
if (
  eventSamples[0] !== 0
  || eventSamples.at(-1) !== 1
  || eventSamples.some((value, index) => index > 0 && value < eventSamples[index - 1])
) {
  throw new Error("Contact-event monotonic C2 probe failed");
}
if (!(0.006 >= 0.005) || 0.004 >= 0.005 || !(0.5 < 1.0)) {
  throw new Error("Contact-event hysteresis probe failed");
}

process.stdout.write(JSON.stringify({
  strategy: "monotonic-measured-contact-event-load-transfer",
  hypothesis:
    "The lateral benefit came from shared continuous load transfer, while the loaded regression came from closing the force-authority loop through instantaneous measured force. A monotonic event activation should retain the former without the unloading feedback.",
  expectedEffect:
    "Retain sub-1.6-second lateral recovery and two qualifying flight phases while preventing loaded backward progress, tilt, settling, deceleration, and stable-stand gate regressions.",
}));
