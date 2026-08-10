import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-braking-landing-capture") {
  throw new Error("This researcher only accepts the braking landing-capture Lab");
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
    id: "solo12-running-landing-compliance-full-contact-force",
  },
  history: [],
};
const child = Bun.spawn(
  [
    "bun",
    resolve(
      import.meta.dir,
      "../solo12-running-landing-compliance-full-contact-force/agent.mjs",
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
    `Landing-compliance mechanism installation failed with ${childCode}: ${childErr || childOut}`,
  );
}

const replaceOnce = (source, before, after, label) => {
  const first = source.indexOf(before);
  if (first < 0 || source.indexOf(before, first + before.length) >= 0) {
    throw new Error(`Expected exactly one ${label} anchor`);
  }
  return source.slice(0, first) + after + source.slice(first + before.length);
};

const controllerPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.json",
);
const controller = JSON.parse(await readFile(controllerPath, "utf8"));
controller.config.locomotionGovernor.brakingLandingCapture = {
  name: "phase-coherent-diagonal-momentum-capture-v1",
  captureTimeScale: 0.8,
  maximumPlanarShiftM: 0.014,
  maximumYawShiftM: 0.006,
  shiftRateMPerSecond: 0.12,
  releaseRateMPerSecond: 0.08,
  touchdownContactDwellSeconds: 0.02,
  maximumActiveSeconds: 0.75,
  authorityReleaseThreshold: 0.05,
};
await writeFile(controllerPath, `${JSON.stringify(controller, null, 2)}\n`);

const trajectoryPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/trajectory_trot.py",
);
let source = await readFile(trajectoryPath, "utf8");

const configAnchor = `        self.governor_braking_maximum_foot_shift = float(\n            governor["brakingMaximumFootShiftM"]\n        )\n`;
source = replaceOnce(
  source,
  configAnchor,
  `${configAnchor}        braking_capture = governor["brakingLandingCapture"]\n        self.braking_landing_capture_name = str(\n            braking_capture["name"]\n        )\n        self.braking_landing_capture_time_scale = float(\n            braking_capture["captureTimeScale"]\n        )\n        self.braking_landing_capture_maximum_planar_shift = float(\n            braking_capture["maximumPlanarShiftM"]\n        )\n        self.braking_landing_capture_maximum_yaw_shift = float(\n            braking_capture["maximumYawShiftM"]\n        )\n        self.braking_landing_capture_shift_rate = float(\n            braking_capture["shiftRateMPerSecond"]\n        )\n        self.braking_landing_capture_release_rate = float(\n            braking_capture["releaseRateMPerSecond"]\n        )\n        self.braking_landing_capture_contact_dwell = float(\n            braking_capture["touchdownContactDwellSeconds"]\n        )\n        self.braking_landing_capture_maximum_active = float(\n            braking_capture["maximumActiveSeconds"]\n        )\n        self.braking_landing_capture_authority_release = float(\n            braking_capture["authorityReleaseThreshold"]\n        )\n        nominal_support_height = float(\n            np.mean(np.maximum(-self.nominal_home_feet[:, 2], 1e-6))\n        )\n        self.braking_landing_capture_time = float(\n            np.sqrt(nominal_support_height / 9.81)\n            * self.braking_landing_capture_time_scale\n        )\n`,
  "braking landing-capture configuration",
);
source = replaceOnce(
  source,
  "np.mean(np.maximum(-self.nominal_home_feet[:, 2], 1e-6))",
  "np.mean(np.maximum(-self.home_feet[:, 2], 1e-6))",
  "compiled support-height derivation",
);

const validationAnchor = `            raise RuntimeError(\n                "Locomotion governor braking foot shift exceeds bounds"\n            )\n`;
source = replaceOnce(
  source,
  validationAnchor,
  `${validationAnchor}        if not (\n            0.25 <= self.braking_landing_capture_time_scale <= 1.5\n            and 0.0\n            < self.braking_landing_capture_maximum_planar_shift\n            <= self.governor_braking_maximum_foot_shift\n            and 0.0\n            < self.braking_landing_capture_maximum_yaw_shift\n            <= 0.01\n            and 0.01 <= self.braking_landing_capture_shift_rate <= 0.5\n            and 0.01 <= self.braking_landing_capture_release_rate <= 0.5\n            and 0.005 <= self.braking_landing_capture_contact_dwell <= 0.1\n            and 0.2 <= self.braking_landing_capture_maximum_active <= 1.5\n            and 0.0 <= self.braking_landing_capture_authority_release <= 0.25\n        ):\n            raise RuntimeError(\n                "Braking landing-capture parameters exceed bounded authority"\n            )\n`,
  "braking landing-capture validation",
);

