import { createReadStream } from "node:fs";
import { readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join, relative, resolve } from "node:path";
import { createInterface } from "node:readline";

type FileClass = "trajectory" | "compact-replay" | "diagnostic-trace" | "supporting-evidence";

export interface StorageFileTotals {
  files: number;
  logicalBytes: number;
}

export interface StudioStorageRun {
  id: string;
  logicalBytes: number;
  trajectoryBytes: number;
  supportingBytes: number;
  fixtureProtected: boolean;
  hasManifest: boolean;
  hasFrozenInputs: boolean;
  recovery: "repository-fixture" | "rerunnable-recipe" | "unclassified";
}

export interface StudioStorageReport {
  version: 1;
  kind: "mujica-studio-storage-report";
  dryRun: true;
  projectRoot: string;
  totals: StorageFileTotals & {
    historicalRuns: number;
    liveSessions: number;
  };
  classes: Record<FileClass, StorageFileTotals>;
  historical: {
    runCount: number;
    fixtureProtectedRuns: number;
    rerunnableRecipeRuns: number;
    unclassifiedRuns: number;
    runs: StudioStorageRun[];
    largestRuns: StudioStorageRun[];
  };
  live: {
    sessionCount: number;
    finalizedSessions: number;
    verifiedSessions: number;
    invalidSessions: Array<{ id: string; reason: string }>;
  };
  recoveryBoundary: {
    rerunnableDoesNotMeanBitExactRecovery: true;
    immutableRunsModified: false;
    filesDeleted: 0;
  };
  recommendations: Array<{
    action: "retain" | "compact-then-archive" | "regenerate-on-demand" | "review";
    scope: string;
    reason: string;
  }>;
}

export interface RunCompactionResult {
  version: 1;
  kind: "mujica-run-compaction-result";
  dryRun: boolean;
  projectRoot: string;
  eligibleRuns: number;
  compactedRuns: number;
  skippedRuns: Array<{ id: string; reason: string }>;
  sourceTrajectoryBytes: number;
  retainedCompactBytes: number;
  reclaimedBytes: number;
  results: Array<{
    id: string;
    sourceFrames: number;
    compactFrames: number;
    sourceTrajectoryBytes: number;
    compactReplayBytes: number;
    reclaimedBytes: number;
    sourceTrajectoryHash: string;
    compactReplayHash: string;
  }>;
  recovery: {
    originalBytesDeleted: boolean;
    bitExactRecoveryRequiresExternalBackup: true;
    deterministicRerunUsesFrozenInputs: true;
  };
}

interface FixtureCatalog {
  allowedPrefixes?: unknown;
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

async function repositoryRoot(start: string): Promise<string | null> {
  let cursor = resolve(start);
  while (true) {
    if (await exists(join(cursor, ".git"))) return cursor;
    const parent = dirname(cursor);
    if (parent === cursor) return null;
    cursor = parent;
  }
}

async function fixturePrefixes(projectRoot: string): Promise<Set<string>> {
  const repository = await repositoryRoot(projectRoot);
  if (!repository) return new Set();
  const catalogPath = join(repository, "examples", "artifact-fixtures.json");
  if (!(await exists(catalogPath))) return new Set();
  const catalog = JSON.parse(await readFile(catalogPath, "utf8")) as FixtureCatalog;
  if (!Array.isArray(catalog.allowedPrefixes)) return new Set();
  return new Set(catalog.allowedPrefixes.filter((value): value is string => typeof value === "string"));
}

function classifyFile(name: string): FileClass {
  if (name === "trajectory.ndjson") return "trajectory";
  if (name === "compact-replay.ndjson") return "compact-replay";
  if (name === "diagnostic-trace.ndjson.gz") return "diagnostic-trace";
  return "supporting-evidence";
}

async function directoryFiles(root: string): Promise<Array<{ path: string; name: string; bytes: number }>> {
  if (!(await exists(root))) return [];
  const files: Array<{ path: string; name: string; bytes: number }> = [];
  const visit = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (entry.isFile()) files.push({ path, name: entry.name, bytes: (await stat(path)).size });
    }
  };
  await visit(root);
  return files;
}

