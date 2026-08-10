import { copyFile, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-trajectory-teacher") {
  throw new Error(
    "This researcher only accepts the solo12-trajectory-teacher Lab",
  );
}
if (
  request.proposalContract?.properties?.strategy?.pattern
  !== "^[a-z0-9][a-z0-9._-]*$"
) {
  throw new Error("Research request did not expose its proposal contract");
}

const tried = new Set(
  (Array.isArray(request.history) ? request.history : [])
    .map((entry) => entry?.proposal?.strategy)
    .filter((value) => typeof value === "string"),
);

const candidates = [
  {
    strategy: "diagonal-trajectory-trot-continuous-landing-1600",
    config: {
      name: "continuous-landing-1.6hz",
      frequencyHz: 1.6,
      dutyFactor: 0.62,
      swingClearanceM: 0.05,
      landingClearanceM: 0.008,
      landingFractionOfStance: 0.18,
      kpAbduction: 10,
      kpSagittal: 12,
      kdAbduction: 0.45,
      kdSagittal: 0.4,
      maximumTargetJointSpeedRadPerSec: 8,
      inverseDynamicsBlend: 0.08,
      baseVelocityKp: 14,
      baseTiltKp: 65,
      baseTiltKd: 11,
    },
    hypothesis:
      "The diagonal teacher already reaches 0.370 m with 94% path efficiency. Its first soft-landing attempt preserved 0.377 m but introduced a phase-boundary target jump and four new gates. A continuous C1 vertical envelope now approaches an 8 mm raised touchdown through swing and lowers it over 18% of stance while retaining the successful teacher gains.",
    expectedEffect:
      "Retain at least 0.30 m signed forward displacement and high path efficiency, restore the previously acceptable jerk and slew rates, and bring peak foot-contact impact below 6000 N/s without new standing, tilt, collision, saturation, or joint-margin regressions.",
  },
  {
    strategy: "diagonal-trajectory-trot-continuous-compliant-1600",
    config: {
      name: "continuous-compliant-1.6hz",
      frequencyHz: 1.6,
      dutyFactor: 0.63,
      swingClearanceM: 0.05,
      landingClearanceM: 0.012,
      landingFractionOfStance: 0.25,
      kpAbduction: 10,
      kpSagittal: 10,
      kdAbduction: 0.65,
      kdSagittal: 0.7,
      maximumTargetJointSpeedRadPerSec: 7,
      inverseDynamicsBlend: 0.06,
      baseVelocityKp: 14,
      baseTiltKp: 65,
      baseTiltKd: 11,
    },
    hypothesis:
      "If the small continuous landing envelope still crosses the impact gate, a 12 mm touchdown height, longer 25% load transfer, lower sagittal stiffness, and higher damping should absorb contact without changing the successful diagonal topology.",
    expectedEffect:
      "Pass the impact gate while preserving at least 0.25 m forward displacement; failure would route landing control to explicit torque-rate limiting or a contact-aware finite-horizon optimizer instead of faster or stiffer gait tuning.",
  },
  {
    strategy: "diagonal-trajectory-trot-torque-slew-1600",
    config: {
      name: "torque-slew-1.6hz",
      frequencyHz: 1.6,
      dutyFactor: 0.62,
      swingClearanceM: 0.05,
      landingClearanceM: 0.008,
      landingFractionOfStance: 0.18,
      kpAbduction: 10,
      kpSagittal: 12,
      kdAbduction: 0.45,
      kdSagittal: 0.4,
      maximumTargetJointSpeedRadPerSec: 8,
      maximumTorqueSlewNmPerSec: 250,
      inverseDynamicsBlend: 0.08,
      baseVelocityKp: 14,
      baseTiltKp: 65,
      baseTiltKd: 11,
    },
    hypothesis:
      "The C1 landing teacher reaches 0.403 m and passes every gate except a 7878 N/s single-foot force-rate peak. Its 5000 Nm/s peak action edge is evidence that the 500 Hz WBC can still reverse a saturated torque between adjacent updates. A 250 Nm/s actuator-side torque slew limit should remove that impulse while leaving the low 7.25 Nm/s mean slew and successful contact geometry intact.",
    expectedEffect:
      "Bring peak contact-force rate below 6000 N/s and retain at least 0.30 m forward displacement, with no new mean jerk, action-slew, saturation, standing, or joint-margin violation.",
  },
  {
    strategy: "diagonal-trot-compliant-rubber-foot-25ms",
    config: {
      name: "compliant-foot-1.6hz",
      frequencyHz: 1.6,
      dutyFactor: 0.62,
      swingClearanceM: 0.05,
      landingClearanceM: 0.008,
      landingFractionOfStance: 0.18,
      kpAbduction: 10,
      kpSagittal: 12,
      kdAbduction: 0.45,
      kdSagittal: 0.4,
      maximumTargetJointSpeedRadPerSec: 8,
      maximumTorqueSlewNmPerSec: 250,
      inverseDynamicsBlend: 0.08,
      baseVelocityKp: 14,
      baseTiltKp: 65,
      baseTiltKd: 11,
    },
    footContactTimeConstantSeconds: 0.025,
    hypothesis:
      "Torque slew limiting cut controller jerk but left the 7878 N/s force-rate peak unchanged, localizing the failure to the rigid foot-ground model. The existing spherical Solo12 foot represents a rubber end-effector but inherits the generic 12 ms collision material. Giving only the four feet a priority 25 ms contact time constant models sole compliance without changing geometry, mass, friction, or actuator authority.",
    expectedEffect:
      "Reduce the single-foot force-rate peak below 6000 N/s while retaining at least 0.30 m forward displacement, 80% path efficiency, standing stability, joint margin, and disturbance-regression behavior.",
  },
  {
    strategy: "diagonal-trot-compliant-foot-slew-150",
    config: {
      name: "compliant-foot-slew-150",
      frequencyHz: 1.6,
      dutyFactor: 0.62,
      swingClearanceM: 0.05,
      landingClearanceM: 0.008,
      landingFractionOfStance: 0.18,
      kpAbduction: 10,
      kpSagittal: 12,
      kdAbduction: 0.45,
      kdSagittal: 0.4,
      maximumTargetJointSpeedRadPerSec: 8,
      maximumTorqueSlewNmPerSec: 150,
      inverseDynamicsBlend: 0.08,
      baseVelocityKp: 14,
      baseTiltKp: 65,
      baseTiltKd: 11,
    },
    footContactTimeConstantSeconds: 0.025,
    hypothesis:
      "The compliant-foot candidate clears every primary gate and improves the Judge score by 18.64, but degraded sensing raises mean action slew to 11.43 against a limit of 8. Tightening the already effective actuator-side slew bound from 250 to 150 Nm/s directly targets that sole remaining regression while preserving the same foot material, trajectory, gains, and contact schedule.",
    expectedEffect:
      "Keep primary and foot-impact gates green, reduce degraded-case mean action slew below 8, retain at least 0.30 m forward displacement and 75% path efficiency under lateral push, and pass both protected regressions.",
  },
  {
    strategy: "diagonal-trot-filtered-estimator-50hz",
    config: {
      name: "filtered-estimator-1.6hz",
      frequencyHz: 1.6,
      dutyFactor: 0.62,
      swingClearanceM: 0.05,
      landingClearanceM: 0.008,
      landingFractionOfStance: 0.18,
      kpAbduction: 10,
      kpSagittal: 12,
      kdAbduction: 0.45,
      kdSagittal: 0.4,
      maximumTargetJointSpeedRadPerSec: 8,
      maximumTorqueSlewNmPerSec: 150,
      stateEstimatorCutoffHz: 50,
      inverseDynamicsBlend: 0.08,
      baseVelocityKp: 14,
      baseTiltKp: 65,
      baseTiltKd: 11,
    },
    footContactTimeConstantSeconds: 0.025,
    hypothesis:
      "The remaining regression occurs only when the Scenario injects observation noise, payload, lower friction, and one-step actuator delay. Tightening actuator slew from 250 to 150 Nm/s only changes degraded mean slew from 11.43 to 10.93 against the actual limit of 8, so the dominant source is noisy state entering a class named state-estimator that currently performs only a raw copy. A deterministic 50 Hz low-pass estimate of continuous kinematic channels should suppress noise amplification while preserving exact command and foot-contact transitions.",
    expectedEffect:
      "Reduce degraded mean action slew below 8 and joint jerk below 6000 while retaining primary gates, compliant-foot impact, at least 0.30 m forward displacement, and at least 75% path efficiency under lateral push.",
  },
];

