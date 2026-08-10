import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-hybrid-residual-policy") {
  throw new Error(
    "This researcher only accepts the Solo12 hybrid residual Policy Lab",
  );
}
if (Array.isArray(request.history) && request.history.length > 0) {
  process.stdout.write("null");
  process.exit(0);
}

const trainingPath = resolve(
  request.workspace,
  "training/solo12-hybrid-residual.training.json",
);
const trainerPath = resolve(
  request.workspace,
  "trainers/solo12-hybrid-residual-ppo/trainer.py",
);
const modelPath = resolve(
  request.workspace,
  "trainers/solo12-hybrid-residual-ppo/model.py",
);

const training = JSON.parse(await readFile(trainingPath, "utf8"));
training.totalSteps = 131072;
training.rolloutSteps = 2048;
training.epochs = 4;
training.minibatchSize = 256;
training.learningRate = 0.0002;
training.entropyCoefficient = 0.001;
training.residualScale = 0.2;
training.residualPenalty = 0.08;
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
  .replace("initial_log_std=-3.5", "initial_log_std=-1.5")
  .replace('"residualScale": 0.1', '"residualScale": 0.2')
  .replace(
    '"allowedModes": ["locomotion"]',
    '"allowedModes": ["locomotion", "stand"]',
  )
  .replace('"entryRampSeconds": 0.25', '"entryRampSeconds": 0.05');
if (
  !trainer.includes("hidden_sizes=[128, 128]")
  || !trainer.includes("initial_log_std=-1.5")
  || !trainer.includes('"allowedModes": ["locomotion", "stand"]')
) {
  throw new Error("Failed to install the hybrid residual Trainer");
}
await writeFile(trainerPath, trainer);

let model = await readFile(modelPath, "utf8");
model = model.replace(
  "HIDDEN_SIZES = [64, 64]",
  "HIDDEN_SIZES = [128, 128]",
);
if (!model.includes("HIDDEN_SIZES = [128, 128]")) {
  throw new Error("Failed to freeze the hybrid residual architecture");
}
await writeFile(modelPath, model);

process.stdout.write(JSON.stringify({
  strategy: "trajectory-teacher-balance-residual-131072",
  hypothesis:
    "The accepted analytic teacher now solves gait topology and all locked gates, so a low-authority shared residual can focus on small state-dependent tracking and post-impact corrections. Mixed locomotion and seven standing-push conditions plus deterministic step-0 checkpoint selection make the experiment falsifiable without sacrificing the Program baseline.",
  expectedEffect:
    "Select a learned checkpoint only if it improves command progress or disturbance balance beyond the Program while preserving every primary and protected gate; otherwise restore the zero-residual Program.",
}));
