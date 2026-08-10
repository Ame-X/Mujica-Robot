import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-disturbance-reflex-policy") {
  throw new Error(
    "This researcher only accepts the Solo12 disturbance reflex Policy Lab",
  );
}
const historyCount = Array.isArray(request.history)
  ? request.history.length
  : 0;
if (historyCount > 1) {
  process.stdout.write("null");
  process.exit(0);
}

const trainingPath = resolve(
  request.workspace,
  "training/solo12-disturbance-reflex.training.json",
);
const trainerPath = resolve(
  request.workspace,
  "trainers/solo12-disturbance-reflex-ppo/trainer.py",
);
const modelPath = resolve(
  request.workspace,
  "trainers/solo12-disturbance-reflex-ppo/model.py",
);

if (historyCount === 1) {
  const training = JSON.parse(await readFile(trainingPath, "utf8"));
  training.totalSteps = 131072;
  training.rolloutSteps = 2048;
  training.epochs = 4;
  training.minibatchSize = 256;
  training.learningRate = 0.00025;
  training.entropyCoefficient = 0.001;
  delete training.residualScale;
  training.residualPenalty = 0.05;
  training.missionReward.stopStability = 12;
  training.deterministicCheckpoint = {
    scope: "curriculum-suite",
    everySteps: 32768,
    minimumSteps: 32768,
    includeInitialProgramPolicy: true,
    probesPerScenario: 1,
  };
  await writeFile(
    trainingPath,
    `${JSON.stringify(training, null, 2)}\n`,
  );

  const trainer = `from mujica_runtime.training import PPOTrainer


def create_trainer():
    return PPOTrainer(
        hidden_sizes=[128, 128],
        initial_log_std=-1.0,
        action_transform={
            "kind": "program-controller-residual",
            "residualScaleByAction": [
                0.6, 0.0, 0.0,
                0.6, 0.0, 0.0,
                0.6, 0.0, 0.0,
                0.6, 0.0, 0.0,
            ],
            "residualGate": {
                "kind": "prior-telemetry-mode",
                "allowedModes": ["stand"],
                "requiredRuntimeState": {
                    "recoveryTargetSatisfied": 0,
                },
                "entryRampSeconds": 0.02,
            },
        },
        bilateral_symmetry={
            "kind": "lateral-reflection-v1",
            "policyConsistencyCoefficient": 0.1,
            "identityObservationChannels": ["base-height"],
            "observationTransforms": {
                "joint-position": {
                    "permutation": [3, 4, 5, 0, 1, 2, 9, 10, 11, 6, 7, 8],
                    "signs": [-1, 1, 1, -1, 1, 1, -1, 1, 1, -1, 1, 1],
                },
                "joint-velocity": {
                    "permutation": [3, 4, 5, 0, 1, 2, 9, 10, 11, 6, 7, 8],
                    "signs": [-1, 1, 1, -1, 1, 1, -1, 1, 1, -1, 1, 1],
                },
                "base-orientation": {
                    "permutation": [0, 1, 2, 3],
                    "signs": [1, -1, 1, -1],
                },
                "base-velocity": {
                    "permutation": [0, 1, 2, 3, 4, 5],
                    "signs": [1, -1, 1, -1, 1, -1],
                },
                "imu-angular-velocity": {
                    "permutation": [0, 1, 2],
                    "signs": [-1, 1, -1],
                },
                "imu-linear-acceleration": {
                    "permutation": [0, 1, 2],
                    "signs": [1, -1, 1],
                },
                "motion-command": {
                    "permutation": [0, 1, 2],
                    "signs": [1, -1, -1],
                },
                "foot-contact-force": {
                    "permutation": [1, 0, 3, 2],
                    "signs": [1, 1, 1, 1],
                },
            },
            "actionTransform": {
                "permutation": [3, 4, 5, 0, 1, 2, 9, 10, 11, 6, 7, 8],
                "signs": [-1, 1, 1, -1, 1, 1, -1, 1, 1, -1, 1, 1],
            },
        },
    )
`;
  await writeFile(trainerPath, trainer);
  await writeFile(
    modelPath,
    `"""Frozen architecture declaration for the Solo12 symmetric HAA reflex actor."""

HIDDEN_SIZES = [128, 128]
ACTIVATION = "tanh"
ACTION_TRANSFORM = "program-controller-residual"
ACTION_SUBSPACE = "four-haa-lateral-reflection"
`,
  );

  process.stdout.write(JSON.stringify({
    strategy: "symmetric-haa-impact-reflex-131072",
    hypothesis:
      "The unconstrained actor found a material tilt reduction but paid for it with yaw and whole-body oscillation. Restricting authority to the four hip-abduction joints and enforcing exact lateral reflection removes those cheating directions while retaining the physical lever that counters a lateral impulse.",
    expectedEffect:
      "Preserve or improve the roughly eight-percent lateral-tilt gain while returning mean velocity, yaw drift, stop path, and motion quality inside the Program-safe envelope; otherwise restore step zero and close direct torque-residual PPO for this disturbance slice.",
  }));
  process.exit(0);
}

const training = JSON.parse(await readFile(trainingPath, "utf8"));
training.totalSteps = 131072;
training.rolloutSteps = 2048;
training.epochs = 4;
training.minibatchSize = 256;
training.learningRate = 0.00025;
training.entropyCoefficient = 0.001;
training.residualScale = 0.6;
training.residualPenalty = 0.05;
training.missionReward.stopStability = 12;
training.deterministicCheckpoint = {
  scope: "curriculum-suite",
  everySteps: 32768,
  minimumSteps: 32768,
  includeInitialProgramPolicy: true,
  probesPerScenario: 1,
};
await writeFile(trainingPath, `${JSON.stringify(training, null, 2)}\n`);

let trainer = await readFile(trainerPath, "utf8");
trainer = trainer
  .replace("hidden_sizes=[64, 64]", "hidden_sizes=[128, 128]")
  .replace("initial_log_std=-3.5", "initial_log_std=-1.0")
  .replace('"residualScale": 0.1', '"residualScale": 0.6')
  .replace('"entryRampSeconds": 0.05', '"entryRampSeconds": 0.02');
if (
  !trainer.includes("hidden_sizes=[128, 128]")
  || !trainer.includes("initial_log_std=-1.0")
  || !trainer.includes('"recoveryTargetSatisfied": 0')
  || !trainer.includes('"residualScale": 0.6')
) {
  throw new Error("Failed to install the state-triggered reflex Trainer");
}
await writeFile(trainerPath, trainer);

let model = await readFile(modelPath, "utf8");
model = model.replace(
  "HIDDEN_SIZES = [64, 64]",
  "HIDDEN_SIZES = [128, 128]",
);
if (!model.includes("HIDDEN_SIZES = [128, 128]")) {
  throw new Error("Failed to freeze the disturbance reflex architecture");
}
await writeFile(modelPath, model);

process.stdout.write(JSON.stringify({
  strategy: "state-triggered-lateral-impact-reflex-131072",
  hypothesis:
    "Concentrating actor authority on the finite interval in which the Runtime recovery target is unsatisfied gives PPO a causal and dense lateral-impact correction problem while the analytic Program remains exactly authoritative in healthy standing and locomotion.",
  expectedEffect:
    "Select a checkpoint only if paired lateral-push tilt or stop-path excursion improves materially without degrading the other authored pushes, command tracking, readable locomotion, or motion quality; otherwise restore the zero-residual Program.",
}));
