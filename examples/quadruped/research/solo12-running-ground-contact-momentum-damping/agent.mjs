import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-ground-contact-momentum-damping") {
  throw new Error("This researcher only accepts the ground momentum-damping Lab");
}
const completedHistory = (Array.isArray(request.history) ? request.history : [])
  .filter(
    (entry) =>
      entry?.verdict !== "CRASH"
      && entry?.proposal?.strategy
        === "measured-three-contact-planar-wbc-momentum-residual-v3",
  );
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
controller.config.locomotionGovernor.brakingGroundMomentumDamping = {
  name: "measured-three-contact-planar-wbc-residual-v1",
  minimumMeasuredContacts: 3,
  contactDwellSeconds: 0.012,
  maximumFlightAuthority: 0.15,
  accelerationTimeConstantSeconds: 0.12,
  maximumPlanarAccelerationMps2: 1.5,
  releaseErrorMps: 0.035,
  releaseDwellSeconds: 0.08,
  maximumActiveSeconds: 0.9,
};
await writeFile(controllerPath, `${JSON.stringify(controller, null, 2)}\n`);

const basePath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.py",
);
let base = await readFile(basePath, "utf8");
const accelerationAnchor = `        desired_acceleration[self.base_dofs[:2]] = (\n            self.base_velocity_kp\n            * (body_planar_command - base_velocity[:2])\n        )\n`;
base = replaceOnce(
  base,
  accelerationAnchor,
  `${accelerationAnchor}        desired_acceleration[self.base_dofs[:2]] += np.asarray(\n            getattr(\n                self,\n                "inverse_dynamics_planar_acceleration_residual",\n                np.zeros(2, dtype=np.float64),\n            ),\n            dtype=np.float64,\n        ).reshape(2)\n`,
  "planar acceleration residual",
);
await writeFile(basePath, base);

const trajectoryPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/trajectory_trot.py",
);
let source = await readFile(trajectoryPath, "utf8");

const configAnchor = `        self.recovery_continuous_load_minimum_torque_scale = float(\n            continuous_load["minimumLandingTorqueScale"]\n        )\n`;
source = replaceOnce(
  source,
  configAnchor,
  `${configAnchor}        ground_damping = governor["brakingGroundMomentumDamping"]\n        self.ground_damping_name = str(ground_damping["name"])\n        self.ground_damping_minimum_contacts = int(\n            ground_damping["minimumMeasuredContacts"]\n        )\n        self.ground_damping_contact_dwell = float(\n            ground_damping["contactDwellSeconds"]\n        )\n        self.ground_damping_maximum_flight_authority = float(\n            ground_damping["maximumFlightAuthority"]\n        )\n        self.ground_damping_time_constant = float(\n            ground_damping["accelerationTimeConstantSeconds"]\n        )\n        self.ground_damping_maximum_acceleration = float(\n            ground_damping["maximumPlanarAccelerationMps2"]\n        )\n        self.ground_damping_release_error = float(\n            ground_damping["releaseErrorMps"]\n        )\n        self.ground_damping_release_dwell = float(\n            ground_damping["releaseDwellSeconds"]\n        )\n        self.ground_damping_maximum_active = float(\n            ground_damping["maximumActiveSeconds"]\n        )\n`,
  "ground momentum-damping configuration",
);

const validationAnchor = `            raise RuntimeError(\n                "Continuous recovery contact-load parameters exceed bounded authority"\n            )\n`;
source = replaceOnce(
  source,
  validationAnchor,
  `${validationAnchor}        if not (\n            self.ground_damping_minimum_contacts in (3, 4)\n            and 0.005 <= self.ground_damping_contact_dwell <= 0.05\n            and 0.0 <= self.ground_damping_maximum_flight_authority <= 0.25\n            and 0.05 <= self.ground_damping_time_constant <= 0.3\n            and 0.1 <= self.ground_damping_maximum_acceleration <= 2.5\n            and 0.01 <= self.ground_damping_release_error <= 0.08\n            and 0.02 <= self.ground_damping_release_dwell <= 0.2\n            and 0.2 <= self.ground_damping_maximum_active <= 1.5\n        ):\n            raise RuntimeError(\n                "Ground momentum-damping parameters exceed bounded authority"\n            )\n`,
  "ground momentum-damping validation",
);

