import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-continuous-contact-load-transfer") {
  throw new Error("This researcher only accepts the continuous contact-load Lab");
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
};

const seedPatch = resolve(
  import.meta.dir,
  "../solo12-running-contact-anchor-bracket/seed.patch",
);
const seedPatchHash = new Bun.CryptoHasher("sha256")
  .update(await readFile(seedPatch))
  .digest("hex");
if (seedPatchHash !== "79d57f9c55cb466710ceb1284db6a54e53eec647d8000f1a668638114913b7b3") {
  throw new Error(`Unexpected continuous-contact seed patch hash ${seedPatchHash}`);
}
await run(["git", "apply", "--check", "-p2", seedPatch]);
await run(["git", "apply", "-p2", seedPatch]);

const replaceOnce = (source, before, after, label) => {
  const first = source.indexOf(before);
  if (first < 0 || source.indexOf(before, first + before.length) >= 0) {
    throw new Error(`Expected exactly one ${label} anchor`);
  }
  return source.slice(0, first) + after + source.slice(first + before.length);
};

const controllerJsonPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.json",
);
const controllerJson = JSON.parse(await readFile(controllerJsonPath, "utf8"));
controllerJson.config.locomotionGovernor.recoveryContinuousContactLoad = {
  name: "measured-contact-c2-shared-load-transfer-v1",
  contactOnsetNewton: 1.0,
  contactFullNewton: 8.0,
  entryRatePerSecond: 10.0,
  releaseRatePerSecond: 20.0,
  minimumLandingTorqueScale: 0.6,
};
await writeFile(controllerJsonPath, `${JSON.stringify(controllerJson, null, 2)}\n`);

const basePath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.py",
);
let base = await readFile(basePath, "utf8");
base = replaceOnce(
  base,
  "    def _project_contact_force(self, force: np.ndarray) -> np.ndarray:\n",
  "    def _project_contact_force(\n        self,\n        force: np.ndarray,\n        activation: float = 1.0,\n    ) -> np.ndarray:\n",
  "contact projection signature",
);
base = replaceOnce(
  base,
  "            self.maximum_contact_force,\n",
  "            self.maximum_contact_force\n            * float(np.clip(activation, 0.0, 1.0)),\n",
  "activation-scaled force ceiling",
);
base = replaceOnce(
  base,
  "        active_legs = np.flatnonzero(planned_contacts)\n",
  `        contact_activation = np.asarray(\n            getattr(\n                self,\n                "inverse_dynamics_contact_activation",\n                np.asarray(planned_contacts, dtype=np.float64),\n            ),\n            dtype=np.float64,\n        ).reshape(4)\n        contact_activation = np.where(\n            np.asarray(planned_contacts, dtype=bool),\n            np.clip(contact_activation, 0.0, 1.0),\n            0.0,\n        )\n        self.last_contact_force_activation = contact_activation.copy()\n        active_legs = np.flatnonzero(contact_activation > 1e-9)\n`,
  "continuous active contacts",
);
base = replaceOnce(
  base,
  "                        3 * contact_index : 3 * contact_index + 3\n                    ]\n                )\n",
  "                        3 * contact_index : 3 * contact_index + 3\n                    ],\n                    float(contact_activation[leg]),\n                )\n",
  "continuous contact projection call",
);
base = replaceOnce(
  base,
  "        self.last_contact_forces = np.zeros((4, 3), dtype=np.float64)\n",
  "        self.last_contact_forces = np.zeros((4, 3), dtype=np.float64)\n        self.last_contact_force_activation = np.ones(4, dtype=np.float64)\n",
  "contact activation reset",
);
base = replaceOnce(
  base,
  "            \"desiredContactForcesN\": self.last_contact_forces.tolist(),\n",
  "            \"desiredContactForcesN\": self.last_contact_forces.tolist(),\n            \"contactForceActivation\": (\n                self.last_contact_force_activation.tolist()\n            ),\n            \"contactForceCeilingN\": (\n                self.maximum_contact_force\n                * self.last_contact_force_activation\n            ).tolist(),\n",
  "contact activation telemetry",
);
await writeFile(basePath, base);

const trajectoryPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/trajectory_trot.py",
);
let trajectory = await readFile(trajectoryPath, "utf8");
const configAnchor = `        self.recovery_contact_wbc_entry_ramp_seconds = float(\n            recovery_contact_wbc.get("entryRampSeconds", 0.0)\n        )\n`;
trajectory = replaceOnce(
  trajectory,
  configAnchor,
  `${configAnchor}        continuous_load = governor["recoveryContinuousContactLoad"]\n        self.recovery_continuous_load_name = str(continuous_load["name"])\n        self.recovery_continuous_load_onset = float(\n            continuous_load["contactOnsetNewton"]\n        )\n        self.recovery_continuous_load_full = float(\n            continuous_load["contactFullNewton"]\n        )\n        self.recovery_continuous_load_entry_rate = float(\n            continuous_load["entryRatePerSecond"]\n        )\n        self.recovery_continuous_load_release_rate = float(\n            continuous_load["releaseRatePerSecond"]\n        )\n        self.recovery_continuous_load_minimum_torque_scale = float(\n            continuous_load["minimumLandingTorqueScale"]\n        )\n`,
  "continuous-load configuration",
);
const validationAnchor = `            raise RuntimeError(\n                "Locomotion governor recoveryMeasuredContactWbc "\n                "parameters exceed bounded authority"\n            )\n`;
trajectory = replaceOnce(
  trajectory,
  validationAnchor,
  `${validationAnchor}        if not (\n            0.5 <= self.recovery_continuous_load_onset < 4.0\n            and self.recovery_continuous_load_onset\n            < self.recovery_continuous_load_full <= 12.0\n            and 0.0 < self.recovery_continuous_load_entry_rate <= 25.0\n            and self.recovery_continuous_load_entry_rate\n            <= self.recovery_continuous_load_release_rate <= 50.0\n            and 0.2 <= self.recovery_continuous_load_minimum_torque_scale <= 1.0\n        ):\n            raise RuntimeError(\n                "Continuous recovery contact-load parameters exceed bounded authority"\n            )\n`,
  "continuous-load validation",
);
const stateAnchor = `        self.last_recovery_contact_wbc_elapsed = 0.0\n`;
trajectory = replaceOnce(
  trajectory,
  stateAnchor,
  `${stateAnchor}        self.recovery_continuous_load_activation = np.zeros(\n            4, dtype=np.float64\n        )\n        self.last_recovery_continuous_load_target = np.zeros(\n            4, dtype=np.float64\n        )\n        self.last_recovery_continuous_load_active = False\n        self.recovery_continuous_load_was_recovery = False\n`,
  "continuous-load state",
);
const activationAnchor = `        contact_activation = np.asarray(\n            [\n                self._smoothstep(\n                    (\n                        float(force)\n                        - self.support_aware_impact_contact_onset\n                    )\n                    / (\n                        self.support_aware_impact_contact_full\n                        - self.support_aware_impact_contact_onset\n                    )\n                )\n                for force in measured_foot_forces\n            ],\n            dtype=np.float64,\n        )\n`;
trajectory = replaceOnce(
  trajectory,
  activationAnchor,
  `${activationAnchor}        recovery_continuous_load_active = bool(\n            self.runtime_state.get("missionRecoveryActive", 0.0) >= 0.5\n        )\n        continuous_load_target = np.asarray(\n            [\n                self._smootherstep(\n                    (float(force) - self.recovery_continuous_load_onset)\n                    / (\n                        self.recovery_continuous_load_full\n                        - self.recovery_continuous_load_onset\n                    )\n                )\n                for force in measured_foot_forces\n            ],\n            dtype=np.float64,\n        )\n        continuous_load_target[\n            measured_foot_forces < self.recovery_continuous_load_onset\n        ] = 0.0\n        if recovery_continuous_load_active:\n            if not self.recovery_continuous_load_was_recovery:\n                self.recovery_continuous_load_activation = (\n                    continuous_load_target.copy()\n                )\n            elif delta_seconds > 0.0:\n                continuous_load_rate = np.where(\n                    continuous_load_target\n                    >= self.recovery_continuous_load_activation,\n                    self.recovery_continuous_load_entry_rate,\n                    self.recovery_continuous_load_release_rate,\n                )\n                self.recovery_continuous_load_activation += np.clip(\n                    continuous_load_target\n                    - self.recovery_continuous_load_activation,\n                    -continuous_load_rate * delta_seconds,\n                    continuous_load_rate * delta_seconds,\n                )\n        else:\n            self.recovery_continuous_load_activation[:] = 0.0\n        self.last_recovery_continuous_load_target = continuous_load_target\n        self.last_recovery_continuous_load_active = (\n            recovery_continuous_load_active\n        )\n        self.recovery_continuous_load_was_recovery = (\n            recovery_continuous_load_active\n        )\n`,
  "continuous measured contact activation",
);
const forceContactsAnchor = `        self.last_recovery_contact_wbc_source = (\n            "measured" if use_measured_contacts else "planned"\n        )\n        nominal_action = super()._inverse_dynamics_action(\n`;
trajectory = replaceOnce(
  trajectory,
  forceContactsAnchor,
  `        self.last_recovery_contact_wbc_source = (\n            "measured" if use_measured_contacts else "planned"\n        )\n        if use_measured_contacts:\n            self.inverse_dynamics_contact_activation = np.where(\n                force_contacts,\n                self.recovery_continuous_load_activation,\n                0.0,\n            )\n        else:\n            self.inverse_dynamics_contact_activation = np.asarray(\n                force_contacts, dtype=np.float64\n            )\n        nominal_action = super()._inverse_dynamics_action(\n`,
  "shared contact-force activation",
);
const torqueAnchor = `        if self.last_envelope_speed > 1e-6:\n            raw_action = (\n`;
trajectory = replaceOnce(
  trajectory,
  torqueAnchor,
  `        if self.last_recovery_continuous_load_active:\n            measured_load_legs = (\n                measured_foot_forces >= self.recovery_continuous_load_onset\n            )\n            shared_torque_scale = (\n                self.recovery_continuous_load_minimum_torque_scale\n                + (\n                    1.0\n                    - self.recovery_continuous_load_minimum_torque_scale\n                )\n                * self.recovery_continuous_load_activation\n            )\n            landing_torque_scales[measured_load_legs] = np.minimum(\n                landing_torque_scales[measured_load_legs],\n                shared_torque_scale[measured_load_legs],\n            )\n        if self.last_envelope_speed > 1e-6:\n            raw_action = (\n`,
  "shared landing torque activation",
);
const telemetryAnchor = `            "locomotionTouchdownPairSyncShiftM": (\n                self.touchdown_pair_sync_shift.tolist()\n            ),\n`;
trajectory = replaceOnce(
  trajectory,
  telemetryAnchor,
  `            "locomotionRecoveryContinuousLoadName": (\n                self.recovery_continuous_load_name\n            ),\n            "locomotionRecoveryContinuousLoadActive": (\n                self.last_recovery_continuous_load_active\n            ),\n            "locomotionRecoveryContinuousLoadTarget": (\n                self.last_recovery_continuous_load_target.tolist()\n            ),\n            "locomotionRecoveryContinuousLoadActivation": (\n                self.recovery_continuous_load_activation.tolist()\n            ),\n${telemetryAnchor}`,
  "continuous-load telemetry",
);
await writeFile(trajectoryPath, trajectory);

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
    throw new Error(`Continuous-load source failed to compile: ${compileErr || compileOut}`);
  }
}
for (const required of [
  "recovery_continuous_load_activation",
  "inverse_dynamics_contact_activation",
  "shared_torque_scale",
]) {
  if (!trajectory.includes(required)) {
    throw new Error(`Continuous-load source probe missed ${required}`);
  }
}
if (
  !base.includes("self.maximum_contact_force\n            * float(np.clip(activation, 0.0, 1.0))")
  || !base.includes("contactForceCeilingN")
) {
  throw new Error("Continuous force-ceiling source probe failed");
}
const smootherstep = (value) => {
  const x = Math.max(0, Math.min(1, value));
  return x * x * x * (x * (x * 6 - 15) + 10);
};
if (smootherstep(-1) !== 0 || smootherstep(2) !== 1 || smootherstep(0.5) !== 0.5) {
  throw new Error("Continuous-load C2 activation probe failed");
}
const rateStep = (current, requested, rate, dt) => current
  + Math.max(-rate * dt, Math.min(rate * dt, requested - current));
if (rateStep(0, 1, 10, 0.01) !== 0.1 || rateStep(1, 0, 20, 0.01) !== 0.8) {
  throw new Error("Continuous-load rate probe failed");
}

process.stdout.write(JSON.stringify({
  strategy: "shared-continuous-measured-contact-load-transfer",
  hypothesis:
    "A C2 measured-contact activation shared by force ceilings and landing torque will preserve flight while removing the boolean touchdown load step.",
  expectedEffect:
    "The prior two screens isolated an interface mismatch between position-only touchdown and boolean force authority; this changes that representation without tuning gait geometry or global WBC authority.",
}));
