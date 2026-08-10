import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-rank-aware-contact-force") {
  throw new Error("This researcher only accepts the rank-aware contact-force Lab");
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
const selectionAnchor = `        use_measured_contacts = bool(\n            capture_active\n            and int(\n                np.count_nonzero(\n                    self.recovery_contact_wbc_latched_contacts\n                )\n            )\n            >= self.recovery_contact_wbc_minimum_contacts\n        )\n        force_contacts = (\n            self.recovery_contact_wbc_latched_contacts\n            if use_measured_contacts\n            else np.asarray(planned_contacts, dtype=bool)\n        )\n`;
const rankAwareSelection = `        current_measured_contact_count = int(\n            np.count_nonzero(measured_contacts)\n        )\n        use_measured_contacts = bool(\n            capture_active and current_measured_contact_count > 0\n        )\n        if capture_active:\n            force_contacts = measured_contacts.copy()\n            contact_source = (\n                "measured-rank-"\n                + str(current_measured_contact_count)\n            )\n        else:\n            force_contacts = np.asarray(planned_contacts, dtype=bool)\n            contact_source = "planned"\n        self.last_rank_aware_current_contacts = measured_contacts.copy()\n        self.last_rank_aware_force_contacts = force_contacts.copy()\n        self.last_rank_aware_current_contact_count = (\n            current_measured_contact_count\n        )\n        self.last_rank_aware_force_contact_count = int(\n            np.count_nonzero(force_contacts)\n        )\n        self.last_rank_aware_contact_source = contact_source\n`;
source = replaceOnce(
  source,
  selectionAnchor,
  rankAwareSelection,
  "rank-aware current contact selection",
);
source = replaceOnce(
  source,
  `        self.last_recovery_contact_wbc_source = (\n            "measured" if use_measured_contacts else "planned"\n        )\n`,
  `        self.last_recovery_contact_wbc_source = contact_source\n`,
  "rank-aware contact source",
);

const stateAnchor = `        self.last_recovery_contact_wbc_contacts = np.zeros(\n            4, dtype=bool\n        )\n`;
source = replaceOnce(
  source,
  stateAnchor,
  `${stateAnchor}        self.last_rank_aware_current_contacts = np.zeros(\n            4, dtype=bool\n        )\n        self.last_rank_aware_force_contacts = np.zeros(\n            4, dtype=bool\n        )\n        self.last_rank_aware_current_contact_count = 0\n        self.last_rank_aware_force_contact_count = 0\n        self.last_rank_aware_contact_source = "planned"\n`,
  "rank-aware contact state",
);

const telemetryAnchor = `            "locomotionRecoveryContactWbcSource": (\n                self.last_recovery_contact_wbc_source\n            ),\n`;
source = replaceOnce(
  source,
  telemetryAnchor,
  `${telemetryAnchor}            "locomotionRankAwareCurrentContacts": (\n                self.last_rank_aware_current_contacts.tolist()\n            ),\n            "locomotionRankAwareForceContacts": (\n                self.last_rank_aware_force_contacts.tolist()\n            ),\n            "locomotionRankAwareCurrentContactCount": (\n                self.last_rank_aware_current_contact_count\n            ),\n            "locomotionRankAwareForceContactCount": (\n                self.last_rank_aware_force_contact_count\n            ),\n            "locomotionRankAwareContactSource": (\n                self.last_rank_aware_contact_source\n            ),\n`,
  "rank-aware contact telemetry",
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
    `Rank-aware contact source failed to compile: ${compileErr || compileOut}`,
  );
}
for (const required of [
  "capture_active and current_measured_contact_count > 0",
  "force_contacts = measured_contacts.copy()",
  "measured-rank-",
  "locomotionRankAwareCurrentContactCount",
]) {
  if (!source.includes(required)) {
    throw new Error(`Rank-aware source probe missed ${required}`);
  }
}
if (
  source.includes(
    "self.recovery_contact_wbc_latched_contacts\n            if use_measured_contacts",
  )
) {
  throw new Error("Stale contact latch remains in force-authority route");
}

process.stdout.write(JSON.stringify({
  strategy: "instantaneous-measured-contact-rank-aware-wbc-v1",
  hypothesis:
    "The loaded recovery needs physically valid authority through one-contact and contact-swap intervals; solving on the exact current measured support rank should arrest yaw without phantom contacts or zero-authority gaps.",
  expectedEffect:
    "Retain the lateral screen while restoring loaded recovery, progress, tilt, and transition gates through a causal one-to-four-contact force path.",
}));