const stateAnchor = `        self.recovery_continuous_load_was_recovery = False\n`;
source = replaceOnce(
  source,
  stateAnchor,
  `${stateAnchor}        self.ground_damping_state = "idle"\n        self.ground_damping_started_at = 0.0\n        self.ground_damping_contact_dwell_seconds = 0.0\n        self.ground_damping_release_dwell_seconds = 0.0\n        self.inverse_dynamics_planar_acceleration_residual = np.zeros(\n            2, dtype=np.float64\n        )\n        self.last_ground_damping_measured_contacts = np.zeros(\n            4, dtype=bool\n        )\n        self.last_ground_damping_body_velocity = np.zeros(\n            2, dtype=np.float64\n        )\n        self.last_ground_damping_command = np.zeros(\n            2, dtype=np.float64\n        )\n        self.last_ground_damping_error = np.zeros(\n            2, dtype=np.float64\n        )\n        self.last_ground_damping_requested_acceleration = np.zeros(\n            2, dtype=np.float64\n        )\n        self.last_ground_damping_nominal_action = np.zeros(\n            12, dtype=np.float64\n        )\n        self.last_ground_damping_corrected_action = np.zeros(\n            12, dtype=np.float64\n        )\n        self.last_ground_damping_blend_compensation = 0.0\n        self.last_ground_damping_trigger_reason = "none"\n        self.last_ground_damping_release_reason = "none"\n        self.last_ground_damping_elapsed_seconds = 0.0\n        self.last_ground_damping_timed_out = False\n`,
  "ground momentum-damping state",
);
source = replaceOnce(
  source,
  `        self.last_ground_damping_corrected_action = np.zeros(\n            12, dtype=np.float64\n        )\n        self.last_ground_damping_blend_compensation = 0.0\n`,
  `        self.last_ground_damping_corrected_action = np.zeros(\n            12, dtype=np.float64\n        )\n        self.ground_damping_direct_action_residual = np.zeros(\n            12, dtype=np.float64\n        )\n        self.last_ground_damping_applied_action_residual = np.zeros(\n            12, dtype=np.float64\n        )\n        self.last_ground_damping_blend_compensation = 0.0\n`,
  "ground momentum-damping direct residual state",
);

