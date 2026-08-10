import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-recovery-early-touchdown") {
  throw new Error("This researcher only accepts the recovery early-touchdown Lab");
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
    throw new Error(`${argv.join(" ")} failed with ${exitCode}: ${stderr || stdout}`);
  }
  return stdout;
};

const seedPatch = resolve(
  import.meta.dir,
  "../solo12-running-contact-anchor-bracket/seed.patch",
);
const seedPatchHash = new Bun.CryptoHasher("sha256")
  .update(await readFile(seedPatch))
  .digest("hex");
if (seedPatchHash !== "79d57f9c55cb466710ceb1284db6a54e53eec647d8000f1a668638114913b7b3") {
  throw new Error(`Unexpected early-touchdown seed patch hash ${seedPatchHash}`);
}
await run(["git", "apply", "--check", "-p2", seedPatch]);
await run(["git", "apply", "-p2", seedPatch]);

const controllerPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.json",
);
const controller = JSON.parse(await readFile(controllerPath, "utf8"));
controller.config.locomotionGovernor.recoveryEarlyTouchdown = {
  name: "measured-single-support-diagonal-partner-touchdown-v1",
  contactOnsetNewton: 1.0,
  maximumExtensionM: 0.015,
  entryRateMPerSecond: 0.20,
  releaseRateMPerSecond: 0.20,
  touchdownDwellSeconds: 0.01,
  timeoutSeconds: 0.25,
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
  `${configAnchor}        early_touchdown = governor["recoveryEarlyTouchdown"]
        self.recovery_early_touchdown_name = str(early_touchdown["name"])
        self.recovery_early_touchdown_contact_onset = float(
            early_touchdown["contactOnsetNewton"]
        )
        self.recovery_early_touchdown_maximum_extension = float(
            early_touchdown["maximumExtensionM"]
        )
        self.recovery_early_touchdown_entry_rate = float(
            early_touchdown["entryRateMPerSecond"]
        )
        self.recovery_early_touchdown_release_rate = float(
            early_touchdown["releaseRateMPerSecond"]
        )
        self.recovery_early_touchdown_dwell = float(
            early_touchdown["touchdownDwellSeconds"]
        )
        self.recovery_early_touchdown_timeout = float(
            early_touchdown["timeoutSeconds"]
        )
`,
  "early-touchdown configuration",
);

const validationAnchor = `            raise RuntimeError(
                "Support-aware impact reflex contact, shift, and rate "
                "parameters exceed bounded authority"
            )
`;
replaceOnce(
  validationAnchor,
  `${validationAnchor}        if not (
            0.5 <= self.recovery_early_touchdown_contact_onset <= 5.0
            and 0.0 < self.recovery_early_touchdown_maximum_extension <= 0.02
            and 0.0 < self.recovery_early_touchdown_entry_rate <= 0.25
            and 0.0 < self.recovery_early_touchdown_release_rate <= 0.25
            and 0.005 <= self.recovery_early_touchdown_dwell <= 0.05
            and 0.05 <= self.recovery_early_touchdown_timeout <= 0.5
        ):
            raise RuntimeError(
                "Recovery early-touchdown parameters exceed bounded authority"
            )
`,
  "early-touchdown validation",
);

const stateAnchor = `        self.last_support_aware_planned_contacts = np.zeros(
            4, dtype=bool
        )
`;
replaceOnce(
  stateAnchor,
  `${stateAnchor}        self.recovery_early_touchdown_selected_leg = -1
        self.recovery_early_touchdown_support_leg = -1
        self.recovery_early_touchdown_completed = False
        self.recovery_early_touchdown_active = False
        self.recovery_early_touchdown_started_at = 0.0
        self.recovery_early_touchdown_touchdown_dwell = 0.0
        self.recovery_early_touchdown_maximum_dwell = 0.0
        self.recovery_early_touchdown_extension = np.zeros(
            4, dtype=np.float64
        )
        self.recovery_early_touchdown_requested_extension = np.zeros(
            4, dtype=np.float64
        )
        self.recovery_early_touchdown_measured_force = 0.0
        self.recovery_early_touchdown_maximum_extension_observed = 0.0
        self.recovery_early_touchdown_selection_reason = "inactive"
        self.recovery_early_touchdown_release_reason = "inactive"
`,
  "early-touchdown state",
);