const stateAnchor = `        self.last_braking_foot_shift = 0.0\n`;
source = replaceOnce(
  source,
  stateAnchor,
  `        self.braking_landing_capture_state = "idle"\n        self.braking_landing_capture_pair = (-1, -1)\n        self.braking_landing_capture_started_at = 0.0\n        self.braking_landing_capture_contact_dwell_seconds = 0.0\n        self.braking_landing_capture_target_shift = np.zeros(\n            (4, 3), dtype=np.float64\n        )\n        self.braking_landing_capture_applied_shift = np.zeros(\n            (4, 3), dtype=np.float64\n        )\n        self.last_braking_landing_capture_planar_error = np.zeros(\n            2, dtype=np.float64\n        )\n        self.last_braking_landing_capture_yaw_error = 0.0\n        self.last_braking_landing_capture_contacts = np.zeros(\n            4, dtype=bool\n        )\n        self.last_braking_landing_capture_trigger_reason = "none"\n        self.last_braking_landing_capture_release_reason = "none"\n        self.last_braking_landing_capture_elapsed_seconds = 0.0\n${stateAnchor}`,
  "braking landing-capture state",
);

const methodAnchor = `    def _recovery_foot_placement(\n`;
const methods = `    def _select_braking_landing_pair(\n        self, predicted_phase: float\n    ) -> tuple[int, int]:\n        pairs = ((0, 3), (1, 2))\n        candidates = []\n        for pair in pairs:\n            cycle_fraction = float(\n                np.mod(\n                    predicted_phase + self.phase_offsets[pair[0]],\n                    2.0 * np.pi,\n                )\n                / (2.0 * np.pi)\n            )\n            swing = cycle_fraction >= self.duty_factor\n            touchdown_distance = (1.0 - cycle_fraction) % 1.0\n            candidates.append((not swing, touchdown_distance, pair))\n        return min(candidates, key=lambda item: item[:2])[2]\n\n    @staticmethod\n    def _bounded_planar_vector(\n        value: np.ndarray, maximum_norm: float\n    ) -> np.ndarray:\n        norm = float(np.linalg.norm(value))\n        if norm <= maximum_norm or norm <= 1e-12:\n            return value\n        return value * (maximum_norm / norm)\n\n    def _update_braking_landing_capture(\n        self,\n        observation,\n        time_seconds: float,\n        delta_seconds: float,\n        predicted_phase: float,\n    ) -> None:\n        transition_trigger = bool(\n            self.flight_contact_mode == "flight"\n            and self.flight_contact_mode_pending == "grounded"\n            and self.last_flight_transition_constraint == "braking"\n        )\n        if (\n            self.braking_landing_capture_state == "idle"\n            and transition_trigger\n        ):\n            self.braking_landing_capture_state = "tracking-flight"\n            self.braking_landing_capture_pair = (\n                self._select_braking_landing_pair(predicted_phase)\n            )\n            self.braking_landing_capture_started_at = float(time_seconds)\n            self.braking_landing_capture_contact_dwell_seconds = 0.0\n            self.braking_landing_capture_target_shift[:] = 0.0\n            self.braking_landing_capture_applied_shift[:] = 0.0\n            self.last_braking_landing_capture_trigger_reason = (\n                "flight-to-ground-braking-request"\n            )\n            self.last_braking_landing_capture_release_reason = "none"\n\n        measured_contacts = (\n            np.asarray(\n                observation["foot-contact-force"], dtype=np.float64\n            )\n            >= self.contact_threshold\n        )\n        self.last_braking_landing_capture_contacts = (\n            measured_contacts.copy()\n        )\n        if self.braking_landing_capture_state == "idle":\n            self.last_braking_landing_capture_elapsed_seconds = 0.0\n            return\n\n        elapsed = max(\n            0.0,\n            float(time_seconds)\n            - self.braking_landing_capture_started_at,\n        )\n        self.last_braking_landing_capture_elapsed_seconds = elapsed\n        pair = self.braking_landing_capture_pair\n        if self.braking_landing_capture_state == "tracking-flight":\n            command = np.asarray(\n                observation["motion-command"], dtype=np.float64\n            )\n            orientation = np.asarray(\n                observation["base-orientation"], dtype=np.float64\n            )\n            base_velocity = np.asarray(\n                observation["base-velocity"], dtype=np.float64\n            )\n            yaw = quaternion_yaw(orientation)\n            world_to_body = np.asarray(\n                [\n                    [np.cos(yaw), np.sin(yaw)],\n                    [-np.sin(yaw), np.cos(yaw)],\n                ],\n                dtype=np.float64,\n            )\n            body_target = world_to_body @ command[:2]\n            body_velocity = world_to_body @ base_velocity[:2]\n            planar_error = body_velocity - body_target\n            yaw_error = float(base_velocity[5] - command[2])\n            self.last_braking_landing_capture_planar_error = (\n                planar_error.copy()\n            )\n            self.last_braking_landing_capture_yaw_error = yaw_error\n            planar_shift = self._bounded_planar_vector(\n                self.braking_landing_capture_time * planar_error,\n                self.braking_landing_capture_maximum_planar_shift,\n            )\n            target = np.zeros((4, 3), dtype=np.float64)\n            for leg in pair:\n                body_foot = (\n                    self.hip_mounts[leg, :2]\n                    + self.nominal_home_feet[leg, :2]\n                )\n                yaw_shift = (\n                    self.braking_landing_capture_time\n                    * yaw_error\n                    * np.asarray(\n                        [-body_foot[1], body_foot[0]],\n                        dtype=np.float64,\n                    )\n                )\n                yaw_shift = self._bounded_planar_vector(\n                    yaw_shift,\n                    self.braking_landing_capture_maximum_yaw_shift,\n                )\n                target[leg, :2] = self._bounded_planar_vector(\n                    planar_shift + yaw_shift,\n                    self.braking_landing_capture_maximum_planar_shift,\n                )\n            self.braking_landing_capture_target_shift = target\n            if self.flight_contact_mode == "grounded":\n                self.braking_landing_capture_state = "touchdown-hold"\n\n        selected_contacts = bool(\n            pair[0] >= 0\n            and pair[1] >= 0\n            and measured_contacts[pair[0]]\n            and measured_contacts[pair[1]]\n        )\n        if selected_contacts:\n            self.braking_landing_capture_contact_dwell_seconds += (\n                delta_seconds\n            )\n        else:\n            self.braking_landing_capture_contact_dwell_seconds = 0.0\n\n        if (\n            self.braking_landing_capture_state == "touchdown-hold"\n            and self.braking_landing_capture_contact_dwell_seconds\n            >= self.braking_landing_capture_contact_dwell\n            and self.last_flight_authority\n            <= self.braking_landing_capture_authority_release\n        ):\n            self.braking_landing_capture_state = "releasing"\n            self.braking_landing_capture_target_shift[:] = 0.0\n            self.last_braking_landing_capture_release_reason = (\n                "measured-pair-dwell-and-ground-authority"\n            )\n        elif elapsed >= self.braking_landing_capture_maximum_active:\n            self.braking_landing_capture_state = "releasing"\n            self.braking_landing_capture_target_shift[:] = 0.0\n            self.last_braking_landing_capture_release_reason = (\n                "bounded-safety-timeout"\n            )\n\n        shift_rate = (\n            self.braking_landing_capture_release_rate\n            if self.braking_landing_capture_state == "releasing"\n            else self.braking_landing_capture_shift_rate\n        )\n        maximum_delta = shift_rate * max(delta_seconds, 0.0)\n        self.braking_landing_capture_applied_shift += np.clip(\n            self.braking_landing_capture_target_shift\n            - self.braking_landing_capture_applied_shift,\n            -maximum_delta,\n            maximum_delta,\n        )\n        if (\n            self.braking_landing_capture_state == "releasing"\n            and float(\n                np.max(\n                    np.abs(\n                        self.braking_landing_capture_applied_shift\n                    )\n                )\n            )\n            <= 1e-6\n        ):\n            self.braking_landing_capture_applied_shift[:] = 0.0\n            self.braking_landing_capture_state = "idle"\n            self.braking_landing_capture_pair = (-1, -1)\n\n`;
source = replaceOnce(
  source,
  methodAnchor,
  `${methods}${methodAnchor}`,
  "braking landing-capture method",
);

