import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { hashDirectory, hashJson, loadController, loadObjective, loadResearch, loadResearchLab, loadTraining, loadTrainingResearch, sha256, validateProjectDefinitions } from "@mujica/core";
import { assertDomainProfilePlantCompatible, builtinResearchProposal, candidateSelection, controllerIdentity, designExperimentSeriesCommand, diagnoseDynamicProbeTrajectory, diagnosticGates, evaluateCommand, evaluateDesignStudyPose, formatSimulateHuman, researchCoordinateValueKey, researchDecision, researchGateReasons, routeDynamicProbeDevelopment, simulateHistoricalStudioAction, upperViolationSeverity, validateResearchProposal, validateTrainingProposal } from "./commands";
import { assertControllerResearchExecutionChanges, assertDevelopmentPromotionEvidence, assertResearchLabEditableChanges, enforceResearchScreeningPolicy, loadResearchLabHistory, policyBehaviorEvaluation, policyReferenceGateReasons, researchLabProposalContract, researchPathIsEditable, researchReviewEvaluationCases, revisionPackageSourceClosure, runRejectOnlyScreeningSequence, selectResearchReviewCase, shouldStopResearchAfterCrash, simulationRunArtifactHash, trainingRunStableResultIdentity } from "./research-lab";
import { assertCaptureDecisionDeadline, assertCaptureModeAllowed, validateCaptureAuthorization } from "./hardware";
import {
  loadFrozenPolicyArtifact,
  loadFrozenPolicyCheckpoint,
  loadFrozenPolicyWarmStartSource,
} from "./policy-artifact";
import { invokeRuntime, readDerivedEvaluationCache } from "./runtime";
import { researchLaneRegressionCoverage } from "./project";

const root = resolve(import.meta.dir, "../../..");
const binary = resolve(root, "packages/mujica-cli/src/bin.ts");
const cliStudioTestRoot = mkdtempSync(join(tmpdir(), "mujica-cli-studio-tests-"));
let cliInvocationSequence = 0;

afterAll(() => {
  rmSync(cliStudioTestRoot, { recursive: true, force: true });
});

function invoke(args: string[]) {
  const invocation = cliInvocationSequence++;
  const stdoutPath = join(cliStudioTestRoot, `stdout-${invocation}.txt`);
  const stderrPath = join(cliStudioTestRoot, `stderr-${invocation}.txt`);
  // Bun 1.3.14 discards captured child output inside bun:test, including
  // explicit pipe and file-descriptor stdio. Shell-owned redirection keeps the
  // CLI subprocess honest without interpolating any command arguments.
  const result = spawnSync("/bin/sh", [
    "-c",
    'exec "$@" >"$MUJICA_TEST_STDOUT" 2>"$MUJICA_TEST_STDERR"',
    "mujica-test",
    process.execPath,
    binary,
    ...args,
  ], {
    cwd: root,
    env: {
      ...process.env,
      MUJICA_STUDIO_ROOT: join(cliStudioTestRoot, "project"),
      MUJICA_WORKSPACE_STUDIO_ROOT: join(cliStudioTestRoot, "workspace"),
      MUJICA_DEVELOPMENT_REVIEW_ROOT: join(
        cliStudioTestRoot,
        "development-reviews",
      ),
      MUJICA_DEVELOPMENT_WORK_ORDER_ROOT: join(
        cliStudioTestRoot,
        "development-work-orders",
      ),
      MUJICA_TEST_STDOUT: stdoutPath,
      MUJICA_TEST_STDERR: stderrPath,
    },
  });
  if (result.error) throw result.error;
  return {
    code: result.status,
    signal: result.signal,
    stdout: readFileSync(stdoutPath, "utf8"),
    stderr: readFileSync(stderrPath, "utf8"),
  };
}

function parseSuccessfulInvoke(result: ReturnType<typeof invoke>) {
  if (result.code !== 0) {
    throw new Error(
      `CLI subprocess failed (exit=${String(result.code)}, signal=${String(result.signal)}): `
      + `${result.stderr || result.stdout || "no output"}`,
    );
  }
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(
      `CLI subprocess returned invalid JSON (exit=${String(result.code)}, signal=${String(result.signal)}): `
      + `${result.stdout || "empty stdout"}; stderr=${result.stderr || "empty stderr"}`,
      { cause: error },
    );
  }
}

