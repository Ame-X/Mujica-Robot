import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { sha256 } from "@mujica/core";

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

export type RunReplaySource = {
  path: string;
  relativePath: "compact-replay.ndjson" | "trajectory.ndjson";
  hash: string;
  compact: boolean;
  controlRateEvidenceHash?: string;
};

export async function verifiedRunReplaySource(
  runRoot: string,
  manifest: Record<string, any>,
): Promise<RunReplaySource> {
  const declared = manifest.storage?.replayPath;
  const fullPath = join(runRoot, "trajectory.ndjson");
  const migratedCompact = declared !== "compact-replay.ndjson"
    && !(await exists(fullPath))
    && await exists(join(runRoot, "compact-replay.ndjson"))
    && await exists(join(runRoot, "compaction.json"));
  const relativePath = declared === "compact-replay.ndjson" || migratedCompact
    ? "compact-replay.ndjson"
    : "trajectory.ndjson";
  const path = join(runRoot, relativePath);
  if (!(await exists(path))) {
    throw new Error(
      `Simulation Run '${manifest.id ?? runRoot}' replay source '${relativePath}' is missing`,
    );
  }
  const hash = sha256(await readFile(path));
  let controlRateEvidenceHash: string | undefined;
  if (migratedCompact) {
    const compaction = JSON.parse(
      await readFile(join(runRoot, "compaction.json"), "utf8"),
    );
    const manifestHash = sha256(await readFile(join(runRoot, "manifest.json")));
    if (
      compaction.version !== 1
      || compaction.kind !== "mujica-run-compaction"
      || compaction.runId !== manifest.id
      || compaction.resultHash !== manifest.resultHash
      || compaction.legacyManifestHash !== manifestHash
      || compaction.compactReplayHash !== hash
      || typeof compaction.sourceTrajectoryHash !== "string"
    ) {
      throw new Error(
        `Simulation Run '${manifest.id ?? runRoot}' legacy compaction failed integrity verification`,
      );
    }
    controlRateEvidenceHash = compaction.sourceTrajectoryHash;
  }
  if (
    relativePath === "compact-replay.ndjson"
    && manifest.storage?.compactReplayHash !== undefined
    && manifest.storage?.compactReplayHash !== hash
  ) {
    throw new Error(
      `Simulation Run '${manifest.id ?? runRoot}' compact replay hash differs from its manifest`,
    );
  }
  const declaredFileHash = manifest.files?.[relativePath];
  if (declaredFileHash !== undefined && declaredFileHash !== hash) {
    throw new Error(
      `Simulation Run '${manifest.id ?? runRoot}' replay file hash differs from its manifest`,
    );
  }
  return {
    path,
    relativePath,
    hash,
    compact: relativePath === "compact-replay.ndjson",
    ...(controlRateEvidenceHash === undefined ? {} : { controlRateEvidenceHash }),
  };
}

export async function requireFullRunTrajectory(
  runRoot: string,
  manifest: Record<string, any>,
): Promise<{ path: string; hash: string }> {
  const path = join(runRoot, "trajectory.ndjson");
  if (!(await exists(path))) {
    throw new Error(
      `Simulation Run '${manifest.id ?? runRoot}' uses compact storage; this consumer requires a diagnostic-full-v1 Run created with --full-trajectory`,
    );
  }
  const hash = sha256(await readFile(path));
  const declared = manifest.files?.["trajectory.ndjson"];
  if (declared !== undefined && declared !== hash) {
    throw new Error(
      `Simulation Run '${manifest.id ?? runRoot}' full trajectory hash differs from its manifest`,
    );
  }
  return { path, hash };
}