const observationAnchor = `        measured_foot_forces = np.asarray(\n            observation["foot-contact-force"], dtype=np.float64\n        )\n`;
source = replaceOnce(
  source,
  observationAnchor,
  `${observationAnchor}        self._update_braking_landing_capture(\n            observation,\n            time_seconds,\n            delta_seconds,\n            predicted_phase,\n        )\n`,
  "braking landing-capture update",
);

const homeAnchor = `        adjusted_home_feet += self.support_aware_impact_shift\n`;
source = replaceOnce(
  source,
  homeAnchor,
  `${homeAnchor}        adjusted_home_feet += (\n            self.braking_landing_capture_applied_shift\n        )\n`,
  "braking landing-capture foot target",
);

const superAnchor = `        nominal_home = self.home\n        self.home = adjusted_home\n        self.home_feet = adjusted_home_feet\n        try:\n            raw_action = super().act(observation, time_seconds)\n        finally:\n            self.home = nominal_home\n            self.home_feet = self.nominal_home_feet\n`;
const superReplacement = `        nominal_home = self.home\n        nominal_sagittal_shift = self.locomotion_sagittal_foot_shift\n        nominal_lateral_shift = self.locomotion_lateral_foot_shift\n        capture_active = bool(\n            self.braking_landing_capture_state != "idle"\n            or float(\n                np.max(\n                    np.abs(\n                        self.braking_landing_capture_applied_shift\n                    )\n                )\n            )\n            > 1e-9\n        )\n        if capture_active:\n            self.locomotion_sagittal_foot_shift = 0.0\n            self.locomotion_lateral_foot_shift = 0.0\n        self.home = adjusted_home\n        self.home_feet = adjusted_home_feet\n        try:\n            raw_action = super().act(observation, time_seconds)\n        finally:\n            self.home = nominal_home\n            self.home_feet = self.nominal_home_feet\n            self.locomotion_sagittal_foot_shift = nominal_sagittal_shift\n            self.locomotion_lateral_foot_shift = nominal_lateral_shift\n`;
source = replaceOnce(
  source,
  superAnchor,
  superReplacement,
  "capture-owned global foot-shift handoff",
);