const methodAnchor = `    def _inverse_dynamics_action(\n`;
const methods = `    @staticmethod\n    def _bounded_ground_damping_vector(\n        value: np.ndarray, maximum_norm: float\n    ) -> np.ndarray:\n        norm = float(np.linalg.norm(value))\n        if norm <= maximum_norm or norm <= 1e-12:\n            return value\n        return value * (maximum_norm / norm)\n\n    def _update_ground_momentum_damping(\n        self, observation, time_seconds: float, delta_seconds: float\n    ) -> None:\n        transition_trigger = bool(\n            self.flight_contact_mode == "flight"\n            and self.flight_contact_mode_pending == "grounded"\n            and self.last_flight_transition_constraint == "braking"\n        )\n        if self.ground_damping_state == "idle" and transition_trigger:\n            self.ground_damping_state = "waiting-contact"\n            self.ground_damping_started_at = float(time_seconds)\n            self.ground_damping_contact_dwell_seconds = 0.0\n            self.ground_damping_release_dwell_seconds = 0.0\n            self.last_ground_damping_trigger_reason = (\n                "flight-to-ground-braking-request"\n            )\n            self.last_ground_damping_release_reason = "none"\n            self.last_ground_damping_timed_out = False\n\n        measured_contacts = (\n            np.asarray(\n                observation["foot-contact-force"], dtype=np.float64\n            )\n            >= self.recovery_continuous_load_onset\n        )\n        self.last_ground_damping_measured_contacts = (\n            measured_contacts.copy()\n        )\n        command = np.asarray(\n            observation["motion-command"], dtype=np.float64\n        )\n        orientation = np.asarray(\n            observation["base-orientation"], dtype=np.float64\n        )\n        base_velocity = np.asarray(\n            observation["base-velocity"], dtype=np.float64\n        )\n        yaw = quaternion_yaw(orientation)\n        world_to_body = np.asarray(\n            [\n                [np.cos(yaw), np.sin(yaw)],\n                [-np.sin(yaw), np.cos(yaw)],\n            ],\n            dtype=np.float64,\n        )\n        body_command = world_to_body @ command[:2]\n        body_velocity = world_to_body @ base_velocity[:2]\n        error = body_velocity - body_command\n        self.last_ground_damping_command = body_command.copy()\n        self.last_ground_damping_body_velocity = body_velocity.copy()\n        self.last_ground_damping_error = error.copy()\n        self.inverse_dynamics_planar_acceleration_residual[:] = 0.0\n        self.last_ground_damping_requested_acceleration[:] = 0.0\n\n        if self.ground_damping_state == "idle":\n            self.last_ground_damping_elapsed_seconds = 0.0\n            return\n        elapsed = max(\n            0.0, float(time_seconds) - self.ground_damping_started_at\n        )\n        self.last_ground_damping_elapsed_seconds = elapsed\n        contact_ready = bool(\n            self.flight_contact_mode == "grounded"\n            and self.last_flight_authority\n            <= self.ground_damping_maximum_flight_authority\n            and int(np.count_nonzero(measured_contacts))\n            >= self.ground_damping_minimum_contacts\n        )\n        if self.ground_damping_state == "waiting-contact":\n            if contact_ready:\n                self.ground_damping_contact_dwell_seconds += delta_seconds\n            else:\n                self.ground_damping_contact_dwell_seconds = 0.0\n            if (\n                self.ground_damping_contact_dwell_seconds\n                >= self.ground_damping_contact_dwell\n            ):\n                self.ground_damping_state = "active"\n\n        if self.ground_damping_state == "active":\n            requested_acceleration = self._bounded_ground_damping_vector(\n                -error / self.ground_damping_time_constant,\n                self.ground_damping_maximum_acceleration,\n            )\n            self.inverse_dynamics_planar_acceleration_residual = (\n                requested_acceleration.copy()\n            )\n            self.last_ground_damping_requested_acceleration = (\n                requested_acceleration.copy()\n            )\n            if (\n                float(np.linalg.norm(error))\n                <= self.ground_damping_release_error\n            ):\n                self.ground_damping_release_dwell_seconds += delta_seconds\n            else:\n                self.ground_damping_release_dwell_seconds = 0.0\n            if (\n                self.ground_damping_release_dwell_seconds\n                >= self.ground_damping_release_dwell\n            ):\n                self.ground_damping_state = "idle"\n                self.inverse_dynamics_planar_acceleration_residual[:] = 0.0\n                self.last_ground_damping_release_reason = (\n                    "low-planar-error-dwell"\n                )\n\n        if elapsed >= self.ground_damping_maximum_active:\n            self.ground_damping_state = "idle"\n            self.inverse_dynamics_planar_acceleration_residual[:] = 0.0\n            self.last_ground_damping_release_reason = "bounded-safety-timeout"\n            self.last_ground_damping_timed_out = True\n\n`;
source = replaceOnce(
  source,
  methodAnchor,
  `${methods}${methodAnchor}`,
  "ground momentum-damping methods",
);

const observationAnchor = `        measured_foot_forces = np.asarray(\n            observation["foot-contact-force"], dtype=np.float64\n        )\n`;
source = replaceOnce(
  source,
  observationAnchor,
  `${observationAnchor}        self._update_ground_momentum_damping(\n            observation, time_seconds, delta_seconds\n        )\n`,
  "ground momentum-damping update",
);

