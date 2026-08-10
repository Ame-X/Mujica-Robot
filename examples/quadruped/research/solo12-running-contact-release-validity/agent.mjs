import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-contact-release-validity") {
  throw new Error("This researcher only accepts the contact-release-validity Lab");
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
    id: "solo12-running-ground-contact-momentum-damping",
  },
  history: [],
};
const child = Bun.spawn(
  [
    "bun",
    resolve(
      import.meta.dir,
      "../solo12-running-ground-contact-momentum-damping/agent.mjs",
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
    `Ground momentum mechanism installation failed with ${childCode}: ${childErr || childOut}`,
  );
}

const replaceOnce = (source, before, after, label) => {
  const first = source.indexOf(before);
  if (first < 0 || source.indexOf(before, first + before.length) >= 0) {
    throw new Error(`Expected exactly one ${label} anchor`);
  }
  return source.slice(0, first) + after + source.slice(first + before.length);
};

const trajectoryPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/trajectory_trot.py",
);
let source = await readFile(trajectoryPath, "utf8");

const contactSelectionAnchor = `        use_measured_contacts = bool(\n            capture_active\n            and int(\n                np.count_nonzero(\n                    self.recovery_contact_wbc_latched_contacts\n                )\n            )\n            >= self.recovery_contact_wbc_minimum_contacts\n        )\n        force_contacts = (\n            self.recovery_contact_wbc_latched_contacts\n            if use_measured_contacts\n            else np.asarray(planned_contacts, dtype=bool)\n        )\n`;
const causalContactSelection = `        authoritative_measured_contacts = (\n            self.recovery_contact_wbc_latched_contacts\n            & measured_contacts\n        )\n        current_measured_contact_count = int(\n            np.count_nonzero(measured_contacts)\n        )\n        authoritative_contact_count = int(\n            np.count_nonzero(authoritative_measured_contacts)\n        )\n        use_measured_contacts = bool(\n            capture_active\n            and current_measured_contact_count\n            >= self.recovery_contact_wbc_minimum_contacts\n            and authoritative_contact_count\n            >= self.recovery_contact_wbc_minimum_contacts\n        )\n        if capture_active and not use_measured_contacts:\n            force_contacts = np.zeros(4, dtype=bool)\n            self.recovery_contact_wbc_latched_contacts[:] = False\n            self.recovery_contact_wbc_pending_contacts[:] = False\n            self.recovery_contact_wbc_pending_since = (\n                self.recovery_contact_wbc_time\n            )\n            contact_release_reason = (\n                "insufficient-current-measured-contacts"\n                if current_measured_contact_count\n                < self.recovery_contact_wbc_minimum_contacts\n                else "debounced-contact-set-not-current"\n            )\n        elif capture_active:\n            force_contacts = authoritative_measured_contacts.copy()\n            contact_release_reason = "current-measured-contact-set"\n        else:\n            force_contacts = np.asarray(planned_contacts, dtype=bool)\n            contact_release_reason = "outside-recovery-contact-window"\n        self.last_recovery_contact_wbc_current_measured_contacts = (\n            measured_contacts.copy()\n        )\n        self.last_recovery_contact_wbc_authoritative_contacts = (\n            force_contacts.copy()\n        )\n        self.last_recovery_contact_wbc_current_measured_count = (\n            current_measured_contact_count\n        )\n        self.last_recovery_contact_wbc_authoritative_count = int(\n            np.count_nonzero(force_contacts)\n        )\n        self.last_recovery_contact_wbc_current_valid = (\n            use_measured_contacts\n        )\n        self.last_recovery_contact_wbc_release_reason = (\n            contact_release_reason\n        )\n`;
source = replaceOnce(
  source,
  contactSelectionAnchor,
  causalContactSelection,
  "causal measured-contact selection",
);

source = replaceOnce(
  source,
  `        self.last_recovery_contact_wbc_source = (\n            "measured" if use_measured_contacts else "planned"\n        )\n`,
  `        self.last_recovery_contact_wbc_source = (\n            "measured-current"\n            if use_measured_contacts\n            else (\n                "measured-unavailable"\n                if capture_active\n                else "planned"\n            )\n        )\n`,
  "causal measured-contact source",
);

const stateAnchor = `        self.last_recovery_contact_wbc_contacts = np.zeros(\n            4, dtype=bool\n        )\n`;
source = replaceOnce(
  source,
  stateAnchor,
  `${stateAnchor}        self.last_recovery_contact_wbc_current_measured_contacts = (\n            np.zeros(4, dtype=bool)\n        )\n        self.last_recovery_contact_wbc_authoritative_contacts = (\n            np.zeros(4, dtype=bool)\n        )\n        self.last_recovery_contact_wbc_current_measured_count = 0\n        self.last_recovery_contact_wbc_authoritative_count = 0\n        self.last_recovery_contact_wbc_current_valid = False\n        self.last_recovery_contact_wbc_release_reason = "none"\n`,
  "causal contact-release state",
);

const telemetryAnchor = `            "locomotionRecoveryContactWbcSource": (\n                self.last_recovery_contact_wbc_source\n            ),\n`;
source = replaceOnce(
  source,
  telemetryAnchor,
  `${telemetryAnchor}            "locomotionRecoveryContactWbcCurrentMeasuredContacts": (\n                self.last_recovery_contact_wbc_current_measured_contacts.tolist()\n            ),\n            "locomotionRecoveryContactWbcAuthoritativeContacts": (\n                self.last_recovery_contact_wbc_authoritative_contacts.tolist()\n            ),\n            "locomotionRecoveryContactWbcCurrentMeasuredCount": (\n                self.last_recovery_contact_wbc_current_measured_count\n            ),\n            "locomotionRecoveryContactWbcAuthoritativeCount": (\n                self.last_recovery_contact_wbc_authoritative_count\n            ),\n            "locomotionRecoveryContactWbcCurrentValid": (\n                self.last_recovery_contact_wbc_current_valid\n            ),\n            "locomotionRecoveryContactWbcReleaseReason": (\n                self.last_recovery_contact_wbc_release_reason\n            ),\n`,
  "causal contact-release telemetry",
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
  throw new Error(
    `Contact-release source failed to compile: ${compileErr || compileOut}`,
  );
}

for (const required of [
  "self.recovery_contact_wbc_latched_contacts\n            & measured_contacts",
  "current_measured_contact_count",
  "force_contacts = np.zeros(4, dtype=bool)",
  "insufficient-current-measured-contacts",
  "debounced-contact-set-not-current",
  "measured-unavailable",
  "locomotionRecoveryContactWbcAuthoritativeContacts",
]) {
  if (!source.includes(required)) {
    throw new Error(`Contact-release source probe missed ${required}`);
  }
}
if (
  source.includes(
    "self.recovery_contact_wbc_latched_contacts\n            if use_measured_contacts\n            else np.asarray(planned_contacts",
  )
) {
  throw new Error("Stale measured-contact planned fallback remains reachable");
}

process.stdout.write(JSON.stringify({
  strategy: "debounced-onset-immediate-measured-release-v1",
  hypothesis:
    "The loaded regression is caused by full recovery force authority persisting on a stale contact latch after measured support disappears; current-set intersection and fail-closed release should retain the lateral gain without phantom-contact torque.",
  expectedEffect:
    "Retain the lateral screen's two flight phases, sub-1.6-second recovery, and passing settling gate while restoring loaded progress, tilt, transition, and stable-recovery gates.",
}));
