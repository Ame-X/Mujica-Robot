import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compactLegacyRuns, inspectStudioStorage } from "./studio-storage";

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

describe("Studio storage inspection", () => {
  test("classifies historical and compact evidence without deleting anything", async () => {
    const repository = await mkdtemp(join(tmpdir(), "mujica-storage-"));
    const project = join(repository, "examples", "robot");
    try {
      await mkdir(join(repository, ".git"));
      await mkdir(join(repository, "examples"), { recursive: true });
      await writeFile(join(repository, "examples", "artifact-fixtures.json"), JSON.stringify({
        allowedPrefixes: ["examples/robot/runs/run-fixture"],
      }));
      for (const id of ["run-fixture", "run-local"]) {
        const root = join(project, "runs", id);
        await mkdir(join(root, "inputs"), { recursive: true });
        await writeFile(join(root, "manifest.json"), "{}\n");
        await writeFile(join(root, "trajectory.ndjson"), "trajectory\n");
        await writeFile(join(root, "inputs", "compiled-assembly.json"), "{}\n");
        await writeFile(join(root, "inputs", "model.xml"), "<mujoco/>\n");
      }
      const session = join(project, ".mujica", "live-sessions", "live-test");
      await mkdir(session, { recursive: true });
      const sessionFiles = {
        "recipe.json": "{}\n",
        "summary.json": "{}\n",
        "compact-replay.ndjson": "{\"step\":1}\n",
        "events.ndjson": "",
        "commands.ndjson": "",
      };
      await Promise.all(Object.entries(sessionFiles).map(([name, bytes]) => writeFile(join(session, name), bytes)));
      await writeFile(join(session, "manifest.json"), JSON.stringify({
        kind: "mujica-live-session",
        completed: true,
        files: Object.fromEntries(Object.entries(sessionFiles).map(([name, bytes]) => [name, hash(bytes)])),
      }));

      const report = await inspectStudioStorage(project);
      expect(report).toMatchObject({
        dryRun: true,
        totals: { historicalRuns: 2, liveSessions: 1 },
        historical: {
          fixtureProtectedRuns: 1,
          rerunnableRecipeRuns: 1,
          unclassifiedRuns: 0,
        },
        live: { finalizedSessions: 1, verifiedSessions: 1, invalidSessions: [] },
        recoveryBoundary: { immutableRunsModified: false, filesDeleted: 0 },
      });
      expect(report.classes.trajectory).toEqual({ files: 2, logicalBytes: 22 });
      expect(report.classes["compact-replay"]).toEqual({ files: 1, logicalBytes: sessionFiles["compact-replay.ndjson"].length });
    } finally {
      await rm(repository, { recursive: true, force: true });
    }
  });

  test("reports a changed finalized live artifact", async () => {
    const project = await mkdtemp(join(tmpdir(), "mujica-storage-invalid-"));
    try {
      const session = join(project, ".mujica", "live-sessions", "live-changed");
      await mkdir(session, { recursive: true });
      const sessionFiles = {
        "recipe.json": "{}\n",
        "summary.json": "changed\n",
        "compact-replay.ndjson": "",
        "events.ndjson": "",
        "commands.ndjson": "",
      };
      await Promise.all(Object.entries(sessionFiles).map(([name, bytes]) => writeFile(join(session, name), bytes)));
      await writeFile(join(session, "manifest.json"), JSON.stringify({
        kind: "mujica-live-session",
        completed: true,
        files: {
          ...Object.fromEntries(Object.entries(sessionFiles).map(([name, bytes]) => [name, hash(bytes)])),
          "summary.json": "0".repeat(64),
        },
      }));
      const report = await inspectStudioStorage(project);
      expect(report.live.verifiedSessions).toBe(0);
      expect(report.live.invalidSessions).toEqual([
        { id: "live-changed", reason: "manifest file 'summary.json' changed" },
      ]);
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  });

  test("compacts a recipe-backed legacy Run while preserving manifest identity", async () => {
    const repository = await mkdtemp(join(tmpdir(), "mujica-storage-compact-"));
    const project = join(repository, "examples", "robot");
    const runId = "run-legacy";
    const runRoot = join(project, "runs", runId);
    try {
      await mkdir(join(repository, ".git"));
      await mkdir(join(repository, "examples"), { recursive: true });
      await writeFile(join(repository, "examples", "artifact-fixtures.json"), JSON.stringify({ allowedPrefixes: [] }));
      await mkdir(join(runRoot, "inputs"), { recursive: true });
      const manifestBytes = `${JSON.stringify({ version: 3, id: runId, resultHash: "a".repeat(64), completed: true })}\n`;
      await writeFile(join(runRoot, "manifest.json"), manifestBytes);
      await writeFile(join(runRoot, "inputs", "compiled-assembly.json"), "{}\n");
      await writeFile(join(runRoot, "inputs", "model.xml"), "<mujoco/>\n");
      const rows = Array.from({ length: 1000 }, (_, index) => JSON.stringify({
        step: index + 1,
        time: (index + 1) / 100,
        qpos: [index / 1000, 0, 0.2],
        qvel: [0, 0, 0],
        healthy: true,
        missionStage: index < 500 ? "walk" : "stop",
        footContactForce: [2, 2, 2, 2],
      })).join("\n") + "\n";
      await writeFile(join(runRoot, "trajectory.ndjson"), rows);

      const preview = await compactLegacyRuns(project, { runs: [runId] });
      expect(preview).toMatchObject({ dryRun: true, eligibleRuns: 1, compactedRuns: 0 });
      expect(preview.reclaimedBytes).toBe(Buffer.byteLength(rows));
      expect((await stat(join(runRoot, "trajectory.ndjson"))).isFile()).toBe(true);

      const applied = await compactLegacyRuns(project, { apply: true, runs: [runId] });
      expect(applied).toMatchObject({ dryRun: false, eligibleRuns: 1, compactedRuns: 1 });
      expect(applied.reclaimedBytes).toBeGreaterThan(0);
      expect(await Bun.file(join(runRoot, "trajectory.ndjson")).exists()).toBe(false);
      expect(await Bun.file(join(runRoot, "compact-replay.ndjson")).exists()).toBe(true);
      expect(await readFile(join(runRoot, "manifest.json"), "utf8")).toBe(manifestBytes);
      const compaction = JSON.parse(await readFile(join(runRoot, "compaction.json"), "utf8"));
      expect(compaction).toMatchObject({
        kind: "mujica-run-compaction",
        runId,
        resultHash: "a".repeat(64),
        sourceFrameCount: 1000,
      });
      expect(compaction.compactFrameCount).toBeLessThan(1000);
    } finally {
      await rm(repository, { recursive: true, force: true });
    }
  });
});