const plannedContactAnchor = `        planned_contacts = cycle_fractions < self.duty_factor
`;
const touchdownStateMachine = `        recovery_early_touchdown_context = bool(
            self.runtime_state.get("missionRecoveryActive", 0.0) >= 0.5
        )
        measured_contacts = (
            measured_foot_forces
            >= self.recovery_early_touchdown_contact_onset
        )
        requested_early_touchdown_extension = np.zeros(
            4, dtype=np.float64
        )
        if not recovery_early_touchdown_context:
            self.recovery_early_touchdown_selected_leg = -1
            self.recovery_early_touchdown_support_leg = -1
            self.recovery_early_touchdown_completed = False
            self.recovery_early_touchdown_active = False
            self.recovery_early_touchdown_started_at = 0.0
            self.recovery_early_touchdown_touchdown_dwell = 0.0
            self.recovery_early_touchdown_maximum_dwell = 0.0
            self.recovery_early_touchdown_measured_force = 0.0
            self.recovery_early_touchdown_selection_reason = "inactive"
            self.recovery_early_touchdown_release_reason = "inactive"
        else:
            measured_support = np.flatnonzero(measured_contacts)
            if (
                self.recovery_early_touchdown_selected_leg < 0
                and not self.recovery_early_touchdown_completed
                and measured_support.size == 1
            ):
                support_leg = int(measured_support[0])
                diagonal_partner = 3 - support_leg
                if (
                    planned_contacts[support_leg]
                    and planned_contacts[diagonal_partner]
                    and not measured_contacts[diagonal_partner]
                ):
                    self.recovery_early_touchdown_support_leg = support_leg
                    self.recovery_early_touchdown_selected_leg = diagonal_partner
                    self.recovery_early_touchdown_started_at = float(time_seconds)
                    self.recovery_early_touchdown_selection_reason = (
                        "planned-diagonal-partner-after-single-support"
                    )
                    self.recovery_early_touchdown_release_reason = "pending-contact"
            selected_touchdown_leg = self.recovery_early_touchdown_selected_leg
            if selected_touchdown_leg >= 0:
                self.recovery_early_touchdown_measured_force = max(
                    float(measured_foot_forces[selected_touchdown_leg]),
                    0.0,
                )
                touchdown_measured = bool(
                    measured_contacts[selected_touchdown_leg]
                )
                if touchdown_measured and delta_seconds > 0.0:
                    self.recovery_early_touchdown_touchdown_dwell += delta_seconds
                    self.recovery_early_touchdown_maximum_dwell = max(
                        self.recovery_early_touchdown_maximum_dwell,
                        self.recovery_early_touchdown_touchdown_dwell,
                    )
                elif not touchdown_measured:
                    self.recovery_early_touchdown_touchdown_dwell = 0.0
                touchdown_confirmed = bool(
                    self.recovery_early_touchdown_touchdown_dwell
                    >= self.recovery_early_touchdown_dwell
                )
                timed_out = bool(
                    float(time_seconds)
                    >= self.recovery_early_touchdown_started_at
                    + self.recovery_early_touchdown_timeout
                )
                if touchdown_confirmed or timed_out:
                    self.recovery_early_touchdown_completed = True
                    self.recovery_early_touchdown_active = False
                    self.recovery_early_touchdown_release_reason = (
                        "measured-touchdown-confirmed"
                        if touchdown_confirmed
                        else "touchdown-timeout"
                    )
                    self.recovery_early_touchdown_selected_leg = -1
                else:
                    self.recovery_early_touchdown_active = True
                    requested_early_touchdown_extension[
                        selected_touchdown_leg
                    ] = self.recovery_early_touchdown_maximum_extension
        self.recovery_early_touchdown_requested_extension = (
            requested_early_touchdown_extension.copy()
        )
        if delta_seconds > 0.0:
            early_touchdown_rate = np.where(
                requested_early_touchdown_extension
                >= self.recovery_early_touchdown_extension,
                self.recovery_early_touchdown_entry_rate,
                self.recovery_early_touchdown_release_rate,
            )
            self.recovery_early_touchdown_extension += np.clip(
                requested_early_touchdown_extension
                - self.recovery_early_touchdown_extension,
                -early_touchdown_rate * delta_seconds,
                early_touchdown_rate * delta_seconds,
            )
        else:
            self.recovery_early_touchdown_extension = (
                requested_early_touchdown_extension.copy()
            )
        self.recovery_early_touchdown_maximum_extension_observed = max(
            self.recovery_early_touchdown_maximum_extension_observed,
            float(np.max(self.recovery_early_touchdown_extension)),
        )
`;
replaceOnce(
  plannedContactAnchor,
  `${plannedContactAnchor}${touchdownStateMachine}`,
  "planned-contact early-touchdown state machine",
);

