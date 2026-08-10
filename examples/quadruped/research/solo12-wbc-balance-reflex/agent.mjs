import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-wbc-balance-reflex") {
  throw new Error("This researcher only accepts the Solo12 WBC reflex Lab");
}

const tried = new Set(
  (Array.isArray(request.history) ? request.history : [])
    .map((entry) => entry?.proposal?.strategy)
    .filter((value) => typeof value === "string"),
);
const candidates = [
  {
    strategy: "disturbance-wbc-suppression-b000-relocked",
    blend: 0,
    kp: 0,
    kd: 0,
    maximumAcceleration: 1,
    hypothesis:
      "Finite-difference ablation showed that the accepted additive inverse-dynamics branch increases first-peak lateral tilt under contact disturbance. Smoothly suppressing only that branch while angular-rate or tilt evidence is active should preserve the stronger joint-space stance response.",
    expectedEffect:
      "Materially lower symmetric peak tilt and actuator demand, then restore the accepted 0.08 blend immediately after the disturbance state clears.",
  },
  {
    strategy: "disturbance-wbc-suppression-b002-relocked",
    blend: 0.02,
    kp: 0,
    kd: 0,
    maximumAcceleration: 1,
    hypothesis:
      "A small retained inverse-dynamics contribution may preserve recovery speed while removing most of the adverse lateral contact coupling.",
    expectedEffect:
      "Trade less than one millisecond of recovery for a meaningful peak-tilt reduction without changing undisturbed locomotion.",
  },
  {
    strategy: "disturbance-wbc-suppression-b004-relocked",
    blend: 0.04,
    kp: 0,
    kd: 0,
    maximumAcceleration: 1,
    hypothesis:
      "Half of the accepted additive inverse-dynamics authority may be the best compromise if full suppression regresses excursion or recovery time.",
    expectedEffect:
      "Show a monotonic peak-tilt response across the bounded authority sweep and identify the smallest safe intervention.",
  },
];

const candidate = candidates.find((item) => !tried.has(item.strategy));
if (!candidate) {
  process.stdout.write("null");
  process.exit(0);
}

const definitionPath = resolve(
  request.workspace,
  "controllers/solo12-command-crawl/controller.json",
);
const definition = JSON.parse(await readFile(definitionPath, "utf8"));
definition.config.trajectoryTrot.recoveryReflexKp = candidate.kp;
definition.config.trajectoryTrot.recoveryReflexKd = candidate.kd;
definition.config.trajectoryTrot.recoveryReflexMaximumAccelerationRadPerSec2 =
  candidate.maximumAcceleration;
definition.config.trajectoryTrot.recoveryReflexInverseDynamicsBlend =
  candidate.blend;
await writeFile(
  definitionPath,
  `${JSON.stringify(definition, null, 2)}\n`,
);

process.stdout.write(JSON.stringify({
  strategy: candidate.strategy,
  hypothesis: candidate.hypothesis,
  expectedEffect: candidate.expectedEffect,
}));
