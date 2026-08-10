import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-phase-safe-third-stance") {
  throw new Error("This researcher only accepts the phase-safe third-stance Lab");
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
const support = controller.config.locomotionGovernor.recoveryThirdContactRetention;
support.name = "measured-third-stance-phase-safe-handoff-v1";
support.retainedStanceFraction = 0.85;
support.phaseHandoffWindowFraction = 0.03;
await writeFile(controllerPath, `${JSON.stringify(controller, null, 2)}\n`);

const baseControllerPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.py",
);
let baseSource = await readFile(baseControllerPath, "utf8");
const baseAnchor = `            leg_phase = float(
                np.mod(
                    self.phase + self.phase_offsets[leg],
                    2.0 * np.pi,
                )
            )
`;
const baseFirst = baseSource.indexOf(baseAnchor);
if (
  baseFirst < 0
  || baseSource.indexOf(baseAnchor, baseFirst + baseAnchor.length) >= 0
) {
  throw new Error("Expected exactly one base leg-phase anchor");
}
baseSource = baseSource.slice(0, baseFirst) + `${baseAnchor}            phase_override = getattr(
                self, "contact_schedule_leg_phase_override", None
            )
            if (
                phase_override is not None
                and np.isfinite(phase_override[leg])
            ):
                leg_phase = float(
                    np.mod(phase_override[leg], 2.0 * np.pi)
                )
` + baseSource.slice(baseFirst + baseAnchor.length);
await writeFile(baseControllerPath, baseSource);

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

const configAnchor = `        self.recovery_third_contact_release_support_dwell = float(
            third_contact["releaseSupportDwellSeconds"]
        )
`;
replaceOnce(
  configAnchor,
  `${configAnchor}        self.recovery_third_contact_retained_stance_fraction = float(
            third_contact["retainedStanceFraction"]
        )
        self.recovery_third_contact_phase_handoff_window = float(
            third_contact["phaseHandoffWindowFraction"]
        )
`,
  "phase-safe configuration",
);
replaceOnce(
  `            and 0.005 <= self.recovery_third_contact_release_support_dwell <= 0.05
`,
  `            and 0.005 <= self.recovery_third_contact_release_support_dwell <= 0.05
            and 0.5 <= self.recovery_third_contact_retained_stance_fraction <= 0.95
            and 0.005 <= self.recovery_third_contact_phase_handoff_window <= 0.05
`,
  "phase-safe validation",
);

const stateAnchor = `        self.recovery_third_contact_extension = np.zeros(
            4, dtype=np.float64
        )
`;
replaceOnce(
  stateAnchor,
  `${stateAnchor}        self.recovery_third_contact_retained_cycle_fraction = 0.0
        self.recovery_third_contact_global_cycle_fraction = 0.0
        self.recovery_third_contact_phase_handoff_error = 1.0
        self.recovery_third_contact_phase_handoff_ready = False
        self.contact_schedule_leg_phase_override = np.full(
            4, np.nan, dtype=np.float64
        )
`,
  "phase-safe state",
);

replaceOnce(
  `        planned_contacts = cycle_fractions < self.duty_factor
`,
  `        global_cycle_fractions = cycle_fractions.copy()
        planned_contacts = cycle_fractions < self.duty_factor
`,
  "global cycle witness",
);

replaceOnce(
  `            self.recovery_third_contact_current_dwell = 0.0
            extension_target = np.zeros(4, dtype=np.float64)
`,
  `            self.recovery_third_contact_current_dwell = 0.0
            self.recovery_third_contact_retained_cycle_fraction = 0.0
            self.recovery_third_contact_global_cycle_fraction = 0.0
            self.recovery_third_contact_phase_handoff_error = 1.0
            self.recovery_third_contact_phase_handoff_ready = False
            self.contact_schedule_leg_phase_override[:] = np.nan
            extension_target = np.zeros(4, dtype=np.float64)
`,
  "phase-safe inactive reset",
);

const selectionAnchor = `                    self.recovery_third_contact_selected_leg = selected
                    self.recovery_third_contact_selected_one_hot[:] = 0.0
`;
replaceOnce(
  selectionAnchor,
  `                    self.recovery_third_contact_selected_leg = selected
                    self.recovery_third_contact_retained_cycle_fraction = 0.0
                    self.recovery_third_contact_selected_one_hot[:] = 0.0
`,
  "retained stance start",
);

const releaseCondition = `            support_release_ready = bool(
                self.recovery_third_contact_release_support_count
                >= self.recovery_third_contact_release_minimum_contacts
                and (
                    not self.recovery_third_contact_release_requires_selected_planned
                    or self.recovery_third_contact_selected_planned
                )
            )
`;
replaceOnce(
  releaseCondition,
  `            if selected >= 0:
                self.recovery_third_contact_global_cycle_fraction = float(
                    global_cycle_fractions[selected]
                )
                self.recovery_third_contact_phase_handoff_error = abs(
                    self.recovery_third_contact_global_cycle_fraction
                    - self.recovery_third_contact_retained_cycle_fraction
                )
                self.recovery_third_contact_phase_handoff_ready = bool(
                    self.recovery_third_contact_selected_planned
                    and self.recovery_third_contact_phase_handoff_error
                    <= self.recovery_third_contact_phase_handoff_window
                )
            else:
                self.recovery_third_contact_global_cycle_fraction = 0.0
                self.recovery_third_contact_phase_handoff_error = 1.0
                self.recovery_third_contact_phase_handoff_ready = False
            support_release_ready = bool(
                self.recovery_third_contact_release_support_count
                >= self.recovery_third_contact_release_minimum_contacts
                and self.recovery_third_contact_phase_handoff_ready
            )
`,
  "phase-safe release condition",
);

