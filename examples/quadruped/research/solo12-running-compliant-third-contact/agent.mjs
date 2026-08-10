import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-compliant-third-contact") {
  throw new Error("This researcher only accepts the compliant third-contact Lab");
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
    id: "solo12-running-contact-anchor-event-dwell",
  },
  history: [],
};
const child = Bun.spawn(
  ["bun", resolve(import.meta.dir, "../solo12-running-contact-anchor-event-dwell/agent.mjs")],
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
    `Retained-support mechanism installation failed with ${exitCode}: ${stderr || stdout}`,
  );
}

const controllerPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.json",
);
const controller = JSON.parse(await readFile(controllerPath, "utf8"));
const anchor = controller.config.locomotionGovernor.recoveryThirdContactRetention;
anchor.name = "measured-contact-compliant-load-handoff-v1";
anchor.targetNormalForceN = 4.0;
anchor.forceDeadbandN = 0.5;
anchor.complianceRateMPerNewtonSecond = 0.01;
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

const config = `        self.recovery_third_contact_release_support_dwell = float(
            third_contact["releaseSupportDwellSeconds"]
        )
`;
replaceOnce(
  config,
  `${config}        self.recovery_third_contact_target_normal_force = float(
            third_contact["targetNormalForceN"]
        )
        self.recovery_third_contact_force_deadband = float(
            third_contact["forceDeadbandN"]
        )
        self.recovery_third_contact_compliance_rate = float(
            third_contact["complianceRateMPerNewtonSecond"]
        )
`,
  "compliant-load configuration",
);
replaceOnce(
  `            and 0.005 <= self.recovery_third_contact_release_support_dwell <= 0.05
`,
  `            and 0.005 <= self.recovery_third_contact_release_support_dwell <= 0.05
            and 1.0 <= self.recovery_third_contact_target_normal_force <= 10.0
            and 0.0 < self.recovery_third_contact_force_deadband
            < self.recovery_third_contact_target_normal_force
            and 0.0 < self.recovery_third_contact_compliance_rate <= 0.05
`,
  "compliant-load validation",
);

const state = `        self.recovery_third_contact_release_support_dwell_maximum = 0.0
`;
replaceFirst(
  state,
  `${state}        self.recovery_third_contact_measured_load = 0.0
        self.recovery_third_contact_load_error = 0.0
        self.recovery_third_contact_compliance_command_rate = 0.0
        self.recovery_third_contact_release_load_qualified = False
        self.recovery_third_contact_maximum_measured_load = 0.0
        self.recovery_third_contact_maximum_extension_observed = 0.0
`,
  "compliant-load state",
);
const reset = `            self.recovery_third_contact_release_support_dwell_maximum = 0.0
`;
replaceOnce(
  reset,
  `${reset}            self.recovery_third_contact_measured_load = 0.0
            self.recovery_third_contact_load_error = 0.0
            self.recovery_third_contact_compliance_command_rate = 0.0
            self.recovery_third_contact_release_load_qualified = False
            self.recovery_third_contact_maximum_measured_load = 0.0
            self.recovery_third_contact_maximum_extension_observed = 0.0
`,
  "compliant-load reset",
);

const fixedExtension = `            if holding:
                extension_target[selected] = (
                    self.recovery_third_contact_maximum_extension
                )
                self.recovery_third_contact_override_contacts[selected] = (
                    measured_contacts[selected]
                )
`;
const compliantExtension = `            if holding:
                measured_load = max(float(measured_foot_forces[selected]), 0.0)
                load_error = (
                    self.recovery_third_contact_target_normal_force
                    - measured_load
                )
                error_outside_deadband = float(
                    np.sign(load_error)
                    * max(
                        abs(load_error)
                        - self.recovery_third_contact_force_deadband,
                        0.0,
                    )
                )
                compliance_rate = float(
                    np.clip(
                        self.recovery_third_contact_compliance_rate
                        * error_outside_deadband,
                        -self.recovery_third_contact_release_rate,
                        self.recovery_third_contact_entry_rate,
                    )
                )
                extension_target[selected] = float(
                    np.clip(
                        self.recovery_third_contact_extension[selected]
                        + compliance_rate * delta_seconds,
                        0.0,
                        self.recovery_third_contact_maximum_extension,
                    )
                )
                self.recovery_third_contact_measured_load = measured_load
                self.recovery_third_contact_load_error = load_error
                self.recovery_third_contact_compliance_command_rate = (
                    compliance_rate
                )
                self.recovery_third_contact_release_load_qualified = bool(
                    measured_load
                    >= self.recovery_third_contact_target_normal_force
                    - self.recovery_third_contact_force_deadband
                )
                self.recovery_third_contact_maximum_measured_load = max(
                    self.recovery_third_contact_maximum_measured_load,
                    measured_load,
                )
                self.recovery_third_contact_override_contacts[selected] = (
                    measured_contacts[selected]
                )
            else:
                self.recovery_third_contact_measured_load = 0.0
                self.recovery_third_contact_load_error = 0.0
                self.recovery_third_contact_compliance_command_rate = 0.0
                self.recovery_third_contact_release_load_qualified = False
`;
replaceOnce(
  fixedExtension,
  compliantExtension,
  "fixed third-contact extension",
);

