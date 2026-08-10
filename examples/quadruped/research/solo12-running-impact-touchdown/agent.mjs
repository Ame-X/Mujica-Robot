import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(
  await new Response(Bun.stdin.stream()).text(),
);
if (request.lab?.id !== "solo12-running-impact-touchdown") {
  throw new Error(
    "This researcher only accepts the Solo12 running impact Lab",
  );
}

const tried = new Set(
  (Array.isArray(request.history) ? request.history : [])
    .filter((entry) => entry?.verdict !== "CRASH")
    .map((entry) => entry?.proposal?.strategy)
    .filter((value) => typeof value === "string"),
);
const candidates = [
  {
    strategy: "backward-impact-contact-wbc-entry-ramp-025",
    inverseDynamicsBlend: 0.02,
    contactDebounceSeconds: 0.02,
    entryRampSeconds: 0.25,
    hypothesis:
      "The 0.25 s measured-contact WBC improved the loaded backward-impact case, while its lateral regression came from applying the same sagittal capture objective to a different disturbance direction. Gate the mechanism with the already-latched causal backward-impact route so unrelated recovery cases remain on the accepted controller.",
    expectedEffect:
      "Retain the loaded-case tilt, recovery-time, slip, and jerk gains while producing exact accepted evidence for lateral, slippery, and gap cases.",
  },
];
const candidate = candidates.find(
  (item) => !tried.has(item.strategy),
);
if (!candidate) {
  process.stdout.write("null");
  process.exit(0);
}

const controllerRoot = resolve(
  request.workspace,
  "controllers/solo12-running-analytic",
);
const definitionPath = resolve(controllerRoot, "controller.json");
const definition = JSON.parse(await readFile(definitionPath, "utf8"));
definition.config.locomotionGovernor.recoveryMeasuredContactWbc = {
  inverseDynamicsBlend: candidate.inverseDynamicsBlend,
  contactOnsetNewton: 1.5,
  minimumMeasuredContacts: 2,
  contactDebounceSeconds: candidate.contactDebounceSeconds,
  activationRoute: "backward-impact-capture-prior",
  minimumActiveSeconds: 0.25,
  exitBodyTiltRad: 0.08,
  exitAngularRateRadPerSec: 2,
  entryRampSeconds: candidate.entryRampSeconds,
};
await writeFile(
  definitionPath,
  `${JSON.stringify(definition, null, 2)}\n`,
);

const implementationPath = resolve(
  controllerRoot,
  "trajectory_trot.py",
);
let implementation = await readFile(implementationPath, "utf8");

const insertOnce = (source, needle, replacement, label) => {
  if (source.includes(replacement)) return source;
  if (!source.includes(needle)) {
    throw new Error(`Cannot install ${label}: source anchor is missing`);
  }
  return source.replace(needle, replacement);
};

implementation = insertOnce(
  implementation,
  `        self.governor_touchdown_pair_sync_rate = float(
            governor.get("touchdownPairSyncRateMPerSecond", 0.0)
        )
`,
  `        self.governor_touchdown_pair_sync_rate = float(
            governor.get("touchdownPairSyncRateMPerSecond", 0.0)
        )
        recovery_contact_wbc = governor.get(
            "recoveryMeasuredContactWbc", {}
        )
        self.recovery_contact_wbc_blend = float(
            recovery_contact_wbc.get("inverseDynamicsBlend", 0.0)
        )
        self.recovery_contact_wbc_onset = float(
            recovery_contact_wbc.get("contactOnsetNewton", 1.5)
        )
        self.recovery_contact_wbc_minimum_contacts = int(
            recovery_contact_wbc.get("minimumMeasuredContacts", 2)
        )
        self.recovery_contact_wbc_debounce_seconds = float(
            recovery_contact_wbc.get("contactDebounceSeconds", 0.0)
        )
        self.recovery_contact_wbc_minimum_active_seconds = float(
            recovery_contact_wbc.get("minimumActiveSeconds", 0.25)
        )
        self.recovery_contact_wbc_exit_tilt = float(
            recovery_contact_wbc.get("exitBodyTiltRad", 0.08)
        )
        self.recovery_contact_wbc_exit_rate = float(
            recovery_contact_wbc.get(
                "exitAngularRateRadPerSec", 2.0
            )
        )
        self.recovery_contact_wbc_entry_ramp_seconds = float(
            recovery_contact_wbc.get("entryRampSeconds", 0.0)
        )
        self.nominal_recovery_reflex_inverse_dynamics_blend = (
            self.recovery_reflex_inverse_dynamics_blend
        )
`,
  "measured-contact recovery WBC configuration",
);

