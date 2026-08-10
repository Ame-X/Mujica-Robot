import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(
  await new Response(Bun.stdin.stream()).text(),
);
if (request.lab?.id !== "solo12-centroidal-foot-placement") {
  throw new Error(
    "This researcher only accepts the Solo12 foot-placement Lab",
  );
}

const tried = new Set(
  (Array.isArray(request.history) ? request.history : [])
    .map((entry) => entry?.proposal?.strategy)
    .filter((value) => typeof value === "string"),
);

const candidates = [
  {
    strategy: "support-foot-velocity-gain-p004",
    gain: 0.04,
    hypothesis:
      "A positive same-direction support-foot shift should create an opposing ground reaction through the planted-leg PD error before the slower tilt/rate reflex activates.",
    expectedEffect:
      "Lower symmetric lateral peak tilt with a small bounded intervention and no change during commanded locomotion.",
  },
  {
    strategy: "support-foot-velocity-gain-n004-sign-control",
    gain: -0.04,
    hypothesis:
      "The mirrored sign is a causal control: if the proposed physical interpretation is correct, shifting against measured velocity should amplify rather than absorb the first lateral tilt peak.",
    expectedEffect:
      "Establish the sign of the mechanism from symmetric left/right evidence rather than accepting a coincidental score change.",
  },
  {
    strategy: "support-foot-velocity-gain-p008",
    gain: 0.08,
    hypothesis:
      "If +0.04 s has the correct sign but is authority-limited, doubling gain should use more of the 18 mm bound during peak lateral velocity and further reduce tilt.",
    expectedEffect:
      "Material peak-tilt improvement without actuator saturation, excess excursion, relapse, or locomotion regression.",
  },
  {
    strategy: "support-foot-velocity-gain-p012",
    gain: 0.12,
    hypothesis:
      "A 0.12 s capture horizon may better match the roughly 0.19 s interval between momentum detection and first peak while the explicit shift bound prevents extreme targets.",
    expectedEffect:
      "Identify whether stronger early braking improves the complete disturbance suite or begins to over-correct.",
  },
  {
    strategy: "support-foot-velocity-gain-p016",
    gain: 0.16,
    hypothesis:
      "The upper bounded candidate tests the edge of useful capture authority and should reveal any reversal, oscillation, or actuator-demand penalty.",
    expectedEffect:
      "Either produce the best symmetric rejection or establish a clear authority ceiling for later residual learning.",
  },
  {
    strategy: "support-foot-lateral-scale-000",
    gain: 0.16,
    lateralScale: 0,
    hypothesis:
      "Ablating only lateral placement should retain the strong sagittal recovery gains while restoring the lower accepted lateral first peak.",
    expectedEffect:
      "Improve the complete suite by separating sagittal capture from the lateral channel that increased first-peak roll.",
  },
  {
    strategy: "support-foot-lateral-scale-025",
    gain: 0.16,
    lateralScale: 0.25,
    hypothesis:
      "One-quarter lateral authority may preserve some faster recovery and lower excursion without materially increasing the first roll peak.",
    expectedEffect:
      "Find a better lateral peak/recovery compromise than either zero or full lateral placement.",
  },
  {
    strategy: "support-foot-lateral-scale-050",
    gain: 0.16,
    lateralScale: 0.5,
    hypothesis:
      "Half lateral authority tests whether the observed tradeoff is smooth and whether mean-tilt gains can outweigh a bounded first-peak change.",
    expectedEffect:
      "Establish the middle of the axis-specific response curve with no protected regression.",
  },
  {
    strategy: "support-foot-lateral-scale-075",
    gain: 0.16,
    lateralScale: 0.75,
    hypothesis:
      "Three-quarter lateral authority approaches the current fast-recovery controller while leaving enough reduction to improve its first peak.",
    expectedEffect:
      "Determine whether the best aggregate controller lies near full authority or at a lower lateral scale.",
  },
];

const candidate = candidates.find(
  (item) => !tried.has(item.strategy),
);
if (!candidate) {
  process.stdout.write("null");
  process.exit(0);
}

const definitionPath = resolve(
  request.workspace,
  "controllers/solo12-command-crawl/controller.json",
);
const definition = JSON.parse(
  await readFile(definitionPath, "utf8"),
);
const teacher = definition.config.trajectoryTrot;
teacher.recoveryFootPlacementVelocityGainSeconds = candidate.gain;
teacher.recoveryFootPlacementVelocityThresholdMps = 0.01;
teacher.recoveryFootPlacementFullVelocityMps = 0.2;
teacher.recoveryFootPlacementMaximumShiftM = 0.018;
if (candidate.lateralScale !== undefined) {
  teacher.recoveryFootPlacementLateralScale = candidate.lateralScale;
}
await writeFile(
  definitionPath,
  `${JSON.stringify(definition, null, 2)}\n`,
);

process.stdout.write(JSON.stringify({
  strategy: candidate.strategy,
  hypothesis: candidate.hypothesis,
  expectedEffect: candidate.expectedEffect,
}));
