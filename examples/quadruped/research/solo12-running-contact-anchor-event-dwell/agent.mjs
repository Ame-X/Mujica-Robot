import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-contact-anchor-event-dwell") {
  throw new Error("This researcher only accepts the retained-support handoff Lab");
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
    id: "solo12-running-contact-anchor-event-handoff",
  },
  history: [],
};
const child = Bun.spawn(
  ["bun", resolve(import.meta.dir, "../solo12-running-contact-anchor-event-handoff/agent.mjs")],
  {
    cwd: request.workspace,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  },
);
child.stdin.write(JSON.stringify(childRequest));
child.stdin.end();
const [exitCode, stdout, stderr] = await Promise.all([
  child.exited,
  new Response(child.stdout).text(),
  new Response(child.stderr).text(),
]);
if (exitCode !== 0) {
  throw new Error(
    `Event-handoff mechanism installation failed with ${exitCode}: ${stderr || stdout}`,
  );
}

const controllerPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.json",
);
const controller = JSON.parse(await readFile(controllerPath, "utf8"));
const anchor = controller.config.locomotionGovernor.recoveryThirdContactRetention;
anchor.name = "measured-contact-anchor-retained-support-handoff-v1";
anchor.releaseSupportDwellSeconds = 0.01;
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
const replaceFirst = (before, after, label) => {
  const first = source.indexOf(before);
  if (first < 0) {
    throw new Error(`Expected ${label} anchor`);
  }
  source = source.slice(0, first) + after + source.slice(first + before.length);
};

const releaseConfig = `        self.recovery_third_contact_release_minimum_contacts = int(
            third_contact["releaseMinimumMeasuredContacts"]
        )
`;
replaceOnce(
  releaseConfig,
  `${releaseConfig}        self.recovery_third_contact_release_support_dwell = float(
            third_contact["releaseSupportDwellSeconds"]
        )
`,
  "release-support dwell configuration",
);
replaceOnce(
  `            and 2 <= self.recovery_third_contact_release_minimum_contacts <= 4
`,
  `            and 2 <= self.recovery_third_contact_release_minimum_contacts <= 4
            and 0.005 <= self.recovery_third_contact_release_support_dwell <= 0.05
`,
  "release-support dwell validation",
);

const initialState = `        self.recovery_third_contact_release_support_count = 0
`;
replaceFirst(
  initialState,
  `${initialState}        self.recovery_third_contact_release_support_dwell_current = 0.0
        self.recovery_third_contact_release_support_dwell_maximum = 0.0
`,
  "release-support dwell state",
);
const resetState = `            self.recovery_third_contact_release_support_count = 0
`;
replaceOnce(
  resetState,
  `${resetState}            self.recovery_third_contact_release_support_dwell_current = 0.0
            self.recovery_third_contact_release_support_dwell_maximum = 0.0
`,
  "release-support dwell reset",
);

const instantaneousRelease = `            self.recovery_third_contact_release_ready = bool(
                minimum_hold_elapsed and support_release_ready
            )
`;
const retainedRelease = `            if support_release_ready and delta_seconds > 0.0:
                self.recovery_third_contact_release_support_dwell_current += (
                    delta_seconds
                )
                self.recovery_third_contact_release_support_dwell_maximum = max(
                    self.recovery_third_contact_release_support_dwell_maximum,
                    self.recovery_third_contact_release_support_dwell_current,
                )
            elif not support_release_ready:
                self.recovery_third_contact_release_support_dwell_current = 0.0
            retained_support_ready = bool(
                self.recovery_third_contact_release_support_dwell_current
                >= self.recovery_third_contact_release_support_dwell
            )
            self.recovery_third_contact_release_ready = bool(
                minimum_hold_elapsed and retained_support_ready
            )
`;
replaceOnce(
  instantaneousRelease,
  retainedRelease,
  "retained release-support condition",
);

const telemetry = `            "locomotionRecoveryThirdContactReleaseSupportCount": (
                self.recovery_third_contact_release_support_count
            ),
`;
replaceOnce(
  telemetry,
  `${telemetry}            "locomotionRecoveryThirdContactReleaseSupportDwellSeconds": (
                self.recovery_third_contact_release_support_dwell_current
            ),
            "locomotionRecoveryThirdContactReleaseSupportDwellMaximumSeconds": (
                self.recovery_third_contact_release_support_dwell_maximum
            ),
            "locomotionRecoveryThirdContactReleaseSupportDwellRequiredSeconds": (
                self.recovery_third_contact_release_support_dwell
            ),
`,
  "release-support dwell telemetry",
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
  throw new Error(`Retained-support source failed to compile: ${compileErr || compileOut}`);
}
if (
  !source.includes("retained_support_ready")
  || !source.includes("locomotionRecoveryThirdContactReleaseSupportDwellMaximumSeconds")
) {
  throw new Error("Retained-support source probe failed");
}

process.stdout.write(JSON.stringify({
  strategy: "measured-contact-anchor-retained-support-handoff",
  hypothesis:
    "The first event handoff released on a one-millisecond third-contact witness. Requiring ten continuous milliseconds of selected-foot-planned, three-foot measured support should turn that transient into a causal retained-support state before removing the anchor.",
  expectedEffect:
    "Release by the retained-support event rather than timeout, recover below 1.6 s without timeout, preserve both flight phases, and close deceleration settling without any passing-gate or regression loss.",
}));