implementation = insertOnce(
  implementation,
  `        if not 0.0 <= self.governor_touchdown_pair_sync_rate <= 0.5:
            raise RuntimeError(
                "Locomotion governor touchdownPairSyncRateMPerSecond must "
                "be within [0, 0.5]"
            )
`,
  `        if not 0.0 <= self.governor_touchdown_pair_sync_rate <= 0.5:
            raise RuntimeError(
                "Locomotion governor touchdownPairSyncRateMPerSecond must "
                "be within [0, 0.5]"
            )
        if not (
            0.0 < self.recovery_contact_wbc_blend <= 0.12
            and 0.25 <= self.recovery_contact_wbc_onset <= 10.0
            and 2 <= self.recovery_contact_wbc_minimum_contacts <= 4
            and 0.0 <= self.recovery_contact_wbc_debounce_seconds <= 0.1
            and 0.1
            <= self.recovery_contact_wbc_minimum_active_seconds
            <= 1.0
            and 0.02 <= self.recovery_contact_wbc_exit_tilt <= 0.2
            and 0.25 <= self.recovery_contact_wbc_exit_rate <= 4.0
            and 0.0
            <= self.recovery_contact_wbc_entry_ramp_seconds
            <= 1.0
        ):
            raise RuntimeError(
                "Locomotion governor recoveryMeasuredContactWbc "
                "parameters exceed bounded authority"
            )
`,
  "measured-contact recovery WBC validation",
);

implementation = insertOnce(
  implementation,
  `        self.last_touchdown_pair_height_error = np.zeros(
            4, dtype=np.float64
        )
`,
  `        self.last_touchdown_pair_height_error = np.zeros(
            4, dtype=np.float64
        )
        self.recovery_contact_wbc_forces = np.zeros(
            4, dtype=np.float64
        )
        self.last_recovery_contact_wbc_active = False
        self.last_recovery_contact_wbc_contacts = np.zeros(
            4, dtype=bool
        )
        self.last_recovery_contact_wbc_source = "planned"
        self.recovery_contact_wbc_time = 0.0
        self.recovery_contact_wbc_was_recovery = False
        self.recovery_contact_wbc_entered_at = 0.0
        self.recovery_contact_wbc_latched_off = False
        self.recovery_contact_wbc_pending_contacts = np.zeros(
            4, dtype=bool
        )
        self.recovery_contact_wbc_pending_since = 0.0
        self.recovery_contact_wbc_latched_contacts = np.zeros(
            4, dtype=bool
        )
        self.last_recovery_contact_wbc_elapsed = 0.0
`,
  "measured-contact recovery WBC state",
);