const release = `            support_release_ready = bool(
                self.recovery_third_contact_release_support_count
                >= self.recovery_third_contact_release_minimum_contacts
                and (
                    not self.recovery_third_contact_release_requires_selected_planned
                    or self.recovery_third_contact_selected_planned
                )
            )
`;
replaceOnce(
  release,
  `            support_release_ready = bool(
                self.recovery_third_contact_release_support_count
                >= self.recovery_third_contact_release_minimum_contacts
                and (
                    not self.recovery_third_contact_release_requires_selected_planned
                    or self.recovery_third_contact_selected_planned
                )
                and selected >= 0
                and float(measured_foot_forces[selected])
                >= self.recovery_third_contact_target_normal_force
                - self.recovery_third_contact_force_deadband
            )
`,
  "load-qualified retained-support release",
);

const extensionUpdate = `        else:
            self.recovery_third_contact_extension = extension_target.copy()
`;
replaceFirst(
  extensionUpdate,
  `${extensionUpdate}        self.recovery_third_contact_maximum_extension_observed = max(
            self.recovery_third_contact_maximum_extension_observed,
            float(np.max(self.recovery_third_contact_extension)),
        )
`,
  "compliant-load extension observer",
);

const telemetry = `            "locomotionRecoveryThirdContactReleaseSupportDwellRequiredSeconds": (
                self.recovery_third_contact_release_support_dwell
            ),
`;
replaceOnce(
  telemetry,
  `${telemetry}            "locomotionRecoveryThirdContactTargetNormalForceN": (
                self.recovery_third_contact_target_normal_force
            ),
            "locomotionRecoveryThirdContactMeasuredLoadN": (
                self.recovery_third_contact_measured_load
            ),
            "locomotionRecoveryThirdContactLoadErrorN": (
                self.recovery_third_contact_load_error
            ),
            "locomotionRecoveryThirdContactComplianceCommandRateMPerSecond": (
                self.recovery_third_contact_compliance_command_rate
            ),
            "locomotionRecoveryThirdContactReleaseLoadQualified": (
                self.recovery_third_contact_release_load_qualified
            ),
            "locomotionRecoveryThirdContactMaximumMeasuredLoadN": (
                self.recovery_third_contact_maximum_measured_load
            ),
            "locomotionRecoveryThirdContactMaximumExtensionObservedM": (
                self.recovery_third_contact_maximum_extension_observed
            ),
`,
  "compliant-load telemetry",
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
  throw new Error(`Compliant-load source failed to compile: ${compileErr || compileOut}`);
}
if (
  !source.includes("error_outside_deadband")
  || !source.includes("locomotionRecoveryThirdContactMaximumExtensionObservedM")
  || !source.includes("and selected >= 0")
) {
  throw new Error("Compliant-load source probe failed");
}

const probe = ({ force, extension, dt }) => {
  const target = 4.0;
  const deadband = 0.5;
  const error = target - force;
  const outside = Math.sign(error) * Math.max(Math.abs(error) - deadband, 0);
  const rate = Math.max(-0.12, Math.min(0.12, 0.01 * outside));
  return Math.max(0, Math.min(0.015, extension + rate * dt));
};
if (!(probe({ force: 1, extension: 0.005, dt: 0.01 }) > 0.005)) {
  throw new Error("Compliant-load under-load probe failed");
}
if (probe({ force: 4.25, extension: 0.005, dt: 0.01 }) !== 0.005) {
  throw new Error("Compliant-load deadband probe failed");
}
if (!(probe({ force: 8, extension: 0.005, dt: 0.01 }) < 0.005)) {
  throw new Error("Compliant-load over-load probe failed");
}
if (probe({ force: -100, extension: 0.0149, dt: 1 }) !== 0.015) {
  throw new Error("Compliant-load extension-bound probe failed");
}

process.stdout.write(JSON.stringify({
  strategy: "measured-contact-compliant-load-handoff",
  hypothesis:
    "The retained third contact failed because fixed foot extension stored position error and released it impulsively. A bounded admittance loop around measured normal load should retain the same readable contact decision while removing that stored-energy discontinuity.",
  expectedEffect:
    "Reach and retain a measured 4 N third-contact load, release only on load-qualified planned three-foot support, recover below 1.6 s without timeout, preserve both flight phases, and close deceleration settling without losing any passing gate.",
}));