const telemetryAnchor = `            "locomotionBrakingFootShiftM": self.last_braking_foot_shift,\n`;
const telemetry = `${telemetryAnchor}            "locomotionBrakingLandingCaptureName": (\n                self.braking_landing_capture_name\n            ),\n            "locomotionBrakingLandingCaptureState": (\n                self.braking_landing_capture_state\n            ),\n            "locomotionBrakingLandingCaptureActive": (\n                self.braking_landing_capture_state != "idle"\n            ),\n            "locomotionBrakingLandingCapturePair": [\n                self.leg_names[leg]\n                for leg in self.braking_landing_capture_pair\n                if leg >= 0\n            ],\n            "locomotionBrakingLandingCaptureTriggerReason": (\n                self.last_braking_landing_capture_trigger_reason\n            ),\n            "locomotionBrakingLandingCaptureReleaseReason": (\n                self.last_braking_landing_capture_release_reason\n            ),\n            "locomotionBrakingLandingCaptureTimeSeconds": (\n                self.braking_landing_capture_time\n            ),\n            "locomotionBrakingLandingCapturePlanarErrorMps": (\n                self.last_braking_landing_capture_planar_error.tolist()\n            ),\n            "locomotionBrakingLandingCaptureYawErrorRadPerSec": (\n                self.last_braking_landing_capture_yaw_error\n            ),\n            "locomotionBrakingLandingCaptureTargetShiftM": (\n                self.braking_landing_capture_target_shift.tolist()\n            ),\n            "locomotionBrakingLandingCaptureAppliedShiftM": (\n                self.braking_landing_capture_applied_shift.tolist()\n            ),\n            "locomotionBrakingLandingCaptureMeasuredContacts": (\n                self.last_braking_landing_capture_contacts.tolist()\n            ),\n            "locomotionBrakingLandingCaptureContactDwellSeconds": (\n                self.braking_landing_capture_contact_dwell_seconds\n            ),\n            "locomotionBrakingLandingCaptureElapsedSeconds": (\n                self.last_braking_landing_capture_elapsed_seconds\n            ),\n`;
source = replaceOnce(
  source,
  telemetryAnchor,
  telemetry,
  "braking landing-capture telemetry",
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
    `Braking landing-capture source failed to compile: ${compileErr || compileOut}`,
  );
}

for (const required of [
  "_select_braking_landing_pair",
  "measured-pair-dwell-and-ground-authority",
  "braking_landing_capture_applied_shift",
  "locomotionBrakingLandingCapturePair",
]) {
  if (!source.includes(required)) {
    throw new Error(`Braking landing-capture source probe missed ${required}`);
  }
}
if (
  !source.includes("pairs = ((0, 3), (1, 2))")
  || !source.includes("for leg in pair")
  || !source.includes("measured_contacts[pair[0]]")
  || !source.includes("measured_contacts[pair[1]]")
) {
  throw new Error("Complete measured diagonal-pair source probe failed");
}

process.stdout.write(JSON.stringify({
  strategy: "phase-coherent-diagonal-braking-landing-capture",
  hypothesis:
    "The remaining settling failure is caused by an unowned flight-to-ground momentum handoff: a Program-selected diagonal capture step should arrest planar and yaw momentum without changing gait phase or contact authority.",
  expectedEffect:
    "Retain the two measured flight phases and sub-1.6-second impact recovery while bringing the first fast-to-medium planar settling time below 1.5 seconds with no protected regression.",
}));
