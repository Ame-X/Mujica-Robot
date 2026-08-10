import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-command-residual-policy") {
  throw new Error(
    "This researcher only accepts the Solo12 command residual Policy Lab",
  );
}

const tried = new Set(
  (Array.isArray(request.history) ? request.history : [])
    .map((entry) => entry?.proposal?.strategy)
    .filter((value) => typeof value === "string"),
);
const candidates = [
  {
    strategy: "checkpoint-selected-hybrid-residual-262144",
    totalSteps: 262144,
    rolloutSteps: 2048,
    epochs: 4,
    minibatchSize: 256,
    residualScale: 0.5,
    residualPenalty: 0.02,
    learningRate: 0.00025,
    entropyCoefficient: 0.003,
    initialLogStd: -1.2,
    hiddenSizes: [128, 128],
    commandProgress: 10,
    velocityTracking: 4,
    stopStability: 3,
    checkpointEverySteps: 32768,
    checkpointMinimumSteps: 32768,
    checkpointProbesPerScenario: 1,
    hypothesis:
      "The previous high-authority actor intervened materially but the final PPO weights regressed below the Program prior. Deterministic mixed-curriculum probes can recover an earlier checkpoint only when it improves absolute directed progress and path efficiency without introducing falls, cross-track error, excessive tilt, or more than 25% motion-quality regression.",
    expectedEffect:
      "Publish the best validation-safe checkpoint rather than the last update. If no learned checkpoint dominates the zero-residual Program baseline, restore step 0 and terminate this residual family instead of escalating torque authority.",
  },
  {
    strategy: "command-mixture-experts-hybrid-residual-393216",
    totalSteps: 393216,
    rolloutSteps: 4096,
    epochs: 4,
    minibatchSize: 512,
    residualScale: 0.5,
    residualPenalty: 0.02,
    learningRate: 0.00025,
    entropyCoefficient: 0.003,
    initialLogStd: -1.2,
    hiddenSizes: [96, 96],
    commandProgress: 10,
    velocityTracking: 4,
    stopStability: 3,
    checkpointEverySteps: 65536,
    checkpointMinimumSteps: 65536,
    checkpointProbesPerScenario: 1,
    commandMixture: true,
    hypothesis:
      "The shared actor improved mean curriculum progress while repeatedly degrading the worst command, indicating destructive multi-skill interference rather than insufficient authority. Analytically routed forward, reverse, lateral, and yaw actor experts can learn independent residual torque fields while sharing the same critic, Program prior, physical observations, and continuous command contract.",
    expectedEffect:
      "Raise both the worst-case and mean absolute curriculum progress with no path-efficiency, cross-track, tilt, fall, or bounded motion-quality regression. Persist every intermediate expert checkpoint and restore only a validation-safe improvement over the zero-residual Program.",
  },
];
const candidate = candidates.find((item) => !tried.has(item.strategy));
if (!candidate) {
  throw new Error("The bounded Solo12 residual Policy hypotheses are exhausted");
}

const trainingPath = resolve(
  request.workspace,
  "training/solo12-command-residual.training.json",
);
const trainerPath = resolve(
  request.workspace,
  "trainers/solo12-command-residual-ppo/trainer.py",
);
const modelPath = resolve(
  request.workspace,
  "trainers/solo12-command-residual-ppo/model.py",
);
const training = JSON.parse(await readFile(trainingPath, "utf8"));
training.totalSteps = candidate.totalSteps;
training.rolloutSteps = candidate.rolloutSteps;
training.epochs = candidate.epochs;
training.minibatchSize = candidate.minibatchSize;
training.residualScale = candidate.residualScale;
training.residualPenalty = candidate.residualPenalty;
training.learningRate = candidate.learningRate;
training.entropyCoefficient = candidate.entropyCoefficient;
training.missionReward.commandProgress = candidate.commandProgress;
training.missionReward.velocityTracking = candidate.velocityTracking;
training.missionReward.stopStability = candidate.stopStability;
training.deterministicCheckpoint = {
  scope: "curriculum-suite",
  everySteps: candidate.checkpointEverySteps,
  minimumSteps: candidate.checkpointMinimumSteps,
  includeInitialProgramPolicy: true,
  probesPerScenario: candidate.checkpointProbesPerScenario,
};
await writeFile(trainingPath, `${JSON.stringify(training, null, 2)}\n`);

let trainer = await readFile(trainerPath, "utf8");
trainer = trainer.replace(
  /hidden_sizes=\[[0-9, ]+\],/,
  `hidden_sizes=[${candidate.hiddenSizes.join(", ")}],`,
);
trainer = trainer.replace(
  /initial_log_std=-[0-9.]+,/,
  `initial_log_std=${candidate.initialLogStd},`,
);
if (
  !trainer.includes(`hidden_sizes=[${candidate.hiddenSizes.join(", ")}],`)
  || !trainer.includes(`initial_log_std=${candidate.initialLogStd},`)
) {
  throw new Error("Failed to set the high-authority actor architecture");
}
if (candidate.commandMixture) {
  trainer = trainer.replace(
    /(\s+initial_log_std=-?[0-9.]+,\n)/,
    `$1        command_mixture={"commandChannel": "motion-command"},\n`,
  );
  if (!trainer.includes('command_mixture={"commandChannel": "motion-command"},')) {
    throw new Error("Failed to enable command-routed actor experts");
  }
}
await writeFile(trainerPath, trainer);

let model = await readFile(modelPath, "utf8");
model = model.replace(
  /HIDDEN_SIZES = \[[0-9, ]+\]/,
  `HIDDEN_SIZES = [${candidate.hiddenSizes.join(", ")}]`,
);
if (!model.includes(`HIDDEN_SIZES = [${candidate.hiddenSizes.join(", ")}]`)) {
  throw new Error("Failed to set the frozen actor model declaration");
}
if (candidate.commandMixture) {
  model += 'ARCHITECTURE = "command-mixture-actor-critic"\n';
}
await writeFile(modelPath, model);

process.stdout.write(JSON.stringify({
  strategy: candidate.strategy,
  hypothesis: candidate.hypothesis,
  expectedEffect: candidate.expectedEffect,
}));