const nominalSolveAnchor = `        nominal_action = super()._inverse_dynamics_action(\n            position,\n            velocity,\n            orientation,\n            base_height,\n            base_velocity,\n            body_planar_command,\n            yaw_command,\n            target,\n            target_velocity,\n            force_contacts,\n        )\n`;
const dualSolve = `        requested_planar_acceleration = (\n            self.inverse_dynamics_planar_acceleration_residual.copy()\n        )\n        self.inverse_dynamics_planar_acceleration_residual[:] = 0.0\n${nominalSolveAnchor}        self.last_ground_damping_nominal_action = (\n            np.asarray(nominal_action, dtype=np.float64).copy()\n        )\n        self.last_ground_damping_blend_compensation = 0.0\n        if (\n            self.ground_damping_state == "active"\n            and int(np.count_nonzero(self.last_ground_damping_measured_contacts))\n            >= self.ground_damping_minimum_contacts\n            and self.flight_contact_mode == "grounded"\n            and float(np.linalg.norm(requested_planar_acceleration)) > 1e-12\n        ):\n            self.inverse_dynamics_planar_acceleration_residual = (\n                requested_planar_acceleration.copy()\n            )\n            corrected_action = super()._inverse_dynamics_action(\n                position,\n                velocity,\n                orientation,\n                base_height,\n                base_velocity,\n                body_planar_command,\n                yaw_command,\n                target,\n                target_velocity,\n                force_contacts,\n            )\n            self.inverse_dynamics_planar_acceleration_residual[:] = 0.0\n            blend_compensation = 1.0 / max(\n                float(self.inverse_dynamics_blend), 1e-6\n            )\n            nominal_action = (\n                nominal_action\n                + blend_compensation\n                * (corrected_action - nominal_action)\n            )\n            self.last_ground_damping_blend_compensation = (\n                blend_compensation\n            )\n            self.last_ground_damping_corrected_action = (\n                np.asarray(corrected_action, dtype=np.float64).copy()\n            )\n        else:\n            self.last_ground_damping_corrected_action = (\n                np.asarray(nominal_action, dtype=np.float64).copy()\n            )\n`;
source = replaceOnce(
  source,
  nominalSolveAnchor,
  dualSolve,
  "ground momentum-damping dual solve",
);
source = replaceOnce(
  source,
  `            blend_compensation = 1.0 / max(\n                float(self.inverse_dynamics_blend), 1e-6\n            )\n            nominal_action = (\n                nominal_action\n                + blend_compensation\n                * (corrected_action - nominal_action)\n            )\n            self.last_ground_damping_blend_compensation = (\n                blend_compensation\n            )\n            self.last_ground_damping_corrected_action = (\n                np.asarray(corrected_action, dtype=np.float64).copy()\n            )\n        else:\n            self.last_ground_damping_corrected_action = (\n                np.asarray(nominal_action, dtype=np.float64).copy()\n            )\n`,
  `            self.ground_damping_direct_action_residual = (\n                np.asarray(corrected_action, dtype=np.float64)\n                - np.asarray(nominal_action, dtype=np.float64)\n            )\n            self.last_ground_damping_corrected_action = (\n                np.asarray(corrected_action, dtype=np.float64).copy()\n            )\n        else:\n            self.ground_damping_direct_action_residual[:] = 0.0\n            self.last_ground_damping_corrected_action = (\n                np.asarray(nominal_action, dtype=np.float64).copy()\n            )\n`,
  "post-reflex direct planar residual",
);

const torqueAnchor = `        if self.last_envelope_speed > 1e-6:\n            raw_action = (\n`;
source = replaceOnce(
  source,
  torqueAnchor,
  `        if self.ground_damping_state == "active":\n            direct_residual = np.asarray(\n                self.ground_damping_direct_action_residual,\n                dtype=np.float64,\n            ).reshape(-1)\n            raw_action = np.clip(\n                np.asarray(raw_action, dtype=np.float64).reshape(-1)\n                + direct_residual,\n                -self.maximum_torque,\n                self.maximum_torque,\n            )\n            self.last_ground_damping_applied_action_residual = (\n                direct_residual.copy()\n            )\n        else:\n            self.last_ground_damping_applied_action_residual[:] = 0.0\n        if self.last_envelope_speed > 1e-6:\n            raw_action = (\n`,
  "post-reflex planar action application",
);

const telemetryAnchor = `            "locomotionRecoveryContinuousLoadActive": (\n                self.last_recovery_continuous_load_active\n            ),\n`;
const telemetry = `${telemetryAnchor}            "locomotionGroundMomentumDampingName": (\n                self.ground_damping_name\n            ),\n            "locomotionGroundMomentumDampingState": (\n                self.ground_damping_state\n            ),\n            "locomotionGroundMomentumDampingActive": (\n                self.ground_damping_state == "active"\n            ),\n            "locomotionGroundMomentumDampingTriggerReason": (\n                self.last_ground_damping_trigger_reason\n            ),\n            "locomotionGroundMomentumDampingReleaseReason": (\n                self.last_ground_damping_release_reason\n            ),\n            "locomotionGroundMomentumDampingMeasuredContacts": (\n                self.last_ground_damping_measured_contacts.tolist()\n            ),\n            "locomotionGroundMomentumDampingMeasuredContactCount": int(\n                np.count_nonzero(\n                    self.last_ground_damping_measured_contacts\n                )\n            ),\n            "locomotionGroundMomentumDampingContactDwellSeconds": (\n                self.ground_damping_contact_dwell_seconds\n            ),\n            "locomotionGroundMomentumDampingCommandMps": (\n                self.last_ground_damping_command.tolist()\n            ),\n            "locomotionGroundMomentumDampingBodyVelocityMps": (\n                self.last_ground_damping_body_velocity.tolist()\n            ),\n            "locomotionGroundMomentumDampingErrorMps": (\n                self.last_ground_damping_error.tolist()\n            ),\n            "locomotionGroundMomentumDampingRequestedAccelerationMps2": (\n                self.last_ground_damping_requested_acceleration.tolist()\n            ),\n            "locomotionGroundMomentumDampingNominalInverseDynamicsAction": (\n                self.last_ground_damping_nominal_action.tolist()\n            ),\n            "locomotionGroundMomentumDampingCorrectedInverseDynamicsAction": (\n                self.last_ground_damping_corrected_action.tolist()\n            ),\n            "locomotionGroundMomentumDampingBlendCompensation": (\n                self.last_ground_damping_blend_compensation\n            ),\n            "locomotionGroundMomentumDampingElapsedSeconds": (\n                self.last_ground_damping_elapsed_seconds\n            ),\n            "locomotionGroundMomentumDampingTimedOut": (\n                self.last_ground_damping_timed_out\n            ),\n`;
source = replaceOnce(
  source,
  telemetryAnchor,
  telemetry,
  "ground momentum-damping telemetry",
);
source = replaceOnce(
  source,
  `            "locomotionGroundMomentumDampingBlendCompensation": (\n                self.last_ground_damping_blend_compensation\n            ),\n`,
  `            "locomotionGroundMomentumDampingBlendCompensation": (\n                self.last_ground_damping_blend_compensation\n            ),\n            "locomotionGroundMomentumDampingDirectActionResidualNm": (\n                self.ground_damping_direct_action_residual.tolist()\n            ),\n            "locomotionGroundMomentumDampingAppliedActionResidualNm": (\n                self.last_ground_damping_applied_action_residual.tolist()\n            ),\n`,
  "ground momentum-damping direct residual telemetry",
);