function add(totals: StorageFileTotals, bytes: number): void {
  totals.files += 1;
  totals.logicalBytes += bytes;
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function sha256File(path: string): Promise<string> {
  const digest = createHash("sha256");
  const stream = createReadStream(path);
  for await (const chunk of stream) digest.update(chunk as Buffer);
  return digest.digest("hex");
}

function semanticSignature(row: Record<string, any>): string {
  const telemetry = row.controllerTelemetry && typeof row.controllerTelemetry === "object"
    ? row.controllerTelemetry
    : {};
  const footForces = Array.isArray(row.footContactForce)
    ? row.footContactForce.map(Number)
    : [];
  const allFeetAirborne = footForces.length > 0
    && footForces.every((value: number) => Number.isFinite(value) && value < 1);
  return JSON.stringify([
    row.healthy,
    row.missionStage,
    row.missionTransition,
    row.controllerPhase,
    row.recoveryEvaluationActive,
    row.recoveryTargetSatisfied,
    row.recoveryStableLatched,
    row.recoveryDeadlineExpired,
    row.disallowedSelfContact,
    telemetry.mode,
    telemetry.phase,
    telemetry.locomotionRegime,
    telemetry.disturbanceBraking,
    allFeetAirborne,
  ]);
}

const COMPACT_REPLAY_ROW_KEYS = [
  "step", "commandStep", "time", "qpos", "qvel", "motionCommand",
  "motionReference", "measuredMotion", "pitchRad", "pitchRateRadPerSec",
  "bodyTiltRad", "missionStage", "missionPhaseEnteredAtSeconds",
  "missionPhaseElapsedSeconds", "missionTransition",
  "externalPushStartedAtSeconds", "externalPushTrigger",
  "recoveryEvaluationActive", "recoveryTargetSatisfied",
  "recoveryTargetProgress", "recoveryTargetProgressComponents",
  "recoveryStableProgress", "recoveryStableLatched", "recoveryStableAtSeconds",
  "recoveryStableSinceSeconds", "recoveryDeadlineExpired",
  "recoveryDeadlineExpiredAtSeconds", "controllerPhase",
  "disallowedSelfContact", "disallowedSelfContactPairs", "jointLimitMarginRad",
  "selfCollisionMarginM", "footContactForce", "action", "reward", "healthy",
  "motionQuality",
] as const;

function compactLegacyRow(row: Record<string, any>): Record<string, any> {
  const result: Record<string, any> = {};
  for (const key of COMPACT_REPLAY_ROW_KEYS) {
    if (key in row) result[key] = row[key];
  }
  if (row.controllerTelemetry && typeof row.controllerTelemetry === "object") {
    const retainedTelemetryKeys = new Set([
      "mode", "phase", "locomotionRegime", "disturbanceBraking",
      "filteredMotionCommand", "runtimeSchedule", "policyActorExecution",
      "fallenPose", "recoveryPose", "supportFeet", "targetStreakSteps",
      "transitionReason", "fallDetector", "transitionCount",
      "locomotionStrategy", "measuredDelaySteps", "startupRampScale",
      "startupRampActive", "tractionRecovery", "policyResidualGateScale",
      "policyResidualGateTargetScale", "missionCommandStarted",
      "recoveryCompleted", "plantTriggered", "tipTriggered",
      "locomotionFlightRequestedMode", "locomotionFlightAppliedMode",
      "locomotionFlightPendingMode", "locomotionFlightTransitionConstraint",
      "locomotionAppliedFlightDutyFloor", "locomotionFlightRequestedAuthority",
      "locomotionFlightAuthority", "locomotionFlightTrackingReadiness",
      "locomotionFlightEntryArmed", "locomotionFlightEntryStabilityDwellSeconds",
      "locomotionFlightEntryPlanarTrackingErrorMps",
      "locomotionFlightEntryYawRateErrorRadPerSec",
    ]);
    const telemetry: Record<string, any> = {};
    for (const [key, value] of Object.entries(row.controllerTelemetry)) {
      if (retainedTelemetryKeys.has(key)) telemetry[key] = value;
    }
    result.controllerTelemetry = telemetry;
  }
  return result;
}

async function compactLegacyTrajectory(
  runRoot: string,
  runId: string,
  manifest: Record<string, any>,
): Promise<RunCompactionResult["results"][number]> {
  const trajectoryPath = join(runRoot, "trajectory.ndjson");
  const compactPath = join(runRoot, "compact-replay.ndjson");
  const compactionPath = join(runRoot, "compaction.json");
  const sourceTrajectoryBytes = (await stat(trajectoryPath)).size;
  const sourceTrajectoryHash = await sha256File(trajectoryPath);
  const times: number[] = [];
  const semanticIndices = new Set<number>();
  let previousSignature: string | undefined;
  const reader = createInterface({
    input: createReadStream(trajectoryPath, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });
  for await (const line of reader) {
    if (!line.trim()) continue;
    const row = JSON.parse(line) as Record<string, any>;
    const time = Number(row.time);
    if (!Number.isFinite(time)) throw new Error(`Run '${runId}' has a non-finite trajectory time`);
    if (times.length && time < times[times.length - 1]!) {
      throw new Error(`Run '${runId}' trajectory time is not monotonic`);
    }
    const index = times.length;
    times.push(time);
    const signature = semanticSignature(row);
    if (signature !== previousSignature) {
      semanticIndices.add(index);
      if (index > 0) semanticIndices.add(index - 1);
      previousSignature = signature;
    }
  }
  if (!times.length) throw new Error(`Run '${runId}' trajectory is empty`);
  semanticIndices.add(0);
  semanticIndices.add(times.length - 1);
  const duration = Math.max(0, times[times.length - 1]! - times[0]!);
  const maximumFrames = 1800;
  const desired = Math.min(
    times.length,
    maximumFrames,
    Math.max(2, Math.ceil(duration * 30) + 1),
  );
  if (semanticIndices.size > maximumFrames) {
    throw new Error(
      `Run '${runId}' has ${semanticIndices.size} semantic transition witnesses, exceeding the compact budget ${maximumFrames}`,
    );
  }
  const selected = new Set<number>(semanticIndices);
  const uniformBudget = Math.max(0, desired - selected.size);
  if (uniformBudget > 0) {
    for (let position = 0; position < uniformBudget; position++) {
      const fraction = uniformBudget === 1 ? 0.5 : position / (uniformBudget - 1);
      selected.add(Math.round(fraction * (times.length - 1)));
    }
  }
  const selectedIndices = [...selected].sort((left, right) => left - right);
  const selectedSet = new Set(selectedIndices);
  const compactLines: string[] = [];
  const secondReader = createInterface({
    input: createReadStream(trajectoryPath, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });
  let sourceIndex = 0;
  for await (const line of secondReader) {
    if (!line.trim()) continue;
    if (selectedSet.has(sourceIndex)) {
      compactLines.push(`${JSON.stringify(compactLegacyRow(JSON.parse(line)))}\n`);
    }
    sourceIndex += 1;
  }
  if (sourceIndex !== times.length || compactLines.length !== selectedIndices.length) {
    throw new Error(`Run '${runId}' changed while it was being compacted`);
  }
  const compactBytes = compactLines.join("");
  const compactReplayHash = sha256(Buffer.from(compactBytes));
  const legacyManifestHash = sha256(await readFile(join(runRoot, "manifest.json")));
  const compaction = {
    version: 1,
    kind: "mujica-run-compaction",
    runId,
    resultHash: manifest.resultHash,
    legacyManifestHash,
    sourcePath: "trajectory.ndjson",
    sourceTrajectoryHash,
    sourceFrameCount: times.length,
    compactPath: "compact-replay.ndjson",
    compactReplayHash,
    compactFrameCount: selectedIndices.length,
    sourceFrameIndices: selectedIndices,
    sampling: {
      kind: "deterministic-time-semantic-v2",
      targetFramesPerSecond: 30,
      maximumFrames,
      footContactThresholdNewton: 1,
      selectedFrameCount: selectedIndices.length,
      semanticSelectedFrameCount: semanticIndices.size,
    },
    recovery: {
      frozenInputs: true,
      rerunnable: true,
      rerunnableDoesNotMeanBitExactRecovery: true,
    },
  };
  const compactTemporary = join(runRoot, `.compact-replay.${process.pid}.partial`);
  const compactionTemporary = join(runRoot, `.compaction.${process.pid}.partial`);
  await writeFile(compactTemporary, compactBytes);
  await writeFile(compactionTemporary, `${JSON.stringify(compaction, null, 2)}\n`);
  if (await sha256File(compactTemporary) !== compactReplayHash) {
    await rm(compactTemporary, { force: true });
    await rm(compactionTemporary, { force: true });
    throw new Error(`Run '${runId}' compact replay verification failed`);
  }
  await rename(compactTemporary, compactPath);
  await rename(compactionTemporary, compactionPath);
  const published = JSON.parse(await readFile(compactionPath, "utf8"));
  if (
    published.compactReplayHash !== await sha256File(compactPath)
    || published.sourceTrajectoryHash !== await sha256File(trajectoryPath)
    || published.legacyManifestHash !== sha256(await readFile(join(runRoot, "manifest.json")))
  ) {
    throw new Error(`Run '${runId}' published compaction failed integrity verification`);
  }
  await rm(trajectoryPath);
  const compactReplayBytes = (await stat(compactPath)).size;
  return {
    id: runId,
    sourceFrames: times.length,
    compactFrames: selectedIndices.length,
    sourceTrajectoryBytes,
    compactReplayBytes,
    reclaimedBytes: sourceTrajectoryBytes - compactReplayBytes,
    sourceTrajectoryHash,
    compactReplayHash,
  };
}

export async function compactLegacyRuns(
  projectRootInput: string,
  options: { apply?: boolean; runs?: string[] } = {},
): Promise<RunCompactionResult> {
  const projectRoot = resolve(projectRootInput);
  const report = await inspectStudioStorage(projectRoot);
  const requested = options.runs?.length ? new Set(options.runs) : null;
  const known = new Set(report.historical.runs.map((run) => run.id));
  if (requested) {
    for (const id of requested) {
      if (!known.has(id) && !(await exists(join(projectRoot, "runs", id)))) {
        throw new Error(`Unknown Simulation Run '${id}'`);
      }
    }
  }
  const candidates = report.historical.runs.filter((run) => !requested || requested.has(run.id));
  const skippedRuns: Array<{ id: string; reason: string }> = [];
  const eligible: StudioStorageRun[] = [];
  for (const run of candidates) {
    if (run.fixtureProtected) skippedRuns.push({ id: run.id, reason: "repository fixture" });
    else if (run.recovery !== "rerunnable-recipe") skippedRuns.push({ id: run.id, reason: "frozen recipe unavailable" });
    else if (run.trajectoryBytes <= 0) skippedRuns.push({ id: run.id, reason: "no legacy full trajectory" });
    else eligible.push(run);
  }
  const sourceTrajectoryBytes = eligible.reduce((total, run) => total + run.trajectoryBytes, 0);
  const results: RunCompactionResult["results"] = [];
  if (options.apply) {
    for (const run of eligible) {
      const root = join(projectRoot, "runs", run.id);
      const manifest = JSON.parse(await readFile(join(root, "manifest.json"), "utf8"));
      if (manifest.id !== run.id || manifest.completed !== true) {
        skippedRuns.push({ id: run.id, reason: "manifest is incomplete or inconsistent" });
        continue;
      }
      try {
        results.push(await compactLegacyTrajectory(root, run.id, manifest));
      } catch (error) {
        skippedRuns.push({
          id: run.id,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }
  const retainedCompactBytes = results.reduce((total, result) => total + result.compactReplayBytes, 0);
  return {
    version: 1,
    kind: "mujica-run-compaction-result",
    dryRun: !options.apply,
    projectRoot,
    eligibleRuns: eligible.length,
    compactedRuns: results.length,
    skippedRuns,
    sourceTrajectoryBytes,
    retainedCompactBytes,
    reclaimedBytes: options.apply
      ? results.reduce((total, result) => total + result.reclaimedBytes, 0)
      : sourceTrajectoryBytes,
    results,
    recovery: {
      originalBytesDeleted: options.apply === true,
      bitExactRecoveryRequiresExternalBackup: true,
      deterministicRerunUsesFrozenInputs: true,
    },
  };
}

async function verifyFinalizedLiveSession(root: string): Promise<string | null> {
  try {
    const manifest = JSON.parse(await readFile(join(root, "manifest.json"), "utf8")) as {
      kind?: unknown;
      completed?: unknown;
      files?: unknown;
    };
    if (manifest.kind !== "mujica-live-session" || manifest.completed !== true) {
      return "manifest is not a completed Mujica live session";
    }
    if (!manifest.files || typeof manifest.files !== "object" || Array.isArray(manifest.files)) {
      return "manifest files map is missing";
    }
    for (const required of ["recipe.json", "summary.json", "compact-replay.ndjson", "events.ndjson", "commands.ndjson"]) {
      if (!(required in manifest.files)) return `manifest entry '${required}' is missing`;
    }
    for (const [name, expected] of Object.entries(manifest.files)) {
      if (typeof expected !== "string" || !/^[a-f0-9]{64}$/.test(expected)) {
        return `manifest hash for '${name}' is invalid`;
      }
      if (name.includes("/") || name.includes("\\") || name === "manifest.json") {
        return `manifest file '${name}' is not a confined session file`;
      }
      const path = join(root, name);
      if (!(await exists(path))) return `manifest file '${name}' is missing`;
      if (sha256(await readFile(path)) !== expected) return `manifest file '${name}' changed`;
    }
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export async function inspectStudioStorage(projectRootInput: string): Promise<StudioStorageReport> {
  const projectRoot = resolve(projectRootInput);
  const repository = await repositoryRoot(projectRoot);
  const protectedPrefixes = await fixturePrefixes(projectRoot);
  const classes: Record<FileClass, StorageFileTotals> = {
    trajectory: { files: 0, logicalBytes: 0 },
    "compact-replay": { files: 0, logicalBytes: 0 },
    "diagnostic-trace": { files: 0, logicalBytes: 0 },
    "supporting-evidence": { files: 0, logicalBytes: 0 },
  };

  const runsRoot = join(projectRoot, "runs");
  const runs: StudioStorageRun[] = [];
  if (await exists(runsRoot)) {
    for (const entry of await readdir(runsRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      const root = join(runsRoot, entry.name);
      const files = await directoryFiles(root);
      for (const file of files) add(classes[classifyFile(file.name)], file.bytes);
      const trajectoryBytes = files
        .filter((file) => classifyFile(file.name) === "trajectory")
        .reduce((total, file) => total + file.bytes, 0);
      const logicalBytes = files.reduce((total, file) => total + file.bytes, 0);
      const repositoryPath = repository ? relative(repository, root).split("\\").join("/") : "";
      const fixtureProtected = [...protectedPrefixes].some(
        (prefix) => repositoryPath === prefix || repositoryPath.startsWith(`${prefix}/`),
      );
      const names = new Set(files.map((file) => relative(root, file.path).split("\\").join("/")));
      const hasManifest = names.has("manifest.json");
      const hasFrozenInputs = names.has("inputs/compiled-assembly.json") && names.has("inputs/model.xml");
      const recovery = fixtureProtected
        ? "repository-fixture"
        : hasManifest && hasFrozenInputs
          ? "rerunnable-recipe"
          : "unclassified";
      runs.push({
        id: entry.name,
        logicalBytes,
        trajectoryBytes,
        supportingBytes: logicalBytes - trajectoryBytes,
        fixtureProtected,
        hasManifest,
        hasFrozenInputs,
        recovery,
      });
    }
  }

  const liveRoot = join(projectRoot, ".mujica", "live-sessions");
  let liveSessions = 0;
  let finalizedSessions = 0;
  let verifiedSessions = 0;
  const invalidSessions: Array<{ id: string; reason: string }> = [];
  if (await exists(liveRoot)) {
    for (const entry of await readdir(liveRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      liveSessions += 1;
      const root = join(liveRoot, entry.name);
      const files = await directoryFiles(root);
      for (const file of files) add(classes[classifyFile(file.name)], file.bytes);
      if (files.some((file) => file.name === "manifest.json")) {
        finalizedSessions += 1;
        const reason = await verifyFinalizedLiveSession(root);
        if (reason === null) verifiedSessions += 1;
        else invalidSessions.push({ id: entry.name, reason });
      }
    }
  }

  const logicalBytes = Object.values(classes).reduce((total, value) => total + value.logicalBytes, 0);
  const fileCount = Object.values(classes).reduce((total, value) => total + value.files, 0);
  const fixtureProtectedRuns = runs.filter((run) => run.recovery === "repository-fixture").length;
  const rerunnableRecipeRuns = runs.filter((run) => run.recovery === "rerunnable-recipe").length;
  const unclassifiedRuns = runs.filter((run) => run.recovery === "unclassified").length;
  return {
    version: 1,
    kind: "mujica-studio-storage-report",
    dryRun: true,
    projectRoot,
    totals: {
      files: fileCount,
      logicalBytes,
      historicalRuns: runs.length,
      liveSessions,
    },
    classes,
    historical: {
      runCount: runs.length,
      fixtureProtectedRuns,
      rerunnableRecipeRuns,
      unclassifiedRuns,
      runs,
      largestRuns: [...runs]
        .sort((left, right) => right.logicalBytes - left.logicalBytes || left.id.localeCompare(right.id))
        .slice(0, 10),
    },
    live: { sessionCount: liveSessions, finalizedSessions, verifiedSessions, invalidSessions },
    recoveryBoundary: {
      rerunnableDoesNotMeanBitExactRecovery: true,
      immutableRunsModified: false,
      filesDeleted: 0,
    },
    recommendations: [
      {
        action: "retain",
        scope: `${fixtureProtectedRuns} repository fixture Run(s)`,
        reason: "These paths are explicitly allowlisted as checked-in evidence fixtures.",
      },
      {
        action: "compact-then-archive",
        scope: `${rerunnableRecipeRuns} local recipe-backed Run(s)`,
        reason: "Keep summaries and compact replay locally; archive full trajectories when exact historical bytes matter.",
      },
      {
        action: "regenerate-on-demand",
        scope: "derived Studio views and replays",
        reason: "Derived presentation can be rebuilt from retained evidence and does not belong in Git.",
      },
      {
        action: "review",
        scope: `${unclassifiedRuns} Run(s) without a complete frozen recipe classification`,
        reason: "Do not remove these until their provenance and recovery needs are understood.",
      },
    ],
  };
}
