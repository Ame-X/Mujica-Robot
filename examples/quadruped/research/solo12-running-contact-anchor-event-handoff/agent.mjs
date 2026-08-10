import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-contact-anchor-event-handoff") {
  throw new Error("This researcher only accepts the contact-anchor event-handoff Lab");
}
const completedHistory = (Array.isArray(request.history) ? request.history : [])
  .filter((entry) => entry?.verdict !== "CRASH");
if (completedHistory.length > 0) {
  process.stdout.write("null");
  process.exit(0);
}

const seedPatch = resolve(
  import.meta.dir,
  "../solo12-running-contact-anchor-bracket/seed.patch",
);
const seedPatchHash = new Bun.CryptoHasher("sha256")
  .update(await readFile(seedPatch))
  .digest("hex");
if (seedPatchHash !== "79d57f9c55cb466710ceb1284db6a54e53eec647d8000f1a668638114913b7b3") {
  throw new Error(`Unexpected event-handoff seed patch hash ${seedPatchHash}`);
}

const childRequest = {
  ...request,
  lab: {
    ...request.lab,
    id: "solo12-running-third-contact-retention",
  },
  history: [],
  seedPatch,
};
const child = Bun.spawn(
  ["bun", resolve(import.meta.dir, "../solo12-running-third-contact-retention/agent.mjs")],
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
    `Third-contact mechanism installation failed with ${exitCode}: ${stderr || stdout}`,
  );
}

const controllerPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.json",
);
const controller = JSON.parse(await readFile(controllerPath, "utf8"));
const anchor = controller.config.locomotionGovernor.recoveryThirdContactRetention;
anchor.name = "measured-contact-anchor-event-handoff-v1";
anchor.holdSeconds = 0.35;
anchor.minimumHoldSeconds = 0.15;
anchor.maximumExtensionM = 0.015;
anchor.releaseMinimumMeasuredContacts = 3;
anchor.releaseRequiresSelectedPlannedContact = true;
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

const holdConfig = `        self.recovery_third_contact_hold_seconds = float(
            third_contact["holdSeconds"]
        )
`;
replaceOnce(
  holdConfig,
  `${holdConfig}        self.recovery_third_contact_minimum_hold_seconds = float(
            third_contact["minimumHoldSeconds"]
        )
        self.recovery_third_contact_release_minimum_contacts = int(
            third_contact["releaseMinimumMeasuredContacts"]
        )
        self.recovery_third_contact_release_requires_selected_planned = bool(
            third_contact["releaseRequiresSelectedPlannedContact"]
        )
`,
  "event-handoff configuration",
);

replaceOnce(
  `            and 0.05 <= self.recovery_third_contact_hold_seconds <= 0.5
`,
  `            and 0.05 <= self.recovery_third_contact_minimum_hold_seconds
            <= self.recovery_third_contact_hold_seconds <= 0.5
            and 2 <= self.recovery_third_contact_release_minimum_contacts <= 4
`,
  "event-handoff validation",
);

const holdState = `        self.recovery_third_contact_selected_one_hot = np.zeros(
            4, dtype=np.float64
        )
        self.recovery_third_contact_hold_until = 0.0
`;
replaceOnce(
  holdState,
  `${holdState}        self.recovery_third_contact_hold_started_at = 0.0
        self.recovery_third_contact_release_ready = False
        self.recovery_third_contact_release_reason = "inactive"
        self.recovery_third_contact_release_support_count = 0
        self.recovery_third_contact_selected_planned = False
`,
  "event-handoff state",
);

const resetState = `            self.recovery_third_contact_selected_one_hot[:] = 0.0
            self.recovery_third_contact_hold_until = 0.0
`;
replaceOnce(
  resetState,
  `${resetState}            self.recovery_third_contact_hold_started_at = 0.0
            self.recovery_third_contact_release_ready = False
            self.recovery_third_contact_release_reason = "inactive"
            self.recovery_third_contact_release_support_count = 0
            self.recovery_third_contact_selected_planned = False
`,
  "event-handoff reset",
);

