import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(
  await new Response(Bun.stdin.stream()).text(),
);
if (request.lab?.id !== "solo12-running-third-contact-retention") {
  throw new Error(
    "This researcher only accepts the third-contact retention Lab",
  );
}
const completedHistory = (Array.isArray(request.history) ? request.history : [])
  .filter((entry) => entry?.verdict !== "CRASH");
if (completedHistory.length > 0) {
  process.stdout.write("null");
  process.exit(0);
}

const run = async (argv) => {
  const child = Bun.spawn(argv, {
    cwd: request.workspace,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  if (exitCode !== 0) {
    throw new Error(
      `${argv.join(" ")} failed with ${exitCode}: ${stderr || stdout}`,
    );
  }
  return stdout;
};

const priorPatch = typeof request.seedPatch === "string"
  ? resolve(request.seedPatch)
  : resolve(
      import.meta.dir,
      "../../research-runs/solo12-running-flight-transition/sessions/" +
        "session-c6b50bf9131378db/experiments/001-978663da2e5d/patch.diff",
    );
await run(["git", "apply", "--check", "-p2", priorPatch]);
await run(["git", "apply", "-p2", priorPatch]);

const controllerPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.json",
);
const controller = JSON.parse(await readFile(controllerPath, "utf8"));
controller.config.locomotionGovernor.recoveryThirdContactRetention = {
  name: "measured-unplanned-contact-retention-v1",
  contactDwellSeconds: 0.02,
  holdSeconds: 0.25,
  maximumExtensionM: 0.02,
  entryRateMPerSecond: 0.12,
  releaseRateMPerSecond: 0.20,
};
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

const configAnchor = `        self.support_aware_impact_release_rate = float(
            support_reflex.get("releaseRateMPerSecond", 0.0)
        )
`;
replaceOnce(
  configAnchor,
  `${configAnchor}        third_contact = governor["recoveryThirdContactRetention"]
        self.recovery_third_contact_name = str(third_contact["name"])
        self.recovery_third_contact_contact_dwell = float(
            third_contact["contactDwellSeconds"]
        )
        self.recovery_third_contact_hold_seconds = float(
            third_contact["holdSeconds"]
        )
        self.recovery_third_contact_maximum_extension = float(
            third_contact["maximumExtensionM"]
        )
        self.recovery_third_contact_entry_rate = float(
            third_contact["entryRateMPerSecond"]
        )
        self.recovery_third_contact_release_rate = float(
            third_contact["releaseRateMPerSecond"]
        )
`,
  "third-contact configuration",
);

const validationAnchor = `            raise RuntimeError(
                "Support-aware impact reflex contact, shift, and rate "
                "parameters exceed bounded authority"
            )
`;
replaceOnce(
  validationAnchor,
  `${validationAnchor}        if not (
            0.005 <= self.recovery_third_contact_contact_dwell <= 0.05
            and 0.05 <= self.recovery_third_contact_hold_seconds <= 0.5
            and 0.0 < self.recovery_third_contact_maximum_extension <= 0.03
            and 0.0 < self.recovery_third_contact_entry_rate <= 0.5
            and 0.0 < self.recovery_third_contact_release_rate <= 0.5
        ):
            raise RuntimeError(
                "Recovery third-contact retention exceeds bounded authority"
            )
`,
  "third-contact validation",
);

const stateAnchor = `        self.last_support_aware_planned_contacts = np.zeros(
            4, dtype=bool
        )
`;
replaceOnce(
  stateAnchor,
  `${stateAnchor}        self.recovery_third_contact_candidate_dwell = np.zeros(
            4, dtype=np.float64
        )
        self.recovery_third_contact_selected_leg = -1
        self.recovery_third_contact_selected_one_hot = np.zeros(
            4, dtype=np.float64
        )
        self.recovery_third_contact_hold_until = 0.0
        self.recovery_third_contact_completed = False
        self.recovery_third_contact_active = False
        self.recovery_third_contact_extension = np.zeros(
            4, dtype=np.float64
        )
        self.recovery_third_contact_measured_contacts = np.zeros(
            4, dtype=bool
        )
        self.recovery_third_contact_override_contacts = np.zeros(
            4, dtype=bool
        )
        self.recovery_third_contact_current_dwell = 0.0
        self.recovery_third_contact_maximum_dwell = 0.0
`,
  "third-contact state",
);

const contactAnchor = `        planned_contacts = cycle_fractions < self.duty_factor
`;
replaceOnce(
  contactAnchor,
  `${contactAnchor}        recovery_third_contact_active = bool(
            self.runtime_state.get("missionRecoveryActive", 0.0) >= 0.5
        )
        measured_contacts = (
            measured_foot_forces >= self.support_aware_impact_contact_onset
        )
        self.recovery_third_contact_measured_contacts = (
            measured_contacts.copy()
        )
        if not recovery_third_contact_active:
            self.recovery_third_contact_candidate_dwell[:] = 0.0
            self.recovery_third_contact_selected_leg = -1
            self.recovery_third_contact_selected_one_hot[:] = 0.0
            self.recovery_third_contact_hold_until = 0.0
            self.recovery_third_contact_completed = False
            self.recovery_third_contact_active = False
            self.recovery_third_contact_override_contacts[:] = False
            self.recovery_third_contact_current_dwell = 0.0
            extension_target = np.zeros(4, dtype=np.float64)
        else:
            unplanned_measured = measured_contacts & ~planned_contacts
            if delta_seconds > 0.0:
                self.recovery_third_contact_candidate_dwell = np.where(
                    unplanned_measured,
                    self.recovery_third_contact_candidate_dwell + delta_seconds,
                    0.0,
                )
            if (
                self.recovery_third_contact_selected_leg < 0
                and not self.recovery_third_contact_completed
            ):
                eligible = np.flatnonzero(
                    self.recovery_third_contact_candidate_dwell
                    >= self.recovery_third_contact_contact_dwell
                )
                if eligible.size:
                    selected = int(
                        eligible[
                            np.argmin(relative_foot_heights[eligible])
                        ]
                    )
                    self.recovery_third_contact_selected_leg = selected
                    self.recovery_third_contact_selected_one_hot[:] = 0.0
                    self.recovery_third_contact_selected_one_hot[selected] = 1.0
                    self.recovery_third_contact_hold_until = (
                        float(time_seconds)
                        + self.recovery_third_contact_hold_seconds
                    )
            selected = self.recovery_third_contact_selected_leg
            holding = bool(
                selected >= 0
                and float(time_seconds)
                <= self.recovery_third_contact_hold_until
            )
            if selected >= 0 and not holding:
                self.recovery_third_contact_completed = True
                self.recovery_third_contact_selected_leg = -1
                self.recovery_third_contact_selected_one_hot[:] = 0.0
            self.recovery_third_contact_active = holding
            self.recovery_third_contact_override_contacts[:] = False
            extension_target = np.zeros(4, dtype=np.float64)
            if holding:
                extension_target[selected] = (
                    self.recovery_third_contact_maximum_extension
                )
                self.recovery_third_contact_override_contacts[selected] = (
                    measured_contacts[selected]
                )
            retained_support_count = int(
                np.count_nonzero(measured_contacts)
            )
            if holding and retained_support_count >= 3:
                self.recovery_third_contact_current_dwell += delta_seconds
                self.recovery_third_contact_maximum_dwell = max(
                    self.recovery_third_contact_maximum_dwell,
                    self.recovery_third_contact_current_dwell,
                )
            else:
                self.recovery_third_contact_current_dwell = 0.0
        if delta_seconds > 0.0:
            extension_rate = np.where(
                extension_target >= self.recovery_third_contact_extension,
                self.recovery_third_contact_entry_rate,
                self.recovery_third_contact_release_rate,
            )
            self.recovery_third_contact_extension += np.clip(
                extension_target - self.recovery_third_contact_extension,
                -extension_rate * delta_seconds,
                extension_rate * delta_seconds,
            )
        else:
            self.recovery_third_contact_extension = extension_target.copy()
`,
  "planned-contact update",
);

const forceContactsAnchor = `        force_contacts = (
            self.recovery_contact_wbc_latched_contacts
            if use_measured_contacts
            else np.asarray(planned_contacts, dtype=bool)
        )
`;
replaceOnce(
  forceContactsAnchor,
  `${forceContactsAnchor}        force_contacts = np.asarray(
            force_contacts
            | (
                self.recovery_third_contact_override_contacts
                & measured_contacts
            ),
            dtype=bool,
        )
`,
  "measured WBC contact retention",
);

const targetAnchor = `        nominal_home = self.home
`;
replaceOnce(
  targetAnchor,
  `        adjusted_home_feet[:, 2] -= (
            self.recovery_third_contact_extension
        )
${targetAnchor}`,
  "retained-foot target",
);

const telemetryAnchor = `            "locomotionSupportAwareImpactShiftM": (
                self.support_aware_impact_shift.tolist()
            ),
`;
replaceOnce(
  telemetryAnchor,
  `${telemetryAnchor}            "locomotionRecoveryThirdContactRetention": (
                self.recovery_third_contact_name
            ),
            "locomotionRecoveryThirdContactCandidateDwellSeconds": (
                self.recovery_third_contact_candidate_dwell.tolist()
            ),
            "locomotionRecoveryThirdContactSelectedLeg": (
                self.recovery_third_contact_selected_leg
            ),
            "locomotionRecoveryThirdContactSelectedOneHot": (
                self.recovery_third_contact_selected_one_hot.tolist()
            ),
            "locomotionRecoveryThirdContactActive": (
                self.recovery_third_contact_active
            ),
            "locomotionRecoveryThirdContactCompleted": (
                self.recovery_third_contact_completed
            ),
            "locomotionRecoveryThirdContactExtensionM": (
                self.recovery_third_contact_extension.tolist()
            ),
            "locomotionRecoveryThirdContactMeasuredContacts": (
                self.recovery_third_contact_measured_contacts.tolist()
            ),
            "locomotionRecoveryThirdContactOverrideContacts": (
                self.recovery_third_contact_override_contacts.tolist()
            ),
            "locomotionRecoveryThirdContactCurrentDwellSeconds": (
                self.recovery_third_contact_current_dwell
            ),
            "locomotionRecoveryThirdContactMaximumDwellSeconds": (
                self.recovery_third_contact_maximum_dwell
            ),
`,
  "third-contact telemetry",
);

await writeFile(trajectoryPath, source);
await run([
  "python3",
  "-m",
  "py_compile",
  trajectoryPath,
]);
const sourceProbe = `import pathlib
s = pathlib.Path(${JSON.stringify(trajectoryPath)}).read_text()
assert s.count("locomotionRecoveryThirdContactRetention") == 1
assert "unplanned_measured = measured_contacts & ~planned_contacts" in s
assert "& measured_contacts" in s
assert "self.recovery_third_contact_contact_dwell" in s
`;
await run([
  "python3",
  "-c",
  sourceProbe,
]);

process.stdout.write(JSON.stringify({
  strategy: "measured-third-contact-retention-probe",
  hypothesis:
    "The best prior already creates repeated physical third contacts, but its gait removes them before the recovery controller can retain a rank-three support set. Causally latching one measured unplanned foot for 250 ms should extend real support dwell without fabricating contact or changing ordinary gait.",
  expectedEffect:
    "Increase continuous measured three-contact dwell beyond 145 ms and reduce recovery/settling violations while preserving flight, safety, progress, deceleration, and stop gates.",
}));