const targetAnchor = `        nominal_home = self.home
`;
replaceOnce(
  targetAnchor,
  `        adjusted_home_feet[:, 2] -= (
            self.recovery_early_touchdown_extension
        )
${targetAnchor}`,
  "early-touchdown Cartesian target",
);

const telemetryAnchor = `            "locomotionSupportAwareImpactShiftM": (
                self.support_aware_impact_shift.tolist()
            ),
`;
replaceOnce(
  telemetryAnchor,
  `${telemetryAnchor}            "locomotionRecoveryEarlyTouchdown": (
                self.recovery_early_touchdown_name
            ),
            "locomotionRecoveryEarlyTouchdownActive": (
                self.recovery_early_touchdown_active
            ),
            "locomotionRecoveryEarlyTouchdownCompleted": (
                self.recovery_early_touchdown_completed
            ),
            "locomotionRecoveryEarlyTouchdownSupportLeg": (
                self.recovery_early_touchdown_support_leg
            ),
            "locomotionRecoveryEarlyTouchdownSelectedLeg": (
                self.recovery_early_touchdown_selected_leg
            ),
            "locomotionRecoveryEarlyTouchdownSelectionReason": (
                self.recovery_early_touchdown_selection_reason
            ),
            "locomotionRecoveryEarlyTouchdownReleaseReason": (
                self.recovery_early_touchdown_release_reason
            ),
            "locomotionRecoveryEarlyTouchdownRequestedExtensionM": (
                self.recovery_early_touchdown_requested_extension.tolist()
            ),
            "locomotionRecoveryEarlyTouchdownExtensionM": (
                self.recovery_early_touchdown_extension.tolist()
            ),
            "locomotionRecoveryEarlyTouchdownMeasuredForceN": (
                self.recovery_early_touchdown_measured_force
            ),
            "locomotionRecoveryEarlyTouchdownTouchdownDwellSeconds": (
                self.recovery_early_touchdown_touchdown_dwell
            ),
            "locomotionRecoveryEarlyTouchdownMaximumDwellSeconds": (
                self.recovery_early_touchdown_maximum_dwell
            ),
            "locomotionRecoveryEarlyTouchdownMaximumExtensionObservedM": (
                self.recovery_early_touchdown_maximum_extension_observed
            ),
`,
  "early-touchdown telemetry",
);

await writeFile(trajectoryPath, source);
await run(["python3", "-m", "py_compile", trajectoryPath]);
if (
  !source.includes("planned-diagonal-partner-after-single-support")
  || !source.includes("locomotionRecoveryEarlyTouchdownMeasuredForceN")
  || source.includes("early_touchdown_override_contacts")
) {
  throw new Error("Early-touchdown source contract probe failed");
}

const diagonalPartner = (leg) => 3 - leg;
if (
  diagonalPartner(0) !== 3
  || diagonalPartner(3) !== 0
  || diagonalPartner(1) !== 2
  || diagonalPartner(2) !== 1
) {
  throw new Error("Early-touchdown diagonal mapping probe failed");
}
const rateStep = (current, requested, rate, dt) => current
  + Math.max(-rate * dt, Math.min(rate * dt, requested - current));
if (rateStep(0, 0.015, 0.20, 0.01) !== 0.002) {
  throw new Error("Early-touchdown entry-rate probe failed");
}
if (rateStep(0.015, 0, 0.20, 0.01) !== 0.013) {
  throw new Error("Early-touchdown release-rate probe failed");
}
if (!(0.011 >= 0.01) || 0.009 >= 0.01) {
  throw new Error("Early-touchdown measured-dwell probe failed");
}

process.stdout.write(JSON.stringify({
  strategy: "recovery-incoming-diagonal-partner-early-touchdown",
  hypothesis:
    "The recovery deficit is caused by a predictable one-foot support gap before RR lands, not insufficient force on the already overloaded FL contact. Advancing only the planned diagonal partner's Cartesian touchdown should create the missing physical support opportunity without fabricating WBC contact.",
  expectedEffect:
    "Move RR measured touchdown earlier, shorten the one-contact interval, recover below 1.6 s without timeout, preserve both flight phases and all ordinary transitions, and keep pre-contact WBC authority exactly zero.",
}));