describe("agent CLI contract", () => {
  test("Artifact closure distinguishes portable source from materialized Runtime state", () => {
    const inspected = parseSuccessfulInvoke(invoke(["artifacts", "inspect", "examples/quadruped", "--json"]));
    expect(inspected.data.portable).toBe(true);
    expect(inspected.data.counts.missing).toBe(0);
    expect(inspected.data.counts["integrity-failed"]).toBe(0);
    const checked = parseSuccessfulInvoke(invoke(["artifacts", "check", "examples/quadruped", "--json"]));
    expect(checked.data.checked).toBe("portable");
  });

  test("host timing sidecars do not alter immutable behavior Run identity", async () => {
    const first = await mkdtemp(join(tmpdir(), "mujica-run-hash-a-"));
    const second = await mkdtemp(join(tmpdir(), "mujica-run-hash-b-"));
    try {
      await Promise.all([
        writeFile(join(first, "metrics.json"), "{\"score\":1}\n"),
        writeFile(join(second, "metrics.json"), "{\"score\":1}\n"),
        writeFile(join(first, "performance.json"), "{\"p99Ms\":0.1}\n"),
        writeFile(join(second, "performance.json"), "{\"p99Ms\":0.9}\n"),
      ]);
      expect(await simulationRunArtifactHash(first)).toBe(
        await simulationRunArtifactHash(second),
      );
      await writeFile(join(second, "metrics.json"), "{\"score\":2}\n");
      expect(await simulationRunArtifactHash(first)).not.toBe(
        await simulationRunArtifactHash(second),
      );
    } finally {
      await Promise.all([
        rm(first, { recursive: true, force: true }),
        rm(second, { recursive: true, force: true }),
      ]);
    }
  });

  test("Warm-start policy loading verifies immutable model and Training lineage", async () => {
    const artifact = await loadFrozenPolicyArtifact(
      resolve(root, "examples/quadruped"),
      "articulated-inverted-escape-64872c025769000b",
    );
    expect(artifact.manifest.id).toBe(
      "articulated-inverted-escape-64872c025769000b",
    );
    expect(artifact.architecture.observationSize).toBe(
      artifact.observationContract.size,
    );
    expect(artifact.architecture.actionSize).toBe(
      artifact.actionContract.size,
    );
    expect(artifact.policyHash).toMatch(/^[a-f0-9]{64}$/);
    expect(artifact.modelHash).toBe(artifact.manifest.modelHash);
  });

  test("diagnostic checkpoint selection binds exact immutable files without promotion authority", async () => {
    const project = resolve(root, "examples/quadruped");
    const checkpoint = await loadFrozenPolicyCheckpoint(
      project,
      "solo12-capture-parameter-289cfc6d5cc395ee",
      131072,
    );
    expect(checkpoint).toMatchObject({
      version: 1,
      kind: "diagnostic-policy-checkpoint",
      policy: "solo12-capture-parameter-289cfc6d5cc395ee",
      steps: 131072,
      authorityBoundary: {
        kind: "diagnostic-checkpoint",
        promotionAuthority: false,
        hardwareExecutionAuthority: false,
      },
    });
    expect(checkpoint.modelHash).toBe(
      "d092479319348c8462c1b5478f44af0142c8e6dabaaed353111e51b519e82343",
    );
    expect(checkpoint.checkpointHash).toMatch(/^[a-f0-9]{64}$/);
    const warmStartSource = await loadFrozenPolicyWarmStartSource(
      project,
      "solo12-capture-parameter-289cfc6d5cc395ee",
      131072,
    );
    expect(warmStartSource.root).toEndWith(
      "/checkpoints/00131072",
    );
    expect(warmStartSource.modelHash).toBe(checkpoint.modelHash);
    expect(warmStartSource.normalizerHash).toBe(
      checkpoint.normalizerHash,
    );
    expect(warmStartSource.checkpoint?.checkpointHash).toBe(
      checkpoint.checkpointHash,
    );
    expect(warmStartSource.architectureHash).toMatch(/^[a-f0-9]{64}$/);
    await expect(
      loadFrozenPolicyCheckpoint(
        project,
        "solo12-capture-parameter-289cfc6d5cc395ee",
        131073,
      ),
    ).rejects.toThrow();
    await expect(
      loadFrozenPolicyCheckpoint(
        project,
        "solo12-capture-parameter-289cfc6d5cc395ee",
        -1,
      ),
    ).rejects.toThrow("nonnegative safe integer");
    const published = await controllerIdentity(
      project,
      "solo12-capture-parameter-policy",
    );
    const diagnostic = await controllerIdentity(
      project,
      "solo12-capture-parameter-policy",
      undefined,
      131072,
    );
    expect(diagnostic.hash).not.toBe(published.hash);
    expect(diagnostic.trainingSteps).toBe(131072);
    expect(diagnostic.policyCheckpoint?.checkpointHash).toBe(
      checkpoint.checkpointHash,
    );
    await expect(
      controllerIdentity(
        project,
        "solo12-command-crawl",
        undefined,
        131072,
      ),
    ).rejects.toThrow("requires a Policy Controller");
  });

  test("Training rejects a Domain Profile bound to another physical plant", () => {
    const assembly = { id: "history-assembly", plantHash: "a".repeat(64) };
    expect(() => assertDomainProfilePlantCompatible({ id: "legacy-profile" }, assembly)).not.toThrow();
    expect(() => assertDomainProfilePlantCompatible({ id: "matching-profile", plantHash: "a".repeat(64) }, assembly)).not.toThrow();
    expect(() => assertDomainProfilePlantCompatible({ id: "wrong-profile", plantHash: "b".repeat(64) }, assembly))
      .toThrow("plantHash does not match Assembly");
  });

  test("TypeScript reuses only integrity-checked evaluation caches", async () => {
    const project = await mkdtemp(join(tmpdir(), "mujica-eval-cache-"));
    try {
      const identity = {
        version: 1,
        runtimeSourceHash: "a".repeat(64),
        controllerHash: "b".repeat(64),
        seed: 7,
      };
      const keyMaterial = JSON.stringify(identity, Object.keys(identity).sort());
      const key = hashJson(identity);
      const root = join(project, ".mujica", "evaluation-cache");
      const target = join(root, `evaluation-${key}`);
      await mkdir(target, { recursive: true });
      const runKey = "c".repeat(64);
      const result = {
        runId: `run-${runKey.slice(0, 16)}`,
        runKey,
        resultHash: "d".repeat(64),
        metrics: { survivalRate: 1 },
        score: { total: 1 },
        events: [],
      };
      const resultBytes = `${JSON.stringify(result)}\n`;
      await writeFile(join(target, "result.json"), resultBytes);
      await writeFile(
        join(target, "manifest.json"),
        `${JSON.stringify({
          version: 1,
          kind: "derived-evaluation-cache",
          cacheKey: key,
          identity,
          runKey,
          resultHash: result.resultHash,
          payloadHash: sha256(resultBytes),
          completed: true,
        })}\n`,
      );
      const request = {
        projectDir: project,
        evaluationCache: { root, key, keyMaterial, identity },
      };
      expect(await readDerivedEvaluationCache(request)).toMatchObject({
        runKey,
        resultHash: result.resultHash,
        cached: true,
        cacheKind: "derived-evaluation",
      });
      await writeFile(
        join(target, "result.json"),
        `${JSON.stringify({ ...result, score: { total: 2 } })}\n`,
      );
      await expect(
        readDerivedEvaluationCache(request),
      ).rejects.toThrow("failed integrity verification");
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  });

  test("Policy Lab reference gates cannot be hidden by improving on a worse Policy", () => {
    const referenceDecision = {
      verdict: "REVERT" as const, gateReasons: [], previousViolationCount: 3, candidateViolationCount: 3,
      previousViolationSeverity: 1, candidateViolationSeverity: 1.1, feasibilityImproved: false,
      severityImproved: false, protectedGateImproved: false,
      previousProtectedViolationCount: 0, candidateProtectedViolationCount: 0,
      previousProtectedViolationSeverity: 0, candidateProtectedViolationSeverity: 0,
      scoreImproved: true, selectionReason: "no-lexicographic-improvement" as const,
    };
    expect(policyReferenceGateReasons(referenceDecision, ["motion-quality: delayed drift"]))
      .toEqual(["reference-controller: no-lexicographic-improvement", "motion-quality: delayed drift"]);
    expect(policyReferenceGateReasons({ ...referenceDecision, verdict: "KEEP", selectionReason: "fewer-gate-violations" }, []))
      .toEqual([]);
  });

  test("Policy regression gates compare behavior without charging training complexity twice", () => {
    const evaluation = {
      aggregateScore: -3.1072,
      cases: [{
        case: { id: "stop", gating: true },
        metrics: {},
        score: {
          total: -3.1072,
          terms: { survival: 10, trainingSteps: -13.1072 },
        },
        resultHash: "a".repeat(64),
      }],
    };
    const behavior = policyBehaviorEvaluation(evaluation as any);
    expect(behavior.cases[0]?.score.total).toBeCloseTo(10);
    expect(behavior.cases[0]?.score.terms?.trainingSteps).toBe(-13.1072);
    expect(behavior.aggregateScore).toBe(evaluation.aggregateScore);
  });

  test("help is machine discoverable", () => {
    const result = invoke(["help", "--json"]); const envelope = JSON.parse(result.stdout);
    expect(result.code).toBe(0);
    expect(envelope.schemaVersion).toBe(1);
    expect(envelope.ok).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "train")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "candidate")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "research")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "research.run")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "research.inspect")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "research.brief")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "research.brief.inspect")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "research.review.inspect")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "train-research")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "policy-revision.inspect")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "studio")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "studio.gc")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "evidence.inspect")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "observation.record")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "hardware.export")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "hardware.verify")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "capture.run")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "policy.requalify")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "policy.counterfactual")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "policy.reflex-search")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "controller.list")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "controller.inspect")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "design.render")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "design.analyze")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "design.study")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "design.probe")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "design.series")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "diagnose")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "domain.inspect")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "driver.inspect")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "calibrate")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "calibration.promote")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "project.create")).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "project.list")).toBe(true);
  });

  test("single-project Studio fails closed when the current Review is a recoverable archive", async () => {
    const temporary = await mkdtemp(join(tmpdir(), "mujica-cli-missing-review-"));
    const reviewId = "development-review-aaaaaaaaaaaaaaaa";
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
        artifacts: [{
          kind: "development-review",
          id: reviewId,
          path: `development-reviews/${reviewId}`,
          hash: "1".repeat(64),
          source: { kind: "archive", archive: "closure-v1" },
        }],
      }));
      await mkdir(join(temporary, "controllers"));
      await mkdir(join(temporary, "development-reviews"));
      await writeFile(join(temporary, "development-reviews", "current.json"), JSON.stringify({
        version: 1,
        id: reviewId,
        reviewHash: "a".repeat(64),
      }));

      const result = invoke(["studio", temporary, "--json"]);
      expect(result.code).toBe(1);
      const envelope = JSON.parse(result.stderr.slice(result.stderr.indexOf("{")));
      expect(envelope).toMatchObject({
        ok: false,
        command: "studio",
        error: {
          code: "operation.failed",
          message: expect.stringContaining("locked recoverable archive artifact"),
        },
        nextActions: [{
          id: "artifacts.hydrate",
          argv: ["artifacts", "hydrate", temporary],
          effect: "creates-artifact",
        }],
      });
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  });

  test("Workspace Studio isolates an unhydrated child project's missing current Review", () => {
    const result = invoke(["studio", "examples", "--json"]);
    expect(result.code).toBe(0);
    const envelope = JSON.parse(result.stdout);
    expect(envelope.ok).toBe(true);
    expect(envelope.data.projects.map((item: { id: string }) => item.id)).toEqual(["hexapod", "quadruped"]);
    expect(envelope.data.projects.find((item: { id: string }) => item.id === "hexapod")?.studio).toBeTruthy();
    const quadrupedReviewPresent = existsSync(resolve(root, "examples/quadruped/development-reviews/development-review-abae284e7735ffa6/manifest.json"));
    const quadruped = envelope.data.projects.find((item: { id: string; diagnostics?: Array<{ state: string }> }) => item.id === "quadruped");
    if (quadrupedReviewPresent) {
      expect(quadruped?.diagnostics ?? []).toEqual([]);
    } else {
      expect(quadruped?.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({
          kind: "development-review",
          id: "development-review-abae284e7735ffa6",
          state: "recoverable",
        }),
      ]));
      expect(envelope.nextActions[0]).toMatchObject({
        id: "artifacts.hydrate",
        argv: ["artifacts", "hydrate", resolve(root, "examples/quadruped")],
        effect: "creates-artifact",
      });
    }
  }, 30_000);

  test("subcommand --help prints command usage instead of treating help as unknown", () => {
    for (const args of [["studio", "--help"], ["studio", "-h"], ["simulate", "--help"], ["simulate", "-h"]] as const) {
      const result = invoke([...args]);
      expect(result.code).toBe(0);
      expect(result.stdout).toContain(`mujica ${args[0]}`);
      expect(result.stdout).not.toContain("Unknown option");
      expect(result.stderr).not.toContain("Unknown option");
      expect(result.stdout).not.toContain("mujica project list");
      if (args[0] === "studio") expect(result.stdout).not.toContain("mujica simulate");
      else expect(result.stdout).not.toContain("mujica studio");
    }
  });

  test("help <command> prints that command instead of the global list", () => {
    const studio = invoke(["help", "studio"]);
    expect(studio.code).toBe(0);
    expect(studio.stdout).toContain("mujica studio");
    expect(studio.stdout).not.toContain("mujica project list");
    expect(studio.stdout).not.toContain("mujica simulate");

    const projectList = invoke(["help", "project", "list"]);
    expect(projectList.code).toBe(0);
    expect(projectList.stdout).toContain("mujica project list");
    expect(projectList.stdout).not.toContain("mujica project inspect");
    expect(projectList.stdout).not.toContain("mujica studio");
  });

  test("subcommand help --json returns matching capabilities", () => {
    const result = invoke(["studio", "--help", "--json"]);
    expect(result.code).toBe(0);
    const envelope = JSON.parse(result.stdout);
    expect(envelope.ok).toBe(true);
    expect(envelope.command).toBe("help");
    expect(envelope.context.scope).toBe("studio");
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "studio")).toBe(true);
    expect(envelope.data.commands.every((item: { id: string }) => item.id === "studio" || item.id.startsWith("studio."))).toBe(true);
    expect(envelope.data.commands.some((item: { id: string }) => item.id === "simulate")).toBe(false);
  });

  test("unknown option still fails after help is recognized", () => {
    const result = invoke(["studio", "--not-a-real-flag"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("Unknown option '--not-a-real-flag'");
    expect(result.stdout).toBe("");
  });

  test("Studio cache GC has a non-mutating compact dry-run", () => {
    const result = invoke(["studio", "gc", "examples/quadruped", "--keep", "10000", "--dry-run", "--json"]);
    expect({ code: result.code, stderr: result.stderr }).toEqual({ code: 0, stderr: "" });
    const envelope = JSON.parse(result.stdout);
    expect(envelope).toMatchObject({
      ok: true,
      command: "studio.gc",
      data: {
        snapshots: {
          dryRun: true,
          keep: 10000,
          maximumLogicalBytes: 536870912,
        },
        replays: {
          dryRun: true,
          keep: 10000,
          maximumLogicalBytes: 536870912,
        },
      },
    });
    expect(Array.isArray(envelope.data.snapshots.removedSample)).toBe(true);
    expect(Array.isArray(envelope.data.replays.removedSample)).toBe(true);
    expect(envelope.data.snapshots.beforeLogicalBytes).toBeGreaterThanOrEqual(envelope.data.snapshots.keptLogicalBytes);
    expect(envelope.data.replays.beforeLogicalBytes).toBeGreaterThanOrEqual(envelope.data.replays.keptLogicalBytes);
  });

  test("renders a compiled robot design locally without creating Git assets", async () => {
    const first = invoke([
      "design",
      "render",
      "examples/quadruped",
      "--assembly",
      "resilient-command-conditioned-waist-3dof",
      "--json",
    ]);
    expect(first.code).toBe(0);
    const data = JSON.parse(first.stdout).data;
    expect(data).toMatchObject({
      assembly: {
        id: "resilient-command-conditioned-waist-3dof",
        actionSize: 14,
      },
      authorityBoundary: {
        source: "compiled-mjcf",
        visual: "derived-local-preview",
        designAcceptance: "none",
        physicalEvidence: false,
      },
    });
    expect(data.images).toHaveLength(8);
    expect(data.modelFacts.rootFreeJoint).toBe("root");
    expect(data.path).toContain("/.mujica/design-previews/design-preview-");
    expect((await readFile(data.primaryImagePath)).subarray(0, 8))
      .toEqual(Buffer.from("\x89PNG\r\n\x1a\n", "binary"));
    const repeated = invoke([
      "design",
      "render",
      "examples/quadruped",
      "--assembly",
      "resilient-command-conditioned-waist-3dof",
      "--json",
    ]);
    expect(repeated.code).toBe(0);
    expect(JSON.parse(repeated.stdout).data).toMatchObject({
      id: data.id,
      cached: true,
    });
    const ignored = Bun.spawnSync(
      ["git", "check-ignore", "--quiet", data.primaryImagePath],
      { cwd: root },
    );
    expect(ignored.exitCode).toBe(0);
  }, 20_000);

  test("screens compiled embodiment feasibility before spending Training budget", async () => {
    const first = invoke([
      "design",
      "analyze",
      "examples/quadruped",
      "--assembly",
      "resilient-command-conditioned-waist-3dof",
      "--samples",
      "128",
      "--json",
    ]);
    expect(first.code).toBe(0);
    const data = JSON.parse(first.stdout).data;
    expect(data).toMatchObject({
      screeningOutcome: "HOME_SUPPORT_BLOCKED",
      assembly: {
        id: "resilient-command-conditioned-waist-3dof",
        actionSize: 14,
      },
      homeSupport: {
        screeningOutcome: "HOME_SUPPORT_BLOCKED",
        simultaneousFootContacts: 2,
        requiredFootContacts: 4,
      },
      authorityBoundary: {
        source: "compiled-mjcf",
        probe: "deterministic-sampled-kinematics",
        designAcceptance: "none",
        dynamicCapability: false,
        physicalEvidence: false,
        promotion: "locked-judge-only",
      },
    });
    expect(data.restingPoses).toHaveLength(4);
    expect(data.restingPoses.find((pose: any) => pose.id === "fallen-back"))
      .toMatchObject({
        screeningOutcome: "NO_CONTACT_OPPORTUNITY_IN_SAMPLE_BUDGET",
        best: { simultaneousFootContacts: 1, selfCollisionPairs: [] },
      });
    expect(data.images).toHaveLength(4);
    expect((await readFile(data.images[0].path)).subarray(0, 8))
      .toEqual(Buffer.from("\x89PNG\r\n\x1a\n", "binary"));
    expect(await readFile(data.reportPath, "utf8"))
      .toContain("sampled kinematic screening");
    expect(await readFile(data.htmlPath, "utf8"))
      .toContain("deterministic sampled kinematics");
    const repeated = invoke([
      "design",
      "analyze",
      "examples/quadruped",
      "--assembly",
      "resilient-command-conditioned-waist-3dof",
      "--samples",
      "128",
      "--json",
    ]);
    expect(repeated.code).toBe(0);
    expect(JSON.parse(repeated.stdout).data).toMatchObject({
      id: data.id,
      cached: true,
    });
    const ignored = Bun.spawnSync(
      ["git", "check-ignore", "--quiet", data.images[0].path],
      { cwd: root },
    );
    expect(ignored.exitCode).toBe(0);
  }, 20_000);

  test("compares falsifiable embodiment hypotheses in one local Design Study", async () => {
    const first = invoke([
      "design",
      "study",
      "examples/quadruped",
      "--study",
      "embodiment-first-recovery",
      "--json",
    ]);
    expect({ code: first.code, stderr: first.stderr }).toEqual({ code: 0, stderr: "" });
    const envelope = JSON.parse(first.stdout);
    expect(envelope.data).toMatchObject({
      outcome: "CANDIDATE_PASSED_SCREEN",
      study: {
        id: "embodiment-first-recovery",
        samples: 2048,
      },
      authorityBoundary: {
        claim: "sampled-kinematic-screening",
        designAcceptance: "none",
        dynamicCapability: false,
        physicalEvidence: false,
        promotion: "locked-judge-only",
      },
    });
    expect(envelope.data.candidates).toHaveLength(6);
    expect(envelope.data.candidates.map((candidate: any) => candidate.id))
      .toEqual([
        "solo12-rigid-reference",
        "solo12-passive-cage",
        "solo12-gravity-rocker",
        "solo12-gravity-rocker-skids",
        "solo12-passive-roll-spine",
        "solo12-active-roll-spine",
      ]);
    expect(envelope.data.candidates.every((candidate: any) =>
      candidate.verdict === "SUPPORTED_WITHIN_SCREEN")).toBe(true);
    expect(envelope.data.candidates.find((candidate: any) =>
      candidate.id === "solo12-gravity-rocker")).toMatchObject({
      assembly: "solo12-recovery-rocker",
      homeSupport: { actual: 4, minimum: 4, passed: true },
      dynamicProbe: {
        controller: "solo12-recovery-probe",
        task: "solo12-self-right",
      },
      restingPoses: expect.arrayContaining([
        expect.objectContaining({
          pose: "fallen-left",
          actual: 3,
          passed: true,
          collisionFree: true,
          rawContactCount: 3,
        }),
        expect.objectContaining({
          pose: "fallen-back",
          actual: 2,
          passed: true,
          collisionFree: true,
          rawContactCount: 2,
        }),
      ]),
    });
    expect(await readFile(envelope.data.htmlPath, "utf8"))
      .toContain("Embodiment-first recovery family");
    expect(await readFile(envelope.data.reportPath, "utf8"))
      .toContain("CANDIDATE_PASSED_SCREEN");
    const ignored = Bun.spawnSync(
      ["git", "check-ignore", "--quiet", envelope.data.htmlPath],
      { cwd: root },
    );
    expect(ignored.exitCode).toBe(0);
    const repeated = invoke([
      "design", "study", "examples/quadruped",
      "--study", "embodiment-first-recovery", "--json",
    ]);
    expect(JSON.parse(repeated.stdout).data).toMatchObject({
      id: envelope.data.id,
      cached: true,
    });
  }, 60_000);

  test("never promotes a colliding raw pose as Design Study evidence", () => {
    expect(evaluateDesignStudyPose({
      screeningOutcome: "NO_CONTACT_OPPORTUNITY_IN_SAMPLE_BUDGET",
      best: {
        simultaneousFootContacts: 3,
        secondFootContactGapM: 0,
        selfCollisionPairs: [["torso", "foot"]],
      },
      bestCollisionFree: null,
      bestRaw: {
        simultaneousFootContacts: 3,
      },
    }, 2)).toEqual({
      actual: 0,
      passed: false,
      collisionFree: false,
      rawContactCount: 3,
      secondFootContactGapM: null,
      failedCheck: "has no collision-free sample in the declared budget",
    });
  });

  test("does not promote transient four-foot contact into a retained mechanism", () => {
    const frame = (
      time: number,
      phase: string,
      tilt: number,
      supportFeet: number,
      margin: number,
    ) => ({
      time,
      controllerPhase: phase,
      bodyTiltRad: tilt,
      qpos: [0, 0, supportFeet === 4 ? 0.08 : 0.06],
      jointLimitMarginRad: margin,
      disallowedSelfContact: false,
      controllerTelemetry: { supportFeet },
      footPositionWorld: Array.from({ length: 4 }, (_, index) =>
        [0, 0, index < supportFeet ? 0.04 : 0.3]),
    });
    const diagnosis = diagnoseDynamicProbeTrajectory([
      frame(0.1, "impulse", 1.5, 0, 0.2),
      frame(1.6, "plant", 3.1, 4, 0.15),
      frame(3.0, "rise", 3.0, 2, 0.1),
      frame(6.0, "stand", 3.14, 0, 0.3),
    ], false, {
      maximumDisallowedCollisionSteps: 0,
      minimumJointLimitMarginRad: 0.02,
      minimumFourFootSupportDwellSeconds: 0.05,
    });
    expect(diagnosis).toMatchObject({
      primaryFailureMode: "REORIENTATION_NOT_ACHIEVED",
      failureModes: expect.arrayContaining([
        "REORIENTATION_NOT_ACHIEVED",
        "TRANSIENT_FOUR_FOOT_CONTACT",
      ]),
      mechanismSignals: {
        reorientationObserved: false,
        fourFootSupportObserved: true,
        fourFootSupportRetained: false,
        fourFootSupportDwellSeconds: 0,
        stableStandObserved: false,
        collisionSafe: true,
        jointLimitSafe: true,
      },
      witnesses: {
        maximumSupport: {
          timeSeconds: 1.6,
          phase: "plant",
          supportFeet: 4,
        },
        final: {
          supportFeet: 0,
        },
      },
    });
    expect(diagnosis.nextQuestion).toContain("declared dwell");
  });

  test("preserves exact collision pairs and their motion phases", () => {
    const diagnosis = diagnoseDynamicProbeTrajectory([
      {
        time: 0.1,
        controllerPhase: "tuck",
        bodyTiltRad: 1.5,
        qpos: [0, 0, 0.1],
        jointLimitMarginRad: 0.2,
        disallowedSelfContact: true,
        disallowedSelfContactPairs: [{
          geoms: ["landing-skid", "upper-leg"],
          bodies: ["recovery-frame", "leg-hfe"],
        }],
        footContactForce: [0, 0, 0, 0],
        footPositionWorld: [],
      },
      {
        time: 0.2,
        controllerPhase: "impulse",
        bodyTiltRad: 1.4,
        qpos: [0, 0, 0.1],
        jointLimitMarginRad: 0.2,
        disallowedSelfContact: true,
        disallowedSelfContactPairs: [{
          geoms: ["landing-skid", "upper-leg"],
          bodies: ["recovery-frame", "leg-hfe"],
        }],
        footContactForce: [0, 0, 0, 0],
        footPositionWorld: [],
      },
    ], false, {
      maximumDisallowedCollisionSteps: 0,
      minimumJointLimitMarginRad: 0.02,
      minimumFourFootSupportDwellSeconds: 0.05,
    });
    expect(diagnosis.witnesses.collisions).toEqual([{
      geoms: ["landing-skid", "upper-leg"],
      bodies: ["recovery-frame", "leg-hfe"],
      steps: 2,
      firstTimeSeconds: 0.1,
      lastTimeSeconds: 0.2,
      phases: ["impulse", "tuck"],
    }]);
  });

  test("routes complete contact mechanisms to co-design without authorizing Training", () => {
    const scenario = (stableStandObserved: boolean, unsafe = false) => ({
      diagnosis: {
        mechanismSignals: {
          reorientationObserved: stableStandObserved,
          fourFootSupportObserved: true,
          fourFootSupportRetained: true,
          stableStandObserved,
          collisionSafe: !unsafe,
          jointLimitSafe: true,
        },
      },
    });
    expect(routeDynamicProbeDevelopment([
      scenario(true),
      scenario(true),
      scenario(false, true),
      scenario(false),
    ], false)).toEqual({
      nextDevelopmentEmphasis: "balanced",
      recommendedSurface: "embodiment-controller-co-design",
      mechanismCoverageComplete: true,
      supportCreationCoverageComplete: true,
      scenariosWithReorientation: 2,
      scenariosWithFourFootSupport: 4,
      scenariosWithRetainedFourFootSupport: 4,
      scenariosWithStableStand: 2,
      unsafeScenarios: 1,
      rationale: "Every frozen scenario retained four-foot support for the declared dwell, but at least one failed to carry it safely through stable standing; refine the transition and geometry together before Training.",
    });
  });

  test("aggregates a causal Design Experiment Series and protects the retained mechanism", async () => {
    const project = await mkdtemp(resolve(tmpdir(), "mujica-design-series-"));
    const writeJsonFile = async (path: string, value: unknown) => {
      await writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
    };
    try {
      await writeJsonFile(join(project, "mujica.json"), {
        version: 1,
        id: "series-fixture",
        name: "Series fixture",
        charter: "development-charter.json",
        morphology: "morphology.json",
        artifactLock: "mujica-artifacts.json",
        inception: { kind: "demo-fixture", purpose: "series-test", promotionGate: "prior-art-study-required" },
        defaults: {
          assembly: "fixture",
          controller: "fixture",
          task: "fixture",
          scenario: "fixture",
          objective: "fixture",
          benchmark: "fixture",
        },
      });
      await writeJsonFile(join(project, "mujica-artifacts.json"), {
        version: 1,
        kind: "mujica-portable-artifact-lock",
        project: "series-fixture",
        archives: [],
        artifacts: [],
      });
      await mkdir(join(project, "design-series"), { recursive: true });
      const probeIds = [
        "design-probe-1111111111111111",
        "design-probe-2222222222222222",
      ];
      for (const [index, probeId] of probeIds.entries()) {
        const probeRoot = join(project, ".mujica", "design-probes", probeId);
        const controllerRoot = join(probeRoot, "inputs", "controller");
        await mkdir(controllerRoot, { recursive: true });
        await writeJsonFile(join(controllerRoot, "controller.json"), {
          version: 1,
          id: "fixture-controller",
          config: { experiment: index },
        });
        const controllerHash = await hashDirectory(controllerRoot);
        const result = {
          version: 1,
          kind: "mujica-design-probe-result",
          study: "fixture-study",
          candidate: "fixture-candidate",
          controller: "fixture-controller",
          controllerHash,
          outcome: "PARTIAL_DYNAMIC_MECHANISM_OBSERVED",
          gatePassed: false,
          scenarios: [{
            scenario: "fallen-left",
            resultHash: (index ? "b" : "a").repeat(64),
            metrics: {
              disallowedCollisionSteps: 0,
              minimumJointLimitMarginRad: 0.3,
              finalBodyTiltRad: index ? 0.6 : 0.4,
              finalBaseHeightM: index ? 0.08 : 0.1,
            },
            diagnosis: {
              mechanismSignals: {
                fourFootSupportDwellSeconds: index ? 0.2 : 2,
              },
            },
          }],
        };
        await writeJsonFile(join(probeRoot, "result.json"), result);
        await writeFile(join(probeRoot, "report.md"), `probe ${index}\n`);
        await writeFile(join(probeRoot, "index.html"), `<p>probe ${index}</p>`);
        await writeJsonFile(join(probeRoot, "manifest.json"), {
          version: 1,
          id: probeId,
          kind: result.kind,
          controller: result.controller,
          controllerSourceHash: controllerHash,
          controllerSourcePath: "inputs/controller",
          resultHash: sha256(await readFile(join(probeRoot, "result.json"))),
          reportHash: sha256(await readFile(join(probeRoot, "report.md"))),
          htmlHash: sha256(await readFile(join(probeRoot, "index.html"))),
          runResultHashes: result.scenarios.map((scenario) => scenario.resultHash),
          completed: true,
        });
      }
      await writeJsonFile(
        join(project, "design-series", "fixture-series.design-series.json"),
        {
          version: 1,
          id: "fixture-series",
          name: "Fixture causal series",
          stage: "self-righting",
          study: "fixture-study",
          candidate: "fixture-candidate",
          experiments: [
            {
              probe: probeIds[0],
              hypothesis: "The support wedge is retained.",
              interventionClass: "support-wedge",
              surface: "design",
              disposition: "retain",
              sourceEvidence: "frozen",
            },
            {
              probe: probeIds[1],
              hypothesis: "The hand-off loses retained support.",
              interventionClass: "failed-handoff",
              surface: "controller",
              disposition: "revert",
              sourceEvidence: "frozen",
            },
          ],
          retainedProbe: probeIds[0],
          exhaustedInterventionClasses: ["failed-handoff"],
          protectedMechanism: {
            requiredScenarios: ["fallen-left"],
            minimumFourFootSupportDwellSeconds: 1,
            maximumDisallowedCollisionSteps: 0,
            minimumJointLimitMarginRad: 0.25,
          },
          route: {
            nextDevelopmentEmphasis: "design-reassessment",
            nextSurface: "design",
            rationale: "Preserve support and change the force path.",
            switchCondition: "Resume Controller work after a source-frozen rising witness.",
            trainingAuthorized: false,
          },
          authorityBoundary: {
            prioritization: "derived-experiment-series",
            capabilityAcceptance: "none",
            promotion: "locked-judge-only",
          },
        },
      );
      const envelope = await designExperimentSeriesCommand(project, "fixture-series");
      expect(envelope.data).toMatchObject({
        retainedProbe: probeIds[0],
        exhaustedInterventionClasses: ["failed-handoff"],
        sourceClosureComplete: true,
        protectedMechanism: { passed: true },
        route: {
          nextDevelopmentEmphasis: "design-reassessment",
          nextSurface: "design",
          trainingAuthorized: false,
        },
      });
      const retainedManifestPath = join(
        project,
        ".mujica",
        "design-probes",
        probeIds[0]!,
        "manifest.json",
      );
      const corrupted = JSON.parse(await readFile(retainedManifestPath, "utf8"));
      corrupted.resultHash = "0".repeat(64);
      await writeJsonFile(retainedManifestPath, corrupted);
      await expect(designExperimentSeriesCommand(project, "fixture-series"))
        .rejects.toThrow("failed integrity or subject verification");
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  });

  test("rebuilds a legacy result-only Series after clone without local images or Probe caches", async () => {
    const project = await mkdtemp(resolve(tmpdir(), "mujica-portable-design-series-"));
    try {
      await writeFile(
        join(project, "mujica.json"),
        await readFile(join(root, "examples", "quadruped", "mujica.json")),
      );
      await mkdir(join(project, "design-series"), { recursive: true });
      await writeFile(
        join(project, "design-series", "solo12-side-rise-force-path.design-series.json"),
        await readFile(join(
          root,
          "examples",
          "quadruped",
          "design-series",
          "solo12-side-rise-force-path.design-series.json",
        )),
      );
      const envelope = await designExperimentSeriesCommand(
        project,
        "solo12-side-rise-force-path",
      );
      expect(envelope.data).toMatchObject({
        retainedProbe: "design-probe-a9e21027127788b1",
        sourceClosureComplete: false,
        protectedMechanism: { passed: true },
        route: {
          nextDevelopmentEmphasis: "design-reassessment",
          nextSurface: "design",
          trainingAuthorized: false,
        },
      });
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  });

  test("runs a readable dynamic mechanism probe only after its static design gate", async () => {
    const first = invoke([
      "design", "probe", "examples/quadruped",
      "--study", "nominal-support-correction",
      "--candidate", "mirrored-split-torso",
      "--json",
    ]);
    expect({ code: first.code, stderr: first.stderr }).toEqual({ code: 0, stderr: "" });
    const envelope = JSON.parse(first.stdout);
    expect(envelope.data).toMatchObject({
      outcome: "PARTIAL_DYNAMIC_MECHANISM_OBSERVED",
      gatePassed: false,
      successfulScenarios: 2,
      nextDevelopmentEmphasis: "design-reassessment",
      authorityBoundary: {
        claim: "bounded-simulated-dynamic-mechanism",
        designAcceptance: "none",
        capabilityAcceptance: "none",
        physicalEvidence: false,
        promotion: "locked-judge-only",
        trainingAuthorization: false,
      },
      scenarios: expect.arrayContaining([
        expect.objectContaining({
          scenario: "fallen-left",
          passed: true,
          diagnosis: expect.objectContaining({
            primaryFailureMode: "RECOVERED",
          }),
        }),
        expect.objectContaining({
          scenario: "fallen-right",
          passed: true,
          diagnosis: expect.objectContaining({
            primaryFailureMode: "RECOVERED",
          }),
        }),
        expect.objectContaining({
          scenario: "fallen-front",
          passed: false,
          diagnosis: expect.objectContaining({
            failureModes: expect.arrayContaining(["REORIENTATION_NOT_RETAINED"]),
          }),
        }),
        expect.objectContaining({
          scenario: "fallen-back",
          passed: false,
          diagnosis: expect.objectContaining({
            failureModes: expect.arrayContaining(["REORIENTATION_NOT_ACHIEVED"]),
          }),
        }),
      ]),
    });
    expect(await readFile(envelope.data.reportPath, "utf8"))
      .toContain("Next development emphasis: **design-reassessment**");
    expect(await readFile(envelope.data.htmlPath, "utf8"))
      .toContain("Static-gated dynamic evidence");
    const probeManifest = JSON.parse(await readFile(
      join(envelope.data.path, "manifest.json"),
      "utf8",
    ));
    const probeResult = JSON.parse(await readFile(
      join(envelope.data.path, "result.json"),
      "utf8",
    ));
    expect(probeResult.controllerHash).toBe(probeManifest.controllerSourceHash);
    expect(await hashDirectory(join(envelope.data.path, probeManifest.controllerSourcePath)))
      .toBe(probeManifest.controllerSourceHash);
    const ignored = Bun.spawnSync(
      ["git", "check-ignore", "--quiet", envelope.data.htmlPath],
      { cwd: root },
    );
    expect(ignored.exitCode).toBe(0);

    const blocked = invoke([
      "design", "probe", "examples/quadruped",
      "--study", "nominal-support-correction",
      "--candidate", "unmirrored-reference",
      "--json",
    ]);
    expect(blocked.code).toBe(1);
    expect(JSON.parse(blocked.stderr).error.message)
      .toContain("has no dynamicProbe declaration");

    const overcenter = invoke([
      "design", "probe", "examples/quadruped",
      "--study", "nominal-support-correction",
      "--candidate", "overcenter-recovery-workspace",
      "--json",
    ]);
    expect({ code: overcenter.code, stderr: overcenter.stderr })
      .toEqual({ code: 0, stderr: "" });
    expect(JSON.parse(overcenter.stdout).data).toMatchObject({
      outcome: "PARTIAL_DYNAMIC_MECHANISM_OBSERVED",
      gatePassed: false,
      successfulScenarios: 2,
      nextDevelopmentEmphasis: "design-reassessment",
      developmentDiagnosis: {
        recommendedSurface: "embodiment-controller-interface",
        mechanismCoverageComplete: false,
        supportCreationCoverageComplete: true,
        scenariosWithFourFootSupport: 4,
        scenariosWithRetainedFourFootSupport: 3,
        scenariosWithStableStand: 2,
      },
      scenarios: expect.arrayContaining([
        expect.objectContaining({
          scenario: "fallen-front",
          passed: false,
          diagnosis: expect.objectContaining({
            failureModes: expect.arrayContaining([
              "TRANSIENT_FOUR_FOOT_CONTACT",
            ]),
            mechanismSignals: expect.objectContaining({
              fourFootSupportObserved: true,
              fourFootSupportRetained: false,
            }),
          }),
        }),
      ]),
      authorityBoundary: {
        trainingAuthorization: false,
      },
    });
  }, 30_000);

  test("creates and discovers an independently chartered hexapod project atomically", async () => {
    const workspace = await mkdtemp(resolve(tmpdir(), "mujica-workspace-"));
    try {
      await mkdir(resolve(workspace, "projects"));
      await writeFile(resolve(workspace, "mujica-workspace.json"), JSON.stringify({
        version: 1, name: "Lifecycle test", projectsDirectory: "projects", defaultProject: null,
      }));
      const created = invoke(["project", "create", workspace, "--id", "field-hexapod", "--name", "Field Hexapod", "--template", "hexapod", "--json"]);
      expect(created.code).toBe(0);
      expect(JSON.parse(created.stdout).data).toMatchObject({
        project: { id: "field-hexapod", charter: "development-charter.json" },
        inception: {
          status: "DEMO_FIXTURE_ONLY",
          mode: "demo-fixture",
          promotionGate: "prior-art-study-required",
        },
        charter: { morphology: { class: "legged", limbCount: 6 } },
        template: "hexapod",
      });
      const listed = invoke(["project", "list", workspace, "--json"]);
      expect(JSON.parse(listed.stdout).data.projects).toMatchObject([{ id: "field-hexapod", morphology: { limbCount: 6 } }]);
      const inspected = invoke(["project", "inspect", workspace, "--project", "field-hexapod", "--json"]);
      const inspectedData = JSON.parse(inspected.stdout).data;
      expect(inspectedData.inception).toMatchObject({
        status: "DEMO_FIXTURE_ONLY",
        mode: "demo-fixture",
      });
      expect(inspectedData.assemblies[0]).toMatchObject({ id: "hexapod", actionSize: 12 });
      expect(inspectedData.assemblies[0].morphology.contactPoints).toHaveLength(6);
      expect(inspectedData.assemblies[0].morphology.contactPoints[0].id).toBe("front-left");
      const duplicate = invoke(["project", "create", workspace, "--id", "field-hexapod", "--name", "Duplicate", "--template", "hexapod", "--json"]);
      expect(duplicate.code).toBe(1);
      expect(JSON.parse(duplicate.stderr).error.message).toContain("already exists");

      const projectRoot = resolve(workspace, "projects", "field-hexapod");
      const charterPath = resolve(projectRoot, "development-charter.json");
      const charter = JSON.parse(await readFile(charterPath, "utf8"));
      charter.capabilityStages[0].scenarios[0].scenario = "missing-scene";
      await writeFile(charterPath, JSON.stringify(charter));
      const invalid = invoke(["validate", projectRoot, "--json"]);
      expect(invalid.code).toBe(1);
      expect(JSON.parse(invalid.stderr).error.message).toContain("missing-scene");

      charter.capabilityStages[0].scenarios[0].scenario = "nominal";
      charter.northStar.stage = "missing-stage";
      await writeFile(charterPath, JSON.stringify(charter));
      const invalidNorthStar = invoke(["validate", projectRoot, "--json"]);
      expect(invalidNorthStar.code).toBe(1);
      expect(JSON.parse(invalidNorthStar.stderr).error.message).toContain("missing-stage");

      charter.northStar.stage = "nominal-foundation";
      charter.northStar.benchmark = "missing-benchmark";
      await writeFile(charterPath, JSON.stringify(charter));
      const invalidNorthStarBenchmark = invoke(["validate", projectRoot, "--json"]);
      expect(invalidNorthStarBenchmark.code).toBe(1);
      expect(JSON.parse(invalidNorthStarBenchmark.stderr).error.message).toContain("is not named by stage");

      const blockedWork = invoke(["project", "work", projectRoot, "--json"]);
      expect(blockedWork.code).toBe(1);
      expect(JSON.parse(blockedWork.stderr).error.message)
        .toContain("Complete and declare a Prior Art Study");
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });

  test("reviews one robot requirement from compiled design through locked north-star evidence", () => {
    const first = invoke(["project", "review", "examples", "--project", "hexapod", "--json"]);
    expect(first.code).toBe(0);
    const data = JSON.parse(first.stdout).data;
    expect(data.review).toMatchObject({
      project: "hexapod",
      subject: { assembly: "hexapod", controller: "tripod-gait" },
      summary: {
        status: "HUMAN_REVIEW_REQUIRED",
        designPassed: true,
        passedStages: 1,
        totalStages: 1,
        violationCount: 0,
        interventionSurfaces: [{ surface: "human-review" }],
      },
      northStar: {
        benchmark: "starter-locomotion",
        numericalSatisfied: true,
        satisfied: false,
        humanReviewStatus: "REQUIRED",
      },
      stages: [{ id: "nominal-foundation", authoredStatus: "active", observedStatus: "PASS" }],
    });
    expect(data.review.design.constraints).toHaveLength(5);
    expect(data.review.design.constraints.every((constraint: { passed: boolean }) => constraint.passed)).toBe(true);
    expect(data.review.benchmarks[0].cases[0].gates.length).toBeGreaterThan(0);
    expect(data.reviewHash).toBe(hashJson(data.review));
    const repeated = invoke(["project", "review", "examples", "--project", "hexapod", "--json"]);
    expect(JSON.parse(repeated.stdout).data.id).toBe(data.id);
    const inspected = invoke(["project", "inspect", "examples", "--project", "hexapod", "--json"]);
    expect(JSON.parse(inspected.stdout).data.developmentReviews).toContain(data.id);
  }, 20_000);

  test("routes current Solo12 blockers into a protected subject-matched research lane", () => {
    const currentPointerPath = resolve(
      root,
      "examples/quadruped/development-work-orders/current.json",
    );
    const currentPointerBefore = readFileSync(currentPointerPath, "utf8");
    const result = invoke(["project", "work", "examples/quadruped", "--json"]);
    expect(result.code).toBe(0);
    const data = parseSuccessfulInvoke(result).data;
    expect(data.workOrderHash).toBe(hashJson(data.workOrder));
    expect(data.workOrder).toMatchObject({
      kind: "mujica-development-work-order",
      project: "quadruped",
      status: "PARTIALLY_ROUTED",
      subject: { assembly: "solo12-informed", controller: "solo12-running-analytic" },
      authorityBoundary: {
        prioritization: "derived",
        experimentDecision: "locked-judge",
        sourcePromotion: "verdict-governed",
        northStarClaim: "new-development-review-required",
      },
    });
    expect(data.workOrder.blockers).toHaveLength(11);
    expect(data.workOrder.blockers[0]).toMatchObject({
      benchmark: "solo12-support-phase-impact-robustness",
      case: "slippery-tilted-support-phase",
    });
    expect(data.workOrder.blockers[0].violations.map((violation: { id: string }) => violation.id)).toEqual(expect.arrayContaining([
      "commanded-planar-cross-track",
      "locomotion-deceleration-reduction",
      "running-airborne-phase-count",
      "running-airborne-duration",
    ]));
    expect(data.workOrder.lanes).toHaveLength(31);
    const lanes = new Map(
      data.workOrder.lanes.map(
        (lane: { id: string }) => [lane.id, lane],
      ),
    );
    expect(lanes.get("controller-code-solo12-running-impact-touchdown")).toMatchObject({
      id: "controller-code-solo12-running-impact-touchdown",
      kind: "controller-code",
      researchLab: "solo12-running-impact-touchdown",
      primaryBenchmark: "solo12-support-phase-impact-robustness",
      subject: {
        assembly: "solo12-informed",
        controller: "solo12-running-analytic",
      },
      regressionCoverage: {
        missing: [],
        complete: true,
      },
      screening: {
        cases: [
          "loaded-backward-support-phase",
          "lateral-nominal-support-phase",
          "slippery-tilted-support-phase",
          "slippery-loaded-diagonal-gap",
        ],
        policy: "reject-on-gate-regression",
        promotionAuthority: false,
      },
    });
    expect(lanes.get("controller-code-solo12-running-flight-transition")).toMatchObject({
      id: "controller-code-solo12-running-flight-transition",
      kind: "controller-code",
      researchLab: "solo12-running-flight-transition",
      primaryBenchmark: "solo12-support-phase-impact-robustness",
      subject: {
        assembly: "solo12-informed",
        controller: "solo12-running-analytic",
      },
      regressionCoverage: {
        missing: [],
        complete: true,
      },
      screening: {
        cases: [
          "lateral-nominal-support-phase",
          "loaded-backward-support-phase",
          "slippery-tilted-support-phase",
          "slippery-loaded-diagonal-gap",
        ],
        policy: "reject-on-gate-regression-or-protected-failure",
        promotionAuthority: false,
      },
    });
    expect(data.workOrder.inception).toBeNull();
    expect(data.workOrder.uncoveredSurfaces.map((surface: { surface: string }) => surface.surface)).toEqual([
      "assembly",
    ]);
    expect(invoke(["project", "work", "examples/quadruped", "--review", data.workOrder.review.id, "--json"]).code).toBe(0);
    expect(readFileSync(currentPointerPath, "utf8")).toBe(
      currentPointerBefore,
    );
  }, 20_000);

  test("Work Order regression coverage fails closed on an under-protected lane", () => {
    expect(researchLaneRegressionCoverage(
      [
        "solo12-command-foundation",
        "solo12-disturbance-standing",
        "solo12-readable-locomotion",
      ],
      "solo12-command-foundation",
      ["solo12-disturbance-standing"],
    )).toEqual({
      required: [
        "solo12-disturbance-standing",
        "solo12-readable-locomotion",
      ],
      declared: ["solo12-disturbance-standing"],
      missing: ["solo12-readable-locomotion"],
      complete: false,
    });
  });

  test("keeps numerical success below the north star when the robot violates its design envelope", async () => {
    const workspace = await mkdtemp(resolve(tmpdir(), "mujica-design-envelope-"));
    try {
      await mkdir(resolve(workspace, "projects"));
      await writeFile(resolve(workspace, "mujica-workspace.json"), JSON.stringify({
        version: 1, name: "Design envelope test", projectsDirectory: "projects", defaultProject: null,
      }));
      expect(invoke(["project", "create", workspace, "--id", "heavy-hexapod", "--name", "Heavy Hexapod", "--template", "hexapod", "--json"]).code).toBe(0);
      const projectRoot = resolve(workspace, "projects", "heavy-hexapod");
      expect(invoke(["benchmark", "lock", projectRoot, "--benchmark", "starter-locomotion", "--json"]).code).toBe(0);
      const charterPath = resolve(projectRoot, "development-charter.json");
      const charter = JSON.parse(await readFile(charterPath, "utf8"));
      charter.designConstraints.maximumTotalMassKg = 1;
      charter.northStar.requireHumanReview = false;
      await writeFile(charterPath, JSON.stringify(charter));
      const reviewed = invoke(["project", "review", projectRoot, "--json"]);
      expect(reviewed.code).toBe(0);
      const review = JSON.parse(reviewed.stdout).data.review;
      expect(review.summary).toMatchObject({
        status: "DEVELOPMENT_REQUIRED",
        designPassed: false,
        violationCount: 0,
        interventionSurfaces: [{ surface: "design" }],
      });
      expect(review.northStar).toMatchObject({ numericalSatisfied: false, satisfied: false });
      expect(review.design.constraints.find((constraint: { id: string }) => constraint.id === "total-mass")).toMatchObject({
        comparator: "<=",
        value: 6.2,
        threshold: 1,
        passed: false,
      });
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  }, 20_000);

  test("human and Agent debugging share exact Run and Capture evidence contexts", async () => {
    const runId = "run-e8bd80892b0f0123";
    const comparisonRunId = "run-0307db1a1c3dc228";
    const runManifest = JSON.parse(await readFile(resolve(root, `examples/quadruped/runs/${runId}/manifest.json`), "utf8"));
    const comparisonManifest = JSON.parse(await readFile(resolve(root, `examples/quadruped/runs/${comparisonRunId}/manifest.json`), "utf8"));
    const contextResult = invoke(["evidence", "inspect", "examples/quadruped", "--run", runId, "--time", "0.04", "--compare-run", comparisonRunId, "--json"]);
    const context = JSON.parse(contextResult.stdout).data;
    expect(contextResult.code).toBe(0);
    expect(context).toMatchObject({
      kind: "mujica-run-frame-context",
      authority: "immutable-evidence",
      baseline: { runId, resultHash: runManifest.resultHash, simulationStep: 2 },
      subject: { runId: comparisonRunId, resultHash: comparisonManifest.resultHash },
    });
    expect(context.contextHash).toHaveLength(64);
    expect(context.baseline.artifactHashes.trajectory).toHaveLength(64);
    expect(context.baseline.controller).toEqual({ phase: null, telemetry: null });
    expect(context.motionQualityDeltaSubjectMinusBaseline).toHaveProperty("meanJointJerkRadPerSec3");

    const captureId = "capture-91a394ba19589331";
    const captureManifest = JSON.parse(await readFile(resolve(root, `examples/quadruped/hardware-captures/${captureId}/manifest.json`), "utf8"));
    const captureResult = invoke(["evidence", "inspect", "examples/quadruped", "--capture", captureId, "--event", "6", "--json"]);
    const captureContext = JSON.parse(captureResult.stdout).data;
    expect(captureResult.code).toBe(0);
    expect(captureContext).toMatchObject({
      kind: "mujica-hardware-capture-event-context",
      authority: "immutable-evidence",
      capture: { id: captureId, captureHash: captureManifest.captureHash, status: "ABORTED" },
      eventIndex: 6,
      event: { direction: "driver-to-host", message: { type: "lease-expired" } },
    });
    expect(captureContext.neighboringEvents.map((item: any) => item.eventIndex)).toEqual([4, 5, 6, 7, 8]);

    const temporary = await mkdtemp(resolve(tmpdir(), "mujica-human-observation-"));
    const draftPath = resolve(temporary, "draft.json");
    await writeFile(draftPath, JSON.stringify({
      version: 1,
      kind: "mujica-human-observation-draft",
      source: {
        kind: "run-frame",
        runId,
        resultHash: runManifest.resultHash,
        timeSeconds: 0.04,
        comparisonRunId,
        comparisonResultHash: comparisonManifest.resultHash,
      },
      assessment: {
        category: "motion",
        severity: "investigate",
        confidence: "high",
        summary: "The subject front feet appear to slap down sooner than the baseline.",
        details: "Inspect contact impact and Action slew around this shared frame.",
        suggestedNextAction: "Compare contact-impact peaks before changing the reward.",
      },
    }));
    let artifactPath: string | undefined;
    let briefPath: string | undefined;
    let researchSessionPath: string | undefined;
    try {
      const recorded = invoke(["observation", "record", "examples/quadruped", "--input", draftPath, "--observer", "Human reviewer", "--json"]);
      const envelope = JSON.parse(recorded.stdout);
      expect(recorded.code).toBe(0);
      artifactPath = envelope.data.path;
      expect(envelope.data.manifest).toMatchObject({
        kind: "mujica-human-observation",
        authority: "human",
        claimKind: "hypothesis",
        observer: "Human reviewer",
        contextHash: context.contextHash,
      });
      expect(envelope.artifacts).toEqual([{ kind: "human-observation", id: envelope.data.id, path: artifactPath, immutable: true }]);
      const inspected = invoke(["observation", "inspect", "examples/quadruped", "--observation", envelope.data.id, "--json"]);
      expect(inspected.code).toBe(0);
      expect(JSON.parse(inspected.stdout).data.context.contextHash).toBe(context.contextHash);
      const listed = invoke(["observation", "list", "examples/quadruped", "--json"]);
      expect(JSON.parse(listed.stdout).data.observations.map((item: any) => item.id)).toContain(envelope.data.id);
      const briefed = invoke([
        "research", "brief", "examples/quadruped",
        "--lab", "motion-quality-residual-policy",
        "--observation", envelope.data.id,
        "--json",
      ]);
      expect({ code: briefed.code, stderr: briefed.stderr }).toEqual({ code: 0, stderr: "" });
      const briefEnvelope = JSON.parse(briefed.stdout);
      briefPath = briefEnvelope.data.path;
      expect(briefEnvelope.data.brief).toMatchObject({
        kind: "mujica-research-brief",
        authority: "derived-handoff",
        claimKind: "research-prioritization",
        lab: { definition: { id: "motion-quality-residual-policy", execution: { kind: "policy" } } },
        authorityBoundary: {
          humanInput: "hypothesis-only",
          sourceContext: "immutable-evidence",
          sourceEdits: "lab-closure-only",
          promotion: "locked-judge-only",
        },
      });
      expect(briefEnvelope.data.brief.observations[0]).toMatchObject({
        id: envelope.data.id,
        observationHash: envelope.data.observationHash,
        contextHash: context.contextHash,
        context: { contextHash: context.contextHash },
      });
      expect(briefEnvelope.artifacts).toEqual([{ kind: "research-brief", id: briefEnvelope.data.id, path: briefPath, immutable: true }]);
      const briefInspect = invoke(["research", "brief", "inspect", "examples/quadruped", "--brief", briefEnvelope.data.id, "--json"]);
      expect(briefInspect.code).toBe(0);
      expect(JSON.parse(briefInspect.stdout).data.briefHash).toBe(briefEnvelope.data.briefHash);
      const sameBrief = invoke([
        "research", "brief", "examples/quadruped",
        "--lab", "motion-quality-residual-policy",
        "--observation", envelope.data.id,
        "--json",
      ]);
      expect(JSON.parse(sameBrief.stdout).data.id).toBe(briefEnvelope.data.id);
      const duplicated = invoke([
        "research", "brief", "examples/quadruped",
        "--lab", "motion-quality-residual-policy",
        "--observation", envelope.data.id,
        "--observation", envelope.data.id,
        "--json",
      ]);
      expect(duplicated.code).toBe(1);
      expect(JSON.parse(duplicated.stderr).error.message).toContain("must be unique");
      const verifyBriefAgent = "python3 -c 'import json,sys; r=json.load(sys.stdin); b=r[\"researchBrief\"]; assert r[\"version\"] == 4; assert r[\"historyProvenance\"][\"schemaVersion\"] == 1; assert r[\"historyProvenance\"][\"historyHash\"]; assert r[\"researchBriefId\"].startswith(\"brief-\"); assert b[\"authorityBoundary\"][\"humanInput\"] == \"hypothesis-only\"; assert b[\"authorityBoundary\"][\"promotion\"] == \"locked-judge-only\"; print(json.dumps({\"strategy\":\"brief-transport-smoke\",\"hypothesis\":\"Verify exact Research Brief transport without editing source.\",\"expectedEffect\":\"The Harness should reject the no-change proposal after preserving Brief provenance.\"}))'";
      const briefedRun = invoke([
        "research", "run", "examples/quadruped",
        "--lab", "motion-quality-residual-policy",
        "--brief", briefEnvelope.data.id,
        "--iterations", "1",
        "--agent-command", verifyBriefAgent,
        "--json",
      ]);
      expect(briefedRun.code).toBe(0);
      const progress = briefedRun.stderr.trim().split("\n").map((line) => JSON.parse(line));
      expect(progress.length).toBeGreaterThan(0);
      expect(progress.every((event) => event.kind === "mujica.progress")).toBe(true);
      expect(progress.some((event) => event.event === "case-complete")).toBe(true);
      const runEnvelope = JSON.parse(briefedRun.stdout);
      expect(runEnvelope.data).toMatchObject({
        researchBriefId: briefEnvelope.data.id,
        researchBriefHash: briefEnvelope.data.briefHash,
        iterationsCompleted: 1,
      });
      expect(runEnvelope.data.experiments[0]).toMatchObject({
        verdict: "CRASH",
        error: "Researcher produced no source changes",
      });
      const sessionArtifactPath = runEnvelope.artifacts.find((item: any) => item.kind === "research-session").path;
      researchSessionPath = sessionArtifactPath;
      expect(JSON.parse(await readFile(resolve(sessionArtifactPath, "brief.json"), "utf8"))).toEqual(briefEnvelope.data.brief);
      const experimentManifest = JSON.parse(await readFile(resolve(runEnvelope.data.experiments[0].artifactPath, "manifest.json"), "utf8"));
      expect(experimentManifest).toMatchObject({
        version: 4,
        researchBriefId: briefEnvelope.data.id,
        researchBriefHash: briefEnvelope.data.briefHash,
      });
      const wrongLab = invoke([
        "research", "run", "examples/quadruped",
        "--lab", "upright-residual-policy",
        "--brief", briefEnvelope.data.id,
        "--iterations", "1",
        "--agent-command", "false",
        "--json",
      ]);
      expect(wrongLab.code).toBe(1);
      expect(JSON.parse(wrongLab.stderr).error.message).toContain("stale or belongs to another");
      const briefManifestPath = resolve(briefEnvelope.data.path, "manifest.json");
      const briefManifest = JSON.parse(await readFile(briefManifestPath, "utf8"));
      await writeFile(briefManifestPath, JSON.stringify({ ...briefManifest, manifestHash: "0".repeat(64) }));
      const tamperedBrief = invoke(["research", "brief", "inspect", "examples/quadruped", "--brief", briefEnvelope.data.id, "--json"]);
      expect(tamperedBrief.code).toBe(1);
      expect(JSON.parse(tamperedBrief.stderr).error.message).toContain("invalid identity");
      const contextPath = resolve(envelope.data.path, "context.json");
      const storedContext = JSON.parse(await readFile(contextPath, "utf8"));
      await writeFile(contextPath, JSON.stringify({ ...storedContext, requestedTimeSeconds: 0.06 }));
      const tampered = invoke(["observation", "inspect", "examples/quadruped", "--observation", envelope.data.id, "--json"]);
      expect(tampered.code).toBe(1);
      expect(JSON.parse(tampered.stderr).error.message).toContain("context identity is invalid");

      const invalidDraftPath = resolve(temporary, "invalid.json");
      await writeFile(invalidDraftPath, JSON.stringify({
        ...JSON.parse(await readFile(draftPath, "utf8")),
        source: { ...JSON.parse(await readFile(draftPath, "utf8")).source, resultHash: "0".repeat(64) },
      }));
      const rejected = invoke(["observation", "record", "examples/quadruped", "--input", invalidDraftPath, "--observer", "Human reviewer", "--json"]);
      expect(rejected.code).toBe(1);
      expect(JSON.parse(rejected.stderr).error.message).toContain("source identity differs");
    } finally {
      if (researchSessionPath) rmSync(researchSessionPath, { recursive: true, force: true });
      if (briefPath) rmSync(briefPath, { recursive: true, force: true });
      if (artifactPath) rmSync(artifactPath, { recursive: true, force: true });
      rmSync(temporary, { recursive: true, force: true });
    }
  }, 60_000);

  test("device telemetry replay gives humans and Agents the same immutable Capture frame", async () => {
    const captureId = "capture-5c09b673d06e0385";
    const episodeId = "learned-policy-shadow";
    const captureRoot = resolve(root, "examples/quadruped/hardware-captures", captureId);
    const capture = JSON.parse(await readFile(resolve(captureRoot, "manifest.json"), "utf8"));
    const episode = capture.episodes.find((item: any) => item.id === episodeId);

    const inspected = invoke([
      "evidence", "inspect", "examples/quadruped",
      "--capture", captureId, "--episode", episodeId, "--time", "0.04", "--json",
    ]);
    expect({ code: inspected.code, stderr: inspected.stderr }).toEqual({ code: 0, stderr: "" });
    const context = JSON.parse(inspected.stdout).data;
    expect(context).toMatchObject({
      kind: "mujica-hardware-capture-frame-context",
      authority: "immutable-device-telemetry",
      capture: {
        id: captureId,
        captureHash: capture.captureHash,
        bundleHash: capture.bundleHash,
        mode: "shadow",
      },
      episode: { id: episodeId, hash: episode.hash },
      requestedTimeSeconds: 0.04,
      rowTimeSeconds: 0.04,
      deviceStep: 2,
      row: {
        episode: episodeId,
        step: 2,
        deviceHealth: { watchdogHealthy: true, estopEngaged: false },
      },
      projectionBoundary: {
        kinematics: "device-reported",
        geometry: "bundle-frozen-digital-twin",
        visualGroundTruth: false,
        hardwareVerification: "unchanged",
      },
    });
    expect(context.row.qpos).toHaveLength(19);
    expect(context.row.proposedAction).toHaveLength(12);
    expect(context.row.commandedAction).toEqual(Array(12).fill(0));
    expect(context.row.appliedAction).toEqual(Array(12).fill(0));

    const studio = invoke([
      "studio", "examples/quadruped",
      "--capture", captureId, "--episode", episodeId, "--json",
    ]);
    expect({ code: studio.code, stderr: studio.stderr }).toEqual({ code: 0, stderr: "" });
    const studioEnvelope = JSON.parse(studio.stdout);
    expect(studioEnvelope.data).toMatchObject({
      selectedRun: null,
      comparisonRun: null,
      hardwareCapture: {
        id: captureId,
        captureHash: capture.captureHash,
        episodeId,
        episodeHash: episode.hash,
        mode: "shadow",
      },
      replay: { frameCount: 11 },
    });
    expect(studioEnvelope.artifacts.map((item: any) => item.kind)).toEqual(["hardware-replay", "studio-snapshot"]);
    const snapshot = JSON.parse(await readFile(resolve(studioEnvelope.data.path, "snapshot.json"), "utf8"));
    expect(snapshot).toMatchObject({
      version: 10,
      selectedRun: null,
      comparisonRun: null,
      selectedHardwareCapture: {
        id: captureId,
        captureHash: capture.captureHash,
        episode: { id: episodeId, hash: episode.hash },
        authorityBoundary: {
          kinematics: "device-reported",
          geometry: "bundle-frozen-digital-twin",
          visualGroundTruth: false,
          hardwareVerification: "unchanged",
          actuationAuthority: "unchanged",
        },
      },
      selectedHardwareReplay: {
        kind: "mujica-hardware-capture-replay",
        renderMode: "webgl-scene-v1",
        sceneScript: "hardware-replay/scene.js",
        frameCount: 11,
      },
    });
    const html = await readFile(resolve(studioEnvelope.data.path, "legacy.html"), "utf8");
    expect(html).toContain("Device telemetry → frozen MuJoCo digital twin");
    expect(html).toContain("mujica-hardware-capture-frame-selector");
    expect(html).toContain("not camera footage, motion capture, physical contact truth");

    const temporary = await mkdtemp(resolve(tmpdir(), "mujica-device-observation-"));
    const draftPath = resolve(temporary, "draft.json");
    await writeFile(draftPath, JSON.stringify({
      version: 1,
      kind: "mujica-human-observation-draft",
      source: {
        kind: "hardware-capture-frame",
        captureId,
        captureHash: capture.captureHash,
        bundleHash: capture.bundleHash,
        episodeId,
        episodeHash: episode.hash,
        timeSeconds: 0.04,
      },
      assessment: {
        category: "control",
        severity: "investigate",
        confidence: "medium",
        summary: "The proposed torque is visible while shadow mode correctly applies zero torque.",
      },
    }));
    let observationPath: string | undefined;
    try {
      const recorded = invoke(["observation", "record", "examples/quadruped", "--input", draftPath, "--observer", "Device replay reviewer", "--json"]);
      expect({ code: recorded.code, stderr: recorded.stderr }).toEqual({ code: 0, stderr: "" });
      const observation = JSON.parse(recorded.stdout).data;
      observationPath = observation.path;
      expect(observation.manifest.source).toMatchObject({
        kind: "hardware-capture-frame",
        captureId,
        episodeId,
        episodeHash: episode.hash,
        timeSeconds: 0.04,
      });
      const observationInspect = invoke(["observation", "inspect", "examples/quadruped", "--observation", observation.id, "--json"]);
      expect(observationInspect.code).toBe(0);
      expect(JSON.parse(observationInspect.stdout).data.context).toMatchObject({
        kind: "mujica-hardware-capture-frame-context",
        capture: { id: captureId },
        episode: { id: episodeId },
        deviceStep: 2,
      });
    } finally {
      if (observationPath) rmSync(observationPath, { recursive: true, force: true });
      rmSync(temporary, { recursive: true, force: true });
    }
  }, 30_000);

  test("Digital Twin Audit gives Studio and Agents the same one-step device residual", async () => {
    const captureId = "capture-5c09b673d06e0385";
    const episodeId = "learned-policy-shadow";
    const audited = invoke(["twin", "audit", "examples/quadruped", "--capture", captureId, "--episode", episodeId, "--json"]);
    expect({ code: audited.code, stderr: audited.stderr }).toEqual({ code: 0, stderr: "" });
    const envelope = JSON.parse(audited.stdout);
    expect(envelope.data.id).toMatch(/^twin-audit-/);
    expect(envelope.data).toMatchObject({
      transitionCount: 10,
      source: { captureId, episodeId, mode: "shadow" },
      authority: {
        measurement: "immutable-device-telemetry",
        prediction: "frozen-digital-twin",
        claim: "derived-model-fit-evidence",
        changesHardwareVerified: false,
        grantsActuation: false,
        promotesCalibration: false,
      },
    });
    expect(envelope.data.metrics.jointPositionRad.rmse).toBeGreaterThan(0);
    expect(envelope.data.metrics.jointVelocityRadPerSec.worstTransition).toBe(6);
    expect(envelope.artifacts).toEqual([{ kind: "digital-twin-audit", id: envelope.data.id, path: envelope.data.path, immutable: true }]);

    const inspected = invoke(["twin", "inspect", "examples/quadruped", "--audit", envelope.data.id, "--transition", "6", "--json"]);
    expect({ code: inspected.code, stderr: inspected.stderr }).toEqual({ code: 0, stderr: "" });
    const inspection = JSON.parse(inspected.stdout).data;
    expect(inspection.transition).toMatchObject({
      index: 6,
      fromStep: 6,
      toStep: 7,
      durationSeconds: 0.02,
    });
    expect(inspection.transition.appliedAction).toHaveLength(12);
    expect(inspection.transition.measured.qpos).toHaveLength(19);
    expect(inspection.transition.predicted.qpos).toHaveLength(19);
    expect(inspection.transition.residual.jointPositionRad).toHaveLength(12);
    expect(inspection.transition.residual.joints).toHaveLength(12);
    expect(inspection.transition.residual.joints[0]).toHaveProperty("name", "abd-fl");
    expect(inspection.summary.stateAbi).toMatchObject({
      authority: "derived-from-frozen-model",
      qposSize: 19,
      qvelSize: 18,
    });

    const studio = invoke(["studio", "examples/quadruped", "--twin-audit", envelope.data.id, "--json"]);
    expect({ code: studio.code, stderr: studio.stderr }).toEqual({ code: 0, stderr: "" });
    const studioEnvelope = JSON.parse(studio.stdout);
    expect(studioEnvelope.data).toMatchObject({
      selectedRun: null,
      comparisonRun: null,
      twinAudit: { id: envelope.data.id, captureId, episodeId, transitionCount: 10 },
      replay: { frameCount: 11 },
      comparisonReplay: { frameCount: 11 },
    });
    const snapshot = JSON.parse(await readFile(resolve(studioEnvelope.data.path, "snapshot.json"), "utf8"));
    expect(snapshot).toMatchObject({
      version: 10,
      selectedTwinAudit: {
        id: envelope.data.id,
        auditHash: envelope.data.auditHash,
        summary: { transitionCount: 10 },
        authorityBoundary: { claim: "derived-model-fit-evidence", grantsActuation: false },
      },
      selectedTwinReplay: {
        kind: "mujica-digital-twin-prediction-replay",
        renderMode: "webgl-scene-v1",
        sceneScript: "twin-replay/scene.js",
        frameCount: 11,
      },
    });
    expect(snapshot.selectedTwinAudit.transitions[6].residual.jointVelocityNormRadPerSec).toBeGreaterThan(0);
    const html = await readFile(resolve(studioEnvelope.data.path, "legacy.html"), "utf8");
    expect(html).toContain("Device telemetry ↔ one-step frozen MuJoCo prediction");
    expect(html).toContain("mujica-digital-twin-residual-selector");
    expect(html).toContain("digital-twin-audit-transition");
    expect(html).toContain("Named by the frozen Hardware State ABI");

    const temporary = await mkdtemp(resolve(tmpdir(), "mujica-twin-observation-"));
    const draftPath = resolve(temporary, "draft.json");
    await writeFile(draftPath, JSON.stringify({
      version: 1,
      kind: "mujica-human-observation-draft",
      source: {
        kind: "digital-twin-audit-transition",
        auditId: envelope.data.id,
        auditHash: envelope.data.auditHash,
        captureId,
        captureHash: envelope.data.source.captureHash,
        bundleHash: envelope.data.source.bundleHash,
        episodeId,
        episodeHash: envelope.data.source.episodeHash,
        transitionIndex: 6,
      },
      assessment: {
        category: "control",
        severity: "investigate",
        confidence: "medium",
        summary: "The frozen twin diverges most visibly from device telemetry on transition six.",
      },
    }));
    let observationPath: string | undefined;
    try {
      const recorded = invoke(["observation", "record", "examples/quadruped", "--input", draftPath, "--observer", "Twin audit reviewer", "--json"]);
      expect({ code: recorded.code, stderr: recorded.stderr }).toEqual({ code: 0, stderr: "" });
      const observation = JSON.parse(recorded.stdout).data;
      observationPath = observation.path;
      const observationInspect = invoke(["observation", "inspect", "examples/quadruped", "--observation", observation.id, "--json"]);
      expect(JSON.parse(observationInspect.stdout).data.context).toMatchObject({
        kind: "mujica-digital-twin-transition-context",
        audit: { id: envelope.data.id, auditHash: envelope.data.auditHash },
        transition: { index: 6 },
        authorityBoundary: { changesHardwareVerified: false, grantsActuation: false },
      });
    } finally {
      if (observationPath) rmSync(observationPath, { recursive: true, force: true });
      rmSync(temporary, { recursive: true, force: true });
    }
  }, 30_000);

  test("Driver Package discovery exposes frozen deployment identity", () => {
    const result = invoke(["driver", "inspect", "examples/quadruped", "--driver", "mujoco-protocol-simulator", "--json"]); const envelope = JSON.parse(result.stdout);
    expect(result.code).toBe(0);
    expect(envelope.data.definition).toMatchObject({
      id: "mujoco-protocol-simulator",
      executable: "driver.py",
      environments: ["dry-run"],
      device: { vendor: "Mujica", model: "Protocol simulator" },
    });
    expect(envelope.data.definition.capabilities).toContain("device-health");
    expect(envelope.data.packageHash).toHaveLength(64);
    expect(envelope.data.executableHash).toHaveLength(64);
    const override = invoke([
      "capture", "run", "examples/quadruped", "--plan", "quadruped-dry-run-identification",
      "--driver", "examples/quadruped/hardware-drivers/mujoco-protocol-simulator/driver.py",
      "--operator", "Mujica test", "--json",
    ]);
    expect(override.code).toBe(1);
    expect(JSON.parse(override.stderr).error.message).toContain("Bundle-frozen Driver Package");
  });

  test("Hardware Bundle v2 freezes a named State ABI through Capture identity", async () => {
    const bundleRoot = resolve(root, "examples/quadruped/hardware-bundles/hardware-d474a4b669d2e3f6");
    const bundle = JSON.parse(await readFile(resolve(bundleRoot, "manifest.json"), "utf8"));
    const state = JSON.parse(await readFile(resolve(bundleRoot, "state-contract.json"), "utf8"));
    const protocol = JSON.parse(await readFile(resolve(bundleRoot, "driver-protocol.json"), "utf8"));
    expect(bundle.version).toBe(2);
    expect(bundle.stateContractHash).toBe(hashJson(state));
    expect(state).toMatchObject({
      kind: "mujica-hardware-state-abi",
      qpos: { size: 19 },
      qvel: { size: 18 },
      quaternionConvention: { order: "wxyz", handedness: "right-handed" },
      driverBoundary: { normalizationOwner: "driver" },
    });
    expect(state.qpos.coordinates[3]).toMatchObject({ name: "root.orientation.w", frame: "model-world-from-body" });
    expect(state.qvel.coordinates[3]).toMatchObject({ name: "root.angular-velocity.x", frame: "body-local" });
    expect(protocol.handshake.stateContractHash).toBe(bundle.stateContractHash);
    expect(protocol.capabilities).toContain("state-abi-v1");

    const inspected = invoke(["capture", "inspect", "examples/quadruped", "--capture", "capture-b6d4e6918972f58c", "--json"]);
    expect({ code: inspected.code, stderr: inspected.stderr }).toEqual({ code: 0, stderr: "" });
    const capture = JSON.parse(inspected.stdout).data.manifest;
    expect(capture).toMatchObject({
      bundleHash: bundle.bundleHash,
      stateContractHash: bundle.stateContractHash,
      status: "COMPLETED",
    });
    expect(capture.protocolCapabilities).toContain("state-abi-v1");
  });

  test("Domain Profile discovery exposes provenance and bounded dynamics", () => {
    const result = invoke(["domain", "inspect", "examples/quadruped", "--domain", "quadruped-pre-hil-v1", "--json"]); const envelope = JSON.parse(result.stdout);
    expect(result.code).toBe(0);
    expect(envelope.data.hash).toHaveLength(64);
    expect(envelope.data.evidenceHash).toBeNull();
    expect(envelope.data.definition.provenance.kind).toBe("synthetic");
    expect(envelope.data.definition.parameters).toMatchObject({
      bodyMassScale: { minimum: 0.94, maximum: 1.06 },
      actuatorStrengthScale: { minimum: 0.9, maximum: 1.1 },
      actuatorDelayJitterSteps: { minimum: 0, maximum: 2 },
    });
  });

  test("Calibration discovery exposes immutable sources and validation split", () => {
    const result = invoke(["calibration", "inspect", "examples/quadruped", "--calibration", "quadruped-synthetic-hidden-plant", "--json"]); const envelope = JSON.parse(result.stdout);
    expect(result.code).toBe(0);
    expect(envelope.data.hash).toHaveLength(64);
    expect(envelope.data.definition.provenance).toMatchObject({ kind: "synthetic", device: null });
    expect(envelope.data.definition.optimizer.validationSources).toBe(1);
    expect(envelope.data.sourceHashes).toHaveLength(3);
    expect(envelope.nextActions[0].argv.slice(0, 3)).toEqual(["calibrate", resolve(root, "examples/quadruped"), "--calibration"]);
  });

  test("Hardware Capture discovery and dry-run preserve calibration-ready protocol evidence", async () => {
    const inspected = invoke(["capture", "inspect", "examples/quadruped", "--plan", "quadruped-dry-run-identification", "--json"]); const plan = JSON.parse(inspected.stdout);
    expect(inspected.code).toBe(0); expect(plan.data.definition.episodes).toHaveLength(3); expect(plan.data.bundle.environment).toBe("dry-run");
    const captured = invoke([
      "capture", "run", "examples/quadruped", "--plan", "quadruped-dry-run-identification",
      "--driver-arg=--scenario", "--driver-arg=examples/quadruped/scenarios/hardware-capture-hidden-plant.scenario.json",
      "--driver-input=examples/quadruped/scenarios/hardware-capture-hidden-plant.scenario.json",
      "--operator", "Mujica test", "--json",
    ]);
    expect(captured.code).toBe(0);
    const envelope = JSON.parse(captured.stdout); const artifactPath = envelope.data.artifactPath;
    try {
      expect(envelope.data).toMatchObject({
        status: "COMPLETED", environment: "dry-run", mode: "actuate", actuationAuthorized: true,
        calibrationEligible: true, deadlineMisses: 0, emergencyStops: 0, emergencyStopAcknowledgements: 0,
      });
      expect(envelope.data.episodes.every((episode: any) => episode.completed)).toBe(true);
      const manifest = JSON.parse(await readFile(resolve(artifactPath, "manifest.json"), "utf8"));
      expect(manifest.device.serial).toBe("simulated");
      expect(manifest.driverPackageHash).toHaveLength(64);
      expect(manifest.driverHash).toHaveLength(64);
      const bundleManifest = JSON.parse(await readFile(resolve(root, `examples/quadruped/hardware-bundles/${plan.data.definition.bundle}/manifest.json`), "utf8"));
      expect(manifest.driverPackageHash).toBe(bundleManifest.driverPackageHash);
      expect(manifest.driverHash).toBe(bundleManifest.driverExecutableHash);
      expect(manifest.protocolCapabilities).toEqual(["applied-action", "command-lease", "decision-deadline", "device-health", "latched-stop-health", "shadow-action", "state-abi-v1", "state-age-ms", "stop-ack"]);
      expect(manifest.stateContractHash).toBe(bundleManifest.stateContractHash);
      expect(manifest.stateAge.samples).toBeGreaterThan(0);
      expect(manifest.deviceHealth).toMatchObject({
        maximumMotorTemperatureC: 40,
        maximumMotorCurrentA: 0,
        minimumBusVoltageV: 24,
        maximumBusVoltageV: 24,
        faultSamples: 0,
        estopEngagedSamples: 0,
        watchdogUnhealthySamples: 0,
      });
      expect(manifest.driverInputs[0].hash).toHaveLength(64);
      expect(manifest.episodes.map((episode: any) => episode.hash).every((hash: string) => hash.length === 64)).toBe(true);
      const firstRow = JSON.parse((await readFile(resolve(artifactPath, manifest.episodes[0].path), "utf8")).split("\n")[0]!);
      expect(firstRow.proposedAction).toHaveLength(12);
      expect(firstRow.commandedAction).toHaveLength(12);
      expect(firstRow.appliedAction).toHaveLength(12);
      expect(firstRow.deviceHealth.motorTemperatureC).toHaveLength(12);
      expect(firstRow.deviceHealth.actuatorStates).toEqual(Array(12).fill("ready"));
      const inputPath = resolve(artifactPath, "driver-inputs/00-hardware-capture-hidden-plant.scenario.json");
      expect(await readFile(inputPath, "utf8")).toContain("\"bodyMassScale\": 1.1");
      const inspectedCapture = invoke(["capture", "inspect", "examples/quadruped", "--capture", envelope.data.captureId, "--json"]);
      expect(inspectedCapture.code).toBe(0); expect(JSON.parse(inspectedCapture.stdout).data.manifest.captureHash).toBe(envelope.data.captureHash);
      await writeFile(inputPath, "tampered\n");
      const tampered = invoke(["capture", "inspect", "examples/quadruped", "--capture", envelope.data.captureId, "--json"]);
      expect(tampered.code).toBe(1); expect(JSON.parse(tampered.stderr).error.message).toContain("driver input");
    } finally {
      rmSync(artifactPath, { recursive: true, force: true });
    }
  }, 30_000);

  test("shadow commissioning never actuates and stale state fails closed with an acknowledged stop", async () => {
    const common = [
      "capture", "run", "examples/quadruped", "--plan", "quadruped-dry-run-shadow-commissioning",
      "--driver-arg=--scenario", "--driver-arg=examples/quadruped/scenarios/hardware-capture-hidden-plant.scenario.json",
      "--driver-arg=--state-age-ms", "--driver-input=examples/quadruped/scenarios/hardware-capture-hidden-plant.scenario.json",
      "--operator", "Mujica test",
    ];
    const fresh = invoke([...common, "--driver-arg=0", "--json"]);
    expect(fresh.code).toBe(0);
    const freshEnvelope = JSON.parse(fresh.stdout); const freshPath = freshEnvelope.data.artifactPath;
    try {
      expect(freshEnvelope.data).toMatchObject({
        status: "COMPLETED", mode: "shadow", actuationAuthorized: false,
        calibrationEligible: false, emergencyStops: 0,
      });
      const transcript = (await readFile(resolve(freshPath, "transcript.ndjson"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
      const hostTypes = transcript.filter((row) => row.direction === "host-to-driver").map((row) => row.message.type);
      expect(hostTypes).toContain("shadow-action");
      expect(hostTypes).not.toContain("action");
      const manifest = JSON.parse(await readFile(resolve(freshPath, "manifest.json"), "utf8"));
      const rows = (await readFile(resolve(freshPath, manifest.episodes[0].path), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
      expect(rows.some((row) => row.proposedAction.some((value: number) => Math.abs(value) > 0.001))).toBe(true);
      expect(rows.every((row) => row.commandedAction.every((value: number) => value === 0))).toBe(true);
      expect(rows.every((row) => row.appliedAction.every((value: number) => value === 0))).toBe(true);
      const inspected = invoke(["capture", "inspect", "examples/quadruped", "--capture", freshEnvelope.data.captureId, "--json"]);
      expect(inspected.code).toBe(0);
    } finally {
      rmSync(freshPath, { recursive: true, force: true });
    }

    const stale = invoke([...common, "--driver-arg=50", "--json"]);
    expect(stale.code).toBe(0);
    const staleEnvelope = JSON.parse(stale.stdout); const stalePath = staleEnvelope.data.artifactPath;
    try {
      expect(staleEnvelope.data).toMatchObject({
        status: "ABORTED", mode: "shadow", actuationAuthorized: false,
        calibrationEligible: false, emergencyStops: 1, emergencyStopAcknowledgements: 1,
        postStopHealthChecks: 3, postStopRecoveryCandidates: 0, recoveryEligible: false,
      });
      expect(staleEnvelope.data.reasons.join(" ")).toContain("state age 50.000000 ms exceeds maximum 20.000000 ms");
      const transcript = (await readFile(resolve(stalePath, "transcript.ndjson"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
      const hostTypes = transcript.filter((row) => row.direction === "host-to-driver").map((row) => row.message.type);
      expect(hostTypes).toContain("emergency-stop");
      expect(hostTypes).not.toContain("action");
      expect(hostTypes).not.toContain("shadow-action");
    } finally {
      rmSync(stalePath, { recursive: true, force: true });
    }
  }, 30_000);

  test("a kept experimental Policy Revision can deploy only as a prewarmed shadow Bundle", async () => {
    const exported = invoke(["hardware", "export", "examples/quadruped", "--target", "history-policy-shadow-dry-run", "--json"]);
    expect(exported.code).toBe(0);
    const bundle = JSON.parse(exported.stdout);
    expect(bundle.data).toMatchObject({
      sourceKind: "policy-revision",
      maximumCaptureMode: "shadow",
      target: { revision: "quadruped-p-ed7ad2ff20dd", revisionKind: "policy" },
      driverPackage: { id: "mujoco-protocol-simulator", executable: "driver.py" },
    });
    expect(() => assertCaptureModeAllowed(
      { id: bundle.data.id, sourceKind: "policy-revision", maximumCaptureMode: "shadow" },
      { id: "forbidden-policy-actuation", mode: "actuate" } as any,
    )).toThrow("cannot actuate shadow-only Policy Revision Bundle");

    const captured = invoke([
      "capture", "run", "examples/quadruped", "--plan", "history-policy-shadow-dry-run",
      "--driver-arg=--scenario", "--driver-arg=examples/quadruped/scenarios/hardware-capture-hidden-plant.scenario.json",
      "--driver-arg=--state-age-ms", "--driver-arg=0",
      "--driver-input=examples/quadruped/scenarios/hardware-capture-hidden-plant.scenario.json",
      "--operator", "Mujica test", "--json",
    ]);
    expect(captured.code).toBe(0);
    const envelope = JSON.parse(captured.stdout); const artifactPath = envelope.data.artifactPath;
    try {
      expect(envelope.data).toMatchObject({
        status: "COMPLETED", mode: "shadow", actuationAuthorized: false,
        controllerWarmupPasses: 2, calibrationEligible: false,
      });
      expect(typeof envelope.data.realTimeQualified).toBe("boolean");
      const manifest = JSON.parse(await readFile(resolve(artifactPath, "manifest.json"), "utf8"));
      expect(manifest.controllerWarmupPasses).toBe(2);
      expect(manifest.deviceHealth.samples).toBe(11);
      const transcript = (await readFile(resolve(artifactPath, "transcript.ndjson"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
      const hostTypes = transcript.filter((row) => row.direction === "host-to-driver").map((row) => row.message.type);
      expect(hostTypes).toContain("shadow-action");
      expect(hostTypes).not.toContain("action");
      const rows = (await readFile(resolve(artifactPath, manifest.episodes[0].path), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
      expect(rows.some((row) => row.proposedAction.some((value: number) => Math.abs(value) > 0.001))).toBe(true);
      expect(rows.every((row) => row.appliedAction.every((value: number) => value === 0))).toBe(true);
      const inspected = invoke(["capture", "inspect", "examples/quadruped", "--capture", envelope.data.captureId, "--json"]);
      expect(inspected.code).toBe(0);
    } finally {
      rmSync(artifactPath, { recursive: true, force: true });
    }
  }, 30_000);

  test("device health faults stop a learned Policy before proposal dispatch", async () => {
    const captured = invoke([
      "capture", "run", "examples/quadruped", "--plan", "history-policy-shadow-dry-run",
      "--driver-arg=--scenario", "--driver-arg=examples/quadruped/scenarios/hardware-capture-hidden-plant.scenario.json",
      "--driver-arg=--motor-temperature-c", "--driver-arg=90",
      "--driver-input=examples/quadruped/scenarios/hardware-capture-hidden-plant.scenario.json",
      "--operator", "Mujica test", "--json",
    ]);
    expect(captured.code).toBe(0);
    const envelope = JSON.parse(captured.stdout); const artifactPath = envelope.data.artifactPath;
    try {
      expect(envelope.data).toMatchObject({
        status: "ABORTED", mode: "shadow", actuationAuthorized: false,
        deviceHealthSamples: 1, maximumMotorTemperatureC: 90,
        emergencyStops: 1, emergencyStopAcknowledgements: 1, calibrationEligible: false,
      });
      expect(envelope.data.episodes[0].steps).toBe(0);
      expect(envelope.data.reasons.join(" ")).toContain("motor temperature 90.000000 C exceeds maximum 80.000000 C");
      const manifest = JSON.parse(await readFile(resolve(artifactPath, "manifest.json"), "utf8"));
      expect(manifest.deviceHealth).toMatchObject({ samples: 1, maximumMotorTemperatureC: 90 });
      expect(manifest.stopRecovery).toMatchObject({
        samples: 3, healthySamples: 0, recoveryCandidates: 0, requiresNewSession: true,
      });
      expect(envelope.data).toMatchObject({
        postStopHealthChecks: 3, postStopRecoveryCandidates: 0,
        recoveryEligible: false, recoveryRequiresNewSession: true,
      });
      const transcript = (await readFile(resolve(artifactPath, "transcript.ndjson"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
      const hostTypes = transcript.filter((row) => row.direction === "host-to-driver").map((row) => row.message.type);
      expect(hostTypes).toContain("emergency-stop");
      expect(hostTypes.filter((type) => type === "health-check")).toHaveLength(3);
      expect(hostTypes).not.toContain("action");
      expect(hostTypes).not.toContain("shadow-action");
    } finally {
      rmSync(artifactPath, { recursive: true, force: true });
    }
  }, 30_000);

  test("an isolated actuator trip can become only a new-session recovery candidate", async () => {
    const captured = invoke([
      "capture", "run", "examples/quadruped", "--plan", "history-policy-shadow-dry-run",
      "--driver-arg=--scenario", "--driver-arg=examples/quadruped/scenarios/hardware-capture-hidden-plant.scenario.json",
      "--driver-arg=--actuator-state", "--driver-arg=7:faulted",
      "--driver-arg=--post-stop-clear-health",
      "--driver-input=examples/quadruped/scenarios/hardware-capture-hidden-plant.scenario.json",
      "--operator", "Mujica test", "--json",
    ]);
    expect(captured.code).toBe(0);
    const envelope = JSON.parse(captured.stdout); const artifactPath = envelope.data.artifactPath;
    try {
      expect(envelope.data).toMatchObject({
        status: "ABORTED", mode: "shadow", actuationAuthorized: false,
        affectedActuatorIndices: [7], deviceHealthTrips: 1,
        postStopHealthChecks: 3, postStopRecoveryCandidates: 1,
        recoveryEligible: true, recoveryRequiresNewSession: true,
        emergencyStops: 1, emergencyStopAcknowledgements: 1,
        calibrationEligible: false,
      });
      expect(envelope.data.episodes[0].steps).toBe(0);
      expect(envelope.data.reasons.join(" ")).toContain("7:faulted");
      const manifest = JSON.parse(await readFile(resolve(artifactPath, "manifest.json"), "utf8"));
      expect(manifest.deviceHealth).toMatchObject({
        trips: 1, affectedActuatorIndices: [7],
        actuatorStateCounts: { faulted: 1, ready: 11 },
      });
      expect(manifest.stopRecovery.windows[0]).toMatchObject({
        healthySamples: 3, recoveryEligible: true, requiresNewSession: true,
        stateTransitions: ["armed", "tripped", "stop-acknowledged", "health-checking", "recovery-eligible"],
      });
      const transcript = (await readFile(resolve(artifactPath, "transcript.ndjson"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
      const hostTypes = transcript.filter((row) => row.direction === "host-to-driver").map((row) => row.message.type);
      const driverMessages = transcript.filter((row) => row.direction === "driver-to-host").map((row) => row.message);
      expect(hostTypes.filter((type) => type === "health-check")).toHaveLength(3);
      expect(hostTypes).not.toContain("action");
      expect(hostTypes).not.toContain("shadow-action");
      expect(driverMessages.filter((message) => message.type === "health-state")).toHaveLength(3);
      expect(driverMessages.filter((message) => message.type === "health-state").every((message) => message.stopLatched === true)).toBe(true);
      expect(hostTypes.indexOf("emergency-stop")).toBeLessThan(hostTypes.indexOf("health-check"));
      const inspected = invoke(["capture", "inspect", "examples/quadruped", "--capture", envelope.data.captureId, "--json"]);
      expect(inspected.code).toBe(0);
    } finally {
      rmSync(artifactPath, { recursive: true, force: true });
    }
  }, 30_000);

  test("host and Driver reject expired decisions before applying them", async () => {
    const common = [
      "--driver-arg=--scenario", "--driver-arg=examples/quadruped/scenarios/hardware-capture-hidden-plant.scenario.json",
      "--driver-input=examples/quadruped/scenarios/hardware-capture-hidden-plant.scenario.json",
      "--operator", "Mujica test", "--json",
    ];
    const host = invoke(["capture", "run", "examples/quadruped", "--plan", "history-policy-host-deadline-trip", ...common]);
    expect(host.code).toBe(0);
    const hostEnvelope = JSON.parse(host.stdout); const hostPath = hostEnvelope.data.artifactPath;
    try {
      expect(hostEnvelope.data).toMatchObject({
        status: "ABORTED", hostPreDispatchDeadlineMisses: 1, driverDeadlineRejections: 0,
        deadlineMisses: 1, emergencyStops: 1, emergencyStopAcknowledgements: 1, realTimeQualified: false,
        postStopHealthChecks: 3, postStopRecoveryCandidates: 0, recoveryEligible: false,
      });
      const transcript = (await readFile(resolve(hostPath, "transcript.ndjson"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
      const hostTypes = transcript.filter((row) => row.direction === "host-to-driver").map((row) => row.message.type);
      expect(hostTypes).toContain("emergency-stop");
      expect(hostTypes).not.toContain("action");
      expect(hostTypes).not.toContain("shadow-action");
    } finally {
      rmSync(hostPath, { recursive: true, force: true });
    }

    const driver = invoke([
      "capture", "run", "examples/quadruped", "--plan", "quadruped-driver-deadline-trip",
      ...common.slice(0, 2), "--driver-arg=--receive-delay-ms", "--driver-arg=20", ...common.slice(2),
    ]);
    expect(driver.code).toBe(0);
    const driverEnvelope = JSON.parse(driver.stdout); const driverPath = driverEnvelope.data.artifactPath;
    try {
      expect(driverEnvelope.data).toMatchObject({
        status: "ABORTED", hostPreDispatchDeadlineMisses: 0, driverDeadlineRejections: 1,
        deadlineMisses: 1, emergencyStops: 1, emergencyStopAcknowledgements: 1,
        calibrationEligible: false, realTimeQualified: false,
        postStopHealthChecks: 3, postStopRecoveryCandidates: 0, recoveryEligible: false,
      });
      expect(driverEnvelope.data.episodes[0].steps).toBe(0);
      const transcript = (await readFile(resolve(driverPath, "transcript.ndjson"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
      const hostTypes = transcript.filter((row) => row.direction === "host-to-driver").map((row) => row.message.type);
      const driverTypes = transcript.filter((row) => row.direction === "driver-to-host").map((row) => row.message.type);
      expect(hostTypes).toContain("action");
      expect(driverTypes).toContain("deadline-rejected");
      expect(driverTypes.filter((type) => type === "state")).toHaveLength(1);
      expect(driverEnvelope.data.reasons.join(" ")).toContain("driver rejected expired Action");
    } finally {
      rmSync(driverPath, { recursive: true, force: true });
    }
  }, 30_000);

  test("the Driver autonomously latches stop when host commands disappear", async () => {
    const captured = invoke([
      "capture", "run", "examples/quadruped", "--plan", "quadruped-host-loss-trip",
      "--driver-arg=--scenario", "--driver-arg=examples/quadruped/scenarios/hardware-capture-hidden-plant.scenario.json",
      "--driver-input=examples/quadruped/scenarios/hardware-capture-hidden-plant.scenario.json",
      "--operator", "Mujica test", "--json",
    ]);
    expect(captured.code).toBe(0);
    const envelope = JSON.parse(captured.stdout); const artifactPath = envelope.data.artifactPath;
    try {
      expect(envelope.data).toMatchObject({
        status: "ABORTED",
        commandLeaseMs: 100,
        commandLeaseExpirations: 1,
        driverAutonomousStops: 1,
        emergencyStops: 0,
        emergencyStopAcknowledgements: 0,
        postStopHealthChecks: 3,
        postStopRecoveryCandidates: 0,
        recoveryEligible: false,
        realTimeQualified: false,
        calibrationEligible: false,
      });
      expect(envelope.data.maximumObservedCommandSilenceMs).toBeGreaterThanOrEqual(100);
      expect(envelope.data.maximumObservedCommandSilenceMs).toBeLessThanOrEqual(125);
      const transcript = (await readFile(resolve(artifactPath, "transcript.ndjson"), "utf8")).trim().split("\n").map((line) => JSON.parse(line));
      const hostControlOrStop = transcript.filter((row) =>
        row.direction === "host-to-driver"
        && ["action", "shadow-action", "safe-stop", "emergency-stop"].includes(row.message.type)
      );
      expect(hostControlOrStop.map((row) => row.message.type)).toEqual(["action"]);
      const expiration = transcript.find((row) => row.direction === "driver-to-host" && row.message.type === "lease-expired");
      expect(expiration.message).toMatchObject({
        episode: "host-loss-trip",
        lastAcceptedStep: 0,
        commandLeaseMs: 100,
        stopLatched: true,
        appliedAction: Array(12).fill(0),
      });
      const manifest = JSON.parse(await readFile(resolve(artifactPath, "manifest.json"), "utf8"));
      expect(manifest.commandLease).toMatchObject({ durationMs: 100, maximumOverrunMs: 25, expirations: 1, autonomousStops: 1, automaticRearm: false });
      expect(manifest.stopRecovery.windows[0].stateTransitions).toEqual(["armed", "tripped", "driver-autonomous-stop", "health-checking", "recovery-blocked"]);
      const inspected = invoke(["capture", "inspect", "examples/quadruped", "--capture", envelope.data.captureId, "--json"]);
      expect(inspected.code).toBe(0);
    } finally {
      rmSync(artifactPath, { recursive: true, force: true });
    }
  }, 30_000);

  test("physical Capture requires matching, live, external operator authorization", () => {
    const target: any = { version: 1, id: "robot-target", name: "Robot", revision: "robot-r1", assembly: "robot", controller: "control", environment: "real", protocol: "stdio-jsonl-v1", controlHz: 50, safety: { maximumLatencyMs: 10, maximumConsecutiveMisses: 1, emergencyStopAction: [0] }, device: { vendor: "Vendor", model: "Robot", serialRequired: true } };
    const plan: any = { version: 1, id: "capture-plan", name: "Capture", target: target.id, bundle: "hardware-a", episodes: [{ id: "one", seed: 1, steps: 10 }], action: { scale: 0.5, maximumSlewPerSecond: 1 }, safety: { maximumJointVelocityRadPerSec: 1 }, notes: "" };
    const bundle = { bundleHash: "b".repeat(64) }; const planHash = "a".repeat(64); const now = Date.parse("2026-07-23T10:05:00.000Z");
    const authorization: any = { version: 1, plan: plan.id, planHash, target: target.id, bundleHash: bundle.bundleHash, environment: "real", device: { vendor: "Vendor", model: "Robot", serial: "robot-001" }, operator: "Operator", approvedAt: "2026-07-23T10:00:00.000Z", expiresAt: "2026-07-23T10:10:00.000Z", maximumEpisodes: 1, notes: "" };
    expect(() => validateCaptureAuthorization(target, plan, planHash, bundle, "Operator", null, now)).toThrow("requires --authorization");
    expect(() => validateCaptureAuthorization(target, plan, planHash, bundle, "Operator", authorization, now)).not.toThrow();
    expect(() => assertCaptureDecisionDeadline(target, { ...plan, safety: { ...plan.safety, maximumDecisionLatencyMs: 5 } })).not.toThrow();
    expect(() => assertCaptureDecisionDeadline(target, { ...plan, safety: { ...plan.safety, maximumDecisionLatencyMs: 11 } })).toThrow("cannot exceed");
    expect(() => validateCaptureAuthorization(target, plan, planHash, bundle, "Operator", { ...authorization, expiresAt: "2026-07-23T10:04:00.000Z" }, now)).toThrow("not currently valid");
    expect(() => validateCaptureAuthorization(target, plan, planHash, bundle, "Different", authorization, now)).toThrow("operator");
  });

  test("Controller discovery exposes legal Assembly combinations", () => {
    const result = invoke(["controller", "inspect", "examples/quadruped", "--controller", "latency-aware-spatial-gait", "--json"]); const envelope = JSON.parse(result.stdout);
    expect(result.code).toBe(0); expect(envelope.data.definition.interface.requiredObservations.at(-1)).toEqual({ name: "actuator-delay-steps", size: 1 });
    expect(envelope.data.compatibleAssemblies).toEqual(["command-conditioned-history-3dof", "force-sensing-history-3dof", "resilient-command-conditioned-history-3dof"]);
    expect(envelope.nextActions[0].argv.slice(0, 5)).toEqual(["simulate", resolve(root, "examples/quadruped"), "--assembly", "command-conditioned-history-3dof", "--controller"]);
    const ordinary = envelope.data.incompatibleAssemblies.find((item: any) => item.assembly === "force-sensing-3dof");
    expect(ordinary.issues).toEqual([{ code: "observation.missing", channel: "actuator-delay-steps", message: "Program Controller 'latency-aware-spatial-gait' requires Observation 'actuator-delay-steps' (size 1), but Assembly 'force-sensing-3dof' does not provide it" }]);
  });

  test("an incompatible Program Controller fails before Python Runtime invocation", () => {
    const result = invoke(["simulate", "examples/quadruped", "--assembly", "force-sensing-3dof", "--controller", "latency-aware-spatial-gait", "--task", "forward-walk", "--scenario", "nominal", "--json"]); const envelope = JSON.parse(result.stderr);
    expect(result.code).toBe(1); expect(envelope.error.message).toContain("requires Observation 'actuator-delay-steps'"); expect(envelope.error.message).not.toContain("Python Runtime"); expect(envelope.error.message).not.toContain("KeyError");
  });

  test("human simulate output is not a locked Benchmark verdict", () => {
    const projectRoot = resolve(root, "examples/hexapod");
    const data = {
      runId: "run-e787b780d97b7d21",
      score: { total: 14.613241302435434 },
      metrics: { survivalRate: 1 },
      artifactPath: join(projectRoot, "runs", "run-e787b780d97b7d21"),
    };
    const printed = formatSimulateHuman(data, projectRoot);
    expect(printed).toContain(`run=${data.runId}`);
    expect(printed).toContain(`score=${data.score.total}`);
    expect(printed).toContain(`survival=${data.metrics.survivalRate}`);
    expect(printed).toContain(`artifact=${data.artifactPath}`);
    expect(printed).toMatch(/note=.*not a locked Benchmark/i);
    expect(printed).toMatch(/note=.*not promotion/i);
    expect(printed).toContain(`next=mujica studio ${JSON.stringify(projectRoot)} --run ${data.runId}`);
    expect(printed).not.toContain("--live");
    expect(formatSimulateHuman(data)).not.toContain("next=");
    expect(simulateHistoricalStudioAction(projectRoot, data.runId)).toEqual({
      id: "open-historical-studio",
      description: "Inspect this immutable Run in read-only historical Studio",
      argv: ["studio", projectRoot, "--run", data.runId],
      effect: "read-only",
    });
  });

  test("Studio is a read-only synchronized projection of completed quadruped Runs", async () => {
    const simulated = invoke(["simulate", "examples/quadruped", "--assembly", "force-sensing-3dof", "--controller", "spatial-forward-gait", "--task", "forward-walk", "--scenario", "nominal", "--objective", "forward-locomotion", "--seed", "709913", "--json"]);
    expect(simulated.code).toBe(0);
    const simulatedEnvelope = JSON.parse(simulated.stdout);
    const run = simulatedEnvelope.data;
    expect(simulatedEnvelope.nextActions).toEqual([
      simulateHistoricalStudioAction(resolve(root, "examples/quadruped"), run.runId),
    ]);
    expect(simulatedEnvelope.nextActions[0]?.argv).not.toContain("--live");
    try {
      const manifest = JSON.parse(await readFile(resolve(run.artifactPath, "manifest.json"), "utf8"));
      const initialState = JSON.parse(await readFile(resolve(run.artifactPath, "inputs/initial-state.json"), "utf8"));
      const compactRows = (await readFile(resolve(run.artifactPath, "compact-replay.ndjson"), "utf8")).split("\n").filter(Boolean);
      const firstRow = JSON.parse(compactRows[0]!);
      expect(manifest.version).toBe(4);
      expect(manifest.storage).toMatchObject({
        profile: "compact-replay-v1",
        replayPath: "compact-replay.ndjson",
        compactFrameCount: compactRows.length,
        fullTrajectoryRetained: false,
      });
      expect(manifest.storage.controlRateStepCount).toBeGreaterThan(compactRows.length);
      expect(await Bun.file(resolve(run.artifactPath, "trajectory.ndjson")).exists()).toBe(false);
      expect(initialState.qpos).toHaveLength(19);
      expect(firstRow.action).toHaveLength(12);
      expect(firstRow.commandedAction).toBeUndefined();
      expect(firstRow.appliedAction).toBeUndefined();
      const result = invoke(["studio", "examples/quadruped", "--run", run.runId, "--compare-run", run.runId, "--json"]); const envelope = JSON.parse(result.stdout);
      expect(result.code).toBe(0);
      expect(envelope.data.selectedRun).toBe(run.runId);
      expect(envelope.data.comparisonRun).toBe(run.runId);
      expect(envelope.data.snapshotHash).toHaveLength(64);
      expect(envelope.data.replay.frameCount).toBe(compactRows.length);
      expect(envelope.data.comparisonReplay).toMatchObject({ id: envelope.data.replay.id, frameCount: compactRows.length });
      expect(envelope.artifacts).toEqual([
        { kind: "simulation-replay", id: envelope.data.replay.id, path: envelope.data.replay.path, immutable: true },
        { kind: "studio-snapshot", id: envelope.data.id, path: envelope.data.path, immutable: false },
      ]);
      const cached = invoke(["studio", "examples/quadruped", "--run", run.runId, "--compare-run", run.runId, "--json"]);
      expect(cached.code).toBe(0);
      expect(JSON.parse(cached.stdout).data.replay).toMatchObject({ id: envelope.data.replay.id, cached: true });
      const full = invoke(["simulate", "examples/quadruped", "--assembly", "force-sensing-3dof", "--controller", "spatial-forward-gait", "--task", "forward-walk", "--scenario", "nominal", "--objective", "forward-locomotion", "--seed", "709913", "--full-trajectory", "--json"]);
      expect(full.code).toBe(0);
      const fullRun = JSON.parse(full.stdout).data;
      try {
        expect(fullRun.runId).not.toBe(run.runId);
        const fullManifest = JSON.parse(await readFile(resolve(fullRun.artifactPath, "manifest.json"), "utf8"));
        expect(fullManifest.storage).toMatchObject({
          profile: "diagnostic-full-v1",
          fullTrajectoryRetained: true,
        });
        expect(await Bun.file(resolve(fullRun.artifactPath, "trajectory.ndjson")).exists()).toBe(true);
        const fullFirstRow = JSON.parse((await readFile(resolve(fullRun.artifactPath, "trajectory.ndjson"), "utf8")).split("\n")[0]!);
        expect(fullFirstRow.commandedAction).toHaveLength(12);
        expect(fullFirstRow.appliedAction).toHaveLength(12);
      } finally {
        rmSync(fullRun.artifactPath, { recursive: true, force: true });
      }
    } finally {
      rmSync(run.artifactPath, { recursive: true, force: true });
    }
  }, 15_000);

  test("Research Review inspection and Studio preserve the locked Judge lineage", () => {
    const inspected = invoke([
      "research", "review", "inspect", "examples/quadruped",
      "--lab", "transition-controller-review",
      "--session", "session-c773bff5c54a2cd7",
      "--experiment", "001-0f8bcb31c045",
      "--json",
    ]);
    expect({ code: inspected.code, stderr: inspected.stderr }).toEqual({ code: 0, stderr: "" });
    const inspection = JSON.parse(inspected.stdout);
    expect(inspection.data.review).toMatchObject({
      kind: "mujica-research-review",
      authority: "derived-human-review",
      claimKind: "visual-witness",
      lineage: {
        researchId: "transition-controller-review",
        sessionId: "session-c773bff5c54a2cd7",
        experimentId: "001-0f8bcb31c045",
      },
      judge: { verdict: "REVERT", decision: { selectionReason: "gate-regression" } },
      selectedCase: { id: "yaw-redirection", selectionPolicy: "first-primary-gate-regression" },
      accepted: { id: "run-6f9c6481f208e927" },
      candidate: { id: "run-b05629b197f18ee9" },
      authorityBoundary: {
        visualInterpretation: "hypothesis-only",
        experimentDecision: "locked-judge",
      },
    });
    expect(inspection.data.reviewHash).toHaveLength(64);
    expect(inspection.nextActions[0]).toMatchObject({
      id: "open-visual-review",
      argv: [
        "studio",
        resolve(root, "examples/quadruped"),
        "--research-lab", "transition-controller-review",
        "--session", "session-c773bff5c54a2cd7",
        "--experiment", "001-0f8bcb31c045",
      ],
    });

    const studio = invoke([
      "studio", "examples/quadruped",
      "--research-lab", "transition-controller-review",
      "--json",
    ]);
    expect({ code: studio.code, stderr: studio.stderr }).toEqual({ code: 0, stderr: "" });
    expect(JSON.parse(studio.stdout).data).toMatchObject({
      selectedRun: "run-6f9c6481f208e927",
      comparisonRun: "run-b05629b197f18ee9",
      researchReview: {
        experimentId: "001-0f8bcb31c045",
        reviewHash: inspection.data.reviewHash,
      },
      researchTimeline: {
        labId: "transition-controller-review",
        selectedKey: "session-c773bff5c54a2cd7/001-0f8bcb31c045",
        reviewCount: 1,
      },
    });
    const timelineHtml = readFileSync(resolve(JSON.parse(studio.stdout).data.path, "legacy.html"), "utf8");
    expect(timelineHtml).toContain("Robot Research · Iteration Timeline");
    expect(timelineHtml).toContain("data-timeline-key");
    expect(timelineHtml).toContain("Metrics only");
  }, 15_000);

  test("validation crosses the Python MuJoCo boundary", async () => {
    const projectRoot = resolve(root, "examples/quadruped");
    const compiled = parseSuccessfulInvoke(invoke([
      "assembly",
      "compile",
      projectRoot,
      "--assembly",
      "solo12-informed",
      "--json",
    ]));
    const runtimeModel = compiled.data.model;
    expect(runtimeModel).toMatchObject({
      nu: 12,
      nsensor: 6,
      ngeom: expect.any(Number),
      modelMassKg: expect.any(Number),
    });
    const definitions = await validateProjectDefinitions(projectRoot, {
      requireRuntimeArtifacts: false,
    });
    expect(definitions.research).toBe(10);
    expect(definitions.trainingResearch).toBe(4);
    expect(definitions.researchLabs).toBe(60);
    expect(definitions.hardwareTargets).toBe(2);
    expect(definitions.domainProfiles).toBe(8);
    expect(definitions.calibrations).toBe(2);
    expect(definitions.capturePlans).toBe(7);
    expect(definitions.driverPackages).toBe(1);
    expect(definitions.authorityProfiles).toBe(4);
    const lock = JSON.parse(await readFile(resolve(root, "examples/quadruped/benchmarks/sensor-development.lock.json"), "utf8"));
    expect(lock.evaluatorSourceHash).toHaveLength(64);
    expect(lock.evaluatorDependencyLockHash).toHaveLength(64);
  }, 30_000);

  test("hardware dry-run evidence cannot masquerade as physical verification", async () => {
    const exported = invoke(["hardware", "export", "examples/quadruped", "--target", "spatial-dry-run", "--json"]); const bundle = JSON.parse(exported.stdout); expect(exported.code).toBe(0);
    const verified = invoke(["hardware", "verify", "examples/quadruped", "--bundle", bundle.data.id, "--evidence", "examples/quadruped/hardware-evidence/spatial-dry-run.json", "--json"]); const result = JSON.parse(verified.stdout);
    expect(verified.code).toBe(0); expect(result.data.status).toBe("PROTOCOL-VERIFIED"); expect(result.data.protocolVerified).toBe(true); expect(result.data.hardwareVerified).toBe(false);
    expect(result.data.evidence.samples).toBe(250); expect(result.data.evidence.deviceHealthSamples).toBe(250); expect(result.data.evidence.deviceHealthTrips).toBe(1);
    expect(result.data.evidence.commandLeaseExpirations).toBe(1); expect(result.data.evidence.driverAutonomousStops).toBe(1);
    expect(result.data.evidence.actuatorIsolationTrips).toBe(1); expect(result.data.evidence.postStopHealthChecks).toBe(3); expect(result.data.evidence.postStopRecoveryCandidates).toBe(1); expect(result.data.reasons).toEqual([]);
    const policyExported = invoke(["hardware", "export", "examples/quadruped", "--target", "history-policy-shadow-dry-run", "--json"]);
    expect(policyExported.code).toBe(0);
    const policyBundle = JSON.parse(policyExported.stdout);
    const policyVerified = invoke([
      "hardware", "verify", "examples/quadruped",
      "--bundle", policyBundle.data.id,
      "--evidence", "examples/quadruped/hardware-evidence/history-policy-shadow-dry-run.json",
      "--json",
    ]);
    expect(policyVerified.code).toBe(0);
    expect(JSON.parse(policyVerified.stdout).data).toMatchObject({
      status: "SHADOW-VERIFIED",
      hardwareVerified: false,
      protocolVerified: true,
      actuationQualified: false,
    });
    const temporaryRoot = await mkdtemp(resolve(tmpdir(), "mujica-stale-evidence-"));
    try {
      const evidence = JSON.parse(await readFile(resolve(root, "examples/quadruped/hardware-evidence/spatial-dry-run.json"), "utf8"));
      evidence.maximumObservedStateAgeMs = 21;
      evidence.emergencyStopAcknowledgements = 0;
      evidence.driverPackageHash = "a".repeat(64);
      evidence.driverHash = "b".repeat(64);
      evidence.deviceHealthTrips = 0;
      evidence.actuatorIsolationTrips = 0;
      evidence.postStopHealthChecks = 0;
      evidence.postStopRecoveryCandidates = 0;
      evidence.commandLeaseExpirations = 0;
      evidence.driverAutonomousStops = 0;
      evidence.maximumObservedCommandSilenceMs = 0;
      const evidencePath = resolve(temporaryRoot, "stale.json");
      await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`);
      const rejected = invoke(["hardware", "verify", "examples/quadruped", "--bundle", bundle.data.id, "--evidence", evidencePath, "--json"]);
      expect(rejected.code).toBe(0);
      const rejectedEnvelope = JSON.parse(rejected.stdout);
      expect(rejectedEnvelope.data.status).toBe("FAILED");
      expect(rejectedEnvelope.data.reasons).toEqual([
        "evidence Driver Package hash does not match bundle",
        "evidence Driver executable hash does not match bundle",
        "observed state age exceeds safety limit",
        "evidence does not prove Driver command-lease expiration",
        "evidence does not prove a Driver-autonomous stop",
        "evidence command silence did not reach the Target lease",
        "evidence does not prove a device health safety trip",
        "evidence does not prove per-actuator fault isolation",
        "evidence does not prove the required stop-latched health window",
        "evidence does not prove a stop-latched recovery candidate",
        "not every emergency stop was acknowledged",
      ]);
      rmSync(rejectedEnvelope.data.path, { recursive: true, force: true });
    } finally {
      rmSync(temporaryRoot, { recursive: true, force: true });
    }
    const legacy = invoke(["hardware", "verify", "examples/quadruped", "--bundle", "hardware-f0b608d6d693dead", "--evidence", "examples/quadruped/hardware-verifications/verification-fe6210762029bd3f/evidence.json", "--json"]);
    expect(legacy.code).toBe(0); expect(JSON.parse(legacy.stdout).data.status).toBe("PROTOCOL-VERIFIED");
  }, 20_000);

  test("a locked candidate preview is read-only and keeps its score evidence", () => {
    const result = invoke(["candidate", "examples/quadruped", "--candidate", "foot-force-recovery", "--json"]); const envelope = parseSuccessfulInvoke(result);
    expect(result.code).toBe(0);
    expect(envelope.data.verdict).toBe("KEEP");
    expect(envelope.data.scoreDelta).toBeGreaterThan(2);
    expect(envelope.data.allowedChangeHashes["controllers/force-aware-gait/controller.py"]).toHaveLength(64);
    expect(envelope.data.verifiedChanges.observations.added).toEqual(["foot-contact-force"]);
    expect(envelope.data.proposedRevisionHash).toHaveLength(64);
    expect(envelope.data.proposedRevisionId).toMatch(/^quadruped-r-/);
  }, 15_000);

  test("trained component development is judged from frozen policies, not training completion", () => {
    const result = invoke(["candidate", "examples/quadruped", "--candidate", "trained-foot-force-recovery", "--json"]); const envelope = parseSuccessfulInvoke(result);
    expect(result.code).toBe(0);
    expect(envelope.data.candidate.changes.policy.from).toBe("baseline-locomotion-q-f3f505f0da5e8b5b");
    expect(envelope.data.candidate.changes.policy.to).toBe("force-aware-locomotion-q-890a561ecf989a0e");
    expect(envelope.data.verdict).toBe("REVERT");
    expect(envelope.data.scoreDelta).toBeLessThan(0);
    expect(envelope.data.gateReasons).toHaveLength(3);
  }, 15_000);

  test("forward locomotion promotion requires net progress in every gating case", () => {
    const result = invoke(["candidate", "examples/quadruped", "--candidate", "forward-locomotion", "--json"]); const envelope = parseSuccessfulInvoke(result);
    expect(result.code).toBe(0);
    expect(envelope.data.verdict).toBe("KEEP");
    expect(envelope.data.scoreDelta).toBeGreaterThan(20);
    expect(envelope.data.gateReasons).toEqual([]);
    const required = envelope.data.proposed.cases.filter((item: any) => item.case.gating);
    expect(required.every((item: any) => item.metrics.forwardProgress >= 0.25 && item.metrics.survivalRate >= 0.8 && item.metrics.lateralDrift <= 0.2)).toBe(true);
    const delay = envelope.data.proposed.cases.find((item: any) => item.case.id === "actuator-delay");
    expect(delay.case.gating).toBe(false);
    expect(delay.metrics.forwardProgress).toBe(0);
  }, 20_000);

  test("research revisions form one inspectable parent chain", () => {
    const result = invoke(["revisions", "examples/quadruped", "--json"]); const envelope = JSON.parse(result.stdout);
    expect(result.code).toBe(0);
    const revisions = envelope.data.revisions.sort((a: { appliedAt: string }, b: { appliedAt: string }) => a.appliedAt.localeCompare(b.appliedAt));
    expect(revisions.length).toBeGreaterThan(1);
    for (let index = 1; index < revisions.length; index++) expect(revisions[index].parent).toBe(revisions[index - 1].id);
    const spatial = revisions.find((item: any) => item.candidateId === "spatial-quadruped"); expect(spatial.aggregateScore).toBeCloseTo(62.616999752834296);
    expect(revisions.find((item: any) => item.id === "quadruped-r-45f394da4a24")).toMatchObject({ candidateId: "command-conditioned-locomotion", controller: "command-tracking-gait" });
  });

  test("command-conditioned locomotion passes command and legacy spatial gates", () => {
    const candidateResult = invoke(["candidate", "examples/quadruped", "--candidate", "command-conditioned-locomotion", "--json"]); const candidate = parseSuccessfulInvoke(candidateResult);
    expect(candidateResult.code).toBe(0); expect(candidate.data.verdict).toBe("KEEP"); expect(candidate.data.gateReasons).toEqual([]); expect(candidate.data.scoreDelta).toBeGreaterThan(5);
    expect(candidate.data.proposed.cases.every((item: any) => item.metrics.survivalRate >= 0.8 && item.metrics.lateralDrift <= 0.25 && item.metrics.planarVelocityTrackingError <= 0.22 && item.metrics.yawRateTrackingError <= 0.35 && (item.metrics.targetDistance === 0 || item.metrics.forwardProgress >= 0.2))).toBe(true);
    const spatialResult = invoke(["diagnose", "examples/quadruped", "--assembly", "command-conditioned-history-3dof", "--controller", "command-tracking-gait", "--benchmark", "spatial-generalization", "--json"]); const spatial = JSON.parse(spatialResult.stdout);
    expect(spatialResult.code).toBe(0); expect(spatial.data.status).toBe("PASS"); expect(spatial.data.violationCount).toBe(0);
  }, 60_000);

  test("Policy requalification requires byte-identical MJCF and contracts", () => {
    const result = invoke(["policy", "requalify", "examples/quadruped", "--policy", "spatial-residual-locomotion-81df145800cc15c7", "--assembly", "force-sensing-3dof", "--json"]); const envelope = JSON.parse(result.stdout);
    expect(result.code).toBe(0); expect(envelope.data.id).toMatch(/^spatial-residual-locomotion-q-[0-9a-f]{16}$/);
    expect(envelope.data.proof.oldModelHash).toBe(envelope.data.proof.newModelHash); expect(envelope.data.proof.executionHash).toHaveLength(64);
    expect(envelope.data.proof.oldModelProvenance).toMatchObject({
      kind: "transitive-requalification",
    });
    expect(envelope.data.proof.oldModelProvenance.policy).toMatch(/^spatial-residual-locomotion-q-[0-9a-f]{16}$/);
    expect(envelope.data.proof.oldModelProvenance.proofHash).toHaveLength(64);
  });

  test("explicit locked evaluation publishes one Studio-ready Run per case", async () => {
    const operations: string[] = [];
    const runtimeInvoker: typeof invokeRuntime = async (operation, request) => {
      operations.push(operation);
      const runKey = hashJson({
        operation,
        seed: request.seed,
        scenario: (request.scenario as { id?: string })?.id,
      });
      return {
        runId: `run-${runKey.slice(0, 16)}`,
        runKey,
        resultHash: hashJson({ runKey, result: "fake-runtime-evidence" }),
        metrics: { survivalRate: 1 },
        score: { total: Number(request.seed) / 100 },
        artifactPath: join(
          root,
          "examples/quadruped/runs",
          `run-${runKey.slice(0, 16)}`,
        ),
        cached: false,
      };
    };
    const envelope = await evaluateCommand(
      resolve(root, "examples/quadruped"),
      {
        assembly: "force-sensing-3dof",
        controller: "spatial-residual-gait",
        benchmark: "spatial-robustness",
      },
      runtimeInvoker,
    );
    expect(operations).toEqual(Array(7).fill("simulate"));
    expect(envelope.data.evidence).toMatchObject({
      kind: "locked-evaluation-runs",
      studioReady: true,
    });
    expect(envelope.data.evidence.cases).toHaveLength(7);
    expect(envelope.artifacts).toHaveLength(7);
    for (const evidence of envelope.data.evidence.cases) {
      expect(evidence.runId).toMatch(/^run-[0-9a-f]{16}$/);
      expect(evidence.studioArgv).toEqual([
        "studio",
        resolve(root, "examples/quadruped"),
        "--run",
        evidence.runId,
      ]);
      expect(envelope.artifacts).toContainEqual({
        kind: "simulation-run",
        id: evidence.runId,
        path: resolve(root, "examples/quadruped/runs", evidence.runId),
        immutable: true,
      });
    }
    expect(envelope.nextActions[0]).toMatchObject({
      id: "open-lowest-scoring-case",
      effect: "creates-artifact",
    });
  }, 30_000);

  test("diagnosis ranks measured gate failures separately from hypotheses", () => {
    const result = invoke(["diagnose", "examples/quadruped", "--assembly", "force-sensing-3dof", "--controller", "spatial-forward-gait", "--benchmark", "spatial-generalization", "--json"]); const envelope = JSON.parse(result.stdout);
    expect(result.code).toBe(0); expect(envelope.data.status).toBe("FAIL"); expect(envelope.data.violationCount).toBe(5); expect(envelope.data.worstCase).toBe("delay-plus-reset");
    expect(envelope.data.violations.map((item: any) => [item.case, item.id])).toContainEqual(["delay-plus-reset", "lateral-drift"]);
    const worst = envelope.data.cases[0]; const drift = worst.findings.find((item: any) => item.code === "gate.lateral-drift"); expect(drift).toMatchObject({ kind: "evidence", code: "gate.lateral-drift", comparator: "<=", threshold: 0.2 }); expect(drift.margin).toBeLessThan(-0.59);
    expect(worst.hypotheses[0]).toMatchObject({ kind: "hypothesis", surface: "controller" }); expect(worst.reproduceArgv).toContain("delayed-reset-perturbation");
    expect(envelope.nextActions[0]).toMatchObject({ id: "reproduce-worst-case", effect: "creates-artifact", argv: worst.reproduceArgv });
  }, 20_000);

  test("zero-threshold count gates use one event as the severity unit", () => {
    expect(upperViolationSeverity(0, 0, 1)).toBe(0);
    expect(upperViolationSeverity(1, 0, 1)).toBe(1);
    expect(upperViolationSeverity(2, 0, 1)).toBe(2);
  });

  test("Judge rejects aggregate command-tour success when one physical phase is dead", async () => {
    const objective = await loadObjective(resolve(root, "examples/quadruped"), "solo12-command-foundation");
    const candidate = {
      case: { id: "tour", task: "solo12-command-tour", scenario: "nominal", seed: 1, weight: 1, gating: true },
      metrics: {
        survivalRate: 1,
        targetDistance: 0.19,
        forwardProgress: 0.8,
        signedForwardProgress: 0.8,
        commandedPlanarPhaseCount: 3,
        commandedYawPhaseCount: 1,
        stopPhaseCount: 4,
        minimumCommandedPlanarProgress: 0,
        minimumCommandedYawProgress: 0.2,
        minimumCommandedPlanarPathEfficiency: 0.5,
        maximumCommandedPlanarCrossTrackM: 0.01,
        maximumStopPlanarDriftM: 0.01,
        maximumStopYawDriftRad: 0.01,
        backwardDisplacement: 0,
        maximumBackwardPitchRad: 0,
        maximumAbsolutePitchRad: 0,
        maximumAbsolutePitchRateRadPerSec: 0,
        maximumBodyTiltRad: 0,
        lateralDrift: 0,
        maximumPlanarDisplacementM: 0.1,
        planarVelocityTrackingError: 0,
        yawRateTrackingError: 0,
        maximumTransitionTerminalPlanarTrackingError: 0,
        maximumTransitionTerminalYawRateTrackingError: 0,
        maximumPlanarSettlingTimeSeconds: 0,
        maximumPlanarBrakingSettlingTimeSeconds: 0,
        maximumYawRateSettlingTimeSeconds: 0,
        maximumPlanarOvershootMps: 0,
        maximumYawRateOvershootRadPerSec: 0,
        unsettledPlanarTransitionCount: 0,
        unsettledYawRateTransitionCount: 0,
        minimumJointLimitMarginRad: 1,
        peakActuator: 0,
        steps: 100,
      },
      score: { total: 100 },
      resultHash: "a".repeat(64),
    };
    const violations = diagnosticGates(objective, candidate as any, candidate as any)
      .filter((gate) => gate.enforced && !gate.passed);
    expect(violations.map((gate) => gate.id)).toContain("commanded-planar-progress");
    expect(violations.map((gate) => gate.id)).not.toContain("forward-progress");

    const runningObjective = {
      ...objective,
      gates: {
        ...objective.gates,
        minimumRunningAirbornePhaseCount: 1,
        minimumRunningAirborneDurationSeconds: 0.015,
      },
    };
    const grounded = {
      ...candidate,
      metrics: {
        ...candidate.metrics,
        peakSpeedAirbornePhaseCount: 0,
        minimumPeakSpeedPhaseMaximumAirborneDurationSeconds: 0,
      },
    };
    const runningViolations = diagnosticGates(
      runningObjective,
      grounded as any,
      grounded as any,
    ).filter((gate) => gate.enforced && !gate.passed);
    expect(runningViolations.map((gate) => gate.id)).toContain(
      "running-airborne-phase-count",
    );
    expect(runningViolations.map((gate) => gate.id)).toContain(
      "running-airborne-duration",
    );
  });

  test("candidate selection prioritizes reaching the feasible gate tier", () => {
    expect(candidateSelection([], -1.2, 6)).toEqual({ verdict: "KEEP", selectionReason: "fewer-gate-violations" });
    expect(candidateSelection([], 0.1, 0)).toEqual({ verdict: "KEEP", selectionReason: "score-improvement-within-feasibility-tier" });
    expect(candidateSelection([], -0.1, 0).verdict).toBe("REVERT");
    expect(candidateSelection(["braking failed"], 10, 6).verdict).toBe("REVERT");
  });

  test("agent research proposals cannot escape declared values or bounds", async () => {
    const project = resolve(root, "examples/quadruped"); const research = await loadResearch(project, "support-controller"); const controller = await loadController(project, research.controller);
    expect(() => validateResearchProposal(research, controller.definition, { strategy: "escape", hypothesis: "edit hidden gain", expectedEffect: "unsafe", values: { "/config/frequencyHz": 2 } })).toThrow("not editable");
    expect(() => validateResearchProposal(research, controller.definition, { strategy: "out-of-bounds", hypothesis: "too stiff", expectedEffect: "unsafe", values: { "/config/kp": 100 } })).toThrow("outside");
  });

  test("builtin research does not restart tried coordinates after a KEEP", async () => {
    const project = resolve(root, "examples/quadruped");
    const research = await loadResearch(project, "solo12-command-crawl");
    const controller = await loadController(project, research.controller);
    const seenCoordinateValues = new Set([
      researchCoordinateValueKey("/config/hipAmplitudeRad", 0.13),
      researchCoordinateValueKey("/config/hipAmplitudeRad", 0.09),
    ]);
    expect(builtinResearchProposal(
      research,
      controller.definition,
      new Set(),
      seenCoordinateValues,
    )).toMatchObject({
      values: { "/config/reverseHipAmplitudeRad": 0.275 },
    });
  });

  test("research preserves passing gates and orders infeasible candidates by severity", () => {
    const result = (drift: number, score: number) => ({ aggregateScore: score, cases: [{ case: { id: "compound", gating: true }, metrics: { survivalRate: 1, targetDistance: 1, forwardProgress: 0.4, lateralDrift: drift, planarVelocityTrackingError: 0, yawRateTrackingError: 0 }, score: { total: score } }] });
    const objective = { gates: { minimumSurvivalRate: 0.8, minimumForwardProgress: 0.25, minimumSignedForwardProgress: -1_000_000, maximumBackwardDisplacement: 1_000_000, maximumBackwardPitchRad: 1_000_000, maximumAbsolutePitchRad: 1_000_000, maximumAbsolutePitchRateRadPerSec: 1_000_000, maximumBodyTiltRad: 1_000_000, maximumLateralDrift: 0.2, maximumPlanarVelocityTrackingError: 1, maximumYawRateTrackingError: 1, maximumTransitionTerminalPlanarTrackingError: 1_000_000, maximumTransitionTerminalYawRateTrackingError: 1_000_000, maximumPlanarSettlingTimeSeconds: 1_000_000, maximumPlanarBrakingSettlingTimeSeconds: 1_000_000, maximumYawRateSettlingTimeSeconds: 1_000_000, maximumPlanarOvershootMps: 1_000_000, maximumYawRateOvershootRadPerSec: 1_000_000, maximumUnsettledPlanarTransitions: 1_000_000, maximumUnsettledYawRateTransitions: 1_000_000, maximumRegression: 20 } };
    expect(researchGateReasons(objective as any, result(0.4, 50) as any, result(0.8, 55) as any, result(0.7, 56) as any)).toEqual([]);
    expect(researchDecision(objective as any, result(0.4, 50) as any, result(0.8, 55) as any, result(0.7, 54) as any, 0.01)).toMatchObject({ verdict: "KEEP", severityImproved: true, selectionReason: "lower-gate-violation-severity" });
    expect(researchGateReasons(objective as any, result(0.4, 50) as any, result(0.1, 55) as any, result(0.3, 56) as any)).toEqual(["compound: lateral-drift regressed from passing to failing"]);
    const feasibility = researchDecision(objective as any, result(0.4, 50) as any, result(0.4, 60) as any, result(0.1, 57) as any, 0.01);
    expect(feasibility).toMatchObject({ verdict: "KEEP", previousViolationCount: 1, candidateViolationCount: 0, feasibilityImproved: true, scoreImproved: false, selectionReason: "fewer-gate-violations" });
    expect(researchDecision(objective as any, result(0.4, 50) as any, result(0.1, 60) as any, result(0.1, 57) as any, 0.01).verdict).toBe("REVERT");
  });

  test("research Judge aligns cached screening evidence by case id, not array order", () => {
    const objective = {
      gates: {
        minimumSurvivalRate: 0.8,
        minimumForwardProgress: 0,
        minimumSignedForwardProgress: -1_000_000,
        maximumBackwardDisplacement: 1_000_000,
        maximumBackwardPitchRad: 1_000_000,
        maximumAbsolutePitchRad: 1_000_000,
        maximumAbsolutePitchRateRadPerSec: 1_000_000,
        maximumBodyTiltRad: 1_000_000,
        maximumLateralDrift: 0.2,
        maximumPlanarVelocityTrackingError: 1,
        maximumYawRateTrackingError: 1,
        maximumTransitionTerminalPlanarTrackingError: 1_000_000,
        maximumTransitionTerminalYawRateTrackingError: 1_000_000,
        maximumPlanarSettlingTimeSeconds: 1_000_000,
        maximumPlanarBrakingSettlingTimeSeconds: 1_000_000,
        maximumYawRateSettlingTimeSeconds: 1_000_000,
        maximumPlanarOvershootMps: 1_000_000,
        maximumYawRateOvershootRadPerSec: 1_000_000,
        maximumUnsettledPlanarTransitions: 1_000_000,
        maximumUnsettledYawRateTransitions: 1_000_000,
        maximumRegression: 20,
      },
    };
    const item = (id: string, drift: number, score: number) => ({
      case: { id, gating: true },
      metrics: {
        survivalRate: 1,
        targetDistance: 0,
        forwardProgress: 0,
        lateralDrift: drift,
        planarVelocityTrackingError: 0,
        yawRateTrackingError: 0,
      },
      score: { total: score },
    });
    const evaluation = (
      cases: ReturnType<typeof item>[],
      aggregateScore: number,
    ) => ({ aggregateScore, cases });
    const baseline = evaluation(
      [item("loaded", 0.4, 50), item("lateral", 0.1, 50)],
      50,
    );
    const previous = evaluation(
      [item("lateral", 0.1, 50), item("loaded", 0.4, 50)],
      50,
    );
    const candidate = evaluation(
      [item("loaded", 0.4, 51), item("lateral", 0.1, 51)],
      51,
    );
    expect(researchGateReasons(
      objective as any,
      baseline as any,
      previous as any,
      candidate as any,
    )).toEqual([]);
    expect(researchDecision(
      objective as any,
      baseline as any,
      previous as any,
      candidate as any,
      0.01,
    )).toMatchObject({
      verdict: "KEEP",
      previousViolationCount: 1,
      candidateViolationCount: 1,
      selectionReason: "score-improvement-within-feasibility-tier",
    });
  });

  test("research cannot trade protected failing capability for secondary quality", async () => {
    const objective = await loadObjective(
      resolve(root, "examples/quadruped"),
      "solo12-command-foundation",
    );
    const result = (progress: number, score: number) => ({
      aggregateScore: score,
      cases: [{
        case: { id: "tour", gating: true },
        metrics: {
          survivalRate: 1,
          targetDistance: 0,
          forwardProgress: 0,
          commandedPlanarPhaseCount: 1,
          commandedYawPhaseCount: 0,
          stopPhaseCount: 0,
          minimumCommandedPlanarProgress: progress,
          minimumCommandedPlanarPathEfficiency: 0.2,
          maximumCommandedPlanarCrossTrackM: 0,
          backwardDisplacement: 0,
          maximumBackwardPitchRad: 0,
          maximumAbsolutePitchRad: 0,
          maximumAbsolutePitchRateRadPerSec: 0,
          maximumBodyTiltRad: 0,
          lateralDrift: 0,
          maximumPlanarDisplacementM: 0,
          planarVelocityTrackingError: 0,
          yawRateTrackingError: 0,
          maximumTransitionTerminalPlanarTrackingError: 0,
          maximumTransitionTerminalYawRateTrackingError: 0,
          maximumPlanarSettlingTimeSeconds: 0,
          maximumPlanarBrakingSettlingTimeSeconds: 0,
          maximumYawRateSettlingTimeSeconds: 0,
          maximumPlanarOvershootMps: 0,
          maximumYawRateOvershootRadPerSec: 0,
          unsettledPlanarTransitionCount: 0,
          unsettledYawRateTransitionCount: 0,
          meanJointJerkRadPerSec3: 0,
          meanBodyAngularJerkRadPerSec3: 0,
          meanActionSlewRatePerSec: 0,
          actuatorSaturationRate: 0,
          meanFootSlipSpeedMps: 0,
          peakFootContactImpactNPerSec: 0,
          minimumJointLimitMarginRad: 1,
          peakActuator: 0,
          disallowedCollisionSteps: 0,
          steps: 100,
        },
        score: { total: score },
        resultHash: "a".repeat(64),
      }],
    });
    const previous = result(0.065, 100);
    const regressed = researchDecision(
      objective,
      previous as any,
      previous as any,
      result(0.059, 200) as any,
      0.01,
    );
    expect(regressed).toMatchObject({
      verdict: "REVERT",
      protectedGateImproved: false,
      selectionReason: "gate-regression",
    });
    expect(regressed.gateReasons[0]).toContain(
      "protected commanded-planar-progress violation severity regressed",
    );
    expect(researchDecision(
      objective,
      previous as any,
      previous as any,
      result(0.07, 90) as any,
      0.01,
    )).toMatchObject({
      verdict: "KEEP",
      protectedGateImproved: true,
      selectionReason: "protected-gate-improvement",
    });
  });

  test("Development Lab promotion trusts its locked lexicographic Judge and exact evidence", () => {
    const decision = {
      verdict: "KEEP" as const,
      gateReasons: [],
      previousViolationCount: 44,
      candidateViolationCount: 43,
      previousViolationSeverity: 186,
      candidateViolationSeverity: 182,
      feasibilityImproved: true,
      severityImproved: false,
      protectedGateImproved: false,
      previousProtectedViolationCount: 0,
      candidateProtectedViolationCount: 0,
      previousProtectedViolationSeverity: 0,
      candidateProtectedViolationSeverity: 0,
      scoreImproved: false,
      selectionReason: "fewer-gate-violations" as const,
    };
    expect(() => assertDevelopmentPromotionEvidence({
      decision,
      expectedBenchmarkLockHash: "a".repeat(64),
      actualBenchmarkLockHash: "a".repeat(64),
      expectedResultHashes: ["b".repeat(64)],
      actualResultHashes: ["b".repeat(64)],
    })).not.toThrow();
    expect(() => assertDevelopmentPromotionEvidence({
      decision,
      expectedBenchmarkLockHash: "a".repeat(64),
      actualBenchmarkLockHash: "a".repeat(64),
      expectedResultHashes: ["b".repeat(64)],
      actualResultHashes: ["c".repeat(64)],
    })).toThrow("results differ");
    expect(() => assertDevelopmentPromotionEvidence({
      decision: { ...decision, verdict: "REVERT" },
      expectedBenchmarkLockHash: "a".repeat(64),
      actualBenchmarkLockHash: "a".repeat(64),
      expectedResultHashes: ["b".repeat(64)],
      actualResultHashes: ["b".repeat(64)],
    })).toThrow("Judge to KEEP");
  });

  test("Research Review selects a Judge-named gate case before score magnitude", () => {
    const benchmark = {
      id: "review-benchmark",
      cases: [
        { id: "large-score", task: "walk", scenario: "nominal", seed: 1, weight: 2, gating: true },
        { id: "gate-case", task: "brake", scenario: "delay", seed: 2, weight: 1, gating: true },
      ],
    };
    const evaluation = (scores: number[]) => ({
      aggregateScore: scores.reduce((sum, value) => sum + value, 0) / scores.length,
      cases: benchmark.cases.map((item, index) => ({ case: item, metrics: {}, score: { total: scores[index] }, resultHash: String(index + 1).repeat(64) })),
    });
    const decision = {
      verdict: "REVERT", gateReasons: ["gate-case: lateral-drift regressed from passing to failing"],
      previousViolationCount: 0, candidateViolationCount: 1, previousViolationSeverity: 0, candidateViolationSeverity: 1,
      feasibilityImproved: false, severityImproved: false, scoreImproved: true, selectionReason: "gate-regression",
    };
    const gateSelected = selectResearchReviewCase(benchmark as any, evaluation([10, 10]) as any, evaluation([20, 11]) as any, decision as any);
    expect(gateSelected).toMatchObject({
      definition: { id: "gate-case" },
      selectionPolicy: "first-primary-gate-regression",
      candidateScoreDelta: 1,
    });
    const scoreSelected = selectResearchReviewCase(benchmark as any, evaluation([10, 10]) as any, evaluation([20, 11]) as any, { ...decision, gateReasons: [], selectionReason: "score-improvement-within-feasibility-tier", verdict: "KEEP" } as any);
    expect(scoreSelected).toMatchObject({
      definition: { id: "large-score" },
      selectionPolicy: "largest-absolute-weighted-score-delta",
      weightedScoreDelta: 20,
    });
    const screenedCandidate = evaluation([20, 11]) as any;
    screenedCandidate.cases = [screenedCandidate.cases[1]];
    const screenedSelected = selectResearchReviewCase(
      benchmark as any,
      evaluation([10, 10]) as any,
      screenedCandidate,
      decision as any,
    );
    expect(screenedSelected).toMatchObject({
      definition: { id: "gate-case" },
      selectionPolicy: "first-primary-gate-regression",
      candidateScoreDelta: 1,
    });
    expect(researchReviewEvaluationCases({
      primary: null,
      previousPrimary: null,
      screening: {
        previous: evaluation([10, 10]),
        candidate: screenedCandidate,
      },
    }, "gate-case")).toMatchObject({
      accepted: { resultHash: "2".repeat(64), score: { total: 10 } },
      candidate: { resultHash: "2".repeat(64), score: { total: 11 } },
    });
  });

  test("training proposals are confined and preserve integer parameters", async () => {
    const project = resolve(root, "examples/quadruped"); const research = await loadTrainingResearch(project, "residual-policy"); const training = await loadTraining(project, research.training);
    expect(() => validateTrainingProposal(research, training, { strategy: "escape", hypothesis: "change task", expectedEffect: "unsafe", values: { "/gamma": 0.8 } })).toThrow("not editable");
    expect(() => validateTrainingProposal(research, training, { strategy: "fractional-steps", hypothesis: "fractional budget", expectedEffect: "invalid", values: { "/totalSteps": 3072.5 } })).toThrow("integer");
  });

  test("Research Lab V2 exposes one source-governed policy lane", async () => {
    const project = resolve(root, "examples/quadruped"); const lab = await loadResearchLab(project, "upright-residual-policy");
    expect(lab.execution).toEqual({ kind: "policy", training: "upright-residual-locomotion", controller: "upright-residual-gait", seed: 42 });
    expect(lab.regressions).toEqual(["extreme-traction", "spatial-generalization", "command-tracking", "command-transitions"]);
    expect(researchPathIsEditable("trainers/upright-residual-ppo/model.py", lab.editable.paths)).toBe(true);
    expect(researchPathIsEditable("benchmarks/upright-locomotion.benchmark.json", lab.editable.paths)).toBe(false);
    expect(() => assertResearchLabEditableChanges(lab, ["training/upright-residual-locomotion.training.json"])).not.toThrow();
    expect(() => assertResearchLabEditableChanges(lab, ["training/upright-residual-locomotion.training.json", "objectives/upright-locomotion.objective.json"])).toThrow("outside the declared source closure");
    expect(() => assertResearchLabEditableChanges(lab, [])).toThrow("no source changes");
    const inspect = invoke(["research", "inspect", "examples/quadruped", "--lab", lab.id, "--json"]); const envelope = JSON.parse(inspect.stdout);
    expect(inspect.code).toBe(0); expect(envelope.data.lab.version).toBe(2); expect(envelope.data.benchmarkLockHash).toHaveLength(64);
  });

  test("Controller Research rejects edits outside its executable package and Assembly closure", async () => {
    const project = resolve(root, "examples/quadruped");
    const lab = await loadResearchLab(project, "solo12-running-recovery-priority-wbc");
    expect(() => assertControllerResearchExecutionChanges(
      lab,
      ["robots/solo12-informed/model.xml"],
      [
        "controllers/solo12-running-analytic/trajectory_trot.py",
        "controllers/solo12-running-analytic/controller.py",
      ],
    )).not.toThrow();
    expect(() => assertControllerResearchExecutionChanges(
      lab,
      ["robots/solo12-informed/model.xml"],
      [
        "controllers/solo12-running-analytic/trajectory_trot.py",
        "controllers/solo12-command-crawl/controller.py",
      ],
    )).toThrow("outside the executable Controller/Assembly source closure");
    expect(() => assertControllerResearchExecutionChanges(
      lab,
      ["robots/solo12-informed/model.xml"],
      ["robots/solo12-informed/model.xml"],
    )).not.toThrow();
  });

  test("Research Revisions freeze complete executable packages and command crashes stop the Session", async () => {
    const project = await mkdtemp(
      join(tmpdir(), "mujica-revision-closure-"),
    );
    try {
      await mkdir(
        join(project, "controllers/example/nested"),
        { recursive: true },
      );
      await mkdir(join(project, "runs/ignored"), { recursive: true });
      await Promise.all([
        writeFile(
          join(project, "controllers/example/controller.json"),
          "{}\n",
        ),
        writeFile(
          join(project, "controllers/example/controller.py"),
          "def create_controller(): pass\n",
        ),
        writeFile(
          join(project, "controllers/example/nested/helper.py"),
          "VALUE = 1\n",
        ),
        writeFile(join(project, "runs/ignored/result.json"), "{}\n"),
      ]);
      expect(
        await revisionPackageSourceClosure(
          project,
          "controllers/example",
        ),
      ).toEqual([
        "controllers/example/controller.json",
        "controllers/example/controller.py",
        "controllers/example/nested/helper.py",
      ]);
      expect(shouldStopResearchAfterCrash(null)).toBe(true);
      expect(shouldStopResearchAfterCrash({
        strategy: "candidate-runtime-crash",
        hypothesis: "The candidate may expose a bounded runtime defect.",
        expectedEffect: "The next Agent turn can use this failure.",
      })).toBe(false);
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  });

  test("Research Lab exposes proposal syntax and reject-only screening before full Judge authority", async () => {
    const lab = await loadResearchLab(
      resolve(root, "examples/quadruped"),
      "solo12-command-controller",
    );
    expect(lab.screening).toEqual({
      cases: ["stand", "forward", "tour"],
      policy: "reject-on-gate-regression",
    });
    expect(researchLabProposalContract).toMatchObject({
      additionalProperties: false,
      required: ["strategy", "hypothesis", "expectedEffect"],
      properties: {
        strategy: { pattern: "^[a-z0-9][a-z0-9._-]*$" },
      },
    });
  });

  test("reject-only screening evaluates declared cases in order and stops on the first regression", async () => {
    const invoked: string[] = [];
    const result = await runRejectOnlyScreeningSequence(
      ["stand", "forward", "tour", "lateral"],
      async (caseId) => {
        invoked.push(caseId);
        return { caseId, regressed: caseId === "tour" };
      },
      (evidence) => evidence.some((item) => item.regressed),
    );
    expect(invoked).toEqual(["stand", "forward", "tour"]);
    expect(result).toEqual({
      evidence: [
        { caseId: "stand", regressed: false },
        { caseId: "forward", regressed: false },
        { caseId: "tour", regressed: true },
      ],
      evaluatedCases: ["stand", "forward", "tour"],
      shortCircuited: true,
    });
  });

  test("strict screening rejects a partial protected-gate improvement that remains failing", () => {
    const partialImprovement = {
      verdict: "KEEP",
      gateReasons: [],
      candidateProtectedViolationCount: 1,
      selectionReason: "protected-gate-improvement",
    } as unknown as Parameters<typeof enforceResearchScreeningPolicy>[1];
    expect(enforceResearchScreeningPolicy(
      "reject-on-gate-regression",
      partialImprovement,
    )).toBe(partialImprovement);
    expect(enforceResearchScreeningPolicy(
      "reject-on-gate-regression-or-protected-failure",
      partialImprovement,
    )).toMatchObject({
      verdict: "REVERT",
      selectionReason: "gate-regression",
      gateReasons: [
        "screening: 1 protected capability gate(s) remain failing",
      ],
      candidateProtectedViolationCount: 1,
    });
  });

  test("Research Lab carries compact deterministic history across Sessions", async () => {
    const project = await mkdtemp(join(tmpdir(), "mujica-research-history-"));
    const researchId = "history-lab"; const sessionsRoot = join(project, "research-runs", researchId, "sessions");
    const labHash = "a".repeat(64); const programHash = "b".repeat(64); const benchmarkLockHash = "c".repeat(64);
    const writeSession = async (options: { id: string; startedAt: string; experimentId: string; verdict: "KEEP" | "REVERT" | "CRASH"; lockHash: string }) => {
      const root = join(sessionsRoot, options.id); const experimentRoot = join(root, "experiments", options.experimentId);
      await mkdir(experimentRoot, { recursive: true });
      await writeFile(join(root, "manifest.json"), JSON.stringify({
        version: 4, id: options.id, researchId, labHash, programHash, benchmarkLockHash: options.lockHash,
        startedAt: options.startedAt, experiments: [options.experimentId], completed: true,
      }));
      await writeFile(join(experimentRoot, "manifest.json"), JSON.stringify({
        version: 4, id: options.experimentId, sequence: 1, sessionId: options.id, researchId, labHash, programHash,
        benchmarkLockHash: options.lockHash, proposal: { strategy: `strategy-${options.id}`, hypothesis: "bounded hypothesis", expectedEffect: "bounded effect" },
        score: 12.5, delta: -0.25, verdict: options.verdict,
        decision: { selectionReason: "gate-regression", gateReasons: ["mission: recovery failed"], previousViolationCount: 1, candidateViolationCount: 2, previousViolationSeverity: 3, candidateViolationSeverity: 4 },
        policyId: null, revisionId: null, completed: true,
      }));
    };
    try {
      await writeSession({ id: "session-z", startedAt: "2026-07-25T02:00:00.000Z", experimentId: "001-later", verdict: "CRASH", lockHash: "d".repeat(64) });
      await writeSession({ id: "session-a", startedAt: "2026-07-25T01:00:00.000Z", experimentId: "001-earlier", verdict: "REVERT", lockHash: benchmarkLockHash });
      await mkdir(join(sessionsRoot, "session-corrupt"), { recursive: true });
      await writeFile(join(sessionsRoot, "session-corrupt", "manifest.json"), "{broken");
      const history = await loadResearchLabHistory({ projectRoot: project, researchId, labHash, programHash, benchmarkLockHash });
      expect(history.map((item) => item.experimentId)).toEqual(["001-earlier", "001-later"]);
      expect(history[0]).toMatchObject({
        source: "prior-session",
        binding: { sameLab: true, sameProgram: true, sameBenchmarkLock: true },
        proposal: { strategy: "strategy-session-a" },
        verdict: "REVERT",
      });
      expect(history[1]?.binding.sameBenchmarkLock).toBe(false);
      expect((await loadResearchLabHistory({ projectRoot: project, researchId, labHash, programHash, benchmarkLockHash, limit: 1 }))
        .map((item) => item.experimentId)).toEqual(["001-later"]);
      await expect(loadResearchLabHistory({ projectRoot: project, researchId, labHash, programHash, benchmarkLockHash, limit: 33 }))
        .rejects.toThrow();
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  });

  test("Research Lab reuses deterministic Training evidence without treating volatile paths as identity", () => {
    const stable = { trainingRunId: "training-fixed", policyId: "policy-fixed", modelHash: "a".repeat(64), trainingMetrics: { totalSteps: 4096, episodes: 16 } };
    expect(trainingRunStableResultIdentity({ ...stable, policyPath: "/tmp/workspace-a/policies/policy-fixed", elapsedSeconds: 1.2 }))
      .toEqual(trainingRunStableResultIdentity({ ...stable, policyPath: "/tmp/workspace-b/policies/policy-fixed", elapsedSeconds: 9.8 }));
    expect(trainingRunStableResultIdentity({ ...stable, modelHash: "b".repeat(64) }))
      .not.toEqual(trainingRunStableResultIdentity(stable));
  });

  test("a frozen program-prior residual Policy runs without mutable Controller source", () => {
    const result = invoke(["simulate", "examples/quadruped", "--assembly", "command-conditioned-history-3dof", "--controller", "upright-residual-gait", "--task", "forward-walk", "--scenario", "nominal", "--objective", "upright-locomotion", "--seed", "1802", "--json"]);
    const envelope = JSON.parse(result.stdout); expect(result.code).toBe(0);
    expect(envelope.data.metrics.survivalRate).toBe(1); expect(envelope.data.metrics.maximumAbsolutePitchRad).toBeLessThan(0.2);
    expect(envelope.data.metrics.forwardProgress).toBeGreaterThan(0.3);
  }, 10_000);

  test("simulate, evaluate, and diagnose fill project defaults and fail closed once", async () => {
    const writeFixture = async (defaults: Record<string, string> | null) => {
      const project = await mkdtemp(join(tmpdir(), "mujica-cli-defaults-"));
      const manifest: Record<string, unknown> = {
        version: 1,
        id: "cli-defaults",
        name: "CLI defaults fixture",
        charter: "development-charter.json",
        morphology: "morphology.json",
        artifactLock: "mujica-artifacts.json",
        inception: {
          kind: "demo-fixture",
          purpose: "cli-defaults",
          promotionGate: "prior-art-study-required",
        },
      };
      if (defaults) manifest.defaults = defaults;
      await writeFile(join(project, "mujica.json"), `${JSON.stringify(manifest, null, 2)}\n`);
      await writeFile(join(project, "morphology.json"), `${JSON.stringify({
        version: 1,
        project: "cli-defaults",
        class: "other",
        baseBody: "base",
        limbCount: 0,
        contactPoints: [],
      }, null, 2)}\n`);
      return project;
    };
    const failureMessage = (result: ReturnType<typeof invoke>) => {
      const text = result.stderr || result.stdout;
      const start = text.indexOf("{");
      const payload = start >= 0 ? text.slice(start) : text;
      try {
        return JSON.parse(payload).error.message as string;
      } catch {
        return text;
      }
    };
    const defaults = {
      assembly: "default-assembly",
      controller: "default-controller",
      task: "default-task",
      scenario: "default-scenario",
      objective: "default-objective",
      benchmark: "default-benchmark",
    };
    const withDefaults = await writeFixture(defaults);
    const withoutDefaults = await writeFixture(null);
    const blankDefaults = await writeFixture({
      assembly: "",
      controller: "",
      task: "",
      scenario: "",
      objective: "",
      benchmark: "",
    });
    try {
      const simulated = invoke(["simulate", withDefaults, "--json"]);
      const simulatedMessage = failureMessage(simulated);
      expect(simulatedMessage).not.toContain("Missing required --assembly");
      expect(simulatedMessage).not.toContain("Missing required --controller");
      expect(simulatedMessage).not.toContain("Missing required --task");
      expect(simulatedMessage).not.toContain("Missing required --scenario");
      expect(simulatedMessage).toContain("assemblies/default-assembly.robot.json");

      const overridden = invoke(["simulate", withDefaults, "--assembly", "override-assembly", "--json"]);
      const overriddenMessage = failureMessage(overridden);
      expect(overriddenMessage).not.toContain("Missing required");
      expect(overriddenMessage).toContain("assemblies/override-assembly.robot.json");
      expect(overriddenMessage).not.toContain("assemblies/default-assembly.robot.json");

      const missingSimulate = invoke(["simulate", withoutDefaults, "--json"]);
      expect(missingSimulate.code).toBe(1);
      expect(failureMessage(missingSimulate)).toBe(
        "Missing required --assembly, --controller, --task, --scenario",
      );
      const blankSimulate = invoke(["simulate", blankDefaults, "--json"]);
      expect(blankSimulate.code).toBe(1);
      expect(failureMessage(blankSimulate)).toBe(
        "Missing required --assembly, --controller, --task, --scenario",
      );

      for (const command of ["evaluate", "diagnose"] as const) {
        const filled = invoke([command, withDefaults, "--json"]);
        const filledMessage = failureMessage(filled);
        expect(filledMessage).not.toContain("Missing required --assembly");
        expect(filledMessage).not.toContain("Missing required --controller");
        expect(filledMessage).not.toContain("Missing required --benchmark");
        expect(filledMessage).toContain("benchmarks/default-benchmark.benchmark.json");

        const overrideBenchmark = invoke([command, withDefaults, "--benchmark", "override-benchmark", "--json"]);
        const overrideMessage = failureMessage(overrideBenchmark);
        expect(overrideMessage).not.toContain("Missing required");
        expect(overrideMessage).toContain("benchmarks/override-benchmark.benchmark.json");
        expect(overrideMessage).not.toContain("benchmarks/default-benchmark.benchmark.json");

        const missing = invoke([command, withoutDefaults, "--json"]);
        expect(missing.code).toBe(1);
        expect(failureMessage(missing)).toBe(
          "Missing required --assembly, --controller, --benchmark",
        );
      }
    } finally {
      await Promise.all([
        rm(withDefaults, { recursive: true, force: true }),
        rm(withoutDefaults, { recursive: true, force: true }),
        rm(blankDefaults, { recursive: true, force: true }),
      ]);
    }
  });

  test("promoted policies and Policy Revisions expose runtime provenance", async () => {
    const revisionsResult = invoke(["policy-revisions", "examples/quadruped", "--json"]); const revisionsEnvelope = JSON.parse(revisionsResult.stdout); expect(revisionsResult.code).toBe(0); expect(revisionsEnvelope.data.revisions.length).toBeGreaterThan(0);
    const revisions = revisionsEnvelope.data.revisions.sort((a: { appliedAt: string }, b: { appliedAt: string }) => a.appliedAt.localeCompare(b.appliedAt));
    const head = revisions.filter((item: { kind: string }) => item.kind === "policy-optimization").at(-1); expect(head.kind).toBe("policy-optimization");
    const motionRevision = revisions.find((item: { researchId?: string }) => item.researchId === "motion-quality-residual-policy"); expect(motionRevision.policyId).toBe("motion-quality-residual-locomotion-478335c4ce7fee99");
    const historyRevision = revisions.find((item: { researchId?: string }) => item.researchId === "capture-calibrated-history-policy"); expect(historyRevision).toMatchObject({ policyId: "capture-calibrated-history-residual-locomotion-30d743e004fc844d", selectionReason: "fewer-gate-violations" });
    const inspectResult = invoke(["policy", "inspect", "examples/quadruped", "--policy", head.policyId, "--json"]); const policy = JSON.parse(inspectResult.stdout); expect(inspectResult.code).toBe(0); expect(policy.data.manifest.runtimeVersion).toBe("0.2.0"); expect(policy.data.manifest.runtimeSourceHash).toHaveLength(64);
    expect(policy.data.architecture.actionTransform.residualScale).toBe(0.5);
    const revisionResult = invoke(["policy-revision", "inspect", "examples/quadruped", "--revision", head.id, "--json"]); const revision = JSON.parse(revisionResult.stdout); expect(revisionResult.code).toBe(0); expect(revision.data.evaluation.candidate.cases[0].score.terms.trainingSteps).toBe(-0.04096);
  });
});
