import { createReadStream } from "node:fs";
import { copyFile, link, lstat, mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import { createInterface } from "node:readline";
import { join, resolve } from "node:path";
import { assessProjectInception, atomicDirectory, compileAssembly, confined, controllerSourceIdentity, developmentReviewSchema, developmentWorkOrderSchema, hashJson, humanObservationDraftSchema, listAssemblyIds, listComponentIds, loadComponent, loadDevelopmentCharter, loadProject, researchReviewSchema, sha256, writeJson, type DevelopmentReview, type DevelopmentWorkOrder, type ResearchReview } from "@mujica/core";
import { copyStudioRendererBundle, ensureStudioRendererBundle, reactStudioHtml, studioRendererSourceHash } from "./renderer";

async function exists(path: string): Promise<boolean> {
  try { await stat(path); return true; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error; }
}

const studioSnapshotIdPattern = /^studio-[a-f0-9]{16}$/;
export const DEFAULT_STUDIO_SNAPSHOT_RETENTION = 16;
export const DEFAULT_WORKSPACE_STUDIO_SNAPSHOT_RETENTION = 8;
export const DEFAULT_REPLAY_CACHE_RETENTION = 32;
export const DEFAULT_STUDIO_CACHE_MAXIMUM_LOGICAL_BYTES = 512 * 1024 * 1024;
export const DEFAULT_WORKSPACE_STUDIO_CACHE_MAXIMUM_LOGICAL_BYTES = 512 * 1024 * 1024;
export const DEFAULT_REPLAY_CACHE_MAXIMUM_LOGICAL_BYTES = 512 * 1024 * 1024;

export async function linkDerivedTree(source: string, target: string): Promise<void> {
  const sourceStat = await lstat(source);
  if (sourceStat.isSymbolicLink()) throw new Error(`Studio cache source must not contain symbolic links: ${source}`);
  if (sourceStat.isDirectory()) {
    await mkdir(target, { recursive: true });
    for (const entry of await readdir(source, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw new Error(`Studio cache source must not contain symbolic links: ${join(source, entry.name)}`);
      await linkDerivedTree(join(source, entry.name), join(target, entry.name));
    }
    return;
  }
  if (!sourceStat.isFile()) throw new Error(`Studio cache source must contain only files and directories: ${source}`);
  try {
    await link(source, target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (!["EXDEV", "EINVAL", "EPERM", "EACCES", "ENOTSUP", "EOPNOTSUPP"].includes(code ?? "")) throw error;
    await copyFile(source, target);
  }
}

async function directoryLogicalBytes(root: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const path = join(root, entry.name);
    if (entry.isDirectory()) total += await directoryLogicalBytes(path);
    else if (entry.isFile()) total += (await stat(path)).size;
  }
  return total;
}

export type StudioCachePruneOptions = {
  keep?: number;
  dryRun?: boolean;
  preserve?: string[];
  measure?: boolean;
  maximumLogicalBytes?: number;
};

async function pruneGeneratedStudioCache(
  studioRoot: string,
  idPattern: RegExp,
  currentPointer: string,
  defaultKeep: number,
  defaultMaximumLogicalBytes: number,
  options: StudioCachePruneOptions,
) {
  const keep = options.keep ?? defaultKeep;
  if (!Number.isInteger(keep) || keep < 0) throw new Error("Studio cache retention must be a non-negative integer");
  const maximumLogicalBytes = options.maximumLogicalBytes ?? defaultMaximumLogicalBytes;
  if (!Number.isSafeInteger(maximumLogicalBytes) || maximumLogicalBytes < 0) {
    throw new Error("Studio cache byte budget must be a non-negative safe integer");
  }
  const preserve = new Set(options.preserve ?? []);
  for (const id of preserve) {
    if (!idPattern.test(id)) throw new Error(`Invalid Studio snapshot id '${id}'`);
  }
  if (!(await exists(studioRoot))) {
    return {
      studioRoot,
      dryRun: options.dryRun ?? false,
      keep,
      maximumLogicalBytes,
      beforeCount: 0,
      beforeLogicalBytes: 0,
      keptCount: 0,
      keptLogicalBytes: 0,
      removedCount: 0,
      removedLogicalBytes: 0,
      removedSample: [] as string[],
      removedSampleTruncated: 0,
      currentId: null as string | null,
      preservedIds: [] as string[],
    };
  }

  let currentId: string | null = null;
  const currentPath = join(studioRoot, currentPointer);
  if (await exists(currentPath)) {
    const current = JSON.parse(await readFile(currentPath, "utf8"));
    if (!idPattern.test(String(current.id))) throw new Error("Studio current pointer contains an invalid snapshot id");
    currentId = current.id;
    preserve.add(current.id);
  }

  const snapshots: Array<{ id: string; path: string; mtimeMs: number }> = [];
  for (const entry of await readdir(studioRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.isSymbolicLink() || !idPattern.test(entry.name)) continue;
    const path = join(studioRoot, entry.name);
    snapshots.push({ id: entry.name, path, mtimeMs: (await stat(path)).mtimeMs });
  }
  snapshots.sort((left, right) => right.mtimeMs - left.mtimeMs || right.id.localeCompare(left.id));
  const logicalBytes = new Map<string, number>();
  for (const snapshot of snapshots) {
    logicalBytes.set(snapshot.id, await directoryLogicalBytes(snapshot.path));
  }
  const kept = new Set<string>();
  let keptLogicalBytes = 0;
  for (const id of preserve) {
    const bytes = logicalBytes.get(id);
    if (bytes === undefined || kept.has(id)) continue;
    kept.add(id);
    keptLogicalBytes += bytes;
  }
  let ordinaryKept = 0;
  for (const snapshot of snapshots) {
    if (kept.has(snapshot.id)) continue;
    if (ordinaryKept >= keep) break;
    const bytes = logicalBytes.get(snapshot.id) ?? 0;
    if (keptLogicalBytes + bytes > maximumLogicalBytes) continue;
    kept.add(snapshot.id);
    keptLogicalBytes += bytes;
    ordinaryKept += 1;
  }
  const removable = snapshots.filter((snapshot) => !kept.has(snapshot.id));
  const beforeLogicalBytes = [...logicalBytes.values()].reduce((sum, bytes) => sum + bytes, 0);
  const removedLogicalBytes = removable.reduce((sum, snapshot) => sum + (logicalBytes.get(snapshot.id) ?? 0), 0);
  if (!options.dryRun) {
    for (const snapshot of removable) await rm(snapshot.path, { recursive: true, force: true });
  }
  const removedSample = removable.slice(0, 12).map((snapshot) => snapshot.id);
  return {
    studioRoot,
    dryRun: options.dryRun ?? false,
    keep,
    maximumLogicalBytes,
    beforeCount: snapshots.length,
    beforeLogicalBytes,
    keptCount: snapshots.length - removable.length,
    keptLogicalBytes,
    removedCount: removable.length,
    removedLogicalBytes,
    removedSample,
    removedSampleTruncated: Math.max(0, removable.length - removedSample.length),
    currentId,
    preservedIds: [...preserve].filter((id) => snapshots.some((snapshot) => snapshot.id === id)).sort(),
  };
}

export async function pruneStudioCache(studioRoot: string, options: StudioCachePruneOptions = {}) {
  return pruneGeneratedStudioCache(
    studioRoot,
    studioSnapshotIdPattern,
    "current.json",
    DEFAULT_STUDIO_SNAPSHOT_RETENTION,
    DEFAULT_STUDIO_CACHE_MAXIMUM_LOGICAL_BYTES,
    options,
  );
}

export async function pruneWorkspaceStudioCache(studioRoot: string, options: StudioCachePruneOptions = {}) {
  return pruneGeneratedStudioCache(
    studioRoot,
    /^workspace-studio-[a-f0-9]{16}$/,
    "current-workspace.json",
    DEFAULT_WORKSPACE_STUDIO_SNAPSHOT_RETENTION,
    DEFAULT_WORKSPACE_STUDIO_CACHE_MAXIMUM_LOGICAL_BYTES,
    options,
  );
}

export async function pruneReplayCache(replayRoot: string, options: StudioCachePruneOptions = {}) {
  return pruneGeneratedStudioCache(
    replayRoot,
    /^replay-[a-f0-9]{16}$/,
    ".no-current-replay.json",
    DEFAULT_REPLAY_CACHE_RETENTION,
    DEFAULT_REPLAY_CACHE_MAXIMUM_LOGICAL_BYTES,
    options,
  );
}

function studioOpenHtml(id: string): string {
  if (!studioSnapshotIdPattern.test(id)) throw new Error(`Invalid Studio snapshot id '${id}'`);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'">
<title>Mujica Studio</title></head><body>
<script>location.replace("./${id}/index.html"+location.hash)</script>
</body></html>`;
}

async function artifactManifests(root: string): Promise<unknown[]> {
  if (!(await exists(root))) return [];
  const entries = await readdir(root, { withFileTypes: true }); const values: Array<Record<string, any>> = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(root, entry.name, "manifest.json");
    if (entry.isDirectory() && !entry.isSymbolicLink() && await exists(path)) values.push(JSON.parse(await readFile(path, "utf8")));
  }
  return values;
}

async function currentLocalArtifact(projectRoot: string, directory: string): Promise<Record<string, any> | null> {
  const root = join(projectRoot, ".mujica", directory);
  const pointerPath = join(root, "current.json");
  if (!(await exists(pointerPath))) return null;
  const pointer = JSON.parse(await readFile(pointerPath, "utf8"));
  const artifactRoot = confined(root, String(pointer.id));
  const manifest = JSON.parse(await readFile(join(artifactRoot, "manifest.json"), "utf8"));
  const resultBytes = await readFile(join(artifactRoot, "result.json"));
  if (
    manifest.id !== pointer.id
    || manifest.completed !== true
    || manifest.resultHash !== sha256(resultBytes)
  ) throw new Error(`Current local ${directory} artifact failed integrity verification`);
  return {
    pointer,
    manifest,
    result: JSON.parse(resultBytes.toString("utf8")),
  };
}

async function policyArtifacts(projectRoot: string): Promise<Array<Record<string, any>>> {
  const root = join(projectRoot, "policies");
  if (!(await exists(root))) return [];
  const entries = await readdir(root, { withFileTypes: true });
  const values: Array<Record<string, any>> = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const directory = join(root, entry.name);
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const read = async (name: string) => JSON.parse(await readFile(join(directory, name), "utf8"));
    const manifest = await read("manifest.json");
    const architecture = await read("architecture.json");
    const training = await read("training-config.json");
    const metrics = await read("training-metrics.json");
    const actionContract = await read("action-contract.json");
    const observationContract = await read("observation-contract.json");
    const modelHash = sha256(await readFile(join(directory, "model.pt")));
    const trainingRunRoot = join(projectRoot, "training-runs", String(manifest.createdByTrainingRun));
    const trainingManifestPath = join(trainingRunRoot, "manifest.json");
    const trainingResultPath = join(trainingRunRoot, "result.json");
    const hasTrainingManifest = await exists(trainingManifestPath);
    const hasTrainingResult = await exists(trainingResultPath);
    if (hasTrainingManifest !== hasTrainingResult) throw new Error(`Policy '${entry.name}' has a partial Training lineage`);
    const trainingRun = hasTrainingManifest ? JSON.parse(await readFile(trainingManifestPath, "utf8")) : null;
    const trainingResult = hasTrainingResult ? JSON.parse(await readFile(trainingResultPath, "utf8")) : null;
    const trainedPolicyId = manifest.derivedFromPolicy ?? manifest.id;
    const domainProfilePath = join(directory, "domain-profile.json");
    const domainProfile = await exists(domainProfilePath) ? JSON.parse(await readFile(domainProfilePath, "utf8")) : null;
    const progressionPath = join(directory, "mission-progression.json");
    const progression = await exists(progressionPath) ? JSON.parse(await readFile(progressionPath, "utf8")) : null;
    if (
      entry.name !== manifest.id
      || manifest.modelHash !== modelHash
      || manifest.actionContractHash !== hashJson(actionContract)
      || manifest.observationContractHash !== hashJson(observationContract)
      || (trainingRun && (
        trainingRun.id !== manifest.createdByTrainingRun
        || trainingRun.policyId !== trainedPolicyId
        || trainingRun.completed !== true
        || trainingResult?.policyId !== trainedPolicyId
        || trainingResult?.modelHash !== manifest.modelHash
      ))
    ) throw new Error(`Policy '${entry.name}' failed immutable training lineage verification`);
    const sourceIdentityIssues = [
      ...(manifest.trainingHash !== hashJson(training) ? ["training-config-hash"] : []),
      ...(domainProfile && (
        manifest.domainProfileHash !== domainProfile.hash
        || domainProfile.hash !== hashJson({ definition: domainProfile.definition, evidenceHash: domainProfile.evidenceHash })
      ) ? ["domain-profile-hash"] : []),
      ...(progression && manifest.progressionHash !== hashJson(progression) ? ["mission-progression-hash"] : []),
    ];
    const updates = Array.isArray(metrics.updates) ? metrics.updates : [];
    const activeFractions: number[] = updates.map((item: any) => Number(item.activePolicyFraction)).filter(Number.isFinite);
    const gateScales: number[] = updates.map((item: any) => Number(item.meanResidualGateScale)).filter(Number.isFinite);
    const coverage = metrics.domainCoverage ?? {};
    const variedDomainParameters = Object.entries(coverage)
      .filter(([, bounds]: [string, any]) => Number(bounds?.minimum) !== Number(bounds?.maximum))
      .map(([name]) => name);
    values.push({
      ...manifest,
      integrity: sourceIdentityIssues.length
        ? "LEGACY-SOURCE-HASH"
        : trainingRun ? "VERIFIED" : "VERIFIED-POLICY-ONLY",
      trainingLineageAvailable: trainingRun !== null,
      sourceIdentityIssues,
      training: {
        id: training.id,
        runId: trainingRun?.id ?? manifest.createdByTrainingRun,
        seed: manifest.seed,
        budget: manifest.budget,
        totalSteps: metrics.totalSteps,
        episodes: metrics.episodes,
        finalMeanEpisodeReward: metrics.finalMeanEpisodeReward,
        elapsedSeconds: trainingResult?.elapsedSeconds ?? null,
        residualScale: training.residualScale ?? null,
        residualPenalty: training.residualPenalty ?? null,
        missionReward: training.missionReward ?? null,
        recoveryReward: training.recoveryReward ?? null,
        domainProfileId: manifest.domainProfileId ?? domainProfile?.id ?? null,
        domainCoverage: coverage,
        variedDomainParameters,
        curriculumCoverage: metrics.curriculumCoverage ?? null,
        curriculumSampling: metrics.curriculumSampling ?? training.curriculumSampling ?? "episode-probability",
        missionProgression: metrics.missionProgression ?? null,
        progressionSampling: metrics.progressionSampling ?? training.progressionSampling ?? null,
        missionPhaseCoverage: metrics.missionPhaseCoverage ?? null,
        missionOutcomeActionMode: metrics.missionOutcomeActionMode ?? null,
        missionOutcomeCoverage: metrics.missionOutcomeCoverage ?? null,
        actuatorDelayCoverage: metrics.actuatorDelayCoverage ?? null,
        lateralImpactPairAudit: metrics.lateralImpactPairAudit ?? null,
        interventionTimingCoverage: metrics.interventionTimingCoverage ?? null,
        bilateralSymmetry: metrics.bilateralSymmetry ?? architecture.bilateralSymmetry ?? null,
        deterministicMissionProbe: metrics.deterministicMissionProbe ?? null,
        deterministicCheckpointSelection: metrics.deterministicCheckpointSelection ?? null,
        warmStart: metrics.warmStart ?? null,
        programReference: metrics.programReference ?? null,
        eliteReplay: metrics.eliteReplay ?? null,
        reflexDistillation: metrics.reflexDistillation ?? null,
        activePolicyFraction: activeFractions.length ? {
          minimum: Math.min(...activeFractions),
          mean: activeFractions.reduce((sum, value) => sum + value, 0) / activeFractions.length,
          maximum: Math.max(...activeFractions),
        } : null,
        meanResidualGateScale: gateScales.length
          ? gateScales.reduce((sum, value) => sum + value, 0) / gateScales.length
          : null,
      },
      authority: architecture.actionTransform ?? null,
    });
  }
  return values;
}

export async function currentDevelopmentReview(projectDirectory: string): Promise<{ manifest: Record<string, any>; review: DevelopmentReview } | null> {
  const root = join(projectDirectory, "development-reviews");
  const currentPath = join(root, "current.json");
  if (!(await exists(currentPath))) return null;
  const current = JSON.parse(await readFile(currentPath, "utf8"));
  if (current.version !== 1 || typeof current.id !== "string" || !/^development-review-[a-f0-9]{16}$/.test(current.id)) throw new Error("Current Development Review pointer is invalid");
  const directory = join(root, current.id);
  const manifest = JSON.parse(await readFile(join(directory, "manifest.json"), "utf8"));
  const review = developmentReviewSchema.parse(JSON.parse(await readFile(join(directory, "review.json"), "utf8")));
  const reviewHash = hashJson(review);
  if (
    manifest.id !== current.id
    || manifest.reviewHash !== reviewHash
    || current.reviewHash !== reviewHash
    || review.kind !== "mujica-development-review"
    || review.project !== manifest.project
    || manifest.completed !== true
  ) throw new Error(`Development Review '${current.id}' failed integrity verification`);
  const charter = await loadDevelopmentCharter(projectDirectory);
  if (review.charterHash !== hashJson(charter)) return null;
  const assembly = await compileAssembly(projectDirectory, review.subject.assembly);
  if (
    review.subject.assemblyHash !== assembly.assemblyHash
    || review.morphologyHash !== hashJson(assembly.morphology)
  ) return null;
  const controller = await controllerSourceIdentity(projectDirectory, review.subject.controller);
  if (review.subject.controllerHash !== controller.hash || review.subject.controllerKind !== controller.definition.kind) return null;
  for (const benchmark of review.benchmarks) {
    const lockPath = join(projectDirectory, "benchmarks", `${benchmark.id}.lock.json`);
    if (!(await exists(lockPath))) return null;
    const lock = JSON.parse(await readFile(lockPath, "utf8"));
    if (lock.lockHash !== benchmark.lockHash) return null;
  }
  return { manifest, review };
}

export async function currentDevelopmentWorkOrder(projectDirectory: string, developmentReview?: Awaited<ReturnType<typeof currentDevelopmentReview>>): Promise<{ manifest: Record<string, any>; workOrder: DevelopmentWorkOrder } | null> {
  const root = join(projectDirectory, "development-work-orders");
  const currentPath = join(root, "current.json");
  if (!(await exists(currentPath))) return null;
  const current = JSON.parse(await readFile(currentPath, "utf8"));
  if (current.version !== 1 || typeof current.id !== "string" || !/^development-work-order-[a-f0-9]{16}$/.test(current.id)) throw new Error("Current Development Work Order pointer is invalid");
  const directory = join(root, current.id);
  const manifest = JSON.parse(await readFile(join(directory, "manifest.json"), "utf8"));
  const rawWorkOrder = JSON.parse(await readFile(join(directory, "work-order.json"), "utf8"));
  const workOrderHash = hashJson(rawWorkOrder);
  const workOrder = developmentWorkOrderSchema.parse(rawWorkOrder);
  if (
    manifest.id !== current.id
    || manifest.workOrderHash !== workOrderHash
    || current.workOrderHash !== workOrderHash
    || workOrder.kind !== "mujica-development-work-order"
    || workOrder.project !== manifest.project
    || manifest.completed !== true
    || current.id !== `development-work-order-${workOrderHash.slice(0, 16)}`
  ) throw new Error(`Development Work Order '${current.id}' failed integrity verification`);
  const review = developmentReview ?? await currentDevelopmentReview(projectDirectory);
  if (!review || workOrder.review.id !== review.manifest.id || workOrder.review.hash !== review.manifest.reviewHash) return null;
  return { manifest, workOrder };
}

async function humanObservationManifests(root: string): Promise<Array<Record<string, any>>> {
  if (!(await exists(root))) return [];
  const entries = await readdir(root, { withFileTypes: true });
  const values: Array<Record<string, any>> = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const directory = join(root, entry.name);
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const manifest = JSON.parse(await readFile(join(directory, "manifest.json"), "utf8"));
    const draft = humanObservationDraftSchema.parse(JSON.parse(await readFile(join(directory, "draft.json"), "utf8")));
    const context = JSON.parse(await readFile(join(directory, "context.json"), "utf8"));
    const { contextHash, ...contextBody } = context;
    const identity = {
      version: manifest.version, kind: manifest.kind, authority: manifest.authority, claimKind: manifest.claimKind,
      observer: manifest.observer, recordedAt: manifest.recordedAt, source: manifest.source, assessment: manifest.assessment,
      contextHash: manifest.contextHash, draftHash: manifest.draftHash,
    };
    if (
      contextHash !== manifest.contextHash
      || hashJson(contextBody) !== contextHash
      || hashJson(draft) !== manifest.draftHash
      || hashJson(identity) !== manifest.observationHash
      || entry.name !== manifest.id
      || manifest.id !== `observation-${manifest.observationHash.slice(0, 16)}`
      || manifest.authority !== "human"
      || manifest.claimKind !== "hypothesis"
      || manifest.completed !== true
    ) throw new Error(`Human observation '${entry.name}' failed integrity verification`);
    values.push(manifest);
  }
  return values;
}

async function definitions(root: string, suffix: string): Promise<unknown[]> {
  if (!(await exists(root))) return [];
  const entries = await readdir(root, { withFileTypes: true }); const values: unknown[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) if (entry.isFile() && entry.name.endsWith(suffix)) values.push(JSON.parse(await readFile(join(root, entry.name), "utf8")));
  return values;
}

async function candidateDefinitions(root: string): Promise<unknown[]> {
  if (!(await exists(root))) return [];
  const entries = await readdir(root, { withFileTypes: true }); const values: unknown[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(root, entry.name, "candidate.json");
    if (entry.isDirectory() && !entry.isSymbolicLink() && await exists(path)) values.push(JSON.parse(await readFile(path, "utf8")));
  }
  return values;
}

async function researchLabDefinitions(root: string): Promise<Array<Record<string, any>>> {
  if (!(await exists(root))) return [];
  const entries = await readdir(root, { withFileTypes: true }); const values: Array<Record<string, any>> = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(root, entry.name, "research.json");
    if (entry.isDirectory() && !entry.isSymbolicLink() && await exists(path)) values.push(JSON.parse(await readFile(path, "utf8")));
  }
  return values;
}

export function sortResearchSessionsChronologically<T extends Record<string, any>>(sessions: T[]): T[] {
  return sessions.sort((left, right) =>
    String(left.startedAt ?? "").localeCompare(String(right.startedAt ?? ""))
    || String(left.id ?? "").localeCompare(String(right.id ?? "")),
  );
}

async function researchSessions(root: string): Promise<Array<Record<string, any>>> {
  if (!(await exists(root))) return [];
  const labs = await readdir(root, { withFileTypes: true }); const values: Array<Record<string, any>> = [];
  for (const lab of labs.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!lab.isDirectory() || lab.isSymbolicLink()) continue;
    const sessionsRoot = join(root, lab.name, "sessions");
    if (!(await exists(sessionsRoot))) continue;
    const sessions = await readdir(sessionsRoot, { withFileTypes: true });
    for (const session of sessions.sort((a, b) => a.name.localeCompare(b.name))) {
      const sessionRoot = join(sessionsRoot, session.name); const manifestPath = join(sessionRoot, "manifest.json");
      if (!session.isDirectory() || session.isSymbolicLink() || !(await exists(manifestPath))) continue;
      const manifest = JSON.parse(await readFile(manifestPath, "utf8")); const experiments = [];
      const experimentsRoot = join(sessionRoot, "experiments");
      if (await exists(experimentsRoot)) {
        const entries = await readdir(experimentsRoot, { withFileTypes: true });
        for (const experiment of entries.sort((a, b) => a.name.localeCompare(b.name))) {
          const path = join(experimentsRoot, experiment.name, "manifest.json");
          if (experiment.isDirectory() && !experiment.isSymbolicLink() && await exists(path)) {
            const experimentRoot = join(experimentsRoot, experiment.name);
            const experimentManifest = JSON.parse(await readFile(path, "utf8"));
            let visualReview = null;
            if (experimentManifest.review?.status === "AVAILABLE") {
              const reviewPath = join(experimentRoot, "review.json");
              if (!(await exists(reviewPath))) throw new Error(`Research experiment '${experiment.name}' is missing its available Review`);
              visualReview = researchReviewSchema.parse(JSON.parse(await readFile(reviewPath, "utf8")));
              if (hashJson(visualReview) !== experimentManifest.review.reviewHash) throw new Error(`Research experiment '${experiment.name}' Review hash is invalid`);
            }
            experiments.push({ ...experimentManifest, visualReview });
          }
        }
      }
      values.push({ ...manifest, experiments });
    }
  }
  return sortResearchSessionsChronologically(values);
}

async function sampledNdjson(path: string, maximum: number): Promise<{ rows: unknown[]; total: number; stride: number }> {
  if (!(await exists(path))) return { rows: [], total: 0, stride: 1 };
  const reader = createInterface({ input: createReadStream(path, { encoding: "utf8" }), crlfDelay: Infinity });
  let rows: unknown[] = []; let total = 0; let stride = 1; let last: unknown;
  for await (const line of reader) {
    if (!line.trim()) continue;
    const value = JSON.parse(line); last = value;
    if (total % stride === 0) rows.push(value);
    total++;
    if (rows.length > maximum) { stride *= 2; rows = rows.filter((_, index) => index % 2 === 0); }
  }
  if (last !== undefined && rows.at(-1) !== last) rows.push(last);
  return { rows, total, stride };
}

async function replayMappedNdjson(
  path: string,
  replayManifest: Record<string, any> | undefined,
): Promise<
  { rows: unknown[]; total: number; stride: number }
  | { rows: unknown[]; total: number; sourceIndices: number[] }
> {
  const sourceIndices = replayManifest?.sourceFrameIndices;
  const sourceFrameCount = Number(replayManifest?.sourceFrameCount);
  if (!Array.isArray(sourceIndices)) return sampledNdjson(path, 600);
  if (
    !Number.isInteger(sourceFrameCount)
    || sourceFrameCount < 1
    || sourceIndices.length !== Number(replayManifest?.frameCount)
    || !sourceIndices.length
    || sourceIndices.some((value: unknown) => !Number.isInteger(value) || Number(value) < 0 || Number(value) >= sourceFrameCount)
    || sourceIndices.some((value: number, index: number) => index > 0 && value <= sourceIndices[index - 1]!)
  ) throw new Error("Visual replay source-frame mapping is invalid");

  const reader = createInterface({ input: createReadStream(path, { encoding: "utf8" }), crlfDelay: Infinity });
  const rows: unknown[] = [];
  let total = 0;
  let selected = 0;
  for await (const line of reader) {
    if (!line.trim()) continue;
    if (sourceIndices[selected] === total) {
      rows.push(JSON.parse(line));
      selected += 1;
    }
    total += 1;
  }
  if (total !== sourceFrameCount || selected !== sourceIndices.length) {
    throw new Error("Visual replay source-frame mapping differs from the authoritative trajectory");
  }
  return { rows, total, sourceIndices: [...sourceIndices] };
}

async function selectedRun(
  root: string,
  requested?: string,
  selectDefault = true,
  replayManifest?: Record<string, any>,
) {
  const manifests = await artifactManifests(join(root, "runs")) as Array<Record<string, unknown>>;
  if (!manifests.length || (!requested && !selectDefault)) return { summaries: manifests, selected: null };
  const id = requested ?? String(manifests.at(-1)?.id);
  if (!manifests.some((item) => item.id === id)) throw new Error(`Unknown completed run '${id}'`);
  const directory = join(root, "runs", id);
  const readOptional = async (name: string) => await exists(join(directory, name)) ? JSON.parse(await readFile(join(directory, name), "utf8")) : null;
  const compiledAssembly = await readOptional("inputs/compiled-assembly.json");
  const controller = await readOptional("inputs/controller.json");
  const task = await readOptional("inputs/task.json");
  const scenario = await readOptional("inputs/scenario.json");
  const objective = await readOptional("inputs/objective.json");
  const manifest = await readOptional("manifest.json");
  const fullTrajectoryPath = join(directory, "trajectory.ndjson");
  const migratedCompact = manifest?.storage?.replayPath !== "compact-replay.ndjson"
    && !(await exists(fullTrajectoryPath))
    && await exists(join(directory, "compact-replay.ndjson"))
    && await exists(join(directory, "compaction.json"));
  const replayRelativePath = manifest?.storage?.replayPath === "compact-replay.ndjson" || migratedCompact
    ? "compact-replay.ndjson"
    : "trajectory.ndjson";
  const trajectoryPath = join(directory, replayRelativePath);
  if (!(await exists(trajectoryPath))) {
    throw new Error(`Simulation Run '${id}' replay source '${replayRelativePath}' is missing`);
  }
  const trajectoryHash = sha256(await readFile(trajectoryPath));
  if (
    replayRelativePath === "compact-replay.ndjson"
    && manifest?.storage?.compactReplayHash !== undefined
    && manifest.storage.compactReplayHash !== trajectoryHash
  ) {
    throw new Error(`Simulation Run '${id}' compact replay hash differs from its manifest`);
  }
  if (migratedCompact) {
    const compaction = JSON.parse(
      await readFile(join(directory, "compaction.json"), "utf8"),
    );
    if (
      compaction.version !== 1
      || compaction.kind !== "mujica-run-compaction"
      || compaction.runId !== id
      || compaction.resultHash !== manifest?.resultHash
      || compaction.legacyManifestHash !== sha256(
        await readFile(join(directory, "manifest.json")),
      )
      || compaction.compactReplayHash !== trajectoryHash
    ) {
      throw new Error(`Simulation Run '${id}' legacy compaction failed integrity verification`);
    }
  }
  return {
    summaries: manifests,
    selected: {
      id, manifest, metrics: await readOptional("metrics.json"), score: await readOptional("score.json"),
      performance: await readOptional("performance.json"),
      modelHash: manifest?.modelHash ?? compiledAssembly?.modelHash ?? null,
      trajectoryHash,
      replaySource: replayRelativePath,
      subject: {
        assembly: compiledAssembly?.id ?? null,
        base: compiledAssembly?.baseId ?? null,
        controller: controller?.id ?? null,
        controllerKind: controller?.kind ?? null,
        policy: controller?.kind === "policy" ? controller.policy ?? null : null,
      },
      inputs: { task, scenario, objective },
      events: await sampledNdjson(join(directory, "events.ndjson"), 5_000),
      trajectory: await replayMappedNdjson(trajectoryPath, replayManifest),
    },
  };
}

async function hardwareCaptureSummaries(root: string): Promise<Array<Record<string, any>>> {
  if (!(await exists(root))) return [];
  const entries = await readdir(root, { withFileTypes: true });
  const captures: Array<Record<string, any>> = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const directory = join(root, entry.name);
    const manifestPath = join(directory, "manifest.json");
    const transcriptPath = join(directory, "transcript.ndjson");
    if (!entry.isDirectory() || entry.isSymbolicLink() || !(await exists(manifestPath)) || !(await exists(transcriptPath))) continue;
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const transcript = await readNdjsonWithIndices(transcriptPath);
    const interestingTypes = new Set(["lease-expired", "deadline-rejected", "stopped", "control-rejected"]);
    const interesting = transcript.find(({ row }) => interestingTypes.has(String(row?.message?.type ?? row?.type ?? "")))
      ?? transcript.find(({ row }) => row?.message?.deviceHealth?.faults?.length || row?.message?.deviceHealth?.estopEngaged === true)
      ?? [...transcript].reverse().find(({ row }) => row?.message?.type === "state")
      ?? transcript.at(-1);
    captures.push({
      ...manifest,
      transcriptLength: transcript.length,
      attentionEventIndex: interesting?.index ?? 0,
      attentionEvent: interesting?.row ?? null,
    });
  }
  return captures;
}

async function readNdjsonWithIndices(path: string): Promise<Array<{ index: number; row: Record<string, any> }>> {
  const reader = createInterface({ input: createReadStream(path, { encoding: "utf8" }), crlfDelay: Infinity });
  const rows: Array<{ index: number; row: Record<string, any> }> = [];
  for await (const line of reader) if (line.trim()) rows.push({ index: rows.length, row: JSON.parse(line) });
  return rows;
}

type ReplayInput = { path: string; manifest: Record<string, any> };
type ResearchReviewInput = { review: ResearchReview; reviewHash: string };
export type ResearchTimelineInput = {
  labId: string;
  sessionId?: string;
  experimentId?: string;
  selectedKey: string;
  entries: Array<ResearchReviewInput & {
    acceptedReplay: ReplayInput;
    candidateReplay: ReplayInput;
  }>;
};
type HardwareCaptureInput = {
  path: string;
  manifest: Record<string, any>;
  episodeId: string;
  bundle: {
    id: string;
    bundleHash: string;
    sourceKind: string;
    maximumCaptureMode: string;
    assemblyHash: string;
    modelHash: string;
    stateContractHash: string;
    stateContractAuthority: "bundle-frozen" | "derived-from-frozen-model";
  };
  replay: ReplayInput;
};
type TwinAuditInput = {
  path: string;
  manifest: Record<string, any>;
  hardwareCapture: HardwareCaptureInput;
  predictionReplay: ReplayInput;
};
type StudioSnapshotOptions = {
  run?: string;
  replay?: ReplayInput;
  compareRun?: string;
  compareReplay?: ReplayInput;
  researchReview?: ResearchReviewInput;
  researchTimeline?: ResearchTimelineInput;
  hardwareCapture?: HardwareCaptureInput;
  twinAudit?: TwinAuditInput;
  authorityCounterfactual?: Record<string, any>;
};

export type StudioWriteOptions = {
  studioRoot?: string;
};

async function validateReplayInput(replay: ReplayInput): Promise<void> {
  const root = resolve(replay.path); const rootStat = await lstat(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error("Visual replay path must be a real directory");
  const diskManifest = JSON.parse(await readFile(join(root, "manifest.json"), "utf8"));
  if (hashJson(diskManifest) !== hashJson(replay.manifest)) throw new Error("Visual replay manifest differs from the immutable cache");
  const count = Number(replay.manifest.frameCount);
  if (!Number.isInteger(count) || count < 1) throw new Error("Visual replay frame contract is invalid");
  if (replay.manifest.renderMode === "webgl-scene-v1") {
    if (replay.manifest.version !== 4 || replay.manifest.sceneScript !== "scene.js" || typeof replay.manifest.sceneHash !== "string") {
      throw new Error("Visual replay WebGL scene contract is invalid");
    }
    const scenePath = join(root, "scene.js");
    const sceneStat = await lstat(scenePath);
    if (!sceneStat.isFile() || sceneStat.isSymbolicLink()) throw new Error("Visual replay WebGL scene is missing");
    if (sha256(await readFile(scenePath)) !== replay.manifest.sceneHash) throw new Error("Visual replay WebGL scene failed integrity verification");
    return;
  }
  if (replay.manifest.framePattern !== "frames/%06d.png") throw new Error("Visual replay frame contract is invalid");
  const frameRoot = join(root, "frames"); const frameStat = await lstat(frameRoot);
  if (!frameStat.isDirectory() || frameStat.isSymbolicLink()) throw new Error("Visual replay frame path must be a real directory");
  const expected = Array.from({ length: count }, (_, index) => `${String(index).padStart(6, "0")}.png`);
  const actual = (await readdir(frameRoot, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && !entry.isSymbolicLink())
    .map((entry) => entry.name)
    .sort();
  if (hashJson(actual) !== hashJson(expected)) throw new Error("Visual replay frame cache is incomplete");
  if (!Array.isArray(replay.manifest.frameHashes) || replay.manifest.frameHashes.length !== count) throw new Error("Visual replay frame integrity record is incomplete");
  const actualHashes = await Promise.all(expected.map(async (name) => sha256(await readFile(join(frameRoot, name)))));
  if (hashJson(actualHashes) !== hashJson(replay.manifest.frameHashes)) throw new Error("Visual replay frame cache failed integrity verification");
}

function replayProjection(manifest: Record<string, any>, root: string): Record<string, any> {
  return manifest.renderMode === "webgl-scene-v1"
    ? { ...manifest, sceneScript: `${root}/scene.js` }
    : { ...manifest, frameBase: `${root}/frames` };
}

async function verifyReplayForRun(replay: ReplayInput | undefined, run: Awaited<ReturnType<typeof selectedRun>>["selected"], label: string): Promise<void> {
  if (!replay) return;
  await validateReplayInput(replay);
  if (!run) throw new Error(`A ${label} visual replay requires a selected completed Run`);
  if (replay.manifest.kind !== "mujica-simulation-replay") throw new Error(`${label} visual replay is not a simulation replay`);
  if (replay.manifest.modelHash !== run.modelHash) throw new Error(`${label} visual replay model hash does not match the selected Run`);
  if (replay.manifest.trajectoryHash !== run.trajectoryHash) throw new Error(`${label} visual replay trajectory hash does not match the selected Run`);
  if (replay.manifest.completed !== true) throw new Error(`${label} visual replay is incomplete`);
}

async function validateHardwareCaptureInput(input: HardwareCaptureInput) {
  const root = resolve(input.path);
  const rootStat = await lstat(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error("Hardware Capture path must be a real directory");
  const diskManifest = JSON.parse(await readFile(join(root, "manifest.json"), "utf8"));
  if (hashJson(diskManifest) !== hashJson(input.manifest)) throw new Error("Hardware Capture manifest differs from its verified artifact");
  if (
    typeof input.manifest.id !== "string"
    || typeof input.manifest.captureHash !== "string"
    || typeof input.manifest.bundleHash !== "string"
    || input.manifest.status !== "COMPLETED"
  ) throw new Error("Studio device replay requires a completed immutable Hardware Capture");
  const episode = input.manifest.episodes?.find((item: any) => item.id === input.episodeId);
  if (!episode || episode.completed !== true || typeof episode.path !== "string" || typeof episode.hash !== "string") {
    throw new Error(`Hardware Capture episode '${input.episodeId}' is not a completed immutable episode`);
  }
  const episodePath = confined(root, episode.path);
  const episodeStat = await lstat(episodePath);
  if (!episodeStat.isFile() || episodeStat.isSymbolicLink()) throw new Error("Hardware Capture episode path must be a real file");
  if (sha256(await readFile(episodePath)) !== episode.hash) throw new Error("Hardware Capture episode bytes changed");
  const trajectory = await sampledNdjson(episodePath, 2_000);
  if (!trajectory.total) throw new Error("Hardware Capture episode has no device telemetry");
  for (const [index, value] of trajectory.rows.entries()) {
    const row = value as Record<string, any>;
    if (
      row.episode !== episode.id
      || !Number.isFinite(Number(row.time))
      || !Number.isInteger(Number(row.step))
      || !Array.isArray(row.qpos)
      || !row.qpos.length
      || row.qpos.some((item: unknown) => !Number.isFinite(Number(item)))
      || !Array.isArray(row.qvel)
      || row.qvel.some((item: unknown) => !Number.isFinite(Number(item)))
      || !row.deviceHealth
      || !Array.isArray(row.deviceHealth.faults)
      || typeof row.deviceHealth.estopEngaged !== "boolean"
      || typeof row.deviceHealth.watchdogHealthy !== "boolean"
    ) throw new Error(`Hardware Capture episode row ${index} lacks the required device telemetry contract`);
  }
  if (
    input.bundle.bundleHash !== input.manifest.bundleHash
    || input.bundle.assemblyHash !== input.manifest.assemblyHash
    || input.bundle.modelHash !== input.manifest.modelHash
    || (typeof input.manifest.stateContractHash === "string" && input.bundle.stateContractHash !== input.manifest.stateContractHash)
  ) throw new Error("Hardware Capture and frozen Bundle identities differ");
  await validateReplayInput(input.replay);
  const replay = input.replay.manifest;
  if (
    ![3, 4].includes(replay.version)
    || replay.kind !== "mujica-hardware-capture-replay"
    || replay.completed !== true
    || replay.trajectoryHash !== episode.hash
    || replay.assemblyHash !== input.bundle.assemblyHash
    || replay.modelHash !== input.bundle.modelHash
    || replay.source?.kind !== "hardware-capture-episode"
    || replay.source.captureId !== input.manifest.id
    || replay.source.captureHash !== input.manifest.captureHash
    || replay.source.bundleId !== input.bundle.id
    || replay.source.bundleHash !== input.bundle.bundleHash
    || replay.source.episodeId !== episode.id
    || replay.source.episodeHash !== episode.hash
  ) throw new Error("Device telemetry replay differs from its immutable Capture, episode, or frozen Bundle");
  return {
    id: input.manifest.id,
    captureHash: input.manifest.captureHash,
    status: input.manifest.status,
    plan: input.manifest.plan,
    target: input.manifest.target,
    environment: input.manifest.environment,
    device: input.manifest.device,
    operator: input.manifest.operator,
    mode: input.manifest.mode,
    actuationAuthorized: input.manifest.actuationAuthorized,
    bundleHash: input.manifest.bundleHash,
    assembly: input.manifest.assembly,
    assemblyHash: input.manifest.assemblyHash,
    controller: input.manifest.controller,
    episode,
    trajectory,
    bundle: input.bundle,
    authorityBoundary: {
      kinematics: "device-reported",
      geometry: "bundle-frozen-digital-twin",
      visualGroundTruth: false,
      cameraOrMotionCapture: false,
      physicalContactTruth: "reported-telemetry-only",
      hardwareVerification: "unchanged",
      calibrationAuthority: "unchanged",
      actuationAuthority: "unchanged",
    },
  };
}

async function validateTwinAuditInput(input: TwinAuditInput, capture: Awaited<ReturnType<typeof validateHardwareCaptureInput>>) {
  const root = resolve(input.path);
  const rootStat = await lstat(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error("Digital Twin Audit path must be a real directory");
  const manifest = JSON.parse(await readFile(join(root, "manifest.json"), "utf8"));
  if (hashJson(manifest) !== hashJson(input.manifest)) throw new Error("Digital Twin Audit manifest differs from its verified artifact");
  if (manifest.kind !== "mujica-digital-twin-audit" || manifest.version !== 1 || manifest.completed !== true) {
    throw new Error("Studio requires a completed Digital Twin Audit");
  }
  for (const [field, name] of [
    ["transitionsHash", "transitions.ndjson"],
    ["predictionHash", "prediction.ndjson"],
    ["summaryHash", "summary.json"],
    ["requestHash", "request.json"],
    ["reportHash", "report.md"],
  ] as const) {
    if (sha256(await readFile(join(root, name))) !== manifest[field]) throw new Error(`Digital Twin Audit ${name} bytes changed`);
  }
  if (
    manifest.identity?.source?.captureId !== capture.id
    || manifest.identity.source.captureHash !== capture.captureHash
    || manifest.identity.source.episodeId !== capture.episode.id
    || manifest.identity.source.episodeHash !== capture.episode.hash
    || manifest.identity.source.bundleId !== capture.bundle.id
    || manifest.identity.source.bundleHash !== capture.bundle.bundleHash
    || manifest.identity.assemblyHash !== capture.assemblyHash
    || manifest.identity.modelHash !== capture.bundle.modelHash
    || manifest.identity.stateContractHash !== capture.bundle.stateContractHash
  ) throw new Error("Digital Twin Audit differs from its Capture, episode, or frozen Bundle");
  const summary = JSON.parse(await readFile(join(root, "summary.json"), "utf8"));
  const transitions = await readNdjsonWithIndices(join(root, "transitions.ndjson"));
  const prediction = await sampledNdjson(join(root, "prediction.ndjson"), 2_000);
  if (transitions.length !== manifest.transitionCount || summary.transitionCount !== manifest.transitionCount || prediction.total !== transitions.length + 1) {
    throw new Error("Digital Twin Audit transition contract is inconsistent");
  }
  await validateReplayInput(input.predictionReplay);
  const replay = input.predictionReplay.manifest;
  if (
    replay.kind !== "mujica-digital-twin-prediction-replay"
    || ![3, 4].includes(replay.version)
    || replay.completed !== true
    || replay.trajectoryHash !== manifest.predictionHash
    || replay.modelHash !== capture.bundle.modelHash
    || replay.assemblyHash !== capture.assemblyHash
    || replay.source?.kind !== "digital-twin-audit-prediction"
    || replay.source.auditId !== manifest.id
    || replay.source.auditHash !== manifest.auditHash
    || replay.source.captureId !== capture.id
    || replay.source.bundleId !== capture.bundle.id
  ) throw new Error("Digital Twin prediction replay differs from its immutable Audit");
  return {
    id: manifest.id,
    auditHash: manifest.auditHash,
    manifest,
    summary,
    transitions: transitions.map((item) => item.row),
    prediction,
    authorityBoundary: summary.authority,
  };
}

export async function buildStudioSnapshot(projectDirectory: string, options: StudioSnapshotOptions = {}) {
  const project = await loadProject(projectDirectory); const assemblies = [];
  for (const id of await listAssemblyIds(project.rootDir)) {
    const assembly = await compileAssembly(project.rootDir, id);
    assemblies.push({
      id, name: assembly.name, hash: assembly.assemblyHash, totalMassKg: assembly.totalMassKg, componentCost: assembly.componentCost,
      components: assembly.components, observationContract: assembly.observationContract, actionContract: assembly.actionContract,
    });
  }
  const components = [];
  for (const id of await listComponentIds(project.rootDir)) { const component = await loadComponent(project.rootDir, id); components.push({ ...component.manifest, hash: component.hash }); }
  if (options.hardwareCapture && options.twinAudit) throw new Error("Studio accepts one Hardware Capture projection mode");
  const selectedCaptureInput = options.twinAudit?.hardwareCapture ?? options.hardwareCapture;
  const captureMode = Boolean(selectedCaptureInput);
  if (captureMode && (options.run || options.replay || options.compareRun || options.compareReplay || options.researchReview || options.researchTimeline)) {
    throw new Error("A device telemetry Studio snapshot cannot mix Hardware Capture and simulation Run selectors");
  }
  const runs = await selectedRun(project.rootDir, options.run, !captureMode, options.replay?.manifest);
  const comparison = options.compareRun
    ? await selectedRun(project.rootDir, options.compareRun, true, options.compareReplay?.manifest)
    : { summaries: runs.summaries, selected: null };
  if (options.compareReplay && !options.compareRun) throw new Error("A comparison visual replay requires --compare-run");
  await verifyReplayForRun(options.replay, runs.selected, "primary");
  await verifyReplayForRun(options.compareReplay, comparison.selected, "comparison");
  const selectedResearchReview = options.researchReview
    ? { review: researchReviewSchema.parse(options.researchReview.review), reviewHash: options.researchReview.reviewHash }
    : null;
  if (selectedResearchReview && (
    hashJson(selectedResearchReview.review) !== selectedResearchReview.reviewHash
    || selectedResearchReview.review.accepted.id !== runs.selected?.id
    || selectedResearchReview.review.candidate.id !== comparison.selected?.id
    || selectedResearchReview.review.accepted.resultHash !== runs.selected?.manifest?.resultHash
    || selectedResearchReview.review.candidate.resultHash !== comparison.selected?.manifest?.resultHash
  )) throw new Error("Selected Research Review differs from its immutable Run pair");
  if (options.authorityCounterfactual && (
    options.authorityCounterfactual.case?.baselineRun !== runs.selected?.id
    || options.authorityCounterfactual.case?.candidateRun !== comparison.selected?.id
    || typeof options.authorityCounterfactual.evaluationHash !== "string"
  )) throw new Error("Authority Counterfactual differs from its immutable Run pair");
  const researchTimelineEntries = [];
  if (options.researchTimeline) {
    if (!options.researchTimeline.entries.length) throw new Error("Research Timeline requires at least one available Review");
    for (const entry of options.researchTimeline.entries) {
      const review = researchReviewSchema.parse(entry.review);
      const reviewHash = entry.reviewHash;
      const key = `${review.lineage.sessionId}/${review.lineage.experimentId}`;
      if (
        hashJson(review) !== reviewHash
        || review.lineage.researchId !== options.researchTimeline.labId
        || (options.researchTimeline.sessionId && review.lineage.sessionId !== options.researchTimeline.sessionId)
        || (options.researchTimeline.experimentId && review.lineage.experimentId !== options.researchTimeline.experimentId)
      ) throw new Error(`Research Timeline Review '${key}' differs from its requested scope`);
      const accepted = await selectedRun(project.rootDir, review.accepted.id, true, entry.acceptedReplay.manifest);
      const candidate = await selectedRun(project.rootDir, review.candidate.id, true, entry.candidateReplay.manifest);
      await verifyReplayForRun(entry.acceptedReplay, accepted.selected, `Research Timeline accepted '${key}'`);
      await verifyReplayForRun(entry.candidateReplay, candidate.selected, `Research Timeline candidate '${key}'`);
      if (
        accepted.selected?.manifest?.resultHash !== review.accepted.resultHash
        || candidate.selected?.manifest?.resultHash !== review.candidate.resultHash
      ) throw new Error(`Research Timeline Review '${key}' differs from its immutable Run pair`);
      researchTimelineEntries.push({
        key,
        review,
        reviewHash,
        acceptedRun: accepted.selected,
        candidateRun: candidate.selected,
        acceptedReplay: replayProjection(entry.acceptedReplay.manifest, `research-replays/${review.accepted.id}`),
        candidateReplay: replayProjection(entry.candidateReplay.manifest, `research-replays/${review.candidate.id}`),
      });
    }
    if (!researchTimelineEntries.some((entry) => entry.key === options.researchTimeline?.selectedKey)) {
      throw new Error(`Research Timeline selected iteration '${options.researchTimeline.selectedKey}' is unavailable`);
    }
    const duplicateKeys = researchTimelineEntries.map((entry) => entry.key);
    if (new Set(duplicateKeys).size !== duplicateKeys.length) throw new Error("Research Timeline contains duplicate Reviews");
    const selectedTimelineEntry = researchTimelineEntries.find((entry) => entry.key === options.researchTimeline?.selectedKey);
    if (
      !selectedResearchReview
      || selectedTimelineEntry?.reviewHash !== selectedResearchReview.reviewHash
      || selectedTimelineEntry.acceptedRun?.id !== runs.selected?.id
      || selectedTimelineEntry.candidateRun?.id !== comparison.selected?.id
    ) throw new Error("Research Timeline default selection differs from the selected Research Review");
  }
  const selectedHardwareCapture = selectedCaptureInput
    ? await validateHardwareCaptureInput(selectedCaptureInput)
    : null;
  const selectedTwinAudit = options.twinAudit && selectedHardwareCapture
    ? await validateTwinAuditInput(options.twinAudit, selectedHardwareCapture)
    : null;
  const developmentReview = await currentDevelopmentReview(project.rootDir);
  return {
    version: 10, kind: "mujica-studio-snapshot", renderer: { id: "mujica-studio-react-v2", sourceHash: await studioRendererSourceHash(studioHtml.toString()) }, project: project.manifest,
    projectInception: await assessProjectInception(project.rootDir),
    charter: await loadDevelopmentCharter(project.rootDir),
    developmentReview,
    developmentWorkOrder: await currentDevelopmentWorkOrder(project.rootDir, developmentReview),
    currentDesignStudy: await currentLocalArtifact(project.rootDir, "design-studies"),
    currentDesignProbe: await currentLocalArtifact(project.rootDir, "design-probes"),
    currentDesignSeries: await currentLocalArtifact(project.rootDir, "design-series"),
    selectedAssembly: selectedHardwareCapture?.assembly ?? project.manifest.defaults.assembly, assemblies, components,
    runs: runs.summaries, selectedRun: runs.selected,
    selectedReplay: options.replay ? replayProjection(options.replay.manifest, "replay") : null,
    comparisonRun: comparison.selected,
    comparisonReplay: options.compareReplay ? replayProjection(options.compareReplay.manifest, "comparison-replay") : null,
    selectedResearchReview,
    authorityCounterfactual: options.authorityCounterfactual ?? null,
    researchTimeline: options.researchTimeline ? {
      labId: options.researchTimeline.labId,
      sessionId: options.researchTimeline.sessionId ?? null,
      experimentId: options.researchTimeline.experimentId ?? null,
      selectedKey: options.researchTimeline.selectedKey,
      entries: researchTimelineEntries,
    } : null,
    selectedHardwareCapture,
    selectedHardwareReplay: selectedCaptureInput ? replayProjection(selectedCaptureInput.replay.manifest, "hardware-replay") : null,
    selectedTwinAudit,
    selectedTwinReplay: options.twinAudit ? replayProjection(options.twinAudit.predictionReplay.manifest, "twin-replay") : null,
    policies: await policyArtifacts(project.rootDir),
    trainingRuns: await artifactManifests(join(project.rootDir, "training-runs")),
    hardwareBundles: await artifactManifests(join(project.rootDir, "hardware-bundles")),
    hardwareVerifications: await artifactManifests(join(project.rootDir, "hardware-verifications")),
    hardwareCaptures: await hardwareCaptureSummaries(join(project.rootDir, "hardware-captures")),
    humanObservations: await humanObservationManifests(join(project.rootDir, "human-observations")),
    researchBriefs: await artifactManifests(join(project.rootDir, "research-briefs")),
    benchmarks: await definitions(join(project.rootDir, "benchmarks"), ".benchmark.json"),
    candidates: await candidateDefinitions(join(project.rootDir, "candidates")),
    revisions: await artifactManifests(join(project.rootDir, "revisions")),
    policyRevisions: await artifactManifests(join(project.rootDir, "policy-revisions")),
    researchLabs: await researchLabDefinitions(join(project.rootDir, "research")),
    researchSessions: await researchSessions(join(project.rootDir, "research-runs")),
  };
}

type StudioSnapshot = Awaited<ReturnType<typeof buildStudioSnapshot>>;

export function buildStudioRouteProjection(snapshot: StudioSnapshot) {
  const packagedRuns = [
    snapshot.selectedRun ? {
      id: snapshot.selectedRun.id,
      path: `./data/runs/${encodeURIComponent(snapshot.selectedRun.id)}.json`,
      hasReplay: Boolean(snapshot.selectedReplay),
      role: "selected" as const,
    } : null,
    snapshot.comparisonRun ? {
      id: snapshot.comparisonRun.id,
      path: `./data/runs/${encodeURIComponent(snapshot.comparisonRun.id)}.json`,
      hasReplay: Boolean(snapshot.comparisonReplay),
      role: "comparison" as const,
    } : null,
  ].filter((item): item is NonNullable<typeof item> => item !== null);
  const experimentCount = snapshot.researchSessions.reduce(
    (sum, session) => sum + (session.experiments?.length ?? 0),
    0,
  );
  const paths = {
    project: "./data/project.json",
    designs: "./data/designs.json",
    runs: "./data/runs.json",
    compare: snapshot.comparisonRun ? "./data/compare.json" : null,
  };
  const manifest = {
    version: 1 as const,
    kind: "mujica-studio-route-manifest" as const,
    renderer: snapshot.renderer,
    project: {
      id: snapshot.project.id,
      name: snapshot.project.name,
    },
    defaultRoute: "/overview",
    paths,
    packagedRuns,
  };
  const files: Array<{ path: string; data: Record<string, unknown> }> = [
    {
      path: "data/project.json",
      data: {
        version: 1,
        kind: "mujica-studio-project-route",
        project: snapshot.project,
        inception: snapshot.projectInception,
        charter: snapshot.charter,
        renderer: snapshot.renderer,
        developmentReview: snapshot.developmentReview,
        developmentWorkOrder: snapshot.developmentWorkOrder,
        currentDesignProbe: snapshot.currentDesignProbe,
        currentDesignSeries: snapshot.currentDesignSeries,
        counts: {
          assemblies: snapshot.assemblies.length,
          runs: snapshot.runs.length,
          policies: snapshot.policies.length,
          researchSessions: snapshot.researchSessions.length,
          researchExperiments: experimentCount,
          revisions: snapshot.revisions.length,
        },
        selectedRunId: snapshot.selectedRun?.id ?? null,
        comparisonRunId: snapshot.comparisonRun?.id ?? null,
      },
    },
    {
      path: "data/designs.json",
      data: {
        version: 1,
        kind: "mujica-studio-design-route",
        selectedAssembly: snapshot.selectedAssembly,
        assemblies: snapshot.assemblies,
        components: snapshot.components,
        revisions: snapshot.revisions,
        currentDesignStudy: snapshot.currentDesignStudy,
        currentDesignProbe: snapshot.currentDesignProbe,
        currentDesignSeries: snapshot.currentDesignSeries,
        capabilityStages: snapshot.charter.capabilityStages,
      },
    },
    {
      path: "data/runs.json",
      data: {
        version: 1,
        kind: "mujica-studio-runs-route",
        runs: snapshot.runs,
        packagedRuns,
      },
    },
  ];
  if (snapshot.selectedRun) {
    files.push({
      path: `data/runs/${encodeURIComponent(snapshot.selectedRun.id)}.json`,
      data: {
        version: 1,
        kind: "mujica-studio-run-route",
        role: "selected",
        run: snapshot.selectedRun,
        replay: snapshot.selectedReplay,
      },
    });
  }
  if (snapshot.comparisonRun) {
    files.push({
      path: `data/runs/${encodeURIComponent(snapshot.comparisonRun.id)}.json`,
      data: {
        version: 1,
        kind: "mujica-studio-run-route",
        role: "comparison",
        run: snapshot.comparisonRun,
        replay: snapshot.comparisonReplay,
      },
    });
    files.push({
      path: "data/compare.json",
      data: {
        version: 1,
        kind: "mujica-studio-compare-route",
        runs: {
          left: { id: snapshot.selectedRun?.id, path: packagedRuns.find((run) => run.role === "selected")?.path },
          right: { id: snapshot.comparisonRun.id, path: packagedRuns.find((run) => run.role === "comparison")?.path },
        },
        selectedResearchReview: snapshot.selectedResearchReview,
        authorityCounterfactual: snapshot.authorityCounterfactual,
        researchTimeline: snapshot.researchTimeline,
      },
    });
  }
  return { manifest, files };
}

function studioRouteDataScript(path: string, data: Record<string, unknown>): string {
  const key = JSON.stringify(`./${path}`);
  const value = JSON.stringify(data)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");
  return `globalThis.__MUJICA_STUDIO_ROUTE_DATA__=globalThis.__MUJICA_STUDIO_ROUTE_DATA__||{};globalThis.__MUJICA_STUDIO_ROUTE_DATA__[${key}]=${value};\n`;
}

function studioHtml(snapshot: Awaited<ReturnType<typeof buildStudioSnapshot>>): string {
  const data = JSON.stringify(snapshot).replaceAll("<", "\\u003c");
  const htmlEscape = (value: unknown) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const title = htmlEscape(snapshot.project.name);
  const charterStages = snapshot.charter.capabilityStages.map((stage) => `<span class="tag ${stage.status === "active" ? "verdict-KEEP" : ""}">${htmlEscape(stage.id)} · ${htmlEscape(stage.status)}</span>`).join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:">
<title>Mujica Studio — ${title}</title>
<style>
:root{color-scheme:dark;--bg:#0b1015;--panel:#121a22;--line:#263442;--muted:#8ea0af;--text:#edf4f8;--a:#65d6ad;--b:#efc66b;--bad:#ff7b72}*{box-sizing:border-box}body{margin:0;overflow-x:hidden;background:var(--bg);color:var(--text);font:14px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace}header{padding:22px 28px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;gap:20px}h1,h2,h3{margin:0 0 10px;font-weight:600}h1{font-size:20px}h2{font-size:15px;color:var(--a)}h3{font-size:13px}.muted{color:var(--muted)}main{display:grid;grid-template-columns:minmax(360px,1.3fr) minmax(320px,.7fr);gap:14px;padding:14px}.panel{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:14px;min-width:0}.wide{grid-column:1/-1}.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px}.stat{border:1px solid var(--line);padding:10px;border-radius:6px;min-width:0}.stat strong{display:block;font-size:16px;color:var(--b);overflow-wrap:break-word}.authority-ladder{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:10px 0}.authority-step{border:1px solid var(--line);border-radius:6px;padding:10px;background:#0d151c}.authority-step.primary{border-color:var(--a);box-shadow:inset 0 3px var(--a)}.authority-step.witness{border-color:var(--b)}.authority-step strong{display:block;margin-bottom:4px}.authority-step .role{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}select,input,button,textarea{max-width:100%;min-width:0;font:inherit;color:var(--text);background:#0d151c;border:1px solid var(--line);border-radius:5px;padding:7px}button{cursor:pointer}button:hover{border-color:var(--a)}button:disabled{cursor:not-allowed;opacity:.5}textarea{width:100%;min-height:76px;resize:vertical}.field{display:grid;min-width:0;gap:4px}.form-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}.form-grid>*{min-width:0}.form-grid .span-all{grid-column:1/-1}.source-chip{padding:9px;border:1px solid var(--line);border-radius:6px;background:#0d151c;overflow-wrap:anywhere}.attention-row{display:grid;grid-template-columns:auto 1fr;gap:9px;padding:9px;border-bottom:1px solid var(--line);cursor:pointer}.attention-row:hover{background:#17232d}.severity-blocking{color:var(--bad);border-color:var(--bad)}.severity-investigate{color:var(--b);border-color:var(--b)}.severity-info{color:var(--a);border-color:var(--a)}.timeline-layout{display:grid;grid-template-columns:minmax(310px,.85fr) minmax(360px,1.15fr);gap:12px;margin-top:10px}.timeline-list{max-height:430px;overflow:auto}.iteration{display:grid;grid-template-columns:auto 1fr auto;gap:10px;align-items:start;padding:10px;border:1px solid var(--line);border-radius:6px;margin:7px 0;background:#0d151c}.iteration.active{border-color:var(--a);box-shadow:inset 3px 0 var(--a)}.iteration .sequence{font-size:18px;color:var(--b);min-width:32px}.iteration button{white-space:nowrap}.timeline-filters{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.timeline-detail{min-height:160px}.verdict-KEEP{color:var(--a)}.verdict-REVERT{color:var(--b)}.verdict-CRASH{color:var(--bad)}canvas{width:100%;height:300px;background:#090e12;border:1px solid var(--line);border-radius:6px}.controls{display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap}.controls input{flex:1;min-width:160px}.replay-controls{position:sticky;top:8px;z-index:5;margin:0 0 8px;padding:8px;background:#0d151cf2;border:1px solid var(--line);border-radius:7px;box-shadow:0 4px 14px #0008}.replay-controls #frame{white-space:nowrap;color:var(--muted)}.split,.comparison-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}.split>*,.comparison-grid>*{min-width:0}.replay-card{min-width:0}.replay-card h3 .tag{float:right}.list{max-height:340px;overflow:auto}.row{padding:7px 0;border-bottom:1px solid var(--line);word-break:break-word}.row.seek{cursor:pointer}.row.seek:hover{background:#17232d}.tag{display:inline-block;border:1px solid var(--line);border-radius:10px;padding:1px 7px;margin:2px;color:var(--muted)}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:5px;border-bottom:1px solid var(--line)}code{color:var(--b);overflow-wrap:anywhere}code.cli{cursor:pointer}.replay-stage{position:relative;background:#05080b;border:1px solid var(--line);border-radius:7px;overflow:hidden;aspect-ratio:4/3;display:grid;place-items:center}.replay-stage img{display:block;width:100%;height:100%;object-fit:contain}.replay-stage .missing{padding:30px;text-align:center;color:var(--muted)}.live-badge{position:absolute;left:10px;top:10px;background:#07110dcc;border:1px solid var(--a);color:var(--a);border-radius:11px;padding:2px 8px}.telemetry{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}.telemetry .cell{border:1px solid var(--line);border-radius:5px;padding:7px}.telemetry strong{display:block;color:var(--b);font-size:12px}.ok{color:var(--a)}.bad{color:var(--bad)}.delta-good{color:var(--a)}.delta-bad{color:var(--bad)}#copy-status,#observation-status{min-height:20px}@media(max-width:850px){main{grid-template-columns:1fr}.split,.comparison-grid,.form-grid,.timeline-layout,.timeline-filters,.authority-ladder{grid-template-columns:1fr}.form-grid .span-all,.wide{grid-column:1}}
</style></head><body><header><div><h1>Mujica Studio</h1><div>${title} · read-only evidence debugger</div></div><div class="muted">Source of truth: project files and immutable artifacts<br>No editing or evaluation occurs in Studio</div></header>
<main><section class="panel wide" id="development-charter"><h2>Development Charter · ${htmlEscape(snapshot.charter.title)}</h2><div>${htmlEscape(snapshot.charter.proposition)}</div><div class="controls"><span class="tag">${htmlEscape(snapshot.charter.morphology.class)} · ${snapshot.charter.morphology.limbCount} limbs</span>${charterStages}</div><div class="source-chip"><strong>North star</strong><br>${htmlEscape(snapshot.charter.northStar.statement)}<br><span class="muted">${htmlEscape(snapshot.charter.northStar.stage)} · ${htmlEscape(snapshot.charter.northStar.benchmark)}</span></div><div class="muted">This project may optimize only against explicit capability stages and scenario witnesses. Inspect <code class="cli" title="Click to copy">${htmlEscape(snapshot.project.charter)}</code> for ODD, exclusions, exit criteria, and non-goals.</div></section>
<section class="panel wide" id="embodiment-cycle"><h2>Embodiment evidence · design before Training</h2><div class="muted">A sampled kinematic Study must pass before its bounded readable-controller probe runs. Partial dynamic success stays visible per scenario and can switch development emphasis back to morphology; neither layer can accept or promote a robot.</div><div class="split"><div><h3>Current static Design Study</h3><div id="design-study-evidence" class="list"></div></div><div><h3>Current dynamic Design Probe</h3><div id="design-probe-evidence" class="list"></div></div></div><div class="source-chip" id="design-cycle-next"></div><div class="controls"><button id="copy-design-cycle">Copy design-cycle context for Agent</button></div><div class="muted" id="design-cycle-status">The copied context contains exact content-addressed evidence and reproduction commands.</div></section>
<section class="panel wide" id="development-review"><h2>Executable Development Review</h2><div class="stats" id="development-review-stats"></div><div class="split"><div><h3>Compiled design envelope</h3><div id="development-review-constraints"></div></div><div><h3>Observed capability stages</h3><div id="development-review-stages"></div></div></div><div class="source-chip" id="development-review-next"></div><div class="controls"><button id="copy-development-review">Copy Review context for Agent</button></div><div class="muted" id="development-review-status">Review evidence is immutable; Studio cannot accept a capability or edit source.</div></section>
<section class="panel wide" id="development-work-order"><h2>Review-guided Development Work Order</h2><div class="stats" id="development-work-order-stats"></div><div class="split"><div><h3>Ranked locked blockers</h3><div class="list" id="development-work-order-blockers"></div></div><div><h3>Eligible governed lanes</h3><div class="list" id="development-work-order-lanes"></div></div></div><div class="source-chip" id="development-work-order-uncovered"></div><div class="controls"><button id="copy-development-work-order">Copy Work Order for Agent</button></div><div class="muted" id="development-work-order-status">Work Orders prioritize source-governed experiments; the locked Judge still decides KEEP or REVERT.</div></section>
<section class="panel wide" id="authority-counterfactual" hidden><h2>Frozen-weight Authority Counterfactual</h2><div class="muted">A and B execute byte-identical Policy weights, normalizer, plant, Task, Scenario, and seed. Only the Runtime-applied residual gate changes. This isolates supervisory authority; it does not retrain or promote the Policy.</div><div class="stats" id="authority-counterfactual-stats"></div><div class="split"><div><h3>Gate intervention</h3><div class="source-chip" id="authority-counterfactual-gates"></div></div><div><h3>Selected Mission Case</h3><div class="source-chip" id="authority-counterfactual-case"></div></div></div><div class="controls"><button id="copy-authority-counterfactual">Copy counterfactual context for Agent</button></div><div class="muted" id="authority-counterfactual-status">Causal evidence is gate-only; promotion still requires the locked Mission Judge.</div></section>
<section class="panel wide" id="mission-evidence" hidden><h2>Release authority · Causal Continuous Mission Case</h2><div class="muted">This replay is one causally continuous Episode. Runtime events decide when impact, recovery, and resumption actually occur; Controller modes show what the robot did. No skill boundary resets physical state, and a timed-out condition remains an explicit failure. Recovery is durable only when the robot stays outside the physical relapse envelope after self-righting. Scenario means the plant and disturbances applied during this complete job—not a separately promotable skill.</div><div class="authority-ladder"><div class="authority-step primary"><span class="role">Promotion authority</span><strong>Mission Suite</strong><span class="muted">Repeats the complete Mission across locked directions, plants, and seeds. Only this Judge can promote.</span></div><div class="authority-step witness"><span class="role">Selected A/B witness</span><strong>Mission Case</strong><span class="muted">One complete no-reset trajectory: approach → impact → recover → resume → redirect → traverse → stop.</span></div><div class="authority-step"><span class="role">Fault isolation only</span><strong>Skill probes</strong><span class="muted">Walking, impact, and self-righting slices diagnose a phase. They cannot establish end-to-end capability.</span></div></div><div class="stats" id="mission-stats"></div><div class="comparison-grid"><div><h3>Baseline A</h3><div class="list" id="mission-a"></div></div><div id="mission-b-card"><h3>Subject B</h3><div class="list" id="mission-b"></div></div></div><div class="controls"><button id="copy-mission-context">Copy Mission context for Agent</button></div><div class="muted" id="mission-context-status">Copies the frozen causal phase contract, actual transitions, measurements, authority boundary, and exact headless reproduction command.</div></section>
<section class="panel wide" id="policy-evidence"><h2>ML Policy evidence · training is not promotion</h2><div class="muted">Inspect the frozen training identity, actual action-authority exposure, and domain coverage before looking at reward. A Candidate or Research Judge still decides KEEP/REVERT.</div><div class="split"><div><label class="field">Policy<select id="policy-select"></select></label><div class="stats" id="policy-stats"></div></div><div><h3>Selected Policy</h3><div class="source-chip" id="policy-detail"></div><div class="controls"><button id="copy-policy-context">Copy Policy context for Agent</button></div><div class="muted" id="policy-context-status">The copied context includes exact retraining and locked Candidate commands.</div></div></div></section>
<section class="panel wide" id="research-cockpit" hidden><h2>Robot Research · Iteration Timeline</h2><div class="muted">Compare each bounded morphology, Controller, or ML hypothesis by locked Judge outcome. Reviewed iterations load synchronized accepted ↔ candidate MuJoCo evidence; metrics-only entries remain visible but cannot be replayed.</div><div class="stats" id="research-progress-stats"></div><div class="timeline-layout"><div><div class="timeline-filters"><label class="field">Session<select id="timeline-session"></select></label><label class="field">Outcome<select id="timeline-outcome"><option value="ALL">All outcomes</option><option>KEEP</option><option>REVERT</option><option>CRASH</option></select></label><label class="field">Sort<select id="timeline-sort"><option value="chronological">Chronological</option><option value="latest">Latest first</option><option value="score">Best score Δ</option><option value="violations">Fewest violations</option></select></label></div><div class="timeline-list" id="timeline-list"></div></div><div><h3>Selected iteration</h3><div class="source-chip timeline-detail" id="timeline-detail"></div><div class="muted" id="timeline-guidance">Selection changes only this read-only evidence view; KEEP/REVERT remains the locked Judge decision.</div></div></div></section>
<section class="panel wide" id="artifact-stats"><div class="stats" id="stats"></div></section>
<section class="panel wide"><h2>Attention queue</h2><div class="muted" id="attention-guidance">Measured failures first, then human hypotheses. Click a Run event to seek; click a Capture to bind an observation draft to its exact protocol event.</div><div class="list" id="attention"></div></section>
<section class="panel wide"><h2 id="replay-heading">Authoritative MuJoCo replay comparison</h2><div class="controls replay-controls" id="replay-controls" aria-label="Synchronized replay controls"><button id="previous" title="Previous shared time">◀</button><button id="play">Play</button><button id="next" title="Next shared time">▶</button><input id="scrub" type="range" min="0" value="0" aria-label="Replay time"><select id="speed" title="Playback speed"><option value=".25">0.25×</option><option value=".5">0.5×</option><option value="1" selected>1×</option><option value="2">2×</option></select><span id="frame">—</span></div><div class="comparison-grid" id="replay-grid"><div class="replay-card"><h3 id="primary-heading">Baseline <span class="tag">A</span></h3><div class="replay-stage"><img id="replay-image" alt="Baseline MuJoCo robot replay"><div class="missing" id="replay-missing">No authoritative visual replay.</div><span class="live-badge" id="health">—</span></div><div id="frame-a">—</div><div class="telemetry" id="telemetry-a"></div></div><div class="replay-card" id="comparison-card" hidden><h3 id="comparison-heading">Subject <span class="tag">B</span></h3><div class="replay-stage"><img id="comparison-image" alt="Subject MuJoCo robot replay"><div class="missing" id="comparison-missing">No comparison Run selected.</div><span class="live-badge" id="comparison-health">—</span></div><div id="frame-b">—</div><div class="telemetry" id="telemetry-b"></div></div></div><div class="muted" id="replay-status"></div><div class="controls"><button id="copy-frame">Copy comparison context for Agent</button></div><div class="muted" id="copy-status"></div></section>
<section class="panel wide" id="device-provenance" hidden><h2>Device telemetry projection boundary</h2><div class="source-chip" id="device-provenance-detail"></div><div class="muted">This view is reconstructed from device-reported kinematics through the exact frozen Hardware Bundle. It is not camera footage, motion capture, physical contact truth, or proof of calibration. Hardware verification and actuation authority do not change.</div></section>
<section class="panel wide" id="twin-residual" hidden><h2>Selected one-step residual</h2><div class="stats" id="twin-residual-stats"></div><div class="source-chip" id="twin-residual-detail"></div></section>
<section class="panel wide" id="research-review-provenance"><h2>Research Review provenance</h2><div id="selected-research-review" class="source-chip">This Run pair is not bound to a Research Review.</div><div class="controls"><button id="copy-selected-review">Copy complete Research Review context</button></div><div class="muted" id="selected-review-status">Visual interpretation remains a human hypothesis; the locked Judge verdict is unchanged.</div></section>
<section class="panel wide"><h2>Human observation → Agent hypothesis</h2><div class="muted">This records what a person sees; it never becomes measured evidence or a Judge verdict.</div><div class="source-chip" id="observation-source">Current Run frame</div><div class="controls"><button id="use-current-frame">Use current replay frame</button></div><div class="form-grid"><label class="field">Category<select id="observation-category"><option>motion</option><option>stability</option><option>contact</option><option>control</option><option>timing</option><option>safety</option><option>other</option></select></label><label class="field">Severity<select id="observation-severity"><option>investigate</option><option>info</option><option>blocking</option></select></label><label class="field">Confidence<select id="observation-confidence"><option>medium</option><option>low</option><option>high</option></select></label><label class="field span-all">Summary<input id="observation-summary" maxlength="240" placeholder="What did you see?"></label><label class="field span-all">Details<textarea id="observation-details" maxlength="2000" placeholder="Describe the visible pattern and when it begins."></textarea></label><label class="field span-all">Suggested next action<input id="observation-next" maxlength="500" placeholder="What should the Agent inspect before changing code?"></label></div><div class="controls"><button id="copy-observation">Copy observation draft</button><button id="download-observation">Download draft JSON</button></div><div class="muted" id="observation-status">Record with <code class="cli" title="Click to copy">mujica observation record . --input draft.json --observer NAME</code>.</div></section>
<section class="panel"><h2 id="evidence-heading">Run evidence</h2><div id="run"></div></section>
<section class="panel"><h2>Top-down path</h2><canvas id="trajectory" width="900" height="420"></canvas><div class="muted" id="sampling"></div></section>
<section class="panel"><h2 id="metrics-heading">Motion-quality deltas</h2><table id="metrics"></table><div class="muted" id="metrics-note">Delta is subject − baseline; lower is better for every quality burden.</div></section>
<section class="panel"><h2>Assembly and contracts</h2><select id="assembly"></select><div id="assembly-detail"></div></section>
<section class="panel"><h2>Event timeline</h2><div class="list" id="events"></div></section>
<section class="panel wide"><div class="split"><div><h2>Hardware Captures</h2><div class="list" id="captures"></div></div><div><h2>Human observations</h2><div class="list" id="human-observations"></div></div></div></section>
<section class="panel wide"><h2>Human hypothesis → governed Research Brief</h2><div class="muted">Select one recorded observation and one explicit Lab. This handoff only prioritizes investigation; the Lab source closure, budgets, regression Benchmarks, and locked Judge remain authoritative.</div><div class="form-grid"><label class="field">Recorded observation<select id="brief-observation"></select></label><label class="field">Research Lab<select id="brief-lab"></select></label><div class="field"><span>Headless handoff</span><button id="copy-research-brief">Copy Research Brief command</button></div></div><div class="source-chip" id="brief-source">Record a human observation before preparing a Research Brief.</div><div class="muted" id="brief-status">Studio copies an exact command; only the CLI publishes the immutable Brief.</div></section>
<section class="panel wide"><h2>Research Lab ledger</h2><div class="split"><div><h3>Source-governed Labs</h3><div class="list" id="research-labs"></div></div><div><h3>Immutable experiment Sessions</h3><div class="list" id="research-sessions"></div></div></div></section>
<section class="panel wide"><div class="split"><div><h2>Robot Revision lineage</h2><div class="list" id="revisions"></div></div><div><h2>Training and Policy artifacts</h2><div class="list" id="training"></div></div></div></section>
<section class="panel wide"><div class="split"><div><h2>Locked Benchmark definitions</h2><div class="list" id="benchmarks"></div></div><div><h2>Development Candidates</h2><div class="list" id="candidates"></div></div></div></section></main>
<script>const S=${data};const q=s=>document.querySelector(s), esc=v=>String(v??'—').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const DS=S.currentDesignStudy?.result??null,DSM=S.currentDesignStudy?.manifest??null,DP=S.currentDesignProbe?.result??null,DPM=S.currentDesignProbe?.manifest??null;
q('#design-study-evidence').innerHTML=DS
  ? '<div class="row"><span class="tag '+(DS.outcome==='CANDIDATE_PASSED_SCREEN'?'verdict-KEEP':'severity-blocking')+'">'+esc(DS.outcome)+'</span> <code>'+esc(DSM.id)+'</code></div>'+DS.candidates.map(candidate=>'<div class="row"><span class="tag '+(candidate.verdict==='SUPPORTED_WITHIN_SCREEN'?'verdict-KEEP':'severity-blocking')+'">'+esc(candidate.verdict)+'</span> <code>'+esc(candidate.id)+'</code><br><span class="muted">'+esc(candidate.assembly)+' · home '+esc(candidate.homeSupport.actual)+'/'+esc(candidate.homeSupport.minimum)+' · '+candidate.restingPoses.map(pose=>esc(pose.pose)+' '+esc(pose.actual)+'/'+esc(pose.minimum)).join(' · ')+'</span></div>').join('')
  : '<div class="muted">No current Study. Run <code class="cli" title="Click to copy">mujica design study . --study ID</code>.</div>';
q('#design-probe-evidence').innerHTML=DP
  ? '<div class="row"><span class="tag '+(DP.gatePassed?'verdict-KEEP':'severity-blocking')+'">'+esc(DP.outcome)+'</span> <code>'+esc(DPM.id)+'</code></div>'+DP.scenarios.map(scenario=>'<div class="row"><span class="tag '+(scenario.passed?'verdict-KEEP':'severity-blocking')+'">'+(scenario.passed?'PASS':'FAIL')+'</span> <code>'+esc(scenario.scenario)+'</code> → <code>'+esc(scenario.runId)+'</code><br><strong>'+esc(scenario.diagnosis?.primaryFailureMode??'legacy probe')+'</strong><br><span class="muted">tilt '+Number(scenario.metrics.finalBodyTiltRad).toFixed(3)+' rad · max support '+esc(scenario.diagnosis?.witnesses?.maximumSupport?.supportFeet??'—')+' · joint margin '+Number(scenario.metrics.minimumJointLimitMarginRad).toFixed(4)+' rad · collisions '+esc(scenario.metrics.disallowedCollisionSteps)+'</span>'+(scenario.diagnosis?'<br><span class="muted">'+esc(scenario.diagnosis.nextQuestion)+'</span>':'')+'</div>').join('')
  : '<div class="muted">No current dynamic probe. A checked-in candidate must declare one and pass its static screen first.</div>';
q('#design-cycle-next').innerHTML=DP
  ? '<strong>Next emphasis · '+esc(DP.nextDevelopmentEmphasis)+' · '+esc(DP.developmentDiagnosis?.recommendedSurface??'legacy routing')+'</strong><br>'+esc(DP.developmentDiagnosis?.rationale??DP.switchBackReason)+'<br><span class="muted">'+esc(DP.switchBackReason)+'</span>'
  : DS?'<strong>Next step</strong><br>Choose one statically supported candidate with a declared bounded dynamic probe.':'<strong>Next step</strong><br>Author and run a falsifiable Design Study before Controller or RL optimization.';
if(!DS&&!DP){const designCycleMissing='No current Study. Run mujica design study . --study ID.';q('#copy-design-cycle').disabled=true;q('#copy-design-cycle').title=designCycleMissing;q('#design-cycle-status').textContent=designCycleMissing;}
const DR=S.developmentReview?.review??null,DRM=S.developmentReview?.manifest??null;
if(DR){
  q('#development-review-stats').innerHTML=[['North star',DR.summary.status],['Design',DR.summary.designPassed?'PASS':'FAIL'],['Stages',DR.summary.passedStages+'/'+DR.summary.totalStages],['Gate violations',DR.summary.violationCount]].map(x=>'<div class="stat"><strong class="'+(String(x[1]).includes('FAIL')||String(x[1]).includes('DEVELOPMENT')||String(x[1]).includes('REQUIRED')?'bad':'')+'">'+esc(x[1])+'</strong>'+esc(x[0])+'</div>').join('');
  q('#development-review-constraints').innerHTML=DR.design.constraints.map(item=>'<div class="row"><span class="tag '+(item.passed?'verdict-KEEP':'severity-blocking')+'">'+(item.passed?'PASS':'FAIL')+'</span> '+esc(item.label)+'<br><span class="muted">'+esc(item.value)+' '+esc(item.comparator)+' '+esc(item.threshold)+' '+esc(item.unit)+' · margin '+esc(Number(item.margin).toPrecision(4))+'</span></div>').join('');
  q('#development-review-stages').innerHTML=DR.stages.map(stage=>'<div class="row"><span class="tag '+(stage.observedStatus==='PASS'?'verdict-KEEP':'severity-blocking')+'">'+esc(stage.observedStatus)+'</span> <code>'+esc(stage.id)+'</code> <span class="muted">authored '+esc(stage.authoredStatus)+'</span><br><span class="muted">'+stage.benchmarks.map(item=>esc(item.id)+' · '+esc(item.status)+' · '+esc(item.violationCount)+' violations').join('<br>')+'</span></div>').join('');
  q('#development-review-next').innerHTML='<code>'+esc(DRM.id)+'</code> · subject <code>'+esc(DR.subject.assembly)+'</code>/<code>'+esc(DR.subject.controller)+'</code><br>'+(DR.summary.worstCase?'<span class="bad">Worst locked case: '+esc(DR.summary.worstCase.benchmark)+'/'+esc(DR.summary.worstCase.case)+' · severity '+esc(Number(DR.summary.worstCase.severity).toPrecision(4))+'</span>':'All enforced gates pass.')+'<br><span class="muted">Eligible next surfaces: '+(DR.summary.interventionSurfaces.map(item=>esc(item.surface)).join(', ')||'none')+'</span>';
}else{
  q('#development-review-stats').innerHTML='<div class="stat"><strong>NONE</strong>Review</div>';
  q('#development-review-constraints').innerHTML='<div class="muted">Run <code class="cli" title="Click to copy">mujica project review .</code> to measure the selected robot against its Charter.</div>';
  q('#development-review-stages').innerHTML='<div class="muted">No immutable stage evidence yet.</div>';
  q('#development-review-next').textContent='Studio will display the exact headless Review after it is generated.';
  q('#copy-development-review').disabled=true;
  q('#copy-development-review').title='Generate a current Review first. Run mujica project review .';
  q('#development-review-status').textContent='Generate a current Review first. Run mujica project review .';
}
const DW=S.developmentWorkOrder?.workOrder??null,DWM=S.developmentWorkOrder?.manifest??null;
if(DW){
  q('#development-work-order-stats').innerHTML=[['Routing',DW.status],['Blockers',DW.blockers.length],['Eligible lanes',DW.lanes.length],['Uncovered',DW.uncoveredSurfaces.length]].map(x=>'<div class="stat"><strong class="'+(String(x[1]).includes('NO_ELIGIBLE')||String(x[1]).includes('PARTIALLY')?'bad':'')+'">'+esc(x[1])+'</strong>'+esc(x[0])+'</div>').join('');
  q('#development-work-order-blockers').innerHTML=DW.blockers.map(item=>'<div class="row"><span class="tag severity-blocking">#'+esc(item.rank)+'</span> <code>'+esc(item.benchmark)+'/'+esc(item.case)+'</code><br><span class="bad">severity '+esc(Number(item.severity).toPrecision(4))+' · '+esc(item.violations.length)+' gate violation(s)</span><br><span class="muted">'+item.hypotheses.map(h=>esc(h.surface)+': '+esc(h.description)).join('<br>')+'</span></div>').join('')||'<div class="muted">No numerical blockers.</div>';
  const inception=DW.inception?'<div class="row"><span class="tag">capability inception</span> <code>'+esc(DW.inception.stage.id)+'</code><br>'+esc(DW.inception.stage.question)+'<br><span class="muted">emphasis '+esc(DW.inception.developmentEmphasis)+' · '+esc(DW.inception.rationale)+'<br>required '+DW.inception.requiredArtifacts.map(esc).join(', ')+' · design feasibility '+(DW.inception.authorityBoundary.designFeasibilityRequired?'required':'not required')+'<br>switch '+esc(DW.inception.switchCondition)+'<br>regressions '+(DW.inception.regressionBenchmarks.map(esc).join(', ')||'none')+' · Training '+(DW.inception.authorityBoundary.trainingAuthorized?'authorized':'not authorized')+'</span></div>':'';
  q('#development-work-order-lanes').innerHTML=DW.lanes.map((lane,index)=>'<div class="row"><span class="tag verdict-KEEP">'+esc(lane.kind)+'</span> <code>'+esc(lane.researchLab)+'</code><br><span class="muted">primary '+esc(lane.primaryBenchmark)+' · cases '+lane.blockerCases.map(esc).join(', ')+(lane.baseline?'<br>training baseline <code>'+esc(lane.baseline.mode)+'</code> · executes <code>'+esc(lane.baseline.controller)+'</code>'+(lane.baseline.issues.length?' · stale '+lane.baseline.issues.map(esc).join(', '):' · compatible frozen Policy'):'')+'<br>editable '+lane.editablePaths.map(esc).join(', ')+'<br>budget '+esc(lane.budget.maxExperiments)+' experiments / '+esc(lane.budget.maxWallClockSeconds)+' sec</span><br><button class="copy-work-lane" data-lane="'+index+'">Copy run command</button></div>').join('')||inception||'<div class="muted">No compatible Research Lab owns a failing primary Benchmark.</div>';
  q('#development-work-order-uncovered').innerHTML='<code>'+esc(DWM.id)+'</code><br><span class="muted">Uncovered surfaces: '+(DW.uncoveredSurfaces.map(item=>esc(item.surface)+' · '+esc(item.rationale)).join('<br>')||'none')+(DW.inception?'<br>Next capability is evidence inception, not failure optimization.':'')+'</span>';
}else{
  q('#development-work-order-stats').innerHTML='<div class="stat"><strong>NONE</strong>Work Order</div>';
  const workOrderMissing=DR?'No immutable Work Order is current for this Review.':'Generate a current Review first.';
  q('#development-work-order-blockers').innerHTML='<div class="muted">'+workOrderMissing+'</div>';
  q('#development-work-order-lanes').innerHTML='<div class="muted">Run <code class="cli" title="Click to copy">mujica project work .</code> to route exact blockers to governed Labs.</div>';
  q('#development-work-order-uncovered').textContent=workOrderMissing;
  q('#copy-development-work-order').disabled=true;
  q('#copy-development-work-order').title=workOrderMissing;
  q('#development-work-order-status').textContent=workOrderMissing;
}
const AC=S.authorityCounterfactual??null;
if(AC){
  q('#authority-counterfactual').hidden=false;
  const delta=AC.delta??{},selectedCase=AC.case??{},baselineGate=AC.intervention?.baseline?.profile?.residualGate??{},candidateGate=AC.intervention?.candidate?.profile?.residualGate??{};
  q('#authority-counterfactual-stats').innerHTML=[
    ['Causal result',AC.causalAssessment?.direction??'—'],
    ['Score Δ',Number(delta.aggregateScore??0).toFixed(4)],
    ['Violations',(delta.baselineViolationCount??'—')+' → '+(delta.candidateViolationCount??'—')],
    ['Severity',Number(delta.baselineViolationSeverity??0).toFixed(3)+' → '+Number(delta.candidateViolationSeverity??0).toFixed(3)],
    ['Authority Δ',Number(selectedCase.authoritySecondsDelta??0).toFixed(3)+' s'],
    ['Promotion','UNCHANGED'],
  ].map(x=>'<div class="stat"><strong class="'+(String(x[1]).includes('NOT_IMPROVED')?'bad':'')+'">'+esc(x[1])+'</strong>'+esc(x[0])+'</div>').join('');
  q('#authority-counterfactual-gates').innerHTML='<strong>A · as trained</strong><br><code>'+esc(JSON.stringify(baselineGate))+'</code><br><br><strong>B · '+esc(AC.intervention?.candidate?.profile?.id)+'</strong><br><code>'+esc(JSON.stringify(candidateGate))+'</code>';
  q('#authority-counterfactual-case').innerHTML='<code>'+esc(selectedCase.id)+'</code> · seed '+esc(selectedCase.seed)+'<br>score '+Number(selectedCase.baselineScore??0).toFixed(4)+' → '+Number(selectedCase.candidateScore??0).toFixed(4)+' · Δ '+Number(selectedCase.scoreDelta??0).toFixed(4)+'<br>residual authority '+Number(selectedCase.baselineAuthoritySeconds??0).toFixed(3)+' s → '+Number(selectedCase.candidateAuthoritySeconds??0).toFixed(3)+' s<br><span class="muted">weights '+esc(AC.subject?.frozenPolicy?.modelHash?.slice?.(0,16))+' · normalizer '+esc(AC.subject?.frozenPolicy?.normalizerHash?.slice?.(0,16))+' · plant '+esc(AC.subject?.plantHash?.slice?.(0,16))+'</span>';
  q('#copy-authority-counterfactual').onclick=async()=>{const context={kind:'mujica-frozen-policy-authority-counterfactual',authority:'immutable-causal-evidence',id:AC.id,evaluationHash:AC.evaluationHash,subject:AC.subject,intervention:AC.intervention,delta:AC.delta,causalAssessment:AC.causalAssessment,selectedCase:AC.case,headlessArgv:['policy','counterfactual','.', '--assembly',AC.subject.assembly,'--controller',AC.subject.controller,'--policy',AC.subject.frozenPolicy.id,'--benchmark',AC.benchmark?.id??'integrated-resilience-mission','--profile',AC.intervention.candidate.profile.id],authorityBoundary:AC.authorityBoundary};try{await navigator.clipboard.writeText(JSON.stringify(context,null,2));q('#authority-counterfactual-status').textContent='Copied frozen-weight gate-only evidence context.'}catch{q('#authority-counterfactual-status').textContent='Clipboard unavailable; use the CLI artifact.'}};
}
if(false){const selected=S.selectedRun, replay=S.selectedReplay, trajectory=selected?.trajectory.rows??[], replayFrames=replay?.frameCount??trajectory.length;q('#stats').innerHTML=[['Assemblies',S.assemblies.length],['Components',S.components.length],['Runs',S.runs.length],['Rendered frames',replay?.frameCount??0],['Policies',S.policies.length],['Research Labs',S.researchLabs.length],['Experiments',S.researchSessions.reduce((n,s)=>n+s.experiments.length,0)],['Robot revisions',S.revisions.length]].map(x=>'<div class="stat"><strong>'+x[1]+'</strong>'+x[0]+'</div>').join('');
q('#run').innerHTML=selected?'<div class="row"><code>'+esc(selected.id)+'</code></div><div class="row">seed '+esc(selected.manifest?.seed)+' · result '+esc(selected.manifest?.resultHash?.slice?.(0,12))+'</div>'+(replay?'<div class="row">visual replay <code>'+esc(replay.id)+'</code></div>':''):'<div class="muted">No completed simulation run.</div>';const metric=selected?.metrics??{};q('#metrics').innerHTML=Object.entries(metric).filter(([,v])=>typeof v==='number'||typeof v==='string'||typeof v==='boolean').map(([k,v])=>'<tr><td>'+esc(k)+'</td><td>'+esc(typeof v==='number'?Number(v).toFixed(4):v)+'</td></tr>').join('');
const sel=q('#assembly');sel.innerHTML=S.assemblies.map(a=>'<option '+(a.id===S.selectedAssembly?'selected':'')+' value="'+esc(a.id)+'">'+esc(a.id)+'</option>').join('');function showAssembly(){const a=S.assemblies.find(x=>x.id===sel.value);q('#assembly-detail').innerHTML='<div class="row">hash <code>'+esc(a.hash.slice(0,16))+'</code><br>mass '+a.totalMassKg.toFixed(3)+' kg · component cost '+a.componentCost+'</div><h3>Components</h3><div>'+a.components.map(c=>'<div class="row"><span class="tag">'+esc(c.componentId)+'</span> <code>'+esc(JSON.stringify(c.config||{}))+'</code></div>').join('')+'</div><h3>Observation '+a.observationContract.size+'</h3><div>'+a.observationContract.channels.map(c=>'<span class="tag">'+esc(c.name)+' ['+c.size+']</span>').join('')+'</div><h3>Action '+a.actionContract.size+'</h3><div>'+a.actionContract.channels.map(c=>'<span class="tag">'+esc(c.name)+' ['+c.size+']</span>').join('')+'</div>'}sel.onchange=showAssembly;showAssembly();
q('#events').innerHTML=(selected?.events.rows??[]).map((e,i)=>'<div class="row seek" data-event-index="'+i+'" title="Seek replay to this Event"><code>'+Number(e.time??0).toFixed(3)+'s</code> '+esc(e.type)+'<div class="muted">'+esc(JSON.stringify(e))+'</div></div>').join('')||'<div class="muted">No events.</div>';q('#revisions').innerHTML=S.revisions.map(r=>'<div class="row"><code>'+esc(r.id)+'</code><br><span class="muted">'+esc(r.parent??'root')+' → score '+esc(Number(r.aggregateScore).toFixed(4))+'</span></div>').join('')||'<div class="muted">No revisions.</div>';q('#training').innerHTML=S.policyRevisions.map(r=>'<div class="row">Policy revision <code>'+esc(r.id)+'</code><br><span class="muted">'+esc(r.policyId)+'</span></div>').join('')+S.trainingRuns.slice(-8).map(r=>'<div class="row">Training <code>'+esc(r.id)+'</code><br><span class="muted">'+esc(r.policyId)+'</span></div>').join('')||'<div class="muted">No Policy artifacts.</div>';
q('#research-labs').innerHTML=S.researchLabs.map(l=>'<div class="row"><code>'+esc(l.id)+'</code> <span class="tag">'+esc(l.execution.kind)+'</span><br><span class="muted">'+esc(l.benchmark)+' · editable '+l.editable.paths.map(esc).join(', ')+'</span></div>').join('')||'<div class="muted">No Research Labs.</div>';q('#research-sessions').innerHTML=S.researchSessions.slice().reverse().map(s=>'<div class="row"><code>'+esc(s.id)+'</code> <span class="tag">'+esc(s.completed?'COMPLETE':'INCOMPLETE')+'</span><br><span class="muted">'+esc(s.researchId)+' · '+s.iterationsCompleted+'/'+s.iterationsRequested+' experiments · score '+Number(s.initialScore).toFixed(4)+' → '+Number(s.finalScore).toFixed(4)+'</span>'+s.experiments.map(e=>'<div class="row"><span class="tag" style="color:'+(e.verdict==='KEEP'?'var(--a)':e.verdict==='REVERT'?'var(--b)':'var(--bad)')+'">'+esc(e.verdict)+'</span> <code>'+esc(e.id)+'</code> Δ '+Number(e.delta??0).toFixed(4)+'<br><span class="muted">'+esc(e.proposal?.hypothesis??'No proposal')+(e.decision?.gateReasons?.length?' · '+e.decision.gateReasons.map(esc).join(' · '):'')+'</span></div>').join('')+'</div>').join('')||'<div class="muted">No completed research Sessions.</div>';
q('#benchmarks').innerHTML=S.benchmarks.map(b=>'<div class="row"><code>'+esc(b.id)+'</code><br><span class="muted">'+esc(b.objective)+' · '+b.cases.length+' fixed cases · baseline '+esc(b.baseline.assembly)+'/'+esc(b.baseline.controller)+'</span></div>').join('');q('#candidates').innerHTML=S.candidates.map(c=>'<div class="row"><code>'+esc(c.id)+'</code> <span class="tag">'+esc(c.kind)+'</span><br><span class="muted">'+esc(c.baseline.assembly)+'/'+esc(c.baseline.controller)+' → '+esc(c.proposed.assembly)+'/'+esc(c.proposed.controller)+'</span></div>').join('')||'<div class="muted">No Candidates.</div>';
const canvas=q('#trajectory'),ctx=canvas.getContext('2d'),scrub=q('#scrub'),frame=q('#frame'),image=q('#replay-image'),missing=q('#replay-missing'),health=q('#health');scrub.max=Math.max(0,replayFrames-1);let timer=null,currentFrame=0;
const pad=i=>String(i).padStart(6,'0'), vector=v=>Array.isArray(v)?v.map(x=>Number(x).toFixed(3)).join(', '):'—', nearest=(values,time)=>{let best=0,delta=Infinity;values.forEach((value,index)=>{const next=Math.abs(Number(value)-time);if(next<delta){delta=next;best=index}});return best}, frameTime=i=>replay?.frameTimes?.[i]??trajectory[i]?.time??0, trajectoryIndex=i=>trajectory.length?nearest(trajectory.map(row=>row.time),frameTime(i)):0, eventFrame=time=>replay?.frameTimes?.length?nearest(replay.frameTimes,Number(time)):trajectory.length?nearest(trajectory.map(row=>row.time),Number(time)):0;
function drawPath(index){ctx.clearRect(0,0,canvas.width,canvas.height);if(!trajectory.length){ctx.fillStyle='#8ea0af';ctx.fillText('No trajectory selected',30,40);return}const pts=trajectory.map(r=>[r.qpos?.[0]??0,r.qpos?.[1]??0]),xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys),span=Math.max(maxX-minX,maxY-minY,.25),map=p=>[60+(p[0]-minX)/span*(canvas.width-120),canvas.height-60-(p[1]-minY)/span*(canvas.height-120)];ctx.strokeStyle='#263442';ctx.lineWidth=1;for(let n=0;n<9;n++){let p=60+n*(canvas.width-120)/8;ctx.beginPath();ctx.moveTo(p,40);ctx.lineTo(p,canvas.height-40);ctx.stroke()}ctx.strokeStyle='#334756';ctx.lineWidth=2;ctx.beginPath();pts.forEach((p,n)=>{let m=map(p);n?ctx.lineTo(...m):ctx.moveTo(...m)});ctx.stroke();ctx.strokeStyle='#65d6ad';ctx.lineWidth=4;ctx.beginPath();pts.slice(0,index+1).forEach((p,n)=>{let m=map(p);n?ctx.lineTo(...m):ctx.moveTo(...m)});ctx.stroke();let m=map(pts[index]);ctx.fillStyle=trajectory[index].healthy===false?'#ff7b72':'#efc66b';ctx.beginPath();ctx.arc(...m,8,0,Math.PI*2);ctx.fill()}
function telemetry(row){const peak=Math.max(0,...(row?.action??[]).map(x=>Math.abs(Number(x))));const cells=[['Simulation time',Number(row?.time??0).toFixed(3)+' s'],['Step',row?.step??'—'],['Pitch',Number(row?.pitchRad??0).toFixed(3)+' rad'],['Body tilt',Number(row?.bodyTiltRad??0).toFixed(3)+' rad'],['Command',vector(row?.motionCommand)],['Measured motion',vector(row?.measuredMotion)],['Foot contact force',vector(row?.footContactForce)],['Peak applied action',peak.toFixed(3)]];q('#frame-telemetry').innerHTML=cells.map(x=>'<div class="cell"><strong>'+esc(x[0])+'</strong>'+esc(x[1])+'</div>').join('');health.textContent=row?.healthy===false?'UNHEALTHY':'HEALTHY';health.className='live-badge '+(row?.healthy===false?'bad':'ok')}
function render(i){currentFrame=Math.max(0,Math.min(replayFrames-1,Number(i)||0));const rowIndex=trajectoryIndex(currentFrame),row=trajectory[rowIndex];if(replay){image.hidden=false;missing.hidden=true;image.src=replay.frameBase+'/'+pad(currentFrame)+'.png';const preload=new Image();preload.src=replay.frameBase+'/'+pad(Math.min(replayFrames-1,currentFrame+1))+'.png'}else{image.hidden=true;missing.hidden=false}scrub.value=String(currentFrame);frame.textContent='rendered frame '+(currentFrame+1)+' / '+replayFrames+' · simulation step '+esc(row?.step)+' · '+Number(frameTime(currentFrame)).toFixed(3)+'s';telemetry(row);drawPath(rowIndex)}
function pause(){if(timer){clearTimeout(timer);timer=null}q('#play').textContent='Play'}function advance(){if(currentFrame>=replayFrames-1){pause();return}const from=frameTime(currentFrame),to=frameTime(currentFrame+1),speed=Number(q('#speed').value)||1,exact=1000*Math.max(0,to-from)/speed;if(exact>=8){render(currentFrame+1);timer=setTimeout(advance,exact);return}const delay=16,target=from+delay*speed/1000;let next=currentFrame+1;while(next<replayFrames-1&&frameTime(next+1)<=target+1e-9)next+=1;render(next);timer=setTimeout(advance,delay)}q('#play').onclick=()=>{if(timer){pause();return}q('#play').textContent='Pause';advance()};q('#previous').onclick=()=>{pause();render(currentFrame-1)};q('#next').onclick=()=>{pause();render(currentFrame+1)};scrub.oninput=()=>{pause();render(Number(scrub.value))};
document.querySelectorAll('[data-event-index]').forEach(node=>node.onclick=()=>{pause();const event=selected.events.rows[Number(node.dataset.eventIndex)];render(eventFrame(event.time??0))});document.addEventListener('keydown',event=>{if(event.target?.matches?.('input,select,textarea'))return;if(event.key==='ArrowLeft'){event.preventDefault();q('#previous').click()}else if(event.key==='ArrowRight'){event.preventDefault();q('#next').click()}else if(event.key===' '){event.preventDefault();q('#play').click()}});
q('#copy-frame').onclick=async()=>{const row=trajectory[trajectoryIndex(currentFrame)]??null,events=(selected?.events.rows??[]).filter(event=>Math.abs(Number(event.time??0)-Number(row?.time??0))<=.011),context={kind:'mujica-frame-context',runId:selected?.id,resultHash:selected?.manifest?.resultHash,replayId:replay?.id??null,replayFrame:currentFrame,simulationStep:row?.step??null,timeSeconds:row?.time??null,healthy:row?.healthy??null,pitchRad:row?.pitchRad??null,bodyTiltRad:row?.bodyTiltRad??null,motionCommand:row?.motionCommand??null,measuredMotion:row?.measuredMotion??null,footContactForce:row?.footContactForce??null,action:row?.action??null,events};const text=JSON.stringify(context,null,2);try{await navigator.clipboard.writeText(text);q('#copy-status').textContent='Copied exact Run/frame context. Paste it to your Coding Agent.'}catch{const area=document.createElement('textarea');area.value=text;document.body.appendChild(area);area.select();document.execCommand('copy');area.remove();q('#copy-status').textContent='Copied frame context.'}};
q('#replay-status').textContent=replay?replay.renderer+' · MuJoCo '+replay.mujocoVersion+' · '+replay.frameCount+' display frames from '+(replay.sourceFrameCount??replay.frameCount)+' authoritative qpos states · '+replay.settings.width+'×'+replay.settings.height:'Generate this Run again with mujica studio to add an authoritative MuJoCo replay.';q('#sampling').textContent=selected?'trajectory '+selected.trajectory.total+' authoritative rows · packaged '+trajectory.length+(selected.trajectory.sourceIndices?' exact replay-mapped states':' · stride '+selected.trajectory.stride):'';render(0);}

const RT=S.researchTimeline??null,timelineEntries=RT?.entries??[],timelineParams=new URLSearchParams(location.hash.slice(1));
const activeTimelineEntry=timelineEntries.find(entry=>entry.key===timelineParams.get('iteration'))??timelineEntries.find(entry=>entry.key===RT?.selectedKey)??null;
const H=S.selectedHardwareCapture??null,T=S.selectedTwinAudit??null;
const A=H
  ? {run:null,hardware:H,replay:S.selectedHardwareReplay,trajectory:H.trajectory.rows}
  : activeTimelineEntry
  ? {run:activeTimelineEntry.acceptedRun,hardware:null,replay:activeTimelineEntry.acceptedReplay}
  : {run:S.selectedRun,hardware:null,replay:S.selectedReplay};
const B=T
  ? {run:null,hardware:null,twin:T,replay:S.selectedTwinReplay,trajectory:T.prediction.rows}
  : activeTimelineEntry
  ? {run:activeTimelineEntry.candidateRun,hardware:null,twin:null,replay:activeTimelineEntry.candidateReplay}
  : {run:S.comparisonRun,hardware:null,twin:null,replay:S.comparisonReplay};
const selectedReview=activeTimelineEntry?.review??S.selectedResearchReview?.review??null;
const researchReviewEntries=S.researchSessions.flatMap(session=>session.experiments.map(experiment=>({session,experiment,review:experiment.visualReview}))).filter(item=>item.review);
const policySelect=q('#policy-select');
const focusedPolicyId=B.run?.subject?.policy??A.run?.subject?.policy??null;
const policyRows=S.policies.slice().sort((a,b)=>(a.id===focusedPolicyId?-1:b.id===focusedPolicyId?1:String(a.training?.id??'').localeCompare(String(b.training?.id??''))||Number(a.seed??0)-Number(b.seed??0)||String(a.id).localeCompare(String(b.id))));
policySelect.innerHTML=policyRows.map(policy=>'<option value="'+esc(policy.id)+'" '+(policy.id===focusedPolicyId?'selected':'')+'>'+esc(policy.training?.id)+' · seed '+esc(policy.seed)+' · '+esc(policy.id)+'</option>').join('');
policySelect.disabled=!policyRows.length;
let selectedPolicyContext=null;
function renderPolicyEvidence(){
  const policy=policyRows.find(item=>item.id===policySelect.value)??policyRows[0]??null;
  if(!policy){q('#policy-stats').innerHTML='<div class="stat"><strong>NONE</strong>Policy</div>';q('#policy-detail').textContent='No frozen Policy artifacts.';q('#copy-policy-context').disabled=true;q('#copy-policy-context').title='No frozen Policy artifacts.';q('#policy-context-status').textContent='No frozen Policy artifacts.';return}
  const candidates=S.candidates.filter(candidate=>candidate.changes?.policy?.to===policy.id);
  const revisions=S.policyRevisions.filter(revision=>revision.policyId===policy.id);
  const status=revisions.length?'PROMOTED':candidates.length?'CANDIDATE':'UNREVIEWED';
  const active=policy.training?.activePolicyFraction;
  const authority=policy.authority?.residualGate;
  const varied=policy.training?.variedDomainParameters??[];
  const curriculum=Object.entries(policy.training?.curriculumCoverage??{});
  const progression=Object.entries(policy.training?.missionProgression??{});
  const progressionSampling=policy.training?.progressionSampling??'sequential';
  const missionPhases=Object.values(policy.training?.missionPhaseCoverage??{});
  const missionOutcomes=Object.values(policy.training?.missionOutcomeCoverage??{});
  const actuatorDelayCoverage=Object.values(policy.training?.actuatorDelayCoverage??{});
  const lateralImpactPairAudit=Object.values(policy.training?.lateralImpactPairAudit??{});
  const interventionTimingCoverage=Object.values(policy.training?.interventionTimingCoverage??{});
  const bilateralSymmetry=policy.training?.bilateralSymmetry??null;
  const deterministicProbe=policy.training?.deterministicMissionProbe??null;
  const deterministicMissionOutcomes=Object.values(deterministicProbe?.missionOutcomeCoverage??{});
  const deterministicDelayCoverage=Object.values(deterministicProbe?.actuatorDelayCoverage??{});
  const deterministicInterventionTiming=Object.values(deterministicProbe?.interventionTimingCoverage??{});
  const checkpointSelection=policy.training?.deterministicCheckpointSelection??null;
  const checkpointCandidates=checkpointSelection?.candidates??[];
  const initialProgramPolicy=checkpointSelection?.initialProgramPolicy??null;
  const warmStart=policy.training?.warmStart??null;
  const programReference=policy.training?.programReference??null;
  const reflexDistillation=policy.training?.reflexDistillation??null;
  const skillExposure=curriculum.filter(([,item])=>item.role==='skill').reduce((sum,[,item])=>sum+Number(item.steps??0),0);
  const missionExposure=curriculum.filter(([,item])=>item.role==='mission').reduce((sum,[,item])=>sum+Number(item.steps??0),0);
  q('#policy-stats').innerHTML=[
    ['Status',status],
    ['Budget',Number(policy.training?.budget??0).toLocaleString()+' steps'],
    ['Episodes',policy.training?.episodes??'—'],
    ['Actor authority',active?Number(active.mean*100).toFixed(1)+'%':'full/undeclared'],
    ['Domain variation',varied.length?varied.length+' dimensions':'exact plant'],
    ['Training structure',progression.length?progression.length+' Mission stages · '+progressionSampling:curriculum.length?skillExposure.toLocaleString()+' / '+missionExposure.toLocaleString()+' steps':'legacy'],
    ['Policy lineage',warmStart?'warm-start · KL ≤ '+Number(warmStart.trustRegion?.maximumMeanKl??0).toFixed(4):'from scratch'],
    ['Program preservation',programReference?'residual RMS ≤ '+Number(programReference.maximumAppliedResidualRms??0).toFixed(3):'none'],
    ['Policy consolidation',policy.training?.eliteReplay?policy.training.eliteReplay.admittedEpisodes+' elite episodes':'none'],
    ['Local reflex course',reflexDistillation?reflexDistillation.demonstrations+' frames · retires @ '+Number(reflexDistillation.untilStep).toLocaleString():'none'],
    ['Bilateral contract',bilateralSymmetry?.validatedInvolution?'VALIDATED':'none'],
    ['Frozen checkpoint',checkpointSelection?Number(checkpointSelection.selectedSteps).toLocaleString()+' / '+Number(checkpointSelection.latestTrainedSteps).toLocaleString():'final weights'],
  ].map(x=>'<div class="stat"><strong class="'+(x[1]==='UNREVIEWED'?'bad':'')+'">'+esc(x[1])+'</strong>'+esc(x[0])+'</div>').join('');
  q('#policy-detail').innerHTML='<span class="tag '+(status==='PROMOTED'?'verdict-KEEP':status==='CANDIDATE'?'verdict-REVERT':'severity-blocking')+'">'+status+'</span> <code>'+esc(policy.id)+'</code>'
    +'<br>Training <code>'+esc(policy.training?.runId)+'</code> · config <code>'+esc(policy.training?.id)+'</code> · seed '+esc(policy.seed)
    +'<br>active actor authority '+(active?esc(Number(active.minimum*100).toFixed(1))+'–'+esc(Number(active.maximum*100).toFixed(1))+'%, mean '+esc(Number(active.mean*100).toFixed(1))+'%':'not recorded')
    +' · mean residual gate '+(Number.isFinite(Number(policy.training?.meanResidualGateScale))?esc(Number(policy.training.meanResidualGateScale).toFixed(3)):'not gated')
    +'<br>domain <code>'+esc(progression.length?'per-stage':policy.training?.domainProfileId??'none')+'</code> · '+(varied.length?'varied '+varied.map(esc).join(', '):'no sampled variation')
    +(curriculum.length?'<br>curriculum '+curriculum.map(([id,item])=>'<code>'+esc(id)+'</code> ['+esc(item.role)+'] '+esc(Number(item.steps??0).toLocaleString())+' steps · '+esc(item.episodesCompleted)+'/'+esc(item.episodesStarted)+' episodes completed').join('<br>'):'')
    +(curriculum.length?'<br>curriculum sampling <code>'+esc(policy.training?.curriculumSampling??'episode-probability')+'</code> · '+curriculum.map(([id,item])=>'<code>'+esc(id)+'</code> target '+esc(Number((item.targetStepShare??0)*100).toFixed(1))+'% / actual '+esc(Number((item.actualStepShare??0)*100).toFixed(1))+'% · actor '+(Number.isFinite(Number(item.activePolicyFraction))?esc(Number(item.activePolicyFraction*100).toFixed(1))+'%':'not recorded')).join(' · '):'')
    +(progression.length?'<br><strong>Mission progression · every episode starts at Mission phase 1 · '+esc(progressionSampling)+'</strong>'+progression.map(([id,item])=>'<br><code>'+esc(id)+'</code> through <code>'+esc(item.throughPhase)+'</code> · '+(progressionSampling==='interleaved-step-share'?'quota '+esc(Number(item.quotaSteps??0).toLocaleString())+' steps · target/actual '+esc(Number((item.targetStepShare??0)*100).toFixed(1))+'% / '+esc(Number((item.actualStepShare??0)*100).toFixed(1))+'%':'scheduled '+esc(Number(item.scheduledStartStep??0).toLocaleString())+'–'+esc(Number(item.scheduledUntilStep??0).toLocaleString())+' steps')+' · observed '+esc(Number(item.observedStartStep??0).toLocaleString())+'–'+esc(Number(item.observedEndStep??0).toLocaleString())+' · '+(item.episodeEndPhase?'ends after causal exit <code>'+esc(item.episodeEndPhase)+'</code> · hard ceiling '+esc(Number(item.episodeEndSeconds??0).toFixed(2))+' s · observed mean '+esc(Number(item.meanObservedDurationSeconds??0).toFixed(2))+' s':'fixed '+esc(Number(item.episodeEndSeconds??0).toFixed(2))+' s episodes')+' · domain <code>'+esc(item.domainProfileId??'none')+'</code> · actor '+esc(Number((item.activePolicyFraction??0)*100).toFixed(1))+'%').join(''):'')
    +(missionPhases.length?'<br><strong>Mission phase learning evidence</strong>'+missionPhases.map(item=>'<br><code>'+esc(item.phase)+'</code> ['+esc(item.intent)+'] '+esc(Number(item.steps??0).toLocaleString())+' steps · actor '+esc(Number((item.activePolicyFraction??0)*100).toFixed(1))+'% · signed progress '+esc(Number(item.commandedProgressM??0).toFixed(3))+' m · reward base/mission/recovery/learned '+esc(Number(item.meanBaseReward??0).toFixed(3))+' / '+esc(Number(item.meanMissionReward??0).toFixed(3))+' / '+esc(Number(item.meanRecoveryReward??0).toFixed(3))+' / '+esc(Number(item.meanLearningReward??0).toFixed(3))).join(''):'')
    +(actuatorDelayCoverage.length?'<br><strong>Actuator-delay authority coverage · stochastic training</strong>'+actuatorDelayCoverage.map(item=>'<br><code>'+esc(item.effectiveActuatorDelaySteps)+' control-step delay</code> · '+esc(item.episodesStarted)+' episodes / '+esc(item.completeMissionEpisodes)+' complete Mission · actor '+esc(Number((item.activePolicyFraction??0)*100).toFixed(1))+'% · contributed/contemporaneous target '+esc(item.actorContributedRecoveryTargetEntryCount??0)+' / '+esc(item.actorRecoveryTargetEntryCount)+' · stable/timeout-free '+esc(item.recoveryStableTransitionCount)+' / '+esc(item.timeoutFreeMissionEpisodes)).join(''):'')
    +(bilateralSymmetry?'<br><strong>Bilateral Policy contract · declared coordinate reflection, not Scenario relabelling</strong><br><code>'+esc(bilateralSymmetry.kind)+'</code> · ABI '+esc(bilateralSymmetry.observationSize)+' Observation / '+esc(bilateralSymmetry.actionSize)+' Action · involution '+esc(bilateralSymmetry.validatedInvolution?'validated':'invalid')+' · normalizer samples '+esc(bilateralSymmetry.normalizerSamplesPerEnvironmentStep)+'× · consistency coefficient '+esc(bilateralSymmetry.policyConsistencyCoefficient)+' · mirrored elite transitions '+esc(bilateralSymmetry.mirroredEliteReplayTransitions??0):'')
    +(lateralImpactPairAudit.length?'<br><strong>Authored lateral-impact pair audit · physical load remains evidence</strong>'+lateralImpactPairAudit.map(item=>'<br><code>'+esc(item.curriculum)+'</code> <span class="tag '+(item.physicallyMirrored?'ok':'severity-investigate')+'">'+esc(item.status)+'</span> · '+item.scenarios.map(scenario=>'<code>'+esc(scenario.scenario)+'</code> '+esc(Number(scenario.lateralImpulseNs).toFixed(2))+' N·s').join(' / ')).join(''):'')
    +(interventionTimingCoverage.length?'<br><strong>Intervention timing · impact end → authority, inside the same recovery budget</strong>'+interventionTimingCoverage.map(item=>{const program=item.programResponseLatencySeconds,actor=item.actorResponseLatencySeconds,programBudget=item.programRecoveryBudgetRemainingSeconds,actorBudget=item.actorRecoveryBudgetRemainingSeconds;return '<br><code>'+esc(item.curriculum)+'</code> / <code>'+esc(item.scenario)+'</code> · Program '+(program?'mean '+esc(Number(program.mean).toFixed(2))+' s latency / '+esc(Number(programBudget?.mean??0).toFixed(2))+' s budget left':'never entered recovery')+' · actor '+(actor?'mean '+esc(Number(actor.mean).toFixed(2))+' s latency / '+esc(Number(actorBudget?.mean??0).toFixed(2))+' s budget left':'never received authority')+' · actor-before-Program '+esc(item.actorBeforeProgramEpisodes)+'/'+esc(item.episodesStarted)}).join(''):'')
    +(missionOutcomes.length?'<br><strong>Stochastic training rollout ledger · exploration evidence, not deployable Policy proof</strong>'+missionOutcomes.map(item=>'<br><code>'+esc(item.curriculum)+'</code> / <code>'+esc(item.scenario)+'</code> · graph end '+esc(item.missionCompletedEpisodes)+'/'+esc(item.episodesStarted)+' · contributed/contemporaneous/total target entries '+esc(item.actorContributedRecoveryTargetEntryCount??0)+'/'+esc(item.actorRecoveryTargetEntryCount)+'/'+esc(item.recoveryTargetEntryCount)+' · stable episodes '+esc(item.episodesWithRecoveryStableTransition)+' · relapse episodes '+esc(item.episodesWithRecoveryRelapse)+' · deadline expiry '+esc(item.recoveryDeadlineExpiredEpisodes)+' · phase timeout '+esc(item.missionPhaseTimeoutEpisodes)+' · timeout-free Missions '+esc(item.timeoutFreeMissionEpisodes)).join(''):'')
    +(deterministicMissionOutcomes.length?'<br><strong>Frozen deterministic Policy probe · actor mean, zero Training-budget steps</strong>'+deterministicMissionOutcomes.map(item=>'<br><code>'+esc(item.curriculum)+'</code> / <code>'+esc(item.scenario)+'</code> · graph end '+esc(item.missionCompletedEpisodes)+'/'+esc(item.episodesStarted)+' · contributed/contemporaneous/total target entries '+esc(item.actorContributedRecoveryTargetEntryCount??0)+'/'+esc(item.actorRecoveryTargetEntryCount)+'/'+esc(item.recoveryTargetEntryCount)+' · stable episodes '+esc(item.episodesWithRecoveryStableTransition)+' · relapse episodes '+esc(item.episodesWithRecoveryRelapse)+' · deadline expiry '+esc(item.recoveryDeadlineExpiredEpisodes)+' · phase timeout '+esc(item.missionPhaseTimeoutEpisodes)+' · timeout-free Missions '+esc(item.timeoutFreeMissionEpisodes)).join(''):'')
    +(deterministicDelayCoverage.length?'<br><strong>Frozen actuator-delay probe · actor mean</strong>'+deterministicDelayCoverage.map(item=>'<br><code>'+esc(item.effectiveActuatorDelaySteps)+' control-step delay</code> · '+esc(item.episodesStarted)+' episodes / '+esc(item.completeMissionEpisodes)+' complete Mission · actor '+esc(Number((item.activePolicyFraction??0)*100).toFixed(1))+'% · target/stable/timeout-free '+esc(item.actorRecoveryTargetEntryCount)+' / '+esc(item.recoveryStableTransitionCount)+' / '+esc(item.timeoutFreeMissionEpisodes)).join(''):'')
    +(deterministicInterventionTiming.length?'<br><strong>Frozen intervention timing · actor mean</strong>'+deterministicInterventionTiming.map(item=>'<br><code>'+esc(item.curriculum)+'</code> / <code>'+esc(item.scenario)+'</code> · actor-before-Program '+esc(item.actorBeforeProgramEpisodes)+'/'+esc(item.episodesStarted)+' · actor latency '+(item.actorResponseLatencySeconds?esc(Number(item.actorResponseLatencySeconds.mean).toFixed(2))+' s':'never')+' · remaining recovery budget '+(item.actorRecoveryBudgetRemainingSeconds?esc(Number(item.actorRecoveryBudgetRemainingSeconds.mean).toFixed(2))+' s':'none')).join(''):'')
    +(checkpointSelection?'<br><strong>Complete-Mission Policy selection · one no-reset job, actor mean</strong><br>selected '+esc(Number(checkpointSelection.selectedSteps).toLocaleString())+' / '+esc(Number(checkpointSelection.latestTrainedSteps).toLocaleString())+' Training steps · '+(checkpointSelection.selectedProgramEquivalentInitialPolicy?'kept the Program-equivalent step 0 Policy because no learned checkpoint improved the integrated Mission':'selected learned weights on integrated Mission evidence')+' · '+(checkpointSelection.restoredEarlierCheckpoint?'restored earlier deployable weights':'kept final weights')+' · tie-break <code>'+esc(checkpointSelection.tieBreak)+'</code>'+(initialProgramPolicy?'<br><strong>Step 0 safety baseline</strong> · <code>'+esc(initialProgramPolicy.programController)+'</code> + exactly zero residual · max raw actor mean '+esc(initialProgramPolicy.maximumAbsoluteRawActorMean)+' · walking, impact, self-righting, resumption, redirection, traversal, and stop are evaluated together<br><strong>Replacement rule</strong> · bilateral worst-case complete-Mission improvement with no integrated-outcome regression; local actor target entry alone is diagnostic':'')+checkpointCandidates.map(item=>'<br><code>'+esc(Number(item.steps).toLocaleString())+'</code> '+(item.selected?'<span class="tag verdict-KEEP">SELECTED</span> ':'')+(item.programSafeAgainstInitial?'<span class="tag '+(item.programSafeAgainstInitial.eligible?'ok':'severity-investigate')+'">'+(item.programSafeAgainstInitial.eligible?'WHOLE-MISSION ELIGIBLE':'LOCAL EVIDENCE ONLY')+'</span> ':'')+'balanced timeout-free '+esc(item.rank.minimumTimeoutFreeMissionsPerScenario)+' / total '+esc(item.rank.timeoutFreeMissionEpisodes)+' · balanced stable '+esc(item.rank.minimumRecoveryStableTransitionsPerScenario)+' / total '+esc(item.rank.recoveryStableTransitionCount)+' · balanced contributed target '+esc(item.rank.minimumActorContributedTargetEntryEpisodesPerScenario??0)+' / total '+esc(item.rank.actorContributedTargetEntryEpisodes??0)+' · contemporaneous '+esc(item.rank.minimumActorTargetEntryEpisodesPerScenario)+' / '+esc(item.rank.actorTargetEntryEpisodes)+' · relapse '+esc(item.rank.recoveryRelapseCount)+' · phase-timeout episodes '+esc(item.rank.missionPhaseTimeoutEpisodes)+' · worst/mean target progress '+esc(Number(item.rank.minimumRecoveryStableProgress).toFixed(3))+' / '+esc(Number(item.rank.meanRecoveryStableProgress).toFixed(3))).join(''):'')
    +(warmStart?'<br><strong>Warm-start trust region · frozen Policy lineage</strong><br>parent <code>'+esc(warmStart.policy)+'</code> · weights byte-identical at step 0 · normalizer <code>'+esc(warmStart.normalizerMode)+'</code> · anchor <code>'+esc(warmStart.anchorDistribution)+'</code> ('+esc(warmStart.anchorObservationCount)+' active states) · <code>'+esc(warmStart.trustRegion?.kind)+'</code> coefficient '+esc(warmStart.trustRegion?.coefficient)+' · hard fixed-anchor mean KL ≤ '+esc(warmStart.trustRegion?.maximumMeanKl)+' · measured '+esc(Number(warmStart.maximumObservedMeanKl??0).toFixed(6))+' · accepted/rolled back optimizer steps '+esc(warmStart.acceptedOptimizerSteps)+' / '+esc(warmStart.rolledBackOptimizerSteps):'')
    +(programReference?'<br><strong>Program-reference trust region · complete-Mission physical preservation</strong><br><code>'+esc(programReference.programController)+'</code> · '+esc(programReference.retainedActiveStates)+' / '+esc(programReference.observedActiveStates)+' actor-authorized Program states retained · target exactly zero residual · coefficient '+esc(programReference.coefficient)+' · hard applied-residual RMS ≤ '+esc(programReference.maximumAppliedResidualRms)+' · measured '+esc(Number(programReference.maximumObservedAppliedResidualRms??0).toFixed(6))+' · maximum attempted '+esc(Number(programReference.maximumAttemptedAppliedResidualRms??0).toFixed(6))+' · accepted/rolled back optimizer steps '+esc(programReference.acceptedOptimizerSteps)+' / '+esc(programReference.rolledBackOptimizerSteps)+' · <span class="tag ok">'+esc(programReference.authorityBoundary?.reference??'training-only')+'</span> reference / <span class="tag ok">'+esc(programReference.authorityBoundary?.promotion??'locked-judge-only')+'</span> promotion'+Object.values(programReference.coverage??{}).map(item=>'<br><code>'+esc(item.curriculum)+'</code> / <code>'+esc(item.scenario)+'</code> · active states '+esc(item.retainedActiveStates)+' / '+esc(item.observedActiveStates)+' · phases '+Object.entries(item.missionPhases??{}).map(([phase,count])=>'<code>'+esc(phase)+'</code> '+esc(count)).join(' / ')).join(''):'')
    +(policy.training?.eliteReplay?'<br><strong>Elite recovery replay · exploration-to-mean consolidation</strong><br>trigger <code>'+esc(policy.training.eliteReplay.trigger)+'</code> · scope <code>'+esc(policy.training.eliteReplay.scope??'all-progression')+'</code> · admitted '+esc(policy.training.eliteReplay.admittedEpisodes)+' episodes / '+esc(policy.training.eliteReplay.admittedTransitions)+' source + '+esc(policy.training.eliteReplay.mirroredTransitions??0)+' mirrored transitions · retained '+esc(policy.training.eliteReplay.retainedTransitions)+' · tail '+esc(policy.training.eliteReplay.tailSteps)+' steps · coefficient '+esc(policy.training.eliteReplay.coefficient)+Object.values(policy.training.eliteReplay.admissionCoverage??{}).map(item=>'<br><code>'+esc(item.curriculum)+'</code> / <code>'+esc(item.scenario)+'</code> · '+(item.completeMissionStage?'complete Mission':'diagnostic prefix')+' · admitted '+esc(item.episodes)+' episodes / '+esc(item.transitions)+' source + '+esc(item.mirroredTransitions??0)+' mirrored transitions').join(''):'')
    +(reflexDistillation?'<br><strong>Local reflex course · Training-only physical proxy, continuous-Mission Judge</strong><br>search <code>'+esc(reflexDistillation.search)+'</code> · '+esc(reflexDistillation.demonstrations)+' frames · roles '+Object.entries(reflexDistillation.roles??{}).map(([role,count])=>'<code>'+esc(role)+'</code> '+esc(count)).join(' / ')+' · sides '+(reflexDistillation.sides??[]).map(side=>'<code>'+esc(side)+'</code>').join(' / ')+' · coefficient '+esc(reflexDistillation.coefficient)+' → 0 by step '+esc(Number(reflexDistillation.untilStep).toLocaleString())+' · <span class="tag severity-investigate">'+esc(reflexDistillation.searchAuthority)+'</span> search / <span class="tag ok">'+esc(reflexDistillation.judgeAuthority)+'</span> Judge':'')
    +(policy.training?.missionReward?'<br>Mission reward weights <code>'+esc(JSON.stringify(policy.training.missionReward))+'</code>':'')
    +(policy.training?.recoveryReward?'<br>Recovery reward weights <code>'+esc(JSON.stringify(policy.training.recoveryReward))+'</code>':'')
    +'<br>authority '+esc(policy.authority?.kind??'direct policy')+(authority?' · modes '+esc((authority.allowedModes??[]).join(', '))+' · requires '+esc(JSON.stringify(authority.requiredTelemetry??{}))+' · safe envelope min '+esc(JSON.stringify(authority.minimumTelemetry??{}))+' / max '+esc(JSON.stringify(authority.maximumTelemetry??{}))+' · ramp '+esc(authority.rampSeconds??0)+'s':'')
    +'<br><span class="muted">model '+esc(policy.modelHash?.slice?.(0,12))+' · Runtime '+esc(policy.runtimeVersion)+' · MuJoCo '+esc(policy.mujocoVersion)+' · integrity '+esc(policy.integrity)+'</span>'
    +(candidates.length?'<br>locked Candidate '+candidates.map(candidate=>'<code>'+esc(candidate.id)+'</code>').join(', '):'<br><span class="bad">No Candidate definition binds this Policy to a locked Judge.</span>')
    +(revisions.length?'<br>Policy Revision '+revisions.map(revision=>'<code>'+esc(revision.id)+'</code>').join(', '):'');
  selectedPolicyContext={
    kind:'mujica-policy-training-context',
    authority:'immutable-training-evidence',
    policy:{
      id:policy.id,
      modelHash:policy.modelHash,
      runtimeVersion:policy.runtimeVersion,
      mujocoVersion:policy.mujocoVersion,
      training:policy.training,
      authority:policy.authority,
      integrity:policy.integrity,
    },
    promotion:{status,policyRevisionIds:revisions.map(revision=>revision.id),candidateIds:candidates.map(candidate=>candidate.id)},
    headlessArgv:{
      retrain:['train','.', '--training',policy.training.id,'--seed',String(policy.seed)],
      judge:candidates[0]?['candidate','.', '--candidate',candidates[0].id]:null,
    },
    authorityBoundary:{trainingReward:'diagnostic-only',promotion:'locked-judge-only',visualInput:'hypothesis-only'},
  };
  q('#copy-policy-context').disabled=false;q('#copy-policy-context').removeAttribute('title');q('#policy-context-status').textContent='The copied context includes exact retraining and locked Candidate commands.';
}
policySelect.onchange=renderPolicyEvidence;renderPolicyEvidence();
if(RT){
  q('#research-cockpit').hidden=false;
  q('#artifact-stats').hidden=true;
  const labSessions=S.researchSessions.filter(session=>session.researchId===RT.labId).sort((a,b)=>String(a.startedAt??'').localeCompare(String(b.startedAt??'')));
  const rows=labSessions.flatMap(session=>session.experiments.map(experiment=>({
    key:session.id+'/'+experiment.id,
    session,
    experiment,
    reviewEntry:timelineEntries.find(entry=>entry.key===session.id+'/'+experiment.id)??null,
  })));
  const keep=rows.filter(row=>row.experiment.verdict==='KEEP').length,revert=rows.filter(row=>row.experiment.verdict==='REVERT').length,crash=rows.filter(row=>!['KEEP','REVERT'].includes(row.experiment.verdict)).length;
  const latestSession=labSessions.at(-1);
  q('#research-progress-stats').innerHTML=[['Iterations',rows.length],['KEEP',keep],['REVERT',revert],['CRASH',crash],['Visual reviews',timelineEntries.length+'/'+rows.length],['Latest accepted score',Number(latestSession?.finalScore??0).toFixed(3)]].map(x=>'<div class="stat"><strong>'+esc(x[1])+'</strong>'+esc(x[0])+'</div>').join('');
  const sessionSelect=q('#timeline-session');
  sessionSelect.innerHTML='<option value="ALL">All sessions</option>'+labSessions.slice().reverse().map((session,index)=>'<option value="'+esc(session.id)+'">'+esc(new Date(session.startedAt).toLocaleString())+' · '+session.iterationsCompleted+' iteration'+(session.iterationsCompleted===1?'':'s')+'</option>').join('');
  if(RT.sessionId)sessionSelect.value=RT.sessionId;
  const renderTimeline=()=>{
    const sessionValue=sessionSelect.value,outcome=q('#timeline-outcome').value,sort=q('#timeline-sort').value;
    const visible=rows.filter(row=>(sessionValue==='ALL'||row.session.id===sessionValue)&&(outcome==='ALL'||row.experiment.verdict===outcome));
    visible.sort((a,b)=>sort==='latest'?Number(b.experiment.sequence??0)-Number(a.experiment.sequence??0)||String(b.session.startedAt).localeCompare(String(a.session.startedAt)):sort==='score'?Number(b.experiment.delta??-Infinity)-Number(a.experiment.delta??-Infinity):sort==='violations'?Number(a.experiment.decision?.candidateViolationCount??Infinity)-Number(b.experiment.decision?.candidateViolationCount??Infinity):String(a.session.startedAt).localeCompare(String(b.session.startedAt))||Number(a.experiment.sequence??0)-Number(b.experiment.sequence??0));
    q('#timeline-list').innerHTML=visible.map(row=>{const experiment=row.experiment,active=row.key===activeTimelineEntry?.key,reviewed=Boolean(row.reviewEntry),sequence=Number(experiment.sequence??row.session.experiments.indexOf(experiment)+1);return '<div class="iteration '+(active?'active':'')+'"><div class="sequence">#'+sequence+'</div><div><span class="tag verdict-'+esc(experiment.verdict)+'">'+esc(experiment.verdict??'CRASH')+'</span> <strong>'+esc(experiment.proposal?.strategy??'failed experiment')+'</strong><br><span class="'+(Number(experiment.delta??0)>=0?'delta-good':'delta-bad')+'">score Δ '+(Number(experiment.delta??0)>=0?'+':'')+Number(experiment.delta??0).toFixed(4)+'</span> · gates '+esc(experiment.decision?.previousViolationCount??'—')+' → '+esc(experiment.decision?.candidateViolationCount??'—')+'<br><span class="muted">'+esc(experiment.proposal?.hypothesis??experiment.error??'No hypothesis recorded')+'</span></div><button data-timeline-key="'+esc(row.key)+'" '+(reviewed?'':'disabled')+'>'+(active?'Viewing':reviewed?'Compare':'Metrics only')+'</button></div>'}).join('')||'<div class="muted">No iterations match these filters.</div>';
  };
  const selectedExperiment=rows.find(row=>row.key===activeTimelineEntry?.key)?.experiment;
  q('#timeline-detail').innerHTML=activeTimelineEntry&&selectedExperiment
    ? '<span class="tag verdict-'+esc(selectedReview?.judge.verdict)+'">'+esc(selectedReview?.judge.verdict)+'</span> Iteration #'+esc(selectedExperiment.sequence)+' · '+esc(selectedReview?.proposal.strategy)+'<br><strong>'+esc(selectedReview?.proposal.hypothesis)+'</strong><br>accepted score '+Number(selectedReview?.accepted.score).toFixed(4)+' → candidate '+Number(selectedReview?.candidate.score).toFixed(4)+' · witness Δ '+(Number(selectedReview?.selectedCase.candidateScoreDelta)>=0?'+':'')+Number(selectedReview?.selectedCase.candidateScoreDelta).toFixed(4)+'<br><span class="muted">Gate decision: '+esc(selectedReview?.judge.decision.selectionReason)+' · witness case '+esc(selectedReview?.selectedCase.id)+'</span>'
    : 'No reviewed iteration is selected.';
  q('#timeline-list').onclick=event=>{const button=event.target.closest?.('[data-timeline-key]');if(!button||button.disabled)return;const params=new URLSearchParams(location.hash.slice(1));params.set('iteration',button.dataset.timelineKey);location.hash=params.toString();location.reload()};
  sessionSelect.onchange=renderTimeline;q('#timeline-outcome').onchange=renderTimeline;q('#timeline-sort').onchange=renderTimeline;renderTimeline();
}
q('#copy-selected-review').disabled=!selectedReview;
if(!selectedReview){q('#copy-selected-review').title='This Run pair is not bound to a Research Review.';q('#selected-review-status').textContent='This Run pair is not bound to a Research Review.';}
q('#selected-research-review').innerHTML=selectedReview
  ? '<span class="tag" style="color:'+(selectedReview.judge.verdict==='KEEP'?'var(--a)':'var(--b)')+'">'+esc(selectedReview.judge.verdict)+'</span> <code>'+esc(selectedReview.lineage.experimentId)+'</code> · '+esc(selectedReview.lineage.researchId)
    +'<br><strong>'+esc(selectedReview.proposal.hypothesis)+'</strong>'
    +'<br><span class="muted">Brief '+esc(selectedReview.lineage.researchBriefId??'none')+' · observations '+esc(selectedReview.lineage.observationIds.join(', ')||'none')+'</span>'
    +'<br>Witness case <code>'+esc(selectedReview.selectedCase.id)+'</code> · '+esc(selectedReview.selectedCase.selectionPolicy)+' · Δ '+Number(selectedReview.selectedCase.candidateScoreDelta).toFixed(4)
    +'<br><span class="muted">'+esc(selectedReview.selectedCase.selectionReason)+'</span>'
    +'<br><code>'+esc(selectedReview.accepted.id)+'</code> accepted → <code>'+esc(selectedReview.candidate.id)+'</code> candidate'
    +(selectedReview.judge.decision.gateReasons.length?'<br><span class="bad">'+selectedReview.judge.decision.gateReasons.map(esc).join(' · ')+'</span>':'')
  : 'This Run pair is not bound to a Research Review. Open one with <code class="cli" title="Click to copy">mujica studio . --research-lab ID --session ID --experiment ID</code>.';
A.trajectory=A.trajectory??A.run?.trajectory.rows??[];B.trajectory=B.trajectory??B.run?.trajectory.rows??[];
const pad=i=>String(i).padStart(6,'0'),vector=v=>Array.isArray(v)?v.map(x=>Number(x).toFixed(3)).join(', '):'—';
const packagedReplay=replay=>typeof replay?.frameBase==='string'&&replay.frameBase.length>0;
const renderedFrameCount=replay=>packagedReplay(replay)?replay.frameCount:0;
const replayCaption=replay=>packagedReplay(replay)?replay.renderer+' · '+replay.frameCount+' display / '+(replay.sourceFrameCount??replay.frameCount)+' source states':replay.renderer+' · no packaged PNG frames';
const timesFor=side=>side.replay?.frameTimes?.length?side.replay.frameTimes.map(Number):side.trajectory.map(row=>Number(row.time??0));
A.times=timesFor(A);B.times=timesFor(B);
const clockTimes=[...new Set([...A.times,...B.times].map(time=>Number(time).toFixed(9)))].map(Number).sort((a,b)=>a-b);
if(!clockTimes.length)clockTimes.push(0);
const atOrBefore=(times,time)=>{let found=0;for(let i=0;i<times.length;i++){if(Number(times[i])<=time+1e-9)found=i;else break}return found};
const rowAt=(side,time)=>side.trajectory[atOrBefore(side.trajectory.map(row=>Number(row.time??0)),time)]??null;
const sideFrame=(side,time)=>side.times.length?atOrBefore(side.times,time):0;
q('#stats').innerHTML=[['Assemblies',S.assemblies.length],['Runs',S.runs.length],['Compared Runs',B.run?2:A.run?1:0],['Rendered frames',renderedFrameCount(A.replay)+renderedFrameCount(B.replay)],['Design Study',DS?1:0],['Dynamic Probe',DP?DP.successfulScenarios+'/'+DP.scenarios.length:'none'],['Development Review',DR?1:0],['Device replay',H?1:0],['Twin audit',T?1:0],['Hardware Captures',S.hardwareCaptures.length],['Human observations',S.humanObservations.length],['Research Briefs',S.researchBriefs.length],['Research Reviews',researchReviewEntries.length],['Policies',S.policies.length],['Robot revisions',S.revisions.length]].map(x=>'<div class="stat"><strong>'+x[1]+'</strong>'+x[0]+'</div>').join('');
const replayEvidence=replay=>replay?'<div class="row">replay <code>'+esc(replay.id)+'</code>'+(packagedReplay(replay)?' · '+replay.frameCount+' frames':' · no packaged PNG frames')+'</div>':'';
const runEvidence=(label,side)=>side.run?'<div class="row"><span class="tag">'+label+'</span> <code>'+esc(side.run.id)+'</code></div><div class="row"><code>'+esc(side.run.subject?.assembly??'unknown assembly')+'</code> / <code>'+esc(side.run.subject?.controller??'unknown controller')+'</code><br>base '+esc(side.run.subject?.base??'—')+' · seed '+esc(side.run.manifest?.seed)+' · result '+esc(side.run.manifest?.resultHash?.slice?.(0,12))+'</div>'+replayEvidence(side.replay):side.hardware?'<div class="row"><span class="tag">'+esc(side.hardware.mode)+'</span> <code>'+esc(side.hardware.id)+'</code></div><div class="row">episode <code>'+esc(side.hardware.episode.id)+'</code><br>capture '+esc(side.hardware.captureHash.slice(0,12))+' · episode '+esc(side.hardware.episode.hash.slice(0,12))+'</div><div class="row">bundle <code>'+esc(side.hardware.bundle.id)+'</code><br>'+esc(side.hardware.bundleHash.slice(0,12))+' · '+esc(side.hardware.environment)+'</div>'+replayEvidence(side.replay):side.twin?'<div class="row"><span class="tag">derived model-fit evidence</span> <code>'+esc(side.twin.id)+'</code></div><div class="row">audit '+esc(side.twin.auditHash.slice(0,12))+' · '+esc(side.twin.summary.transitionCount)+' one-step transitions</div>'+replayEvidence(side.replay):'<div class="muted">'+label+' not selected.</div>';
const hasRunComparison=Boolean(B.run);
q('#run').innerHTML=H
  ? runEvidence('device telemetry',A)+runEvidence('frozen twin',B)
  : hasRunComparison
    ? runEvidence('baseline',A)+runEvidence('subject',B)
    : runEvidence('run',A);
const missionFor=side=>side.run?.metrics?.mission??null,missionA=missionFor(A),missionB=missionFor(B),missionVisible=Boolean(missionA||missionB);
let selectedMissionContext=null;
if(missionVisible){
  q('#mission-evidence').hidden=false;q('#mission-b-card').hidden=!missionB;
  const missionHtml=(side,label)=>{const mission=missionFor(side);if(!mission)return'<div class="muted">No integrated Mission evidence.</div>';return mission.phases.map(phase=>'<div class="row seek mission-phase" data-mission-time="'+esc(phase.atSeconds)+'"><span class="tag">'+esc(label)+'</span> <span class="tag '+(phase.timedOut?'bad':'good')+'">'+esc(phase.timedOut?'TIMEOUT':phase.transitionCause??'observed')+'</span> <code>'+esc(phase.id)+'</code> · '+esc(phase.intent)+' · '+Number(phase.atSeconds).toFixed(2)+'–'+Number(phase.endSeconds).toFixed(2)+'s<br><strong>'+esc(phase.name)+'</strong><br><span class="muted">exit <code>'+esc(phase.exit?.kind??'authored-clock')+'</code> · condition '+esc(phase.exitConditionMet===false?'not met':'met')+' · '+esc(phase.requiredCapabilities.join(', '))+' · observed '+Number(phase.observedDurationSeconds).toFixed(2)+'s · healthy '+Number(phase.healthyFraction*100).toFixed(1)+'% · planar error '+Number(phase.meanPlanarTrackingErrorMps).toFixed(3)+' m/s · yaw error '+Number(phase.meanYawRateTrackingErrorRadPerSec).toFixed(3)+' rad/s · Controller modes '+esc(phase.controllerModes.join(', ')||'unreported')+'</span></div>').join('')};
  q('#mission-a').innerHTML=missionHtml(A,'A');q('#mission-b').innerHTML=missionHtml(B,'B');
  const mission=missionA??missionB;
  const relapseSummary='A '+esc(A.run?.metrics?.recoveryRelapseCount??0)+(missionB?' · B '+esc(B.run?.metrics?.recoveryRelapseCount??0):'');
  q('#mission-stats').innerHTML=[['Promotion authority','Mission Suite'],['Phase authority',mission.phaseAuthority==='runtime-events'?'Runtime events':'Authored clock'],['Recovery relapses',relapseSummary],['Timed-out phases',mission.phases.filter(phase=>phase.timedOut).length],['Reset inside Case','0'],['Initial resets',mission.episodeResetCount],['Named phases',mission.phaseCount],['Capabilities',mission.requiredCapabilities.length],['Suite reset policy','between Cases only']].map(x=>'<div class="stat"><strong>'+esc(x[1])+'</strong>'+esc(x[0])+'</div>').join('');
  const missionSideContext=side=>side.run?{runId:side.run.id,resultHash:side.run.manifest?.resultHash,subject:side.run.subject,seed:side.run.manifest?.seed,task:side.run.inputs?.task,scenario:side.run.inputs?.scenario,mission:side.run.metrics?.mission,recoveryRelapse:{contract:side.run.inputs?.task?.recoveryRelapse??null,count:side.run.metrics?.recoveryRelapseCount??0},headlessArgv:['simulate','.', '--assembly',side.run.subject.assembly,'--controller',side.run.subject.controller,'--task',side.run.inputs?.task?.id,'--scenario',side.run.inputs?.scenario?.id,'--seed',String(side.run.manifest?.seed)]}:null;
  selectedMissionContext={kind:'mujica-continuous-mission-context',authority:'immutable-end-to-end-evidence',resetBoundary:{withinCase:'forbidden',betweenSuiteCases:'required'},baseline:missionSideContext(A),subject:missionSideContext(B),authorityBoundary:{skillRuns:'training-and-diagnosis',missionCase:'end-to-end-witness',missionSuiteJudge:'promotion-only',visualInput:'hypothesis-only'}};
}
const qualityKeys=['meanJointJerkRadPerSec3','meanBodyAngularJerkRadPerSec3','meanActionSlewRatePerSec','actuatorSaturationRate','meanFootSlipSpeedMps','peakFootContactImpactNPerSec','peakFootContactForceNewton','totalFootSlipDistanceM'];
const recoveryRun=Boolean(A.run?.metrics?.selfRightingTask||B.run?.metrics?.selfRightingTask);
const metricSpecs=recoveryRun
  ? [['selfRightingSuccess',false],['timeToStableStandSeconds',true],['stableStandingDwellSeconds',false],['recoveryRelapseCount',true],['finalBodyTiltRad',true],['finalBaseHeightM',false],['minimumJointLimitMarginRad',false],['disallowedCollisionSteps',true]]
  : qualityKeys.map(key=>[key,true]);
q('#metrics').innerHTML=T
  ? '<tr><th>Residual metric</th><th>RMSE</th><th>Maximum</th><th>Worst transition</th></tr>'+Object.entries(T.summary.metrics).map(([key,value])=>'<tr><td>'+esc(key)+'</td><td>'+Number(value.rmse).toPrecision(4)+'</td><td>'+Number(value.maximumMagnitude).toPrecision(4)+'</td><td>'+esc(value.worstTransition)+'</td></tr>').join('')+'<tr><td>Worst named joint position</td><td>'+esc(T.summary.perJoint?.worstPosition?.name??'—')+'</td><td>'+Number(T.summary.perJoint?.worstPosition?.positionRmse??0).toPrecision(4)+'</td><td>State ABI</td></tr><tr><td>Worst named joint velocity</td><td>'+esc(T.summary.perJoint?.worstVelocity?.name??'—')+'</td><td>'+Number(T.summary.perJoint?.worstVelocity?.velocityRmse??0).toPrecision(4)+'</td><td>State ABI</td></tr>'
  : H
  ? [['Capture mode',H.mode],['Actuation authorized',String(H.actuationAuthorized)],['Kinematics','device-reported'],['Geometry','frozen digital twin'],['Visual ground truth','false'],['Contact truth','reported telemetry only'],['Hardware verification','unchanged']].map(item=>'<tr><td>'+esc(item[0])+'</td><td>'+esc(item[1])+'</td></tr>').join('')
  : !hasRunComparison
    ? '<tr><th>Metric</th><th>Value</th></tr>'+metricSpecs.map(([key])=>{const value=Number(A.run?.metrics?.[key]);return '<tr><td>'+esc(key)+'</td><td>'+esc(Number.isFinite(value)?value.toFixed(4):'—')+'</td></tr>'}).join('')
    : '<tr><th>Metric</th><th>A</th><th>B</th><th>Δ</th></tr>'+metricSpecs.map(([key,lowerBetter])=>{const a=Number(A.run?.metrics?.[key]),b=Number(B.run?.metrics?.[key]),hasA=Number.isFinite(a),hasB=Number.isFinite(b),delta=b-a,good=lowerBetter?delta<=0:delta>=0;return '<tr><td>'+esc(key)+'</td><td>'+esc(hasA?a.toFixed(4):'—')+'</td><td>'+esc(hasB?b.toFixed(4):'—')+'</td><td class="'+(hasA&&hasB?(good?'delta-good':'delta-bad'):'')+'">'+esc(hasA&&hasB?(delta>=0?'+':'')+delta.toFixed(4):'—')+'</td></tr>'}).join('');
if(recoveryRun&&!H){
  q('#metrics-heading').textContent=hasRunComparison?'Self-righting outcome deltas':'Self-righting outcome';
  q('#metrics-note').textContent=hasRunComparison?'Δ is subject − baseline; green follows each recovery metric’s declared direction, not a blanket lower-is-better rule.':'Single immutable Run; add --compare-run only when a meaningful same-scenario baseline exists.';
}
if(H){
  q('#replay-heading').textContent=T?'Device telemetry ↔ one-step frozen MuJoCo prediction':'Device telemetry → frozen MuJoCo digital twin';
  q('#primary-heading').innerHTML='Device telemetry <span class="tag">'+esc(H.mode)+'</span>';
  q('#comparison-card').hidden=!T;q('#replay-grid').style.gridTemplateColumns=T?'1fr 1fr':'1fr';
  if(T)q('#comparison-heading').innerHTML='Frozen twin prediction <span class="tag">one-step</span>';
  q('#copy-frame').textContent=T?'Copy exact residual transition for Agent':'Copy exact device frame context for Agent';
  q('#evidence-heading').textContent='Capture evidence';
  q('#metrics-heading').textContent=T?'Digital twin residual summary':'Authority boundary';q('#metrics-note').textContent=T?'Every prediction resets from the previous device state; residuals do not accumulate rollout drift.':'Projection aids diagnosis; it grants no additional evidence or control authority.';
  q('#device-provenance').hidden=false;
  q('#twin-residual').hidden=!T;
  q('#research-review-provenance').hidden=true;
  q('#attention-guidance').textContent='Only faults and recorded human hypotheses associated with this selected device episode belong in the focused queue.';
  q('#device-provenance-detail').innerHTML='<code>'+esc(H.id)+'</code> / <code>'+esc(H.episode.id)+'</code><br>device-reported qpos/qvel → State ABI <code>'+esc(H.bundle.stateContractHash.slice(0,12))+'</code> → Bundle <code>'+esc(H.bundle.id)+'</code> → MuJoCo frames'+(T?'<br>Audit <code>'+esc(T.id)+'</code> compares the next device state with one frozen-twin step using device <code>appliedAction</code>.':'')+'<br><span class="muted">State ABI '+esc(H.bundle.stateContractAuthority)+' · source '+esc(H.bundle.sourceKind)+' · maximum bundle mode '+esc(H.bundle.maximumCaptureMode)+'</span>';
}else if(RT&&activeTimelineEntry){
  q('#comparison-card').hidden=false;q('#replay-grid').style.gridTemplateColumns='1fr 1fr';
  q('#replay-heading').textContent='Selected robot-research iteration · accepted ↔ candidate';
  q('#primary-heading').innerHTML='Accepted baseline <span class="tag">A</span>';
  q('#comparison-heading').innerHTML='Candidate change <span class="tag">B</span>';
  q('#copy-frame').textContent='Copy selected iteration + frame for Agent';
  q('#evidence-heading').textContent='Selected iteration evidence';
  q('#attention-guidance').textContent='Focused failures from the selected accepted/candidate Run pair, followed by recorded human hypotheses.';
}else if(A.run){
  q('#comparison-card').hidden=!B.run;q('#replay-grid').style.gridTemplateColumns=B.run?'1fr 1fr':'1fr';
  if(recoveryRun)q('#replay-heading').textContent=B.run?'Self-righting morphology comparison · shared fallen pose':'Self-righting robot replay · exact fallen pose';
  else if(!B.run)q('#replay-heading').textContent='Authoritative MuJoCo robot replay';
  q('#primary-heading').innerHTML=esc(A.run.subject?.assembly??(B.run?'Baseline':'Run'))+' <span class="tag">'+(B.run?'A':'Run')+'</span>';
  if(B.run)q('#comparison-heading').innerHTML=esc(B.run.subject?.assembly??'Subject')+' <span class="tag">B</span>';
  else q('#copy-frame').textContent='Copy frame context for Agent';
}
const sel=q('#assembly');sel.innerHTML=S.assemblies.map(a=>'<option '+(a.id===S.selectedAssembly?'selected':'')+' value="'+esc(a.id)+'">'+esc(a.id)+'</option>').join('');
function showAssembly(){const a=S.assemblies.find(x=>x.id===sel.value);q('#assembly-detail').innerHTML='<div class="row">hash <code>'+esc(a.hash.slice(0,16))+'</code><br>mass '+a.totalMassKg.toFixed(3)+' kg · component cost '+a.componentCost+'</div><h3>Components</h3><div>'+a.components.map(c=>'<div class="row"><span class="tag">'+esc(c.componentId)+'</span> <code>'+esc(JSON.stringify(c.config||{}))+'</code></div>').join('')+'</div><h3>Observation '+a.observationContract.size+'</h3><div>'+a.observationContract.channels.map(c=>'<span class="tag">'+esc(c.name)+' ['+c.size+']</span>').join('')+'</div><h3>Action '+a.actionContract.size+'</h3><div>'+a.actionContract.channels.map(c=>'<span class="tag">'+esc(c.name)+' ['+c.size+']</span>').join('')+'</div>'}sel.onchange=showAssembly;showAssembly();
const eventRows=[...(A.run?.events.rows??[]).map(event=>({side:'A',event})),...(B.run?.events.rows??[]).map(event=>({side:'B',event}))].sort((a,b)=>Number(a.event.time??0)-Number(b.event.time??0));
q('#events').innerHTML=eventRows.map((item,index)=>'<div class="row seek" data-event-index="'+index+'"><span class="tag">'+item.side+'</span> <code>'+Number(item.event.time??0).toFixed(3)+'s</code> '+esc(item.event.type)+'<div class="muted">'+esc(JSON.stringify(item.event))+'</div></div>').join('')||'<div class="muted">No events.</div>';
const captureRows=(S.hardwareCaptures??[]).slice().sort((a,b)=>String(b.endedAt??'').localeCompare(String(a.endedAt??'')));
q('#captures').innerHTML=captureRows.map((capture,index)=>'<div class="row seek" data-capture-index="'+index+'"><span class="tag '+(capture.status==='ABORTED'?'severity-blocking':'severity-info')+'">'+esc(capture.status)+'</span> <code>'+esc(capture.id)+'</code><br><span class="muted">'+esc(capture.mode)+' · '+esc(capture.environment)+' · event '+esc(capture.attentionEventIndex)+'/'+esc(capture.transcriptLength)+(capture.reasons?.length?' · '+capture.reasons.map(esc).join(' · '):'')+'</span></div>').join('')||'<div class="muted">No Hardware Captures.</div>';
const humanObservations=(S.humanObservations??[]).slice().sort((a,b)=>String(b.recordedAt??'').localeCompare(String(a.recordedAt??'')));
q('#human-observations').innerHTML=humanObservations.map(observation=>'<div class="row"><span class="tag severity-'+esc(observation.assessment?.severity??'info')+'">'+esc(observation.assessment?.severity)+'</span> <code>'+esc(observation.id)+'</code><br>'+esc(observation.assessment?.summary)+'<br><span class="muted">human hypothesis · '+esc(observation.observer)+' · context '+esc(observation.contextHash?.slice?.(0,12))+'</span></div>').join('')||'<div class="muted">No recorded human observations.</div>';
const briefObservationSelect=q('#brief-observation'),briefLabSelect=q('#brief-lab'),briefButton=q('#copy-research-brief');
briefObservationSelect.innerHTML=humanObservations.map(observation=>'<option value="'+esc(observation.id)+'">'+esc(observation.assessment?.summary)+' · '+esc(observation.id)+'</option>').join('');
briefLabSelect.innerHTML=S.researchLabs.map(l=>'<option value="'+esc(l.id)+'">'+esc(l.name)+' · '+esc(l.execution.kind)+' · '+esc(l.benchmark)+'</option>').join('');
briefObservationSelect.disabled=!humanObservations.length;briefLabSelect.disabled=!S.researchLabs.length;briefButton.disabled=!humanObservations.length||!S.researchLabs.length;
if(briefButton.disabled){briefButton.title='Record a human observation and select a Lab first.';q('#brief-status').textContent='Record a human observation and select a Lab first.';}
function selectedBriefObservation(){return humanObservations.find(item=>item.id===briefObservationSelect.value)??null}
function selectedBriefLab(){return S.researchLabs.find(item=>item.id===briefLabSelect.value)??null}
function updateBriefSource(){const observation=selectedBriefObservation(),lab=selectedBriefLab();q('#brief-source').innerHTML=observation&&lab?'Human hypothesis <code>'+esc(observation.id)+'</code> → <code>'+esc(lab.id)+'</code><br><span class="muted">Benchmark '+esc(lab.benchmark)+' · '+esc(lab.editable.paths.length)+' explicit editable path(s) · promotion '+esc(lab.promotion)+'</span>':'Record a human observation and select a Research Lab before preparing a Brief.'}
briefObservationSelect.onchange=updateBriefSource;briefLabSelect.onchange=updateBriefSource;updateBriefSource();
const runAttention=eventRows.filter(item=>String(item.event.type??'').includes('fall')||String(item.event.type??'').includes('recovery-required')||String(item.event.type??'').includes('recovery-relapsed')||item.event.healthy===false||String(item.event.type??'').includes('failed')).map(item=>({kind:'run',severity:'blocking',title:item.side+' · '+item.event.type,detail:'Run '+(item.side==='A'?A.run?.id:B.run?.id)+' at '+Number(item.event.time??0).toFixed(3)+'s',time:Number(item.event.time??0),sortTime:Number.MAX_SAFE_INTEGER}));
const captureAttention=(H?captureRows.filter(capture=>capture.id===H.id):RT?[]:captureRows).filter(capture=>capture.status==='ABORTED'||Number(capture.interventions??0)>0).map(capture=>({kind:'capture',severity:capture.status==='ABORTED'?'blocking':'investigate',title:capture.status+' · '+capture.id,detail:(capture.reasons?.join(' · ')||capture.interventions+' safety interventions')+' · protocol event '+capture.attentionEventIndex,capture,sortTime:Date.parse(capture.endedAt??'')||0}));
const observationAttention=humanObservations.map(observation=>({kind:'observation',severity:observation.assessment?.severity??'info',title:'Human · '+observation.assessment?.summary,detail:observation.id+' · hypothesis only',sortTime:Date.parse(observation.recordedAt??'')||0}));
const attentionRank={blocking:0,investigate:1,info:2},attentionRows=[...runAttention,...captureAttention,...observationAttention].sort((a,b)=>attentionRank[a.severity]-attentionRank[b.severity]||b.sortTime-a.sortTime||String(a.title).localeCompare(String(b.title)));
q('#attention').innerHTML=attentionRows.map((item,index)=>'<div class="attention-row" data-attention-index="'+index+'"><span class="tag severity-'+esc(item.severity)+'">'+esc(item.severity)+'</span><div><strong>'+esc(item.title)+'</strong><div class="muted">'+esc(item.detail)+'</div></div></div>').join('')||'<div class="muted">No anomalies or human hypotheses in this snapshot.</div>';
q('#revisions').innerHTML=S.revisions.map(r=>'<div class="row"><code>'+esc(r.id)+'</code><br><span class="muted">'+esc(r.parent??'root')+' → score '+esc(Number(r.aggregateScore).toFixed(4))+'</span></div>').join('')||'<div class="muted">No revisions.</div>';
q('#training').innerHTML=S.policyRevisions.map(r=>'<div class="row">Policy revision <code>'+esc(r.id)+'</code><br><span class="muted">'+esc(r.policyId)+'</span></div>').join('')+S.trainingRuns.slice(-8).map(r=>'<div class="row">Training <code>'+esc(r.id)+'</code><br><span class="muted">'+esc(r.policyId)+'</span></div>').join('')||'<div class="muted">No Policy artifacts.</div>';
q('#research-labs').innerHTML=S.researchLabs.map(l=>'<div class="row"><code>'+esc(l.id)+'</code> <span class="tag">'+esc(l.execution.kind)+'</span><br><span class="muted">'+esc(l.benchmark)+' · editable '+l.editable.paths.map(esc).join(', ')+'</span></div>').join('')||'<div class="muted">No Research Labs.</div>';
q('#research-sessions').innerHTML=S.researchSessions.slice().reverse().map(s=>'<div class="row"><code>'+esc(s.id)+'</code> <span class="tag">'+esc(s.completed?'COMPLETE':'INCOMPLETE')+'</span>'+(s.exhausted?'<span class="tag verdict-KEEP">HYPOTHESIS FAMILY EXHAUSTED</span>':'')+'<br><span class="muted">'+esc(s.researchId)+' · '+s.iterationsCompleted+'/'+s.iterationsRequested+' experiments · score '+Number(s.initialScore).toFixed(4)+' → '+Number(s.finalScore).toFixed(4)+(s.researchBriefId?' · brief '+esc(s.researchBriefId):'')+' · reviews '+esc(s.reviewCount??0)+(Number.isFinite(Number(s.priorHistoryCount))?' · prior memory '+esc(s.priorHistoryCount)+'/'+esc(s.historyLimit):'')+'</span>'
  +s.experiments.map(e=>{const review=e.visualReview,index=review?researchReviewEntries.findIndex(item=>item.session.id===s.id&&item.experiment.id===e.id):-1;return '<div class="row"><span class="tag" style="color:'+(e.verdict==='KEEP'?'var(--a)':e.verdict==='REVERT'?'var(--b)':'var(--bad)')+'">'+esc(e.verdict)+'</span> <code>'+esc(e.id)+'</code> Δ '+Number(e.delta??0).toFixed(4)
    +'<br>'+esc(e.proposal?.hypothesis??e.error??'No proposal')
    +(e.decision?.gateReasons?.length?'<br><span class="bad">'+e.decision.gateReasons.map(esc).join(' · ')+'</span>':'')
    +(review?'<br><span class="muted">visual witness <code>'+esc(review.selectedCase.id)+'</code> · '+esc(review.selectedCase.selectionPolicy)+' · <code>'+esc(review.accepted.id)+'</code> → <code>'+esc(review.candidate.id)+'</code></span><br><button data-research-review-index="'+index+'">Copy exact visual-review command</button>':'<br><span class="muted">Review '+esc(e.review?.status??'legacy-unavailable')+(e.review?.error?' · '+esc(e.review.error):'')+'</span>')
    +'</div>'}).join('')+'</div>').join('')||'<div class="muted">No completed research Sessions.</div>';
q('#benchmarks').innerHTML=S.benchmarks.slice().sort((a,b)=>(b.kind==='mission-suite')-(a.kind==='mission-suite')||String(a.id).localeCompare(String(b.id))).map(b=>'<div class="row"><span class="tag '+(b.kind==='mission-suite'?'verdict-KEEP':'')+'">'+esc(b.kind==='mission-suite'?'MISSION SUITE · END-TO-END':'SKILL / REGRESSION')+'</span> <code>'+esc(b.id)+'</code><br><span class="muted">'+esc(b.objective)+' · '+b.cases.length+' fixed cases · '+esc(b.kind==='mission-suite'?'promotion authority over complete no-reset Cases':'local capability evidence; does not replace the North-Star Mission')+' · baseline '+esc(b.baseline.assembly)+'/'+esc(b.baseline.controller)+'</span></div>').join('');
function signedDelta(value,digits,unit=''){const number=Number(value);return (number>=0?'+':'')+number.toFixed(digits)+unit}
function candidateCard(c){
  const baseline=S.assemblies.find(assembly=>assembly.id===c.baseline.assembly),proposed=S.assemblies.find(assembly=>assembly.id===c.proposed.assembly);
  const lab=S.researchLabs.find(item=>item.execution?.kind==='development'&&item.execution.candidate===c.id);
  const sessions=lab?S.researchSessions.filter(item=>item.researchId===lab.id):[],latest=sessions.slice(-1)[0]??null;
  const latestVerdicts=latest?.experiments?.map(experiment=>experiment.verdict)??[],latestStatus=latest?.exhausted?'EXHAUSTED':latestVerdicts.length?(latestVerdicts.every(verdict=>verdict==='KEEP')?'KEEP':latestVerdicts.every(verdict=>verdict==='REVERT')?'REVERT':'MIXED'):null;
  const latestMeaning=latest?.exhausted
    ? 'Hypothesis family exhausted after '+Number(latest.priorHistoryCount??0)+' remembered experiments; no source change or new Judge verdict was manufactured.'
    : 'KEEP advances this Lab branch; the Charter Review remains the whole-robot acceptance authority.';
  const burden=baseline&&proposed
    ? 'mass '+baseline.totalMassKg.toFixed(2)+' → '+proposed.totalMassKg.toFixed(2)+' kg ('+signedDelta(proposed.totalMassKg-baseline.totalMassKg,2,' kg')+') · Action '+baseline.actionContract.size+' → '+proposed.actionContract.size+' ('+signedDelta(proposed.actionContract.size-baseline.actionContract.size,0)+') · Observation '+baseline.observationContract.size+' → '+proposed.observationContract.size+' ('+signedDelta(proposed.observationContract.size-baseline.observationContract.size,0)+') · cost '+baseline.componentCost+' → '+proposed.componentCost
    : 'Assembly evidence unavailable';
  return '<div class="row"><code>'+esc(c.id)+'</code> <span class="tag">'+esc(c.kind)+'</span><br><span class="muted">'+esc(c.baseline.assembly)+'/'+esc(c.baseline.controller)+' → '+esc(c.proposed.assembly)+'/'+esc(c.proposed.controller)+'</span>'
    +'<br><strong>Design burden</strong><br><span class="muted">'+esc(burden)+'</span>'
    +(c.hypothesis?'<br><strong>Hypothesis</strong><br><span class="muted">'+esc(c.hypothesis)+'</span>':'')
    +(latest?'<br><strong>Latest governed Lab evidence</strong> <span class="tag" style="color:'+(latestStatus==='KEEP'||latestStatus==='EXHAUSTED'?'var(--a)':latestStatus==='REVERT'?'var(--b)':'var(--bad)')+'">'+esc(latestStatus)+'</span><br><span class="muted"><code>'+esc(latest.id)+'</code> · '+latest.iterationsCompleted+'/'+latest.iterationsRequested+' experiments · score '+Number(latest.initialScore).toFixed(4)+' → '+Number(latest.finalScore).toFixed(4)+' · reviews '+esc(latest.reviewCount??0)+'<br>'+esc(latestMeaning)+'</span>':'')
    +'</div>';
}
q('#candidates').innerHTML=S.candidates.map(candidateCard).join('')||'<div class="muted">No Candidates.</div>';
const canvas=q('#trajectory'),ctx=canvas.getContext('2d'),scrub=q('#scrub');scrub.max=String(Math.max(0,clockTimes.length-1));let timer=null,currentClock=0,selectedCapture=null;
function drawPath(time){ctx.clearRect(0,0,canvas.width,canvas.height);const series=[{side:A,color:'#65d6ad'},{side:B,color:'#efc66b'}].filter(item=>item.side.trajectory.length);if(!series.length){ctx.fillStyle='#8ea0af';ctx.fillText('No trajectory selected',30,40);return}const all=series.flatMap(item=>item.side.trajectory.map(row=>[row.qpos?.[0]??0,row.qpos?.[1]??0])),xs=all.map(p=>p[0]),ys=all.map(p=>p[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys),span=Math.max(maxX-minX,maxY-minY,.25),map=p=>[60+(p[0]-minX)/span*(canvas.width-120),canvas.height-60-(p[1]-minY)/span*(canvas.height-120)];for(const item of series){const pts=item.side.trajectory.map(r=>[r.qpos?.[0]??0,r.qpos?.[1]??0]),index=atOrBefore(item.side.trajectory.map(row=>Number(row.time??0)),time);ctx.strokeStyle=item.color+'55';ctx.lineWidth=2;ctx.beginPath();pts.forEach((p,n)=>{const m=map(p);n?ctx.lineTo(...m):ctx.moveTo(...m)});ctx.stroke();ctx.strokeStyle=item.color;ctx.lineWidth=4;ctx.beginPath();pts.slice(0,index+1).forEach((p,n)=>{const m=map(p);n?ctx.lineTo(...m):ctx.moveTo(...m)});ctx.stroke();const m=map(pts[index]);ctx.fillStyle=item.color;ctx.beginPath();ctx.arc(...m,7,0,Math.PI*2);ctx.fill()}}
function telemetry(side,row,target,health){
  const peak=values=>Array.isArray(values)?Math.max(0,...values.map(x=>Math.abs(Number(x)))):null,difference=(a,b)=>Array.isArray(a)&&Array.isArray(b)?Math.max(0,...a.map((value,index)=>Math.abs(Number(value)-Number(b[index]??0)))):null;
  let cells,unhealthy=false,label='—';
  if(side.hardware){
    const state=row?.deviceHealth??{},states=state.actuatorStates??[],faults=state.faults??[];
    unhealthy=Boolean(row&&(faults.length||state.estopEngaged===true||state.watchdogHealthy===false||states.some(value=>value!=='ready')));
    label=row?(unhealthy?'DEVICE FAULT':'DEVICE HEALTHY'):'—';
    cells=[['Device time',Number(row?.time??0).toFixed(3)+' s'],['Step',row?.step??'—'],['Base XYZ',vector(row?.qpos?.slice?.(0,3))],['Bus voltage',Number.isFinite(Number(state.busVoltageV))?Number(state.busVoltageV).toFixed(2)+' V':'—'],['Proposed peak',peak(row?.proposedAction)?.toFixed(3)??'—'],['Commanded peak',peak(row?.commandedAction)?.toFixed(3)??'—'],['Applied peak',peak(row?.appliedAction)?.toFixed(3)??'—'],['Proposed ↔ applied Δ',difference(row?.proposedAction,row?.appliedAction)?.toFixed(3)??'—'],['Watchdog',state.watchdogHealthy===true?'healthy':state.watchdogHealthy===false?'unhealthy':'—'],['E-stop',state.estopEngaged===true?'ENGAGED':state.estopEngaged===false?'clear':'—'],['Faults',faults.join(', ')||'none'],['Actuators',states.length?states.reduce((summary,value)=>(summary[value]=(summary[value]??0)+1,summary),{}):'—']];
  }else if(side.twin){
    const transition=row?.transitionIndex===undefined?null:side.twin.transitions[row.transitionIndex];
    label=row?'FROZEN TWIN':'—';
    cells=[['Prediction time',Number(row?.time??0).toFixed(3)+' s'],['Step',row?.step??'—'],['Kind',row?.predictionKind??'—'],['Base XYZ',vector(row?.qpos?.slice?.(0,3))],['Transition',transition?.index??'initial'],['Base position Δ',transition?Number(transition.residual.basePositionNormM).toPrecision(4)+' m':'—'],['Orientation Δ',transition?Number(transition.residual.baseOrientationAngleRad).toPrecision(4)+' rad':'—'],['Joint position Δ',transition?Number(transition.residual.jointPositionNormRad).toPrecision(4)+' rad':'—'],['Joint velocity Δ',transition?Number(transition.residual.jointVelocityNormRadPerSec).toPrecision(4)+' rad/s':'—'],['Input','device appliedAction']];
  }else{
    const quality=row?.motionQuality??{},recovery=Boolean(side.run?.metrics?.selfRightingTask);
    unhealthy=row?.healthy===false||Boolean(recovery&&side.run?.metrics?.selfRightingSuccess!==1);
    label=!row?'—':recovery?(row.recoveryStableLatched?'STABLE LATCHED':row.recoveryTargetSatisfied?'TARGET HOLDING':side.run?.metrics?.selfRightingSuccess===1?'RECOVERED':'NOT RECOVERED'):(unhealthy?'UNHEALTHY':'HEALTHY');
    cells=[['Time',Number(row?.time??0).toFixed(3)+' s'],['Step',row?.step??'—'],['Mission stage',row?.missionStage??'atomic benchmark'],['Pitch',Number(row?.pitchRad??0).toFixed(3)+' rad'],['Body tilt',Number(row?.bodyTiltRad??0).toFixed(3)+' rad'],['Command',vector(row?.motionCommand)],['Measured',vector(row?.measuredMotion)],['Action slew peak',peak(quality.actionSlewRatePerSec)?.toFixed(2)??'—'],['Joint jerk peak',peak(quality.jointJerkRadPerSec3)?.toFixed(2)??'—'],['Foot slip peak',peak(quality.footSlipSpeedMps)?.toFixed(3)??'—'],['Contact impact peak',peak(quality.footContactImpactNPerSec)?.toFixed(1)??'—']];
    if(row?.controllerTelemetry)cells.push(
      ['Controller mode',row?.controllerTelemetry?.mode??'unreported'],
      ['Controller phase',row?.controllerPhase??row?.controllerTelemetry?.phase??'unreported'],
      ['Mode transition',row?.controllerTelemetry?.transitionReason??'unreported'],
      ['Fall detector',row?.controllerTelemetry?.fallDetector??'clear'],
      ['Transition count',Number.isFinite(Number(row?.controllerTelemetry?.transitionCount))?String(row.controllerTelemetry.transitionCount):'unreported'],
      ['Locomotion strategy',row?.controllerTelemetry?.locomotionStrategy??'unreported'],
      ['Measured delay',Number.isFinite(Number(row?.controllerTelemetry?.measuredDelaySteps))?String(row.controllerTelemetry.measuredDelaySteps)+' steps':'unreported'],
      ['Startup ramp',Number.isFinite(Number(row?.controllerTelemetry?.startupRampScale))?Number(row.controllerTelemetry.startupRampScale).toFixed(3)+(row.controllerTelemetry.startupRampActive?' · active':' · complete'):'unreported'],
      ['Traction recovery',row?.controllerTelemetry?.tractionRecovery?'active':'inactive'],
      ['Residual policy authority',Number.isFinite(Number(row?.controllerTelemetry?.policyResidualGateScale))?Number(row.controllerTelemetry.policyResidualGateScale).toFixed(3)+(Number.isFinite(Number(row?.controllerTelemetry?.policyResidualGateTargetScale))?' → target '+Number(row.controllerTelemetry.policyResidualGateTargetScale).toFixed(3):''):'program only'],
    );
    if(recovery)cells.push(
      ['Detected fallen pose',row?.controllerTelemetry?.fallenPose??'unreported'],
      ['Recovery lineage pose',row?.controllerTelemetry?.recoveryPose??'unreported'],
      ['Support feet',Number.isFinite(Number(row?.controllerTelemetry?.supportFeet))?String(row.controllerTelemetry.supportFeet):'unreported'],
      ['Target streak',Number.isFinite(Number(row?.controllerTelemetry?.targetStreakSteps))?String(row.controllerTelemetry.targetStreakSteps)+' steps':'unreported'],
      ['Mission command',row?.controllerTelemetry?.missionCommandStarted?'active':'withheld'],
      ['Recovery target',row?.recoveryTargetSatisfied?'inside · holding':'outside'],
      ['Runtime stable dwell',Number.isFinite(Number(row?.recoveryStableProgress))?(100*Number(row.recoveryStableProgress)).toFixed(0)+'%':'not declared'],
      ['Runtime stable latch',row?.recoveryStableLatched?'LATCHED at '+Number(row.recoveryStableAtSeconds).toFixed(3)+' s':'pending'],
      ['Runtime recovery deadline',row?.recoveryDeadlineExpired?'EXPIRED at '+Number(row.recoveryDeadlineExpiredAtSeconds).toFixed(3)+' s':'open'],
      ['Program recovery flag',row?.controllerTelemetry?.recoveryCompleted===true?'complete':row?.controllerTelemetry?.recoveryCompleted===false?'pending':'unreported'],
      ['Stable dwell',Number(side.run?.metrics?.stableStandingDwellSeconds??0).toFixed(3)+' s'],
      ['Time to stable',side.run?.metrics?.selfRightingSuccess===1?Number(side.run.metrics.timeToStableStandSeconds).toFixed(3)+' s':'not reached'],
      ['Joint-limit margin',Number(row?.jointLimitMarginRad??0).toFixed(3)+' rad'],
      ['Disallowed self-contact',row?.disallowedSelfContact?'CONTACT':'clear'],
      ['Final outcome',side.run?.metrics?.selfRightingSuccess===1?'PASS':'FAIL'],
    );
  }
  q(target).innerHTML=cells.map(x=>'<div class="cell"><strong>'+esc(x[0])+'</strong>'+esc(typeof x[1]==='object'?JSON.stringify(x[1]):x[1])+'</div>').join('');
  q(health).textContent=label;q(health).className='live-badge '+(unhealthy?'bad':'ok');
}
function renderSide(side,time,imageId,missingId,frameId,telemetryId,healthId){const image=q(imageId),missing=q(missingId),health=q(healthId),frameIndex=sideFrame(side,time),row=rowAt(side,time),frames=packagedReplay(side.replay);if(frames){image.hidden=false;missing.hidden=true;image.src=side.replay.frameBase+'/'+pad(frameIndex)+'.png';const preload=new Image();preload.src=side.replay.frameBase+'/'+pad(Math.min(side.replay.frameCount-1,frameIndex+1))+'.png'}else{image.hidden=true;image.removeAttribute('src');missing.hidden=false}q(frameId).textContent=side.run||side.hardware||side.twin?'frame '+(frameIndex+1)+' / '+Math.max(1,side.times.length)+' · mapped '+Number(side.times[frameIndex]??row?.time??0).toFixed(3)+'s':'No source selected';telemetry(side,row,telemetryId,healthId);if(!frames){health.hidden=true;health.textContent='—';health.className='live-badge'}else health.hidden=false;return {frameIndex,row}}
function render(index){currentClock=Math.max(0,Math.min(clockTimes.length-1,Number(index)||0));const time=clockTimes[currentClock],a=renderSide(A,time,'#replay-image','#replay-missing','#frame-a','#telemetry-a','#health'),b=renderSide(B,time,'#comparison-image','#comparison-missing','#frame-b','#telemetry-b','#comparison-health');scrub.value=String(currentClock);q('#frame').textContent=(H?'device telemetry time ':'shared simulation time ')+time.toFixed(3)+'s · '+(currentClock+1)+' / '+clockTimes.length;if(T){const transition=b.row?.transitionIndex===undefined?null:T.transitions[b.row.transitionIndex],worst=transition?.residual?.joints?.slice?.().sort((x,y)=>Math.max(Math.abs(y.position),Math.abs(y.velocity))-Math.max(Math.abs(x.position),Math.abs(x.velocity))).slice(0,3)??[];q('#twin-residual-stats').innerHTML=transition?[['Transition',transition.index],['Base position',Number(transition.residual.basePositionNormM).toPrecision(4)+' m'],['Orientation',Number(transition.residual.baseOrientationAngleRad).toPrecision(4)+' rad'],['Joint position',Number(transition.residual.jointPositionNormRad).toPrecision(4)+' rad'],['Joint velocity',Number(transition.residual.jointVelocityNormRadPerSec).toPrecision(4)+' rad/s']].map(x=>'<div class="stat"><strong>'+esc(x[1])+'</strong>'+esc(x[0])+'</div>').join(''):'<div class="muted">Frame 0 is the shared measured initial state; choose the next frame for a one-step residual.</div>';q('#twin-residual-detail').innerHTML=transition?'<code>'+esc(T.id)+'</code> transition '+transition.index+' · '+Number(transition.fromTime).toFixed(3)+'s → '+Number(transition.toTime).toFixed(3)+'s<br>'+worst.map(item=>'<span class="tag">'+esc(item.name)+' · Δq '+Number(item.position).toPrecision(3)+' · Δv '+Number(item.velocity).toPrecision(3)+'</span>').join('')+'<br><span class="muted">Named by the frozen Hardware State ABI. Each prediction starts from device qpos/qvel at the previous frame and applies device <code>appliedAction</code>.</span>':'No transition selected.'}drawPath(time);updateObservationSource();return {time,a,b}}
function pause(){if(timer){clearTimeout(timer);timer=null}q('#play').textContent='Play'}function advance(){if(currentClock>=clockTimes.length-1){pause();return}const from=clockTimes[currentClock],to=clockTimes[currentClock+1],speed=Number(q('#speed').value)||1,exact=1000*Math.max(0,to-from)/speed;if(exact>=8){render(currentClock+1);timer=setTimeout(advance,exact);return}const delay=16,target=from+delay*speed/1000;let next=currentClock+1;while(next<clockTimes.length-1&&clockTimes[next+1]<=target+1e-9)next+=1;render(next);timer=setTimeout(advance,delay)}
q('#play').onclick=()=>{if(timer){pause();return}q('#play').textContent='Pause';advance()};q('#previous').onclick=()=>{pause();render(currentClock-1)};q('#next').onclick=()=>{pause();render(currentClock+1)};scrub.oninput=()=>{pause();render(Number(scrub.value))};
document.querySelectorAll('[data-event-index]').forEach(node=>node.onclick=()=>{pause();const time=Number(eventRows[Number(node.dataset.eventIndex)].event.time??0);render(atOrBefore(clockTimes,time))});document.addEventListener('keydown',event=>{if(event.target?.matches?.('input,select,textarea'))return;if(event.key==='ArrowLeft'){event.preventDefault();q('#previous').click()}else if(event.key==='ArrowRight'){event.preventDefault();q('#next').click()}else if(event.key===' '){event.preventDefault();q('#play').click()}});
document.querySelectorAll('[data-mission-time]').forEach(node=>node.onclick=()=>{pause();render(atOrBefore(clockTimes,Number(node.dataset.missionTime??0)))});
document.querySelectorAll('[data-capture-index]').forEach(node=>node.onclick=()=>{selectedCapture=captureRows[Number(node.dataset.captureIndex)];updateObservationSource()});
document.querySelectorAll('[data-attention-index]').forEach(node=>node.onclick=()=>{const item=attentionRows[Number(node.dataset.attentionIndex)];if(item.kind==='run'){selectedCapture=null;pause();render(atOrBefore(clockTimes,item.time))}else if(item.kind==='capture'){selectedCapture=item.capture;updateObservationSource()}});
  const sideContext=(side,time)=>{const frameIndex=sideFrame(side,time),row=rowAt(side,time);if(side.hardware)return{captureId:side.hardware.id,captureHash:side.hardware.captureHash,bundleId:side.hardware.bundle.id,bundleHash:side.hardware.bundleHash,episodeId:side.hardware.episode.id,episodeHash:side.hardware.episode.hash,replayId:side.replay?.id??null,replayFrame:frameIndex,mappedFrameTimeSeconds:side.times[frameIndex]??null,deviceStep:row?.step??null,rowTimeSeconds:row?.time??null,qpos:row?.qpos??null,qvel:row?.qvel??null,proposedAction:row?.proposedAction??null,commandedAction:row?.commandedAction??null,appliedAction:row?.appliedAction??null,deviceHealth:row?.deviceHealth??null,authorityBoundary:side.hardware.authorityBoundary};if(side.twin)return{auditId:side.twin.id,auditHash:side.twin.auditHash,replayId:side.replay?.id??null,replayFrame:frameIndex,mappedFrameTimeSeconds:side.times[frameIndex]??null,predictionStep:row?.step??null,transitionIndex:row?.transitionIndex??null,qpos:row?.qpos??null,qvel:row?.qvel??null,authorityBoundary:side.twin.authorityBoundary};return side.run?{runId:side.run.id,resultHash:side.run.manifest?.resultHash,replayId:side.replay?.id??null,replayFrame:frameIndex,mappedFrameTimeSeconds:side.times[frameIndex]??null,simulationStep:row?.step??null,rowTimeSeconds:row?.time??null,missionStage:row?.missionStage??null,healthy:row?.healthy??null,pitchRad:row?.pitchRad??null,bodyTiltRad:row?.bodyTiltRad??null,motionCommand:row?.motionCommand??null,measuredMotion:row?.measuredMotion??null,footContactForce:row?.footContactForce??null,motionQuality:row?.motionQuality??null,controller:{phase:row?.controllerPhase??row?.controllerTelemetry?.phase??null,telemetry:row?.controllerTelemetry??null},recovery:side.run.metrics?.selfRightingTask?{triggered:side.run.metrics.recoveryTriggered??false,targetSatisfied:row?.recoveryTargetSatisfied??false,stableProgress:row?.recoveryStableProgress??null,stableLatched:row?.recoveryStableLatched??false,stableAtSeconds:row?.recoveryStableAtSeconds??null,stableSinceSeconds:row?.recoveryStableSinceSeconds??null,deadlineExpired:row?.recoveryDeadlineExpired??false,deadlineExpiredAtSeconds:row?.recoveryDeadlineExpiredAtSeconds??null,disallowedSelfContact:row?.disallowedSelfContact??false,jointLimitMarginRad:row?.jointLimitMarginRad??null,relapseContract:side.run.inputs?.task?.recoveryRelapse??null,outcome:{selfRightingSuccess:side.run.metrics.selfRightingSuccess,timeToStableStandSeconds:side.run.metrics.timeToStableStandSeconds,stableStandingDwellSeconds:side.run.metrics.stableStandingDwellSeconds,recoveryRelapseCount:side.run.metrics.recoveryRelapseCount??0,finalBodyTiltRad:side.run.metrics.finalBodyTiltRad,finalBaseHeightM:side.run.metrics.finalBaseHeightM}}:null,action:row?.action??null}:null};
q('#copy-frame').onclick=async()=>{const time=clockTimes[currentClock];let context;if(T){const prediction=rowAt(B,time),transition=prediction?.transitionIndex===undefined?null:T.transitions[prediction.transitionIndex];context={kind:'mujica-digital-twin-residual-selector',authority:'derived-model-fit-evidence',headlessArgv:transition?['twin','inspect','.', '--audit',T.id,'--transition',String(transition.index)]:['twin','inspect','.', '--audit',T.id],audit:{id:T.id,auditHash:T.auditHash},capture:sideContext(A,time),prediction:sideContext(B,time),transition,authorityBoundary:T.authorityBoundary}}else if(H){context={kind:'mujica-hardware-capture-frame-selector',authority:'immutable-device-telemetry',headlessArgv:['evidence','inspect','.', '--capture',H.id,'--episode',H.episode.id,'--time',String(time)],capture:sideContext(A,time),projectionBoundary:H.authorityBoundary}}else{const deltas=Object.fromEntries(qualityKeys.map(key=>[key,B.run&&A.run?Number(B.run.metrics?.[key]??0)-Number(A.run.metrics?.[key]??0):null]));context={kind:B.run?'mujica-run-comparison-context':'mujica-frame-context',authority:'immutable-evidence-selector',headlessArgv:['evidence','inspect','.', '--run',A.run.id,'--time',String(time),...(B.run?['--compare-run',B.run.id]:[])],sharedTimeSeconds:time,baseline:sideContext(A,time),subject:sideContext(B,time),motionQualityDeltaSubjectMinusBaseline:deltas,researchReview:selectedReview?{lineage:selectedReview.lineage,judge:selectedReview.judge,selectedCase:selectedReview.selectedCase,authorityBoundary:selectedReview.authorityBoundary}:null}}const text=JSON.stringify(context,null,2);try{await navigator.clipboard.writeText(text);q('#copy-status').textContent=T?'Copied exact residual and twin inspect command.':H?'Copied exact device telemetry selector and headless reproduction command.':'Copied exact evidence selector and headless reproduction command.'}catch{const area=document.createElement('textarea');area.value=text;document.body.appendChild(area);area.select();document.execCommand('copy');area.remove();q('#copy-status').textContent=T?'Copied exact residual selector.':H?'Copied exact device telemetry selector.':'Copied exact frame context.'}};
function observationSource(){if(selectedCapture)return{kind:'hardware-capture-event',captureId:selectedCapture.id,captureHash:selectedCapture.captureHash,eventIndex:selectedCapture.attentionEventIndex};const time=clockTimes[currentClock];if(T){const prediction=rowAt(B,time),transitionIndex=prediction?.transitionIndex;return transitionIndex===undefined?{kind:'hardware-capture-frame',captureId:H.id,captureHash:H.captureHash,bundleHash:H.bundleHash,episodeId:H.episode.id,episodeHash:H.episode.hash,timeSeconds:time}:{kind:'digital-twin-audit-transition',auditId:T.id,auditHash:T.auditHash,captureId:H.id,captureHash:H.captureHash,bundleHash:H.bundleHash,episodeId:H.episode.id,episodeHash:H.episode.hash,transitionIndex}}if(H)return{kind:'hardware-capture-frame',captureId:H.id,captureHash:H.captureHash,bundleHash:H.bundleHash,episodeId:H.episode.id,episodeHash:H.episode.hash,timeSeconds:time};return{kind:'run-frame',runId:A.run.id,resultHash:A.run.manifest.resultHash,timeSeconds:time,...(B.run?{comparisonRunId:B.run.id,comparisonResultHash:B.run.manifest.resultHash}:{})}}
function updateObservationSource(){const source=observationSource();q('#observation-source').innerHTML=source.kind==='run-frame'?'Run frame · <code>'+esc(source.runId)+'</code> at '+Number(source.timeSeconds).toFixed(3)+'s'+(source.comparisonRunId?' compared with <code>'+esc(source.comparisonRunId)+'</code>':''):source.kind==='digital-twin-audit-transition'?'Twin audit · <code>'+esc(source.auditId)+'</code> · transition '+source.transitionIndex:source.kind==='hardware-capture-frame'?'Device telemetry frame · <code>'+esc(source.captureId)+'</code> / <code>'+esc(source.episodeId)+'</code> at '+Number(source.timeSeconds).toFixed(3)+'s':'Hardware Capture · <code>'+esc(source.captureId)+'</code> · transcript event '+source.eventIndex}
function observationDraft(){const summary=q('#observation-summary').value.trim();if(!summary)throw new Error('Summary is required.');const details=q('#observation-details').value.trim(),next=q('#observation-next').value.trim();return{version:1,kind:'mujica-human-observation-draft',source:observationSource(),assessment:{category:q('#observation-category').value,severity:q('#observation-severity').value,confidence:q('#observation-confidence').value,summary,...(details?{details}:{}),...(next?{suggestedNextAction:next}:{})}}}
async function copyText(text){try{await navigator.clipboard.writeText(text)}catch{const area=document.createElement('textarea');area.value=text;document.body.appendChild(area);area.select();document.execCommand('copy');area.remove()}}
document.addEventListener('click',async event=>{const node=event.target.closest?.('code.cli');if(!node)return;await copyText(node.textContent);node.title='Copied'});
q('#copy-design-cycle').onclick=async()=>{if(!DS&&!DP)return;const context={kind:'mujica-embodiment-development-context',authority:'static-gated-bounded-simulation',staticStudy:DS?{id:DSM.id,study:DS.study,studyHash:DS.studyHash,outcome:DS.outcome,candidates:DS.candidates.map(candidate=>({id:candidate.id,assembly:candidate.assembly,verdict:candidate.verdict,failedChecks:candidate.failedChecks})),headlessArgv:['design','study','.', '--study',DS.study]}:null,dynamicProbe:DP?{id:DPM.id,study:DP.study,candidate:DP.candidate,outcome:DP.outcome,gatePassed:DP.gatePassed,successfulScenarios:DP.successfulScenarios,developmentDiagnosis:DP.developmentDiagnosis,scenarios:DP.scenarios.map(scenario=>({scenario:scenario.scenario,runId:scenario.runId,resultHash:scenario.resultHash,passed:scenario.passed,checks:scenario.checks,diagnosis:scenario.diagnosis})),nextDevelopmentEmphasis:DP.nextDevelopmentEmphasis,switchBackReason:DP.switchBackReason,headlessArgv:['design','probe','.', '--study',DP.study,'--candidate',DP.candidate]}:null,authorityBoundary:{static:'kinematic-screen-only',dynamic:'bounded-mechanism-only',designAcceptance:'none',trainingAuthorization:false,promotion:'locked-judge-only'}};await copyText(JSON.stringify(context,null,2));q('#design-cycle-status').textContent='Copied exact Study, Probe, Run lineage, mechanism diagnosis, next emphasis, and headless reproduction commands.'};
q('#copy-mission-context').onclick=async()=>{if(!selectedMissionContext)return;await copyText(JSON.stringify(selectedMissionContext,null,2));q('#mission-context-status').textContent='Copied no-reset phase contract, measurements, authority boundary, and exact simulate command.'};
q('#copy-policy-context').onclick=async()=>{if(!selectedPolicyContext)return;await copyText(JSON.stringify(selectedPolicyContext,null,2));q('#policy-context-status').textContent=selectedPolicyContext.headlessArgv.judge?'Copied frozen training identity plus exact retrain and locked Candidate commands.':'Copied frozen training identity; define a Candidate before making a promotion claim.'};
q('#copy-development-review').onclick=async()=>{if(!DR||!DRM)return;const handoff={kind:'mujica-development-review-context',authority:'derived-requirement-evidence',review:{id:DRM.id,reviewHash:DRM.reviewHash,status:DR.summary.status},subject:DR.subject,northStar:DR.northStar,worstCase:DR.summary.worstCase,interventionSurfaces:DR.summary.interventionSurfaces,headlessArgv:['project','review','.', '--assembly',DR.subject.assembly,'--controller',DR.subject.controller],authorityBoundary:{charter:'human-owned-requirement',numericalVerdict:'locked-benchmarks',visualInput:'hypothesis-only'}};await copyText(JSON.stringify(handoff,null,2));q('#development-review-status').textContent='Copied exact Review identity, worst case, eligible surfaces, and reproduction command.'};
q('#copy-development-work-order').onclick=async()=>{if(!DW||!DWM)return;await copyText(JSON.stringify({kind:'mujica-development-work-order-context',workOrder:{id:DWM.id,workOrderHash:DWM.workOrderHash,status:DW.status},review:DW.review,subject:DW.subject,blockers:DW.blockers,lanes:DW.lanes,uncoveredSurfaces:DW.uncoveredSurfaces,inception:DW.inception,authorityBoundary:DW.authorityBoundary},null,2));q('#development-work-order-status').textContent=DW.inception?'Copied next capability question, required artifacts, regressions, and authority boundary.':'Copied exact blockers, governed source closures, budgets, and headless commands.'};
document.querySelectorAll('.copy-work-lane').forEach(node=>node.onclick=async()=>{const lane=DW?.lanes?.[Number(node.dataset.lane)];if(!lane)return;const shell=value=>"'"+String(value).replaceAll("'","'\\\\''")+"'";await copyText('mujica '+lane.runArgv.map(shell).join(' '));q('#development-work-order-status').textContent='Copied '+lane.kind+' command for '+lane.researchLab+'. Replace only <agent-command>; Lab and Judge constraints remain fixed.'});
const reviewHandoff=review=>({kind:'mujica-research-review-selector',authority:'derived-human-review',claimKind:'visual-witness',research:{lab:review.lineage.researchId,session:review.lineage.sessionId,experiment:review.lineage.experimentId,brief:review.lineage.researchBriefId,observations:review.lineage.observationIds},judge:{verdict:review.judge.verdict,decisionHash:review.judge.decisionHash},selectedCase:review.selectedCase,accepted:review.accepted,candidate:review.candidate,headlessArgv:['studio','.', '--research-lab',review.lineage.researchId,'--session',review.lineage.sessionId,'--experiment',review.lineage.experimentId],authorityBoundary:review.authorityBoundary});
q('#copy-selected-review').onclick=async()=>{if(!selectedReview)return;await copyText(JSON.stringify(reviewHandoff(selectedReview),null,2));q('#selected-review-status').textContent='Copied complete Review lineage and exact Studio reproduction command. Human interpretation remains hypothesis-only.'};
document.querySelectorAll('[data-research-review-index]').forEach(node=>node.onclick=async()=>{const item=researchReviewEntries[Number(node.dataset.researchReviewIndex)];if(!item?.review)return;await copyText(JSON.stringify(reviewHandoff(item.review),null,2));q('#selected-review-status').textContent='Copied exact visual-review command for '+item.experiment.id+'. Run it to load the immutable accepted/candidate pair.'});
q('#copy-research-brief').onclick=async()=>{const observation=selectedBriefObservation(),lab=selectedBriefLab();if(!observation||!lab){q('#brief-status').textContent='Record a human observation and select a Lab first.';return}const handoff={kind:'mujica-research-brief-selector',authority:'human-selected-handoff',claimKind:'research-prioritization',observation:{id:observation.id,observationHash:observation.observationHash,contextHash:observation.contextHash},lab:{id:lab.id,benchmark:lab.benchmark,executionKind:lab.execution.kind},headlessArgv:['research','brief','.', '--lab',lab.id,'--observation',observation.id],authorityBoundary:{humanInput:'hypothesis-only',promotion:'locked-judge-only'}};await copyText(JSON.stringify(handoff,null,2));q('#brief-status').textContent='Copied exact Research Brief command. Run it to publish the immutable handoff, then use its research.run next action.'};
q('#use-current-frame').onclick=()=>{selectedCapture=null;updateObservationSource()};
q('#copy-observation').onclick=async()=>{try{await copyText(JSON.stringify(observationDraft(),null,2));q('#observation-status').textContent='Copied schema-valid human hypothesis draft. Record it explicitly with mujica observation record.'}catch(error){q('#observation-status').textContent=error.message}};
q('#download-observation').onclick=()=>{try{const text=JSON.stringify(observationDraft(),null,2)+'\\n',blob=new Blob([text],{type:'application/json'}),link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download='mujica-observation-draft.json';document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),0);q('#observation-status').textContent='Downloaded draft. Recording it remains an explicit CLI artifact action.'}catch(error){q('#observation-status').textContent=error.message}};
q('#replay-status').textContent=T?'A device-reported qpos · B frozen-twin one-step prediction · '+(packagedReplay(A.replay)?A.replay.frameCount+' synchronized display frames':'no packaged PNG frames')+' · geometry from Bundle '+H.bundle.id:H?'Device-reported qpos · '+(packagedReplay(A.replay)?A.replay.frameCount+' display frames from '+(A.replay.sourceFrameCount??A.replay.frameCount)+' states':'no packaged PNG frames')+' · geometry from frozen Bundle '+H.bundle.id+' · not visual ground truth':[A.replay&&('A '+replayCaption(A.replay)),B.replay&&('B '+replayCaption(B.replay))].filter(Boolean).join(' · ')||'Generate a Run with mujica studio to add an authoritative MuJoCo replay.';
q('#sampling').textContent=T?'immutable audit window '+Number(clockTimes.at(-1)-clockTimes[0]).toFixed(3)+' s · '+H.trajectory.total+' state frames · '+T.summary.transitionCount+' one-step transitions':H?'immutable episode '+H.trajectory.total+' rows · displayed '+H.trajectory.rows.length+' · stride '+H.trajectory.stride:[A.run&&('A trajectory '+A.run.trajectory.total+' rows'),B.run&&('B trajectory '+B.run.trajectory.total+' rows')].filter(Boolean).join(' · ');
render(0);
</script></body></html>`;
}

export async function writeStudioSnapshot(
  projectDirectory: string,
  options: StudioSnapshotOptions = {},
  writeOptions: StudioWriteOptions = {},
) {
  const project = await loadProject(projectDirectory); const snapshot = await buildStudioSnapshot(project.rootDir, options); const snapshotHash = hashJson(snapshot);
  const id = `studio-${snapshotHash.slice(0, 16)}`;
  const studioRoot = resolve(
    writeOptions.studioRoot
      ?? process.env.MUJICA_STUDIO_ROOT
      ?? join(project.rootDir, ".mujica", "studio"),
  );
  const target = join(studioRoot, id);
  if (!(await exists(join(target, "snapshot.json")))) await atomicDirectory(target, async (directory) => {
    const rendererBundle = await ensureStudioRendererBundle(project.rootDir, snapshot.renderer.sourceHash);
    const routes = buildStudioRouteProjection(snapshot);
    await Bun.write(join(directory, "snapshot.json"), JSON.stringify(snapshot));
    if (options.replay) await linkDerivedTree(options.replay.path, join(directory, "replay"));
    if (options.compareReplay) await linkDerivedTree(options.compareReplay.path, join(directory, "comparison-replay"));
    if (options.researchTimeline) {
      const replayByRun = new Map<string, ReplayInput>();
      for (const entry of options.researchTimeline.entries) {
        replayByRun.set(entry.review.accepted.id, entry.acceptedReplay);
        replayByRun.set(entry.review.candidate.id, entry.candidateReplay);
      }
      for (const [runId, replay] of replayByRun) await linkDerivedTree(replay.path, join(directory, "research-replays", runId));
    }
    const captureReplay = options.twinAudit?.hardwareCapture.replay ?? options.hardwareCapture?.replay;
    if (captureReplay) await linkDerivedTree(captureReplay.path, join(directory, "hardware-replay"));
    if (options.twinAudit) await linkDerivedTree(options.twinAudit.predictionReplay.path, join(directory, "twin-replay"));
    await copyStudioRendererBundle(rendererBundle, directory);
    await mkdir(join(directory, "data", "runs"), { recursive: true });
    for (const file of routes.files) {
      await Bun.write(join(directory, file.path), JSON.stringify(file.data));
      await Bun.write(
        join(directory, file.path.replace(/\.json$/, ".js")),
        studioRouteDataScript(file.path, file.data),
      );
    }
    await Bun.write(join(directory, "legacy.html"), studioHtml(snapshot));
    await Bun.write(join(directory, "index.html"), reactStudioHtml(routes.manifest));
  });
  await writeJson(join(studioRoot, "current.json"), { version: 1, id });
  const openPath = join(studioRoot, "open.html");
  await Bun.write(openPath, studioOpenHtml(id));
  const retention = await pruneStudioCache(studioRoot, { keep: DEFAULT_STUDIO_SNAPSHOT_RETENTION, preserve: [id], measure: false });
  return {
    id,
    snapshotHash,
    path: target,
    indexPath: join(target, "index.html"),
    openPath,
    selectedRun: snapshot.selectedRun?.id ?? null,
    comparisonRun: snapshot.comparisonRun?.id ?? null,
    retention,
    snapshot,
  };
}
