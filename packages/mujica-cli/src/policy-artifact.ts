import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  confined,
  hashDirectory,
  hashJson,
  policyActorExecutionSchema,
  sha256,
} from "@mujica/core";

const REQUIRED_POLICY_FILES = [
  "manifest.json",
  "architecture.json",
  "normalizer.json",
  "observation-contract.json",
  "action-contract.json",
  "model.pt",
] as const;

function policyObservationContract(
  architecture: any,
  physicalObservationSize: number,
) {
  const contract = architecture.policyObservation;
  if (contract === undefined) {
    return {
      contract: null,
      size: physicalObservationSize,
    };
  }
  if (
    contract === null
    || typeof contract !== "object"
    || Array.isArray(contract)
    || contract.kind !== "compiled-plus-causal-program-features-v1"
    || contract.physicalObservationSize !== physicalObservationSize
    || !Array.isArray(contract.features)
    || contract.features.length < 1
    || contract.features.length > 32
  ) {
    throw new Error("Policy Program feature contract is malformed");
  }
  const names = new Set<string>();
  let size = physicalObservationSize;
  for (const feature of contract.features) {
    if (
      feature === null
      || typeof feature !== "object"
      || Array.isArray(feature)
      || Object.keys(feature).sort().join(",")
        !== [
          "default",
          "maximum",
          "minimum",
          "name",
          "normalization",
          "sampleAgeSteps",
          "size",
          "telemetryField",
        ].sort().join(",")
      || typeof feature.name !== "string"
      || !/^[a-z0-9][a-z0-9-]*$/.test(feature.name)
      || names.has(feature.name)
      || typeof feature.telemetryField !== "string"
      || !/^[A-Za-z][A-Za-z0-9]*$/.test(feature.telemetryField)
      || !Number.isSafeInteger(feature.size)
      || feature.size < 1
      || feature.size > 64
      || !Number.isFinite(feature.minimum)
      || !Number.isFinite(feature.maximum)
      || feature.maximum < feature.minimum
      || !Array.isArray(feature.default)
      || feature.default.length !== feature.size
      || feature.default.some(
        (value: unknown) =>
          typeof value !== "number"
          || !Number.isFinite(value)
          || value < feature.minimum
          || value > feature.maximum,
      )
      || feature.sampleAgeSteps !== 1
      || !["running", "identity"].includes(feature.normalization)
    ) {
      throw new Error("Policy Program feature entry is invalid");
    }
    names.add(feature.name);
    size += feature.size;
  }
  return { contract, size };
}