const selectionState = `                    self.recovery_third_contact_hold_until = (
                        float(time_seconds)
                        + self.recovery_third_contact_hold_seconds
                    )
`;
replaceOnce(
  selectionState,
  `${selectionState}                    self.recovery_third_contact_hold_started_at = float(
                        time_seconds
                    )
                    self.recovery_third_contact_release_reason = "holding"
`,
  "event-handoff selection",
);

const fixedRelease = `            selected = self.recovery_third_contact_selected_leg
            holding = bool(
                selected >= 0
                and float(time_seconds)
                <= self.recovery_third_contact_hold_until
            )
            if selected >= 0 and not holding:
                self.recovery_third_contact_completed = True
                self.recovery_third_contact_selected_leg = -1
                self.recovery_third_contact_selected_one_hot[:] = 0.0
`;
const eventRelease = `            selected = self.recovery_third_contact_selected_leg
            self.recovery_third_contact_release_support_count = int(
                np.count_nonzero(measured_contacts)
            )
            self.recovery_third_contact_selected_planned = bool(
                selected >= 0 and planned_contacts[selected]
            )
            minimum_hold_elapsed = bool(
                selected >= 0
                and float(time_seconds)
                >= self.recovery_third_contact_hold_started_at
                + self.recovery_third_contact_minimum_hold_seconds
            )
            support_release_ready = bool(
                self.recovery_third_contact_release_support_count
                >= self.recovery_third_contact_release_minimum_contacts
                and (
                    not self.recovery_third_contact_release_requires_selected_planned
                    or self.recovery_third_contact_selected_planned
                )
            )
            self.recovery_third_contact_release_ready = bool(
                minimum_hold_elapsed and support_release_ready
            )
            maximum_hold_expired = bool(
                selected >= 0
                and float(time_seconds)
                > self.recovery_third_contact_hold_until
            )
            holding = bool(
                selected >= 0
                and not self.recovery_third_contact_release_ready
                and not maximum_hold_expired
            )
            if selected >= 0 and not holding:
                self.recovery_third_contact_release_reason = (
                    "measured-support-handoff"
                    if self.recovery_third_contact_release_ready
                    else "maximum-hold-expired"
                )
                self.recovery_third_contact_completed = True
                self.recovery_third_contact_selected_leg = -1
                self.recovery_third_contact_selected_one_hot[:] = 0.0
`;
replaceOnce(fixedRelease, eventRelease, "event-driven release");

const telemetry = `            "locomotionRecoveryThirdContactActive": (
                self.recovery_third_contact_active
            ),
`;
replaceOnce(
  telemetry,
  `${telemetry}            "locomotionRecoveryThirdContactMinimumHoldSeconds": (
                self.recovery_third_contact_minimum_hold_seconds
            ),
            "locomotionRecoveryThirdContactReleaseReady": (
                self.recovery_third_contact_release_ready
            ),
            "locomotionRecoveryThirdContactReleaseReason": (
                self.recovery_third_contact_release_reason
            ),
            "locomotionRecoveryThirdContactReleaseSupportCount": (
                self.recovery_third_contact_release_support_count
            ),
            "locomotionRecoveryThirdContactSelectedPlanned": (
                self.recovery_third_contact_selected_planned
            ),
`,
  "event-handoff telemetry",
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
  throw new Error(`Event-handoff source failed to compile: ${compileErr || compileOut}`);
}
if (
  !source.includes('"measured-support-handoff"')
  || !source.includes("minimum_hold_elapsed and support_release_ready")
  || !source.includes("locomotionRecoveryThirdContactReleaseSupportCount")
) {
  throw new Error("Event-handoff mechanism source probe failed");
}

process.stdout.write(JSON.stringify({
  strategy: "measured-contact-anchor-event-handoff",
  hypothesis:
    "The fixed hold-time bracket failed non-monotonically because release occurred with one, two, or three real supporting feet. Releasing after a minimum dwell only when the selected foot is planned and measured support reaches three should preserve the useful stance anchor without a phase-unsafe handoff.",
  expectedEffect:
    "Release by measured-support event before the 350 ms fail-safe, recover below 1.6 s without timeout, preserve both physical-flight phases, and close deceleration settling without any ordinary-behavior or regression loss.",
}));