const holdingAnchor = `            self.recovery_third_contact_active = holding
            self.recovery_third_contact_override_contacts[:] = False
            extension_target = np.zeros(4, dtype=np.float64)
            if holding:
                extension_target[selected] = (
                    self.recovery_third_contact_maximum_extension
                )
                self.recovery_third_contact_override_contacts[selected] = (
                    measured_contacts[selected]
                )
`;
replaceOnce(
  holdingAnchor,
  `            self.recovery_third_contact_active = holding
            self.recovery_third_contact_override_contacts[:] = False
            self.contact_schedule_leg_phase_override[:] = np.nan
            extension_target = np.zeros(4, dtype=np.float64)
            if holding:
                retained_target = (
                    self.duty_factor
                    * self.recovery_third_contact_retained_stance_fraction
                )
                hold_progress = np.clip(
                    (
                        float(time_seconds)
                        - self.recovery_third_contact_hold_started_at
                    ) / self.recovery_third_contact_minimum_hold_seconds,
                    0.0,
                    1.0,
                )
                self.recovery_third_contact_retained_cycle_fraction = float(
                    retained_target * self._smootherstep(float(hold_progress))
                )
                cycle_fractions[selected] = (
                    self.recovery_third_contact_retained_cycle_fraction
                )
                planned_contacts[selected] = True
                self.contact_schedule_leg_phase_override[selected] = (
                    2.0
                    * np.pi
                    * self.recovery_third_contact_retained_cycle_fraction
                )
                self.recovery_third_contact_override_contacts[selected] = (
                    measured_contacts[selected]
                )
`,
  "phase-safe stance override",
);

replaceOnce(
  `        adjusted_home_feet[:, 2] -= (
            self.recovery_third_contact_extension
        )
`,
  `        # The retained stance changes schedule only; it adds no extension.
`,
  "downward extension removal",
);

const telemetryAnchor = `            "locomotionRecoveryThirdContactMaximumDwellSeconds": (
                self.recovery_third_contact_maximum_dwell
            ),
`;
replaceOnce(
  telemetryAnchor,
  `${telemetryAnchor}            "locomotionRecoveryThirdContactRetainedCycleFraction": (
                self.recovery_third_contact_retained_cycle_fraction
            ),
            "locomotionRecoveryThirdContactGlobalCycleFraction": (
                self.recovery_third_contact_global_cycle_fraction
            ),
            "locomotionRecoveryThirdContactPhaseHandoffError": (
                self.recovery_third_contact_phase_handoff_error
            ),
            "locomotionRecoveryThirdContactPhaseHandoffReady": (
                self.recovery_third_contact_phase_handoff_ready
            ),
            "locomotionRecoveryThirdContactPhaseOverrideRad": (
                np.nan_to_num(
                    self.contact_schedule_leg_phase_override,
                    nan=-1.0,
                ).tolist()
            ),
`,
  "phase-safe telemetry",
);

await Promise.all([
  writeFile(trajectoryPath, source),
  writeFile(baseControllerPath, baseSource),
]);
for (const path of [trajectoryPath, baseControllerPath]) {
  const compile = Bun.spawn(
    ["python3", "-m", "py_compile", path],
    { cwd: request.workspace, stdout: "pipe", stderr: "pipe" },
  );
  const [code, out, err] = await Promise.all([
    compile.exited,
    new Response(compile.stdout).text(),
    new Response(compile.stderr).text(),
  ]);
  if (code !== 0) {
    throw new Error(`Phase-safe source failed to compile: ${err || out}`);
  }
}
if (
  source.includes("adjusted_home_feet[:, 2] -= (\n            self.recovery_third_contact_extension")
  || !source.includes("contact_schedule_leg_phase_override")
  || !source.includes("locomotionRecoveryThirdContactPhaseHandoffReady")
  || !baseSource.includes("phase_override[leg]")
) {
  throw new Error("Phase-safe third-stance source probe failed");
}

process.stdout.write(JSON.stringify({
  strategy: "measured-third-stance-phase-safe-handoff",
  hypothesis:
    "The prior Programs either pushed the foot into the ground or changed only internal load. Mapping a real late-swing contact continuously into a retained local stance, then handing it back only at matched global phase, should create a useful rank-three support interval without a target jump.",
  expectedEffect:
    "Retain at least 145 ms of measured three-contact support, release by phase-safe measured handoff, recover below 1.6 s without timeout, preserve both flight phases, and close deceleration settling without any regression.",
}));