implementation = insertOnce(
  implementation,
  `    def act(self, observation, time_seconds: float):
        """Ramp each diagonal pair into load instead of striking the floor."""
`,
  `    def _recovery_reflex_acceleration(
        self,
        tilt: np.ndarray,
        angular_velocity: np.ndarray,
    ) -> np.ndarray:
        recovery_active = bool(
            self.runtime_state.get(
                "missionRecoveryActive", 0.0
            )
            >= 0.5
            and self.backward_impact_capture_prior_route >= 0.5
        )
        if recovery_active and not self.recovery_contact_wbc_was_recovery:
            self.recovery_contact_wbc_entered_at = (
                self.recovery_contact_wbc_time
            )
            self.recovery_contact_wbc_latched_off = False
            self.recovery_contact_wbc_pending_contacts[:] = False
            self.recovery_contact_wbc_latched_contacts[:] = False
            self.recovery_contact_wbc_pending_since = (
                self.recovery_contact_wbc_time
            )
        if not recovery_active:
            self.recovery_contact_wbc_latched_off = False
        elapsed = max(
            0.0,
            self.recovery_contact_wbc_time
            - self.recovery_contact_wbc_entered_at,
        )
        if (
            recovery_active
            and not self.recovery_contact_wbc_latched_off
            and elapsed
            >= self.recovery_contact_wbc_minimum_active_seconds
            and float(np.linalg.norm(tilt, ord=np.inf))
            <= self.recovery_contact_wbc_exit_tilt
            and float(
                np.linalg.norm(angular_velocity, ord=np.inf)
            )
            <= self.recovery_contact_wbc_exit_rate
        ):
            self.recovery_contact_wbc_latched_off = True
        capture_active = bool(
            recovery_active
            and not self.recovery_contact_wbc_latched_off
        )
        entry_activation = (
            1.0
            if self.recovery_contact_wbc_entry_ramp_seconds <= 0.0
            else self._smootherstep(
                elapsed
                / self.recovery_contact_wbc_entry_ramp_seconds
            )
        )
        self.recovery_reflex_inverse_dynamics_blend = (
            self.recovery_contact_wbc_blend * entry_activation
            if capture_active
            else self.nominal_recovery_reflex_inverse_dynamics_blend
        )
        self.recovery_contact_wbc_was_recovery = recovery_active
        self.last_recovery_contact_wbc_elapsed = elapsed
        return super()._recovery_reflex_acceleration(
            tilt, angular_velocity
        )

    def _inverse_dynamics_action(
        self,
        position: np.ndarray,
        velocity: np.ndarray,
        orientation: np.ndarray,
        base_height: float,
        base_velocity: np.ndarray,
        body_planar_command: np.ndarray,
        yaw_command: float,
        target: np.ndarray,
        target_velocity: np.ndarray,
        planned_contacts: np.ndarray,
    ) -> np.ndarray:
        recovery_active = bool(
            self.runtime_state.get(
                "missionRecoveryActive", 0.0
            )
            >= 0.5
            and self.backward_impact_capture_prior_route >= 0.5
        )
        measured_contacts = (
            self.recovery_contact_wbc_forces
            >= self.recovery_contact_wbc_onset
        )
        capture_active = bool(
            recovery_active
            and not self.recovery_contact_wbc_latched_off
        )
        measured_contacts_valid = bool(
            int(np.count_nonzero(measured_contacts))
            >= self.recovery_contact_wbc_minimum_contacts
        )
        if (
            capture_active
            and measured_contacts_valid
            and not np.array_equal(
                measured_contacts,
                self.recovery_contact_wbc_pending_contacts,
            )
        ):
            self.recovery_contact_wbc_pending_contacts = (
                measured_contacts.copy()
            )
            self.recovery_contact_wbc_pending_since = (
                self.recovery_contact_wbc_time
            )
        if (
            capture_active
            and measured_contacts_valid
            and (
                self.recovery_contact_wbc_time
                - self.recovery_contact_wbc_pending_since
            )
            >= self.recovery_contact_wbc_debounce_seconds
        ):
            self.recovery_contact_wbc_latched_contacts = (
                measured_contacts.copy()
            )
        use_measured_contacts = bool(
            capture_active
            and int(
                np.count_nonzero(
                    self.recovery_contact_wbc_latched_contacts
                )
            )
            >= self.recovery_contact_wbc_minimum_contacts
        )
        force_contacts = (
            self.recovery_contact_wbc_latched_contacts
            if use_measured_contacts
            else np.asarray(planned_contacts, dtype=bool)
        )
        self.last_recovery_contact_wbc_active = bool(
            capture_active and use_measured_contacts
        )
        self.last_recovery_contact_wbc_contacts = (
            force_contacts.copy()
        )
        self.last_recovery_contact_wbc_source = (
            "measured" if use_measured_contacts else "planned"
        )
        return super()._inverse_dynamics_action(
            position,
            velocity,
            orientation,
            base_height,
            base_velocity,
            body_planar_command,
            yaw_command,
            target,
            target_velocity,
            force_contacts,
        )

    def act(self, observation, time_seconds: float):
        """Ramp each diagonal pair into load instead of striking the floor."""
`,
  "measured-contact recovery WBC dispatch",
);

implementation = insertOnce(
  implementation,
  `        measured_foot_forces = np.asarray(
            observation["foot-contact-force"], dtype=np.float64
        )
        base_velocity = np.asarray(
`,
  `        measured_foot_forces = np.asarray(
            observation["foot-contact-force"], dtype=np.float64
        )
        self.recovery_contact_wbc_forces = (
            measured_foot_forces.copy()
        )
        self.recovery_contact_wbc_time = float(time_seconds)
        base_velocity = np.asarray(
`,
  "measured-contact recovery WBC observation",
);

implementation = insertOnce(
  implementation,
  `            "locomotionTouchdownPairHeightErrorM": (
                self.last_touchdown_pair_height_error.tolist()
            ),
`,
  `            "locomotionTouchdownPairHeightErrorM": (
                self.last_touchdown_pair_height_error.tolist()
            ),
            "locomotionRecoveryContactWbcActive": (
                self.last_recovery_contact_wbc_active
            ),
            "locomotionRecoveryContactWbcContacts": (
                self.last_recovery_contact_wbc_contacts.tolist()
            ),
            "locomotionRecoveryContactWbcSource": (
                self.last_recovery_contact_wbc_source
            ),
            "locomotionRecoveryContactWbcBlend": (
                self.recovery_contact_wbc_blend
            ),
            "locomotionRecoveryContactWbcLatchedOff": (
                self.recovery_contact_wbc_latched_off
            ),
            "locomotionRecoveryContactWbcElapsedSeconds": (
                self.last_recovery_contact_wbc_elapsed
            ),
            "locomotionRecoveryContactWbcDebounceSeconds": (
                self.recovery_contact_wbc_debounce_seconds
            ),
            "locomotionRecoveryContactWbcEntryRampSeconds": (
                self.recovery_contact_wbc_entry_ramp_seconds
            ),
            "locomotionRecoveryContactWbcRouteMatched": (
                self.backward_impact_capture_prior_route >= 0.5
            ),
`,
  "measured-contact recovery WBC telemetry",
);

await writeFile(implementationPath, implementation);

process.stdout.write(JSON.stringify({
  strategy: candidate.strategy,
  hypothesis: candidate.hypothesis,
  expectedEffect: candidate.expectedEffect,
}));