export async function loadFrozenPolicyArtifact(projectDir: string, id: string) {
  const root = confined(projectDir, `policies/${id}`);
  const rootStat = await lstat(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error(`Policy '${id}' is not a real artifact directory`);
  }
  for (const name of REQUIRED_POLICY_FILES) {
    const fileStat = await lstat(join(root, name));
    if (!fileStat.isFile() || fileStat.isSymbolicLink()) {
      throw new Error(`Policy '${id}' contains an unsafe '${name}'`);
    }
  }
  const [
    manifest,
    architectureBytes,
    normalizerBytes,
    observationContract,
    actionContract,
    model,
    policyHash,
  ] = await Promise.all([
    readFile(join(root, "manifest.json"), "utf8").then(JSON.parse),
    readFile(join(root, "architecture.json")),
    readFile(join(root, "normalizer.json")),
    readFile(join(root, "observation-contract.json"), "utf8").then(JSON.parse),
    readFile(join(root, "action-contract.json"), "utf8").then(JSON.parse),
    readFile(join(root, "model.pt")),
    hashDirectory(root),
  ]);
  const architecture = JSON.parse(architectureBytes.toString("utf8"));
  const modelHash = sha256(model);
  const normalizer = JSON.parse(normalizerBytes.toString("utf8"));
  const architectureHash =
    manifest.policyArtifactHashKind === "file-bytes-v1"
      ? sha256(architectureBytes)
      : hashJson(architecture);
  const normalizerHash = sha256(normalizerBytes);
  const policyObservation = policyObservationContract(
    architecture,
    observationContract.size,
  );
  let persistedPolicyObservation: any = null;
  let persistedPolicyObservationHash: string | null = null;
  if (policyObservation.contract !== null) {
    const contractPath = join(root, "policy-observation-contract.json");
    const contractStat = await lstat(contractPath);
    if (!contractStat.isFile() || contractStat.isSymbolicLink()) {
      throw new Error(
        `Policy '${id}' contains an unsafe Policy Observation contract`,
      );
    }
    const contractBytes = await readFile(contractPath);
    persistedPolicyObservation = JSON.parse(contractBytes.toString("utf8"));
    persistedPolicyObservationHash =
      manifest.policyArtifactHashKind === "file-bytes-v1"
        ? sha256(contractBytes)
        : hashJson(persistedPolicyObservation);
  }
  const expectedActorActionSize =
    architecture.actionTransform?.kind
      === "program-controller-parameter-residual"
      && Array.isArray(architecture.actionTransform.parameters)
      ? architecture.actionTransform.parameters.length
      : actionContract.size;
  if (
    manifest.version !== 1
    || manifest.id !== id
    || manifest.modelHash !== modelHash
    || (
      manifest.policyArtifactHashKind !== undefined
      && manifest.policyArtifactHashKind !== "file-bytes-v1"
    )
    || (
      manifest.policyArtifactHashKind === "file-bytes-v1"
      && manifest.architectureHash !== architectureHash
    )
    || (
      manifest.policyArtifactHashKind === "file-bytes-v1"
      && manifest.policyObservationHash
        !== persistedPolicyObservationHash
    )
    || manifest.observationContractHash !== hashJson(observationContract)
    || (
      policyObservation.contract !== null
      && hashJson(persistedPolicyObservation)
        !== hashJson(policyObservation.contract)
    )
    || manifest.actionContractHash !== hashJson(actionContract)
    || architecture.observationSize !== policyObservation.size
    || architecture.actionSize !== expectedActorActionSize
    || (
      architecture.actorExecution !== undefined
      && !policyActorExecutionSchema.safeParse(
        architecture.actorExecution,
      ).success
    )
    || !Number.isFinite(normalizer.count)
    || !Array.isArray(normalizer.mean)
    || !Array.isArray(normalizer.variance)
    || normalizer.mean.length !== policyObservation.size
    || normalizer.variance.length !== policyObservation.size
  ) {
    throw new Error(`Policy '${id}' failed immutable artifact verification`);
  }
  const trainingRunId = String(manifest.createdByTrainingRun ?? "");
  const trainingRunRoot = confined(projectDir, `training-runs/${trainingRunId}`);
  const [trainingRun, trainingResult] = await Promise.all([
    readFile(join(trainingRunRoot, "manifest.json"), "utf8").then(JSON.parse),
    readFile(join(trainingRunRoot, "result.json"), "utf8").then(JSON.parse),
  ]);
  const trainedPolicyId = String(manifest.derivedFromPolicy ?? manifest.id);
  if (
    trainingRun.id !== trainingRunId
    || trainingRun.policyId !== trainedPolicyId
    || trainingRun.completed !== true
    || trainingResult.policyId !== trainedPolicyId
    || trainingResult.modelHash !== manifest.modelHash
  ) {
    throw new Error(`Policy '${id}' failed immutable training lineage verification`);
  }
  return {
    root,
    manifest,
    architecture,
    normalizer,
    observationContract,
    actionContract,
    policyHash,
    modelHash,
    architectureHash,
    normalizerHash,
    policyObservationContract: policyObservation.contract,
    policyObservationSize: policyObservation.size,
    trainingRunId,
  };
}

export interface FrozenPolicyCheckpoint {
  version: 1;
  kind: "diagnostic-policy-checkpoint";
  policy: string;
  policyHash: string;
  steps: number;
  modelHash: string;
  normalizerHash: string;
  evaluationHash: string;
  checkpointHash: string;
  authorityBoundary: {
    kind: "diagnostic-checkpoint";
    promotionAuthority: false;
    hardwareExecutionAuthority: false;
  };
}

interface FrozenPolicyCheckpointSource {
  checkpoint: FrozenPolicyCheckpoint;
  root: string;
  normalizer: any;
}