const candidate = candidates.find((item) => !tried.has(item.strategy));
if (!candidate) {
  process.stdout.write("null");
  process.exit(0);
}

const controllerRoot = resolve(
  request.workspace,
  "controllers/solo12-command-crawl",
);
const templatePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "trajectory_trot.py",
);
await copyFile(templatePath, resolve(controllerRoot, "trajectory_trot.py"));

const multiratePath = resolve(controllerRoot, "multirate.py");
if (candidate.config.stateEstimatorCutoffHz !== undefined) {
  const multirateTemplatePath = resolve(
    dirname(fileURLToPath(import.meta.url)),
    "trajectory_multirate.py",
  );
  await copyFile(multirateTemplatePath, multiratePath);
} else {
  const multirate = await readFile(multiratePath, "utf8");
  const updatedMultirate = multirate
    .replace(
      "from .controller import Solo12CommandCrawlController",
      "from .trajectory_trot import Solo12TrajectoryTrotController",
    )
    .replace(
      "self.inner = Solo12CommandCrawlController(config, runtime_context)",
      "self.inner = Solo12TrajectoryTrotController(config, runtime_context)",
    );
  if (updatedMultirate === multirate) {
    throw new Error("Could not install trajectory-trot Controller");
  }
  await writeFile(multiratePath, updatedMultirate);
}

const definitionPath = resolve(controllerRoot, "controller.json");
const definition = JSON.parse(await readFile(definitionPath, "utf8"));
definition.name = `Solo12 ${candidate.config.name} trajectory teacher`;
definition.config.trajectoryTrot = candidate.config;
await writeFile(
  definitionPath,
  `${JSON.stringify(definition, null, 2)}\n`,
);

if (candidate.footContactTimeConstantSeconds !== undefined) {
  const modelPath = resolve(
    request.workspace,
    "robots/solo12-informed/model.xml",
  );
  const sourceModel = await readFile(modelPath, "utf8");
  let updatedModel = sourceModel;
  for (const leg of ["fl", "fr", "rl", "rr"]) {
    const marker = `<geom name="foot-${leg}" type="sphere"`;
    const replacement =
      `<geom name="foot-${leg}" priority="1" `
      + `solref="${candidate.footContactTimeConstantSeconds} 1" `
      + 'type="sphere"';
    updatedModel = updatedModel.replace(marker, replacement);
  }
  if (updatedModel === sourceModel) {
    throw new Error("Could not install compliant Solo12 foot contact");
  }
  await writeFile(modelPath, updatedModel);
}

process.stdout.write(JSON.stringify({
  strategy: candidate.strategy,
  hypothesis: candidate.hypothesis,
  expectedEffect: candidate.expectedEffect,
}));
