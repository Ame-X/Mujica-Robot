import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-coordinated-recovery-gait") {
  throw new Error("This researcher only accepts the coordinated recovery-gait Lab");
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

const priorPatch = resolve(
  import.meta.dir,
  "../solo12-running-contact-anchor-bracket/seed.patch",
);
const priorPatchHash = new Bun.CryptoHasher("sha256")
  .update(await readFile(priorPatch))
  .digest("hex");
if (priorPatchHash !== "79d57f9c55cb466710ceb1284db6a54e53eec647d8000f1a668638114913b7b3") {
  throw new Error(`Unexpected coordinated-gait seed patch hash ${priorPatchHash}`);
}
await run(["git", "apply", "--check", "-p2", priorPatch]);
await run(["git", "apply", "-p2", priorPatch]);

const controllerPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.json",
);
const controller = JSON.parse(await readFile(controllerPath, "utf8"));
controller.config.locomotionGovernor.recoveryGait = {
  name: "measured-entry-three-support-crawl-v1",
  contactOnsetNewton: 1.5,
  minimumMeasuredContacts: 2,
  entryContactDwellSeconds: 0.02,
  frequencyHz: 1.3,
  dutyFactor: 0.75,
  strideVelocityScale: 0.55,
  swingClearanceM: 0.04,
  minimumActiveSeconds: 0.35,
  handoffSupportFeet: 3,
  handoffPhaseWindowFraction: 0.03,
  handoffFailSafeSeconds: 0.18,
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

const configAnchor = `        self.recovery_contact_wbc_entry_ramp_seconds = float(
            recovery_contact_wbc.get("entryRampSeconds", 0.0)
        )
`;
replaceOnce(
  configAnchor,
  `${configAnchor}        recovery_gait = governor["recoveryGait"]
        self.recovery_gait_name = str(recovery_gait["name"])
        self.recovery_gait_contact_onset = float(
            recovery_gait["contactOnsetNewton"]
        )
        self.recovery_gait_minimum_contacts = int(
            recovery_gait["minimumMeasuredContacts"]
        )
        self.recovery_gait_entry_dwell = float(
            recovery_gait["entryContactDwellSeconds"]
        )
        self.recovery_gait_frequency = float(recovery_gait["frequencyHz"])
        self.recovery_gait_duty_factor = float(recovery_gait["dutyFactor"])
        self.recovery_gait_stride_scale = float(
            recovery_gait["strideVelocityScale"]
        )
        self.recovery_gait_swing_clearance = float(
            recovery_gait["swingClearanceM"]
        )
        self.recovery_gait_minimum_active = float(
            recovery_gait["minimumActiveSeconds"]
        )
        self.recovery_gait_handoff_support_feet = int(
            recovery_gait["handoffSupportFeet"]
        )
        self.recovery_gait_handoff_phase_window = float(
            recovery_gait["handoffPhaseWindowFraction"]
        )
        self.recovery_gait_handoff_fail_safe = float(
            recovery_gait["handoffFailSafeSeconds"]
        )
        if not (
            0.5 <= self.recovery_gait_contact_onset <= 5.0
            and 2 <= self.recovery_gait_minimum_contacts <= 4
            and 0.005 <= self.recovery_gait_entry_dwell <= 0.05
            and 0.6 <= self.recovery_gait_frequency <= 2.0
            and 0.70 <= self.recovery_gait_duty_factor <= 0.85
            and 0.30 <= self.recovery_gait_stride_scale <= 0.80
            and 0.02 <= self.recovery_gait_swing_clearance <= 0.06
            and 0.10 <= self.recovery_gait_minimum_active <= 1.0
            and 2 <= self.recovery_gait_handoff_support_feet <= 4
            and 0.005 <= self.recovery_gait_handoff_phase_window <= 0.08
            and 0.05 <= self.recovery_gait_handoff_fail_safe <= 0.30
        ):
            raise RuntimeError("Coordinated recovery gait exceeds bounded authority")
`,
  "recovery-gait configuration",
);

const phaseAnchor = `        self.phase_offsets = np.asarray(
            [0.0, np.pi, np.pi, 0.0],
            dtype=np.float64,
        )
`;
replaceOnce(
  phaseAnchor,
  `${phaseAnchor}        self.nominal_trot_phase_offsets = self.phase_offsets.copy()
        self.recovery_gait_canonical_phase_offsets = np.asarray(
            [1.5 * np.pi, 0.5 * np.pi, 0.0, np.pi],
            dtype=np.float64,
        )
`,
  "nominal and recovery phase schedules",
);

const stateAnchor = `        self.last_recovery_contact_wbc_elapsed = 0.0
`;
replaceOnce(
  stateAnchor,
  `${stateAnchor}        self.recovery_gait_active = False
        self.recovery_gait_runtime_was_active = False
        self.recovery_gait_pending_contacts = np.zeros(4, dtype=bool)
        self.recovery_gait_pending_since = 0.0
        self.recovery_gait_entered_at = 0.0
        self.recovery_gait_handoff_pending_since = 0.0
        self.recovery_gait_selected_rotation = -1
        self.recovery_gait_selected_offsets = (
            self.nominal_trot_phase_offsets.copy()
        )
        self.last_recovery_gait_measured_contacts = np.zeros(4, dtype=bool)
        self.last_recovery_gait_planned_contacts = np.zeros(4, dtype=bool)
        self.last_recovery_gait_entry_dwell = 0.0
        self.last_recovery_gait_active_seconds = 0.0
        self.last_recovery_gait_handoff_boundary_error = 1.0
        self.last_recovery_gait_release_reason = "inactive"
`,
  "recovery-gait state",
);

const actAnchor = `    def act(self, observation, time_seconds: float):
`;
const helper = `    def _update_coordinated_recovery_gait(
        self, observation, time_seconds: float
    ) -> None:
        runtime_active = bool(
            self.runtime_state.get("missionRecoveryActive", 0.0) >= 0.5
        )
        measured_forces = np.asarray(
            observation["foot-contact-force"], dtype=np.float64
        )
        measured_contacts = measured_forces >= self.recovery_gait_contact_onset
        now = float(time_seconds)
        delta_seconds = (
            0.0 if self.last_time is None else max(0.0, now - self.last_time)
        )
        self.last_recovery_gait_measured_contacts = measured_contacts.copy()

        if runtime_active and not self.recovery_gait_runtime_was_active:
            self.recovery_gait_pending_contacts = measured_contacts.copy()
            self.recovery_gait_pending_since = now
            self.recovery_gait_handoff_pending_since = 0.0
            self.last_recovery_gait_release_reason = "entry-contact-dwell"

        if runtime_active and not self.recovery_gait_active:
            enough_contacts = bool(
                int(np.count_nonzero(measured_contacts))
                >= self.recovery_gait_minimum_contacts
            )
            if not np.array_equal(
                measured_contacts, self.recovery_gait_pending_contacts
            ):
                self.recovery_gait_pending_contacts = measured_contacts.copy()
                self.recovery_gait_pending_since = now
            self.last_recovery_gait_entry_dwell = (
                max(0.0, now - self.recovery_gait_pending_since)
                if enough_contacts
                else 0.0
            )
            if (
                enough_contacts
                and self.last_recovery_gait_entry_dwell
                >= self.recovery_gait_entry_dwell
            ):
                preview_phase = float(
                    np.mod(
                        self.phase
                        + 2.0
                        * np.pi
                        * self.recovery_gait_frequency
                        * delta_seconds,
                        2.0 * np.pi,
                    )
                )
                rotations = np.arange(4, dtype=np.float64) * (0.5 * np.pi)
                best = None
                for index, rotation in enumerate(rotations):
                    offsets = np.mod(
                        self.recovery_gait_canonical_phase_offsets + rotation,
                        2.0 * np.pi,
                    )
                    fractions = np.mod(
                        preview_phase + offsets, 2.0 * np.pi
                    ) / (2.0 * np.pi)
                    planned = fractions < self.recovery_gait_duty_factor
                    loaded_lift = int(
                        np.count_nonzero(measured_contacts & ~planned)
                    )
                    mismatch = int(
                        np.count_nonzero(measured_contacts != planned)
                    )
                    score = 16 * loaded_lift + mismatch
                    candidate = (score, index, offsets, planned)
                    if best is None or candidate[0] < best[0]:
                        best = candidate
                _, selected, offsets, planned = best
                self.recovery_gait_selected_rotation = int(selected)
                self.recovery_gait_selected_offsets = offsets.copy()
                self.last_recovery_gait_planned_contacts = planned.copy()
                self.recovery_gait_active = True
                self.recovery_gait_entered_at = now
                self.last_recovery_gait_release_reason = "active"

        if self.recovery_gait_active and not runtime_active:
            if self.recovery_gait_handoff_pending_since <= 0.0:
                self.recovery_gait_handoff_pending_since = now
            phase_fraction = float(
                np.mod(self.phase, 2.0 * np.pi) / (2.0 * np.pi)
            )
            quarter_boundaries = np.asarray(
                [0.0, 0.25, 0.5, 0.75, 1.0], dtype=np.float64
            )
            boundary_error = float(
                np.min(np.abs(quarter_boundaries - phase_fraction))
            )
            self.last_recovery_gait_handoff_boundary_error = boundary_error
            enough_support = bool(
                int(np.count_nonzero(measured_contacts))
                >= self.recovery_gait_handoff_support_feet
            )
            active_long_enough = bool(
                now - self.recovery_gait_entered_at
                >= self.recovery_gait_minimum_active
            )
            fail_safe = bool(
                now - self.recovery_gait_handoff_pending_since
                >= self.recovery_gait_handoff_fail_safe
            )
            if active_long_enough and (
                (
                    enough_support
                    and boundary_error
                    <= self.recovery_gait_handoff_phase_window
                )
                or fail_safe
            ):
                first_pair_load = float(
                    measured_forces[0] + measured_forces[3]
                )
                second_pair_load = float(
                    measured_forces[1] + measured_forces[2]
                )
                self.phase = 0.0 if first_pair_load >= second_pair_load else np.pi
                self.recovery_gait_active = False
                self.recovery_gait_selected_rotation = -1
                self.last_recovery_gait_release_reason = (
                    "measured-support-boundary" if enough_support else "fail-safe"
                )

        if self.recovery_gait_active:
            self.phase_offsets = self.recovery_gait_selected_offsets.copy()
            self.frequency_hz = self.recovery_gait_frequency
            self.duty_factor = self.recovery_gait_duty_factor
            self.trajectory_velocity_scale *= self.recovery_gait_stride_scale
            self.swing_clearance = min(
                self.swing_clearance, self.recovery_gait_swing_clearance
            )
            self.last_flight_authority = 0.0
            self.last_recovery_gait_active_seconds = max(
                0.0, now - self.recovery_gait_entered_at
            )
            fractions = np.mod(
                self.phase + self.phase_offsets, 2.0 * np.pi
            ) / (2.0 * np.pi)
            self.last_recovery_gait_planned_contacts = (
                fractions < self.duty_factor
            )
        else:
            self.phase_offsets = self.nominal_trot_phase_offsets.copy()
            self.last_recovery_gait_active_seconds = 0.0
            if not runtime_active:
                self.last_recovery_gait_entry_dwell = 0.0
                self.last_recovery_gait_planned_contacts[:] = False

        self.recovery_gait_runtime_was_active = runtime_active

`;
replaceOnce(actAnchor, `${helper}${actAnchor}`, "recovery-gait helper");

replaceOnce(
  `        self._apply_locomotion_envelope()
        delta_seconds = (
`,
  `        self._apply_locomotion_envelope()
        self._update_coordinated_recovery_gait(
            observation, time_seconds
        )
        delta_seconds = (
`,
  "recovery-gait application",
);

const telemetryAnchor = `            "locomotionRecoveryContactWbcRouteMatched": (
                self.runtime_state.get(
                    "missionRecoveryActive", 0.0
                )
                >= 0.5
            ),
`;
replaceOnce(
  telemetryAnchor,
  `${telemetryAnchor}            "locomotionRecoveryGait": self.recovery_gait_name,
            "locomotionRecoveryGaitActive": self.recovery_gait_active,
            "locomotionRecoveryGaitSelectedRotation": (
                self.recovery_gait_selected_rotation
            ),
            "locomotionRecoveryGaitSelectedOffsetsRad": (
                self.recovery_gait_selected_offsets.tolist()
            ),
            "locomotionRecoveryGaitMeasuredContacts": (
                self.last_recovery_gait_measured_contacts.tolist()
            ),
            "locomotionRecoveryGaitPlannedContacts": (
                self.last_recovery_gait_planned_contacts.tolist()
            ),
            "locomotionRecoveryGaitEntryDwellSeconds": (
                self.last_recovery_gait_entry_dwell
            ),
            "locomotionRecoveryGaitActiveSeconds": (
                self.last_recovery_gait_active_seconds
            ),
            "locomotionRecoveryGaitHandoffBoundaryError": (
                self.last_recovery_gait_handoff_boundary_error
            ),
            "locomotionRecoveryGaitReleaseReason": (
                self.last_recovery_gait_release_reason
            ),
`,
  "recovery-gait telemetry",
);

await writeFile(trajectoryPath, source);
await run(["python3", "-m", "py_compile", trajectoryPath]);
const sourceProbe = `import pathlib
s = pathlib.Path(${JSON.stringify(trajectoryPath)}).read_text()
assert s.count('"locomotionRecoveryGaitActive":') == 1
assert "measured_contacts & ~planned" in s
assert "self.phase_offsets = self.nominal_trot_phase_offsets.copy()" in s
assert "measured-support-boundary" in s
`;
await run(["python3", "-c", sourceProbe]);

process.stdout.write(JSON.stringify({
  strategy: "measured-entry-coordinated-three-support-recovery-gait",
  hypothesis:
    "Diagonal two-contact support is rank-deficient after impact, while changing one leg independently destroys gait coordination. Switching the complete four-leg graph to a contact-aligned three-support crawl during recovery should add usable planar/yaw authority and preserve atomic handback.",
  expectedEffect:
    "Recover below 1.6 s without timeout, preserve both physical flight phases, keep planar settling at or below 1.5 s, and retain every previously passing gate with zero ordinary-gait authority change.",
}));