async function resolveFrozenPolicyCheckpointSource(
  projectDir: string,
  id: string,
  steps: number,
  loadedPolicy?: Awaited<ReturnType<typeof loadFrozenPolicyArtifact>>,
): Promise<FrozenPolicyCheckpointSource> {
  if (!Number.isSafeInteger(steps) || steps < 0) {
    throw new Error("Policy checkpoint steps must be a nonnegative safe integer");
  }
  const policy = loadedPolicy ?? await loadFrozenPolicyArtifact(projectDir, id);
  const checkpointName = String(steps).padStart(8, "0");
  const checkpointRoot = confined(
    policy.root,
    `checkpoints/${checkpointName}`,
  );
  const checkpointStat = await lstat(checkpointRoot);
  if (!checkpointStat.isDirectory() || checkpointStat.isSymbolicLink()) {
    throw new Error(
      `Policy '${id}' checkpoint ${steps} is not a real artifact directory`,
    );
  }
  const fileNames = [
    "model.pt",
    "normalizer.json",
    "evaluation.json",
  ] as const;
  for (const name of fileNames) {
    const fileStat = await lstat(join(checkpointRoot, name));
    if (!fileStat.isFile() || fileStat.isSymbolicLink()) {
      throw new Error(
        `Policy '${id}' checkpoint ${steps} contains an unsafe '${name}'`,
      );
    }
  }
  const [model, normalizerBytes, evaluationBytes] = await Promise.all([
    readFile(join(checkpointRoot, "model.pt")),
    readFile(join(checkpointRoot, "normalizer.json")),
    readFile(join(checkpointRoot, "evaluation.json")),
  ]);
  const normalizer = JSON.parse(normalizerBytes.toString("utf8"));
  const evaluation = JSON.parse(evaluationBytes.toString("utf8"));
  if (
    evaluation.version !== 1
    || evaluation.steps !== steps
    || !Number.isFinite(normalizer.count)
    || !Array.isArray(normalizer.mean)
    || !Array.isArray(normalizer.variance)
    || normalizer.mean.length !== policy.policyObservationSize
    || normalizer.variance.length !== policy.policyObservationSize
  ) {
    throw new Error(
      `Policy '${id}' checkpoint ${steps} failed immutable artifact verification`,
    );
  }
  const identity = {
    policy: id,
    policyHash: policy.policyHash,
    steps,
    modelHash: sha256(model),
    normalizerHash: sha256(normalizerBytes),
    evaluationHash: sha256(evaluationBytes),
  };
  return {
    root: checkpointRoot,
    normalizer,
    checkpoint: {
      version: 1,
      kind: "diagnostic-policy-checkpoint",
      ...identity,
      checkpointHash: hashJson(identity),
      authorityBoundary: {
        kind: "diagnostic-checkpoint",
        promotionAuthority: false,
        hardwareExecutionAuthority: false,
      },
    },
  };
}

/**
 * Resolve one immutable Training checkpoint without republishing it as the
 * Policy head. The returned selector is deliberately diagnostic-only: it may
 * create Runs, Judge evidence, and Studio views, but cannot be consumed by the
 * hardware export path.
 */
export async function loadFrozenPolicyCheckpoint(
  projectDir: string,
  id: string,
  steps: number,
): Promise<FrozenPolicyCheckpoint> {
  return (
    await resolveFrozenPolicyCheckpointSource(projectDir, id, steps)
  ).checkpoint;
}

/**
 * Resolve bytes for a new Training run. A diagnostic checkpoint may seed
 * learning, but its authority remains training-only until the child Policy is
 * frozen and judged through the ordinary promotion path.
 */
export async function loadFrozenPolicyWarmStartSource(
  projectDir: string,
  id: string,
  checkpointSteps?: number,
) {
  const policy = await loadFrozenPolicyArtifact(projectDir, id);
  if (checkpointSteps === undefined) {
    return {
      ...policy,
      policyRoot: policy.root,
      checkpoint: null,
    };
  }
  const source = await resolveFrozenPolicyCheckpointSource(
    projectDir,
    id,
    checkpointSteps,
    policy,
  );
  return {
    ...policy,
    policyRoot: policy.root,
    root: source.root,
    normalizer: source.normalizer,
    modelHash: source.checkpoint.modelHash,
    normalizerHash: source.checkpoint.normalizerHash,
    checkpoint: source.checkpoint,
  };
}