await writeFile(trajectoryPath, source);

for (const sourcePath of [basePath, trajectoryPath]) {
  const compile = Bun.spawn(
    ["python3", "-m", "py_compile", sourcePath],
    { cwd: request.workspace, stdout: "pipe", stderr: "pipe" },
  );
  const [compileCode, compileOut, compileErr] = await Promise.all([
    compile.exited,
    new Response(compile.stdout).text(),
    new Response(compile.stderr).text(),
  ]);
  if (compileCode !== 0) {
    throw new Error(
      `Ground momentum-damping source failed to compile: ${compileErr || compileOut}`,
    );
  }
}

for (const required of [
  "ground_damping_minimum_contacts in (3, 4)",
  "self.flight_contact_mode == \"grounded\"",
  "np.count_nonzero(measured_contacts)",
  "inverse_dynamics_planar_acceleration_residual[:] = 0.0",
  "requested_planar_acceleration.copy()",
  "np.asarray(corrected_action, dtype=np.float64)",
  "raw_action = np.clip(",
  "ground_damping_direct_action_residual",
  "locomotionGroundMomentumDampingMeasuredContactCount",
]) {
  if (!source.includes(required)) {
    throw new Error(`Ground momentum-damping source probe missed ${required}`);
  }
}
if (!base.includes("inverse_dynamics_planar_acceleration_residual")) {
  throw new Error("Base planar acceleration residual source probe failed");
}
const residualCaptureIndex = source.indexOf(
  "requested_planar_acceleration = (",
);
const residualZeroIndex = source.indexOf(
  "self.inverse_dynamics_planar_acceleration_residual[:] = 0.0",
  residualCaptureIndex,
);
const nominalSolveIndex = source.indexOf(
  "nominal_action = super()._inverse_dynamics_action(",
  residualZeroIndex,
);
const residualRestoreIndex = source.indexOf(
  "self.inverse_dynamics_planar_acceleration_residual = (",
  nominalSolveIndex,
);
const correctedSolveIndex = source.indexOf(
  "corrected_action = super()._inverse_dynamics_action(",
  residualRestoreIndex,
);
if (!(
  residualCaptureIndex >= 0
  && residualCaptureIndex < residualZeroIndex
  && residualZeroIndex < nominalSolveIndex
  && nominalSolveIndex < residualRestoreIndex
  && residualRestoreIndex < correctedSolveIndex
)) {
  throw new Error(
    "Nominal-zero/corrected-residual dual-solve ordering probe failed",
  );
}

process.stdout.write(JSON.stringify({
  strategy: "measured-three-contact-planar-wbc-momentum-residual-v3",
  hypothesis:
    "The remaining braking failure is an underdamped post-touchdown centroidal mode; a finite Program-owned planar contact-force residual should dissipate it without changing gait placement or non-planar WBC tasks.",
  expectedEffect:
    "Retain two measured flight phases and sub-1.6-second impact recovery while reducing every enforced planar settling transition below 1.5 seconds without path-efficiency or protected-gate regression.",
}));
