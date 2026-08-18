import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { hashJson, MissingCurrentArtifactError, sha256 } from "@mujica/core";
import { buildStudioSnapshot, currentDevelopmentReview, currentDevelopmentWorkOrder, pruneReplayCache, pruneStudioCache, sortResearchSessionsChronologically, writeStudioSnapshot } from "./snapshot";
import { writeWorkspaceStudioSnapshot } from "./workspace";

const project = resolve(import.meta.dir, "../../../examples/quadruped");
let generatedStudioRoot = "";

beforeAll(async () => {
  generatedStudioRoot = await mkdtemp(join(tmpdir(), "mujica-studio-tests-"));
});

afterAll(async () => {
  if (generatedStudioRoot) {
    await rm(generatedStudioRoot, { recursive: true, force: true });
  }
});

function writeTestStudioSnapshot(
  projectDirectory: string,
  options: Parameters<typeof writeStudioSnapshot>[1] = {},
) {
  return writeStudioSnapshot(projectDirectory, options, {
    studioRoot: join(generatedStudioRoot, "project"),
  });
}

async function readOptionalBytes(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

describe("read-only Studio snapshot", () => {
  test("bounds generated Studio cache without touching the current or explicitly preserved view", async () => {
    const temporary = await mkdtemp(join(tmpdir(), "mujica-studio-gc-"));
    try {
      const ids = [
        "studio-0000000000000001",
        "studio-0000000000000002",
        "studio-0000000000000003",
        "studio-0000000000000004",
      ];
      for (const [index, id] of ids.entries()) {
        const directory = join(temporary, id);
        await mkdir(directory);
        await writeFile(join(directory, "snapshot.json"), JSON.stringify({ id }));
        await utimes(directory, new Date(1_000 + index * 1_000), new Date(1_000 + index * 1_000));
      }
      await writeFile(join(temporary, "current.json"), JSON.stringify({ version: 1, id: ids[0] }));

      const preview = await pruneStudioCache(temporary, {
        keep: 1,
        dryRun: true,
        preserve: [ids[1]!],
      });
      expect(preview).toMatchObject({
        beforeCount: 4,
        keptCount: 3,
        removedCount: 1,
        currentId: ids[0],
        preservedIds: [ids[0], ids[1]],
      });
      expect(await stat(join(temporary, ids[2]!))).toBeDefined();

      const applied = await pruneStudioCache(temporary, { keep: 1, preserve: [ids[1]!] });
      expect(applied.removedCount).toBe(1);
      await expect(stat(join(temporary, ids[2]!))).rejects.toMatchObject({ code: "ENOENT" });
      for (const id of [ids[0], ids[1], ids[3]]) expect((await stat(join(temporary, id!))).isDirectory()).toBe(true);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  });

  test("bounds immutable replay caches independently from linked Studio snapshots", async () => {
    const temporary = await mkdtemp(join(tmpdir(), "mujica-replay-gc-"));
    try {
      const ids = [
        "replay-0000000000000001",
        "replay-0000000000000002",
        "replay-0000000000000003",
      ];
      for (const [index, id] of ids.entries()) {
        const directory = join(temporary, id);
        await mkdir(directory);
        await writeFile(join(directory, "manifest.json"), JSON.stringify({ id }));
        await utimes(directory, new Date(1_000 + index * 1_000), new Date(1_000 + index * 1_000));
      }
      const result = await pruneReplayCache(temporary, { keep: 1, preserve: [ids[0]!] });
      expect(result).toMatchObject({
        beforeCount: 3,
        keptCount: 2,
        removedCount: 1,
        currentId: null,
        preservedIds: [ids[0]],
      });
      await expect(stat(join(temporary, ids[1]!))).rejects.toMatchObject({ code: "ENOENT" });
      expect((await stat(join(temporary, ids[0]!))).isDirectory()).toBe(true);
      expect((await stat(join(temporary, ids[2]!))).isDirectory()).toBe(true);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  });

  test("enforces a byte budget in addition to a replay-count ceiling", async () => {
    const temporary = await mkdtemp(join(tmpdir(), "mujica-replay-byte-gc-"));
    try {
      const ids = [
        "replay-1000000000000001",
        "replay-1000000000000002",
        "replay-1000000000000003",
      ];
      for (const [index, id] of ids.entries()) {
        const directory = join(temporary, id);
        await mkdir(directory);
        await writeFile(join(directory, "payload.bin"), Buffer.alloc(128, index));
        await utimes(directory, new Date(1_000 + index * 1_000), new Date(1_000 + index * 1_000));
      }
      const result = await pruneReplayCache(temporary, {
        keep: 3,
        maximumLogicalBytes: 200,
      });
      expect(result).toMatchObject({
        beforeCount: 3,
        beforeLogicalBytes: 384,
        keptCount: 1,
        keptLogicalBytes: 128,
        removedCount: 2,
        removedLogicalBytes: 256,
        maximumLogicalBytes: 200,
      });
      expect((await stat(join(temporary, ids[2]!))).isDirectory()).toBe(true);
      await expect(stat(join(temporary, ids[0]!))).rejects.toMatchObject({ code: "ENOENT" });
      await expect(stat(join(temporary, ids[1]!))).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  });

  test("orders Research sessions by evidence time rather than opaque id", () => {
    expect(sortResearchSessionsChronologically([
      { id: "session-z", startedAt: "2026-07-24T16:00:00.000Z" },
      { id: "session-a", startedAt: "2026-07-24T17:00:00.000Z" },
    ]).map((item) => item.id)).toEqual(["session-z", "session-a"]);
  });

  test("packages multiple governed projects behind one Workspace home", async () => {
    const workspace = resolve(import.meta.dir, "../../../examples");
    const publishedPointer = await readOptionalBytes(
      join(workspace, ".mujica", "studio", "current-workspace.json"),
    );
    const result = await writeWorkspaceStudioSnapshot(workspace, {
      studioRoot: join(generatedStudioRoot, "workspace"),
    });
    expect(result.snapshot.projects.map((item) => item.id)).toEqual(["hexapod", "quadruped"]);
    expect(result.snapshot.projects.find((item) => item.id === "hexapod")).toMatchObject({
      morphology: { class: "legged", limbCount: 6 },
      capabilityStages: [{ id: "nominal-foundation", status: "active" }],
      developmentReview: {
        status: "HUMAN_REVIEW_REQUIRED",
        designPassed: true,
        passedStages: 1,
        totalStages: 1,
      },
    });
    const html = await readFile(result.indexPath, "utf8");
    expect(html).toContain("Mujica Workspace");
    expect(html).toContain("New Project");
    expect(html).toContain("['project','create'");
    expect(html).toContain("Each robot owns its Charter, source, and evidence");
    const quadruped = result.snapshot.projects.find((item) => item.id === "quadruped");
    const lockedReviewPath = join(workspace, "quadruped", "development-reviews", "development-review-abae284e7735ffa6", "manifest.json");
    if (await readOptionalBytes(lockedReviewPath)) {
      expect(quadruped?.developmentReview).not.toBeNull();
    } else {
      expect(quadruped?.developmentReview).toBeNull();
      expect(quadruped?.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({
          kind: "development-review",
          id: "development-review-abae284e7735ffa6",
          state: "recoverable",
        }),
        expect.objectContaining({
          kind: "development-work-order",
          id: "development-work-order-857d57654b2b5d7d",
          state: "recoverable",
        }),
      ]));
      expect(quadruped?.nextActions[0]).toMatchObject({
        id: "artifacts.hydrate",
        argv: ["artifacts", "hydrate", join(workspace, "quadruped")],
        effect: "creates-artifact",
      });
      expect(html).toContain("REVIEW RECOVERABLE");
      expect(html).toContain("WORK ORDER RECOVERABLE");
      expect(html).toContain("mujica artifacts hydrate");
    }
    expect(await readOptionalBytes(
      join(workspace, ".mujica", "studio", "current-workspace.json"),
    )).toEqual(publishedPointer);
  }, 15_000);

  test("fails closed when the current Review is a locked recoverable archive artifact", async () => {
    const temporary = await mkdtemp(join(tmpdir(), "mujica-missing-review-"));
    const reviewId = "development-review-aaaaaaaaaaaaaaaa";
    const workOrderId = "development-work-order-bbbbbbbbbbbbbbbb";
    try {
      await writeFile(join(temporary, "mujica.json"), JSON.stringify({
        version: 1,
        id: "fixture",
        name: "Missing Review Fixture",
        charter: "development-charter.json",
        morphology: "morphology.json",
        artifactLock: "mujica-artifacts.json",
        inception: {
          kind: "demo-fixture",
          purpose: "Exercise a missing locked current Review",
          promotionGate: "prior-art-study-required",
        },
        defaults: {
          assembly: "fixture",
          controller: "fixture",
          task: "fixture",
          scenario: "fixture",
          objective: "fixture",
          benchmark: "fixture",
        },
      }));
      await writeFile(join(temporary, "mujica-artifacts.json"), JSON.stringify({
        version: 1,
        kind: "mujica-portable-artifact-lock",
        project: "fixture",
        archives: [{
          id: "closure-v1",
          url: "https://example.com/closure.tar.gz",
          bytes: 1,
          expandedBytes: 1,
          sha256: "0".repeat(64),
        }],
        artifacts: [
          {
            kind: "development-review",
            id: reviewId,
            path: `development-reviews/${reviewId}`,
            hash: "1".repeat(64),
            source: { kind: "archive", archive: "closure-v1" },
          },
          {
            kind: "development-work-order",
            id: workOrderId,
            path: `development-work-orders/${workOrderId}`,
            hash: "2".repeat(64),
            source: { kind: "archive", archive: "closure-v1" },
          },
        ],
      }));
      await mkdir(join(temporary, "controllers"));
      await mkdir(join(temporary, "development-reviews"));
      await mkdir(join(temporary, "development-work-orders"));
      await writeFile(join(temporary, "development-reviews", "current.json"), JSON.stringify({
        version: 1,
        id: reviewId,
        reviewHash: "a".repeat(64),
      }));
      await writeFile(join(temporary, "development-work-orders", "current.json"), JSON.stringify({
        version: 1,
        id: workOrderId,
        workOrderHash: "b".repeat(64),
      }));

      await expect(currentDevelopmentReview(temporary)).rejects.toMatchObject({
        name: "MissingCurrentArtifactError",
        code: "artifact.current-missing",
        kind: "development-review",
        artifactId: reviewId,
        state: "recoverable",
        nextActions: [{
          id: "artifacts.hydrate",
          argv: ["artifacts", "hydrate", temporary],
          effect: "creates-artifact",
        }],
      });
      await expect(currentDevelopmentReview(temporary)).rejects.toBeInstanceOf(MissingCurrentArtifactError);
      await expect(currentDevelopmentReview(temporary)).rejects.toThrow(/locked recoverable archive artifact/);
      await expect(currentDevelopmentWorkOrder(temporary, null)).rejects.toMatchObject({
        name: "MissingCurrentArtifactError",
        kind: "development-work-order",
        artifactId: workOrderId,
        state: "recoverable",
      });
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  });

  test("projects real robot evidence into a deterministic offline debugger", async () => {
    const publishedPointer = await readOptionalBytes(
      join(project, ".mujica", "studio", "current.json"),
    );
    const first = await writeTestStudioSnapshot(project, { run: "run-e8bd80892b0f0123" });
    const second = await writeTestStudioSnapshot(project, { run: "run-e8bd80892b0f0123" });
    expect(second.id).toBe(first.id);
    expect(await readOptionalBytes(
      join(project, ".mujica", "studio", "current.json"),
    )).toEqual(publishedPointer);
    expect(first.snapshot.renderer).toMatchObject({ id: "mujica-studio-react-v2" });
    expect(first.snapshot.renderer.sourceHash).toHaveLength(64);
    expect(first.snapshot.selectedRun?.trajectory.total).toBe(250);
    expect((first.snapshot.selectedRun?.trajectory.rows.at(-1) as any).qpos[0]).toBeCloseTo(0.6681203053846321);
    expect(first.snapshot.assemblies.find((item) => item.id === "force-sensing-3dof")?.observationContract.size).toBe(45);
    expect(first.snapshot.benchmarks).toHaveLength(27);
    expect(first.snapshot.candidates).toHaveLength(17);
    expect(first.snapshot.hardwareBundles.length).toBeGreaterThanOrEqual(2);
    expect(first.snapshot.hardwareVerifications.length).toBeGreaterThanOrEqual(2);
    expect(first.snapshot.hardwareCaptures.length).toBeGreaterThanOrEqual(1);
    expect(first.snapshot.hardwareCaptures.find((item) => item.id === "capture-91a394ba19589331")).toMatchObject({
      status: "ABORTED",
      attentionEventIndex: 6,
      attentionEvent: { direction: "driver-to-host", message: { type: "lease-expired" } },
    });
    expect(first.snapshot.humanObservations).toEqual(second.snapshot.humanObservations);
    expect(first.snapshot.researchBriefs).toEqual(second.snapshot.researchBriefs);
    expect(first.snapshot.researchLabs.map((item) => item.id)).toContain("upright-residual-policy");
    expect(first.snapshot.researchLabs.map((item) => item.id)).toContain("transition-controller-review");
    expect(first.snapshot.researchLabs.map((item) => item.id)).toContain("integrated-resilience-policy");
    expect(first.snapshot.policies.find((item) => item.id === "integrated-resilience-curriculum-c811d76190c264d3")).toMatchObject({
      integrity: "VERIFIED",
      training: {
        id: "integrated-resilience-curriculum",
        runId: "training-d153cd89a44e2381",
        totalSteps: 8192,
        curriculumCoverage: {
          "recovery-handoff-skill": { role: "skill", episodesStarted: 1, episodesCompleted: 1, steps: 450 },
          "integrated-mission": { role: "mission", episodesStarted: 9, episodesCompleted: 8, steps: 7742 },
        },
      },
    });
    expect(first.snapshot.policies.find((item) => item.id === "resilient-mission-residual-8af2efac119bc98c")).toMatchObject({
      integrity: "VERIFIED",
      training: {
        id: "resilient-mission-residual",
        runId: "training-f37e65dc28f9b018",
        seed: 260725,
        budget: 8192,
        totalSteps: 8192,
        episodes: 11,
        domainProfileId: "quadruped-resilient-resume-curriculum-v1",
        variedDomainParameters: [],
        activePolicyFraction: {
          mean: 0.255126953125,
        },
      },
      authority: {
        kind: "program-controller-residual",
        residualGate: {
          allowedModes: ["locomotion"],
          requiredTelemetry: { recoveryCompleted: true },
          rampSeconds: 0.75,
        },
      },
    });
    expect(first.snapshot.policies.find((item) => item.id === "articulated-inverted-escape-f319aeffab0d482d")).toMatchObject({
      training: {
        reflexDistillation: {
          search: "reflex-search-7e950b1350b261dd",
          demonstrations: 62,
          roles: {
            "counterfactual-teacher": 24,
            "frozen-policy-anchor": 38,
          },
          searchAuthority: "training-only",
          judgeAuthority: "promotion-only",
        },
      },
    });
    expect(first.snapshot.policies.find((item) => item.id === "articulated-inverted-escape-033188bcc69cd7cc")).toMatchObject({
      training: {
        warmStart: {
          policy: "articulated-inverted-escape-dcff66d30460b6e1",
          initialWeightsByteIdentical: true,
          normalizerMode: "frozen",
          anchorDistribution: "frozen-parent-deterministic-complete-mission-active-states",
          anchorObservationCount: 117,
          trustRegion: {
            kind: "reverse-kl-to-frozen-policy",
            maximumMeanKl: 0.005,
          },
          maximumObservedMeanKl: 0.004999984987080097,
          acceptedOptimizerSteps: 311,
          rolledBackOptimizerSteps: 3785,
        },
      },
    });
    expect(first.snapshot.policies.find((item) => item.id === "articulated-inverted-escape-d47ea392e29fa22d")).toMatchObject({
      training: {
        programReference: {
          distribution: "step-0-program-complete-mission-active-states",
          target: "zero-pre-transform-residual-action",
          retainedActiveStates: 512,
          maximumAppliedResidualRms: 0.05,
          rolledBackOptimizerSteps: 477,
          authorityBoundary: {
            reference: "training-only",
            promotion: "locked-judge-only",
          },
        },
      },
    });
    expect(first.snapshot.developmentWorkOrder).toEqual(
      second.snapshot.developmentWorkOrder,
    );
    if (first.snapshot.developmentWorkOrder) {
      expect(first.snapshot.developmentWorkOrder.workOrder.authorityBoundary).toMatchObject({
        prioritization: "derived",
        experimentDecision: "locked-judge",
        sourcePromotion: "verdict-governed",
        northStarClaim: "new-development-review-required",
      });
    }
    const session = first.snapshot.researchSessions.find((item) => item.id === "session-2d54b3b2e5ee8251");
    expect(session?.experiments[0]).toMatchObject({ id: "001-7244577953a6", verdict: "REVERT" });
    const reviewedSession = first.snapshot.researchSessions.find((item) => item.id === "session-c773bff5c54a2cd7");
    expect(reviewedSession?.experiments[0]).toMatchObject({
      id: "001-0f8bcb31c045",
      verdict: "REVERT",
      visualReview: {
        judge: { verdict: "REVERT" },
        selectedCase: { id: "yaw-redirection", selectionPolicy: "first-primary-gate-regression" },
        accepted: { id: "run-6f9c6481f208e927" },
        candidate: { id: "run-b05629b197f18ee9" },
      },
    });
    const index = await readFile(first.indexPath, "utf8");
    const html = await readFile(join(first.path, "legacy.html"), "utf8");
    const reactBundle = await readFile(join(first.path, "assets", "studio.js"), "utf8");
    expect(index).toContain('id="root"');
    expect(index).toContain('id="mujica-studio-route-manifest"');
    expect(index).toContain('"kind":"mujica-studio-route-manifest"');
    expect(index).toContain('"defaultRoute":"/overview"');
    expect(index).not.toContain('"kind":"mujica-studio-snapshot"');
    expect(index).not.toContain('"trajectory"');
    expect(index).toContain('./assets/studio.js');
    expect(index).toContain("script-src 'self'");
    expect(index).toContain("connect-src 'self'");
    expect(index).not.toContain("'unsafe-inline'");
    expect(reactBundle).toContain("Project overview");
    expect(reactBundle).toContain("Causal experiment memory");
    expect(reactBundle).toContain("Robot designs and lineage");
    expect(reactBundle).toContain("Simulation and evaluation Runs");
    expect(reactBundle).toContain("Synchronized Run comparison");
    expect(reactBundle).toContain("./legacy.html");
    expect(await readFile(join(first.path, "assets", "studio.css"), "utf8")).toContain("--font-display");
    const projectRoute = JSON.parse(await readFile(join(first.path, "data", "project.json"), "utf8"));
    const designsRoute = JSON.parse(await readFile(join(first.path, "data", "designs.json"), "utf8"));
    const runsRoute = JSON.parse(await readFile(join(first.path, "data", "runs.json"), "utf8"));
    const runRoute = JSON.parse(await readFile(join(first.path, "data", "runs", "run-e8bd80892b0f0123.json"), "utf8"));
    expect(projectRoute).toMatchObject({
      kind: "mujica-studio-project-route",
      project: { id: "quadruped" },
      inception: {
        status: "RESEARCH_COMPLETE",
        study: {
          decision: { route: "adapt" },
          discovery: {
            tracks: expect.arrayContaining([
              expect.objectContaining({ id: "fall-recovery-precedent" }),
            ]),
          },
        },
      },
      selectedRunId: "run-e8bd80892b0f0123",
      comparisonRunId: null,
    });
    expect(projectRoute).not.toHaveProperty("runs");
    expect(projectRoute).toHaveProperty("currentDesignSeries");
    expect(await readFile(join(first.path, "data", "project.js"), "utf8")).toContain(
      'globalThis.__MUJICA_STUDIO_ROUTE_DATA__["./data/project.json"]',
    );
    expect(designsRoute).toMatchObject({
      kind: "mujica-studio-design-route",
      selectedAssembly: "solo12-informed",
    });
    expect(designsRoute).toHaveProperty("currentDesignSeries");
    expect(designsRoute).not.toHaveProperty("runs");
    expect(runsRoute).toMatchObject({
      kind: "mujica-studio-runs-route",
      packagedRuns: [{ id: "run-e8bd80892b0f0123", role: "selected", hasReplay: false }],
    });
    expect(runRoute).toMatchObject({
      kind: "mujica-studio-run-route",
      role: "selected",
      run: { id: "run-e8bd80892b0f0123" },
      replay: null,
    });
    expect(await readFile(join(first.path, "data", "runs", "run-e8bd80892b0f0123.js"), "utf8")).toContain(
      '"kind":"mujica-studio-run-route"',
    );
    await expect(readFile(join(first.path, "data", "compare.json"), "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    expect(html).toContain("Release authority · Causal Continuous Mission Case");
    expect(html).toContain("Recovery relapses");
    expect(html).toContain("recoveryRelapseCount");
    expect(html).toContain("Scenario means the plant and disturbances applied during this complete job");
    expect(html).toContain("Timed-out phases");
    expect(html).toContain("Runtime events");
    expect(html).toContain("Mission Suite");
    expect(html).toContain("Skill probes");
    expect(html).toContain("training baseline");
    expect(html).toContain("reference-controller-retrain");
    expect(html).toContain("mujica-continuous-mission-context");
    expect(html).toContain("missionSuiteJudge:'promotion-only'");
    expect(html).toContain("read-only evidence debugger");
    expect(html).toContain("Authoritative MuJoCo replay comparison");
    expect(html).toContain('id="comparison-card" hidden');
    expect(html).toContain('id="replay-controls" aria-label="Synchronized replay controls"');
    expect(html.indexOf('id="replay-controls"')).toBeLessThan(html.indexOf('id="replay-grid"'));
    expect(html.indexOf('id="play"')).toBeLessThan(html.indexOf('id="telemetry-a"'));
    expect(html).toContain("Self-righting robot replay · exact fallen pose");
    expect(html).toContain("Single immutable Run; add --compare-run only when a meaningful same-scenario baseline exists.");
    expect(html).toContain("q('#comparison-card').hidden=!B.run");
    expect(html).toContain("Top-down path");
    expect(html).toContain("Research Lab ledger");
    expect(html).toContain("Review-guided Development Work Order");
    expect(html).toContain("Copy run command");
    expect(html).toContain("mujica-development-work-order-context");
    expect(html).toContain("Attention queue");
    expect(html).toContain("Human observation → Agent hypothesis");
    expect(html).toContain("Human hypothesis → governed Research Brief");
    expect(html).toContain("Research Review provenance");
    expect(html).toContain("ML Policy evidence · training is not promotion");
    expect(html).toContain("mujica-policy-training-context");
    expect(html).toContain("active actor authority");
    expect(html).toContain("safe envelope min");
    expect(html).toContain("reward base/mission/recovery/learned");
    expect(html).toContain("Mission phase learning evidence");
    expect(html).toContain("Actuator-delay authority coverage");
    expect(html).toContain("Frozen actuator-delay probe");
    expect(html).toContain("Bilateral Policy contract");
    expect(html).toContain("declared coordinate reflection, not Scenario relabelling");
    expect(html).toContain("Authored lateral-impact pair audit");
    expect(html).toContain("physical load remains evidence");
    expect(html).toContain("Intervention timing");
    expect(html).toContain("impact end → authority, inside the same recovery budget");
    expect(html).toContain("Frozen intervention timing");
    expect(html).toContain("curriculum sampling");
    expect(html).toContain("Mission progression · every episode starts at Mission phase 1");
    expect(html).toContain("interleaved-step-share");
    expect(html).toContain("Stochastic training rollout ledger");
    expect(html).toContain("exploration evidence, not deployable Policy proof");
    expect(html).toContain("Frozen deterministic Policy probe");
    expect(html).toContain("zero Training-budget steps");
    expect(html).toContain("Complete-Mission Policy selection");
    expect(html).toContain("Step 0 safety baseline");
    expect(html).toContain("walking, impact, self-righting, resumption, redirection, traversal, and stop are evaluated together");
    expect(html).toContain("bilateral worst-case complete-Mission improvement");
    expect(html).toContain("LOCAL EVIDENCE ONLY");
    expect(html).toContain("Program-reference trust region");
    expect(html).toContain("complete-Mission physical preservation");
    expect(html).toContain("hard applied-residual RMS");
    expect(html).toContain("Policy consolidation");
    expect(html).toContain("Elite recovery replay");
    expect(html).toContain("exploration-to-mean consolidation");
    expect(html).toContain("Local reflex course");
    expect(html).toContain("Training-only physical proxy, continuous-Mission Judge");
    expect(html).toContain("frozen-policy-anchor");
    expect(html).toContain("Warm-start trust region");
    expect(html).toContain("hard fixed-anchor mean KL");
    expect(html).toContain("frozen-parent-deterministic-complete-mission-active-states");
    expect(html).toContain("diagnostic prefix");
    expect(html).toContain("Frozen checkpoint");
    expect(html).toContain("Complete-Mission Policy selection");
    expect(html).toContain("Frozen-weight Authority Counterfactual");
    expect(html).toContain("byte-identical Policy weights");
    expect(html).toContain("mujica-frozen-policy-authority-counterfactual");
    expect(html).toContain("promotion:'locked-judge-only'");
    expect(html).toContain("mujica-human-observation-draft");
    expect(html).toContain("mujica-research-brief-selector");
    expect(html).toContain("mujica-research-review-selector");
    expect(html).toContain("'research','brief'");
    expect(html).toContain("'studio','.'");
    expect(html).toContain("humanInput:'hypothesis-only'");
    expect(html).toContain("promotion:'locked-judge-only'");
    expect(html).toContain("first-primary-gate-regression");
    expect(html).toContain("mujica observation record");
    expect(html).toContain("Hardware Captures");
    expect(html).toContain("gate-regression");
    expect(html).toContain("Content-Security-Policy");
  });

  test("projects the immutable requirement-to-north-star Review without upgrading human hypotheses", async () => {
    const hexapod = resolve(import.meta.dir, "../../../examples/hexapod");
    const result = await writeTestStudioSnapshot(hexapod, { run: "run-d7305300508ff5c0" });
    expect(result.snapshot.developmentReview).toMatchObject({
      manifest: {
        status: "HUMAN_REVIEW_REQUIRED",
        northStarSatisfied: false,
      },
      review: {
        summary: {
          status: "HUMAN_REVIEW_REQUIRED",
          designPassed: true,
          passedStages: 1,
          totalStages: 1,
          violationCount: 0,
          interventionSurfaces: [{ surface: "human-review" }],
        },
        northStar: {
          numericalSatisfied: true,
          satisfied: false,
          humanReviewStatus: "REQUIRED",
        },
      },
    });
    expect(result.snapshot.developmentReview?.manifest.id).toMatch(/^development-review-[a-f0-9]{16}$/);
    expect(result.snapshot.developmentReview?.manifest.reviewHash).toBe(hashJson(result.snapshot.developmentReview?.review));
    const html = await readFile(join(result.path, "legacy.html"), "utf8");
    expect(html).toContain("Executable Development Review");
    expect(html).toContain("Compiled design envelope");
    expect(html).toContain("Observed capability stages");
    expect(html).toContain("Design burden");
    expect(html).toContain("Latest governed Lab evidence");
    expect(html).toContain("the Charter Review remains the whole-robot acceptance authority");
    expect(html).toContain("mujica-development-review-context");
    expect(html).toContain("visualInput:'hypothesis-only'");
  });

  test("refuses to invent a missing run", async () => {
    await expect(buildStudioSnapshot(project, { run: "run-does-not-exist" })).rejects.toThrow("Unknown completed run");
  });

  test("projects two Runs onto one simulation-time comparison", async () => {
    const result = await writeTestStudioSnapshot(project, { run: "run-e8bd80892b0f0123", compareRun: "run-0307db1a1c3dc228" });
    expect(result.snapshot.selectedRun?.id).toBe("run-e8bd80892b0f0123");
    expect(result.snapshot.comparisonRun?.id).toBe("run-0307db1a1c3dc228");
    const html = await readFile(join(result.path, "legacy.html"), "utf8");
    expect(html).toContain("shared simulation time");
    expect(html).toContain("Motion-quality deltas");
    expect(html).toContain("mujica-run-comparison-context");
    expect(html).toContain("headlessArgv");
    expect(html).toContain("'evidence','inspect'");
    expect(html).toContain("subject − baseline");
    const comparison = JSON.parse(await readFile(join(result.path, "data", "compare.json"), "utf8"));
    expect(comparison).toMatchObject({
      kind: "mujica-studio-compare-route",
      runs: {
        left: {
          id: "run-e8bd80892b0f0123",
          path: "./data/runs/run-e8bd80892b0f0123.json",
        },
        right: {
          id: "run-0307db1a1c3dc228",
          path: "./data/runs/run-0307db1a1c3dc228.json",
        },
      },
    });
    expect(comparison).not.toHaveProperty("selectedRun");
    expect(JSON.parse(await readFile(join(result.path, "data", "runs", "run-0307db1a1c3dc228.json"), "utf8"))).toMatchObject({
      role: "comparison",
      run: { id: "run-0307db1a1c3dc228" },
    });
  });

  test("projects recovery identity, outcome direction, and frame safety evidence", async () => {
    const result = await writeTestStudioSnapshot(project, {
      run: "run-4131a68192c07c85",
      compareRun: "run-28a9756c780c43a2",
    });
    expect(result.snapshot.selectedRun).toMatchObject({
      subject: { assembly: "self-righting-rigid-3dof", base: "quadruped-3dof", controller: "rigid-self-right" },
      metrics: { selfRightingTask: true, selfRightingSuccess: 0 },
    });
    expect(result.snapshot.comparisonRun).toMatchObject({
      subject: { assembly: "self-righting-waist-3dof", base: "quadruped-waist-3dof", controller: "waist-self-right" },
      metrics: { selfRightingTask: true, selfRightingSuccess: 0 },
    });
    const html = await readFile(join(result.path, "legacy.html"), "utf8");
    expect(html).toContain("Self-righting outcome deltas");
    expect(html).toContain("Recovery target");
    expect(html).toContain("Runtime stable dwell");
    expect(html).toContain("Runtime stable latch");
    expect(html).toContain("Runtime recovery deadline");
    expect(html).toContain("Program recovery flag");
    expect(html).toContain("recoveryStableLatched");
    expect(html).toContain("Controller phase");
    expect(html).toContain("Controller mode");
    expect(html).toContain("Mission stage");
    expect(html).toContain("Fall detector");
    expect(html).toContain("Mode transition");
    expect(html).toContain("Locomotion strategy");
    expect(html).toContain("Startup ramp");
    expect(html).toContain("Residual policy authority");
    expect(html).toContain("Mission command");
    expect(html).toContain("Detected fallen pose");
    expect(html).toContain("Support feet");
    expect(html).toContain("controllerTelemetry");
    expect(html).toContain("Disallowed self-contact");
    expect(html).toContain("recovery:side.run.metrics");
    expect(html).toContain("Self-righting morphology comparison");
  });

  test("binds an exact Research Review to its immutable accepted and candidate Runs", async () => {
    const reviewPath = join(
      project,
      "research-runs",
      "transition-controller-review",
      "sessions",
      "session-c773bff5c54a2cd7",
      "experiments",
      "001-0f8bcb31c045",
      "review.json",
    );
    const review = JSON.parse(await readFile(reviewPath, "utf8"));
    const result = await writeTestStudioSnapshot(project, {
      run: "run-6f9c6481f208e927",
      compareRun: "run-b05629b197f18ee9",
      researchReview: { review, reviewHash: hashJson(review) },
    });
    expect(result.snapshot.selectedResearchReview).toMatchObject({
      reviewHash: hashJson(review),
      review: {
        judge: { verdict: "REVERT" },
        selectedCase: { id: "yaw-redirection" },
        accepted: { id: "run-6f9c6481f208e927" },
        candidate: { id: "run-b05629b197f18ee9" },
      },
    });
    expect(result.snapshot.selectedRun?.id).toBe(review.accepted.id);
    expect(result.snapshot.comparisonRun?.id).toBe(review.candidate.id);
    await expect(buildStudioSnapshot(project, {
      run: review.accepted.id,
      compareRun: review.candidate.id,
      researchReview: { review, reviewHash: "0".repeat(64) },
    })).rejects.toThrow("differs from its immutable Run pair");
  });

  test("links a verified MuJoCo replay into the offline snapshot", async () => {
    const temporary = await mkdtemp(join(tmpdir(), "mujica-studio-replay-"));
    try {
      const runId = "run-022e2f45d6e5d387";
      const runManifest = JSON.parse(await readFile(join(project, "runs", runId, "manifest.json"), "utf8"));
      const trajectoryBytes = await readFile(join(project, "runs", runId, "trajectory.ndjson"));
      const trajectoryHash = sha256(trajectoryBytes);
      const sourceFrameCount = trajectoryBytes.toString("utf8").split("\n").filter((line) => line.trim()).length;
      const frameBytes = Buffer.from("\x89PNG\r\n\x1a\n");
      const manifest = {
        version: 3,
        id: `replay-test-${sha256(temporary).slice(0, 12)}`,
        kind: "mujica-simulation-replay",
        renderer: "mujica-runtime-mujoco-rgb-v2",
        mujocoVersion: "3.10.0",
        modelHash: runManifest.modelHash,
        trajectoryHash,
        frameCount: 1,
        sourceFrameCount,
        sourceFrameIndices: [0],
        sampling: {
          kind: "deterministic-time-v1",
          sourceStride: 1,
          targetFramesPerSecond: 60,
          maximumFrames: 600,
          candidateFrameCount: sourceFrameCount,
          selectedFrameCount: 1,
        },
        framePattern: "frames/%06d.png",
        frameHashes: [sha256(frameBytes)],
        frameTimes: [0.02],
        settings: { width: 160, height: 120 },
        completed: true,
      };
      await mkdir(join(temporary, "frames"));
      await writeFile(join(temporary, "frames", "000000.png"), frameBytes);
      await writeFile(join(temporary, "manifest.json"), JSON.stringify(manifest));
      const result = await writeTestStudioSnapshot(project, { run: runId, replay: { path: temporary, manifest } });
      expect(result.snapshot.selectedReplay).toMatchObject({
        id: manifest.id,
        frameBase: "replay/frames",
        sourceFrameCount,
        sourceFrameIndices: [0],
      });
      expect(await readFile(join(result.path, "replay", "frames", "000000.png"))).toEqual(frameBytes);
      expect((await stat(join(result.path, "replay", "frames", "000000.png"))).ino)
        .toBe((await stat(join(temporary, "frames", "000000.png"))).ino);
      expect(await readFile(result.openPath, "utf8")).toContain(result.id);
      const html = await readFile(join(result.path, "legacy.html"), "utf8");
      expect(html).toContain("Authoritative MuJoCo replay comparison");
      expect(html).toContain("Copy comparison context for Agent");
      expect(html).toContain("mujica-runtime-mujoco-rgb-v2");
      expect(html).toContain("img-src 'self' data:");
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }, 20_000);

  test("links a verified WebGL scene replay without materializing PNG frames", async () => {
    const temporary = await mkdtemp(join(tmpdir(), "mujica-studio-webgl-replay-"));
    try {
      const runId = "run-022e2f45d6e5d387";
      const runManifest = JSON.parse(await readFile(join(project, "runs", runId, "manifest.json"), "utf8"));
      const trajectoryBytes = await readFile(join(project, "runs", runId, "trajectory.ndjson"));
      const sourceFrameCount = trajectoryBytes.toString("utf8").split("\n").filter((line) => line.trim()).length;
      const sceneBytes = Buffer.from("window.__MUJICA_STUDIO_REPLAY_SCENES__={};\n");
      const manifest = {
        version: 4,
        id: `replay-webgl-${sha256(temporary).slice(0, 12)}`,
        kind: "mujica-simulation-replay",
        renderer: "mujica-studio-webgl-scene-v1",
        mujocoVersion: "3.10.0",
        modelHash: runManifest.modelHash,
        trajectoryHash: sha256(trajectoryBytes),
        renderMode: "webgl-scene-v1",
        sceneScript: "scene.js",
        sceneHash: sha256(sceneBytes),
        frameCount: 1,
        sourceFrameCount,
        sourceFrameIndices: [0],
        sampling: { kind: "deterministic-time-semantic-v2", selectedFrameCount: 1 },
        frameTimes: [0.02],
        settings: { width: 160, height: 120 },
        completed: true,
      };
      await writeFile(join(temporary, "scene.js"), sceneBytes);
      await writeFile(join(temporary, "manifest.json"), JSON.stringify(manifest));
      const result = await writeTestStudioSnapshot(project, { run: runId, replay: { path: temporary, manifest } });
      expect(result.snapshot.selectedReplay).toMatchObject({
        id: manifest.id,
        renderMode: "webgl-scene-v1",
        sceneScript: "replay/scene.js",
      });
      expect(await readFile(join(result.path, "replay", "scene.js"))).toEqual(sceneBytes);
      expect((await stat(join(result.path, "replay", "scene.js"))).ino)
        .toBe((await stat(join(temporary, "scene.js"))).ino);
      expect((await readdir(join(result.path, "replay"))).sort()).toEqual(["manifest.json", "scene.js"]);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }, 20_000);
});
