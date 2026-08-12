import { describe, expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { assessProjectInception, assertCommandEvidenceDiscriminating, assertPortableClosure, authorityProfileSchema, calibrationSchema, canonicalPlantXml, compareAssemblies, compileAssembly, controllerSchema, controllerSourceIdentity, developmentReviewSchema, developmentWorkOrderSchema, domainProfileSchema, driverPackageSchema, hardwareCaptureAuthorizationSchema, hardwareCapturePlanSchema, hardwareTargetSchema, hashJson, humanObservationDraftSchema, inspectPortableClosure, loadAuthorityProfile, loadBenchmark, loadCalibration, loadCandidate, loadComponent, loadController, loadDomainProfile, loadDriverPackage, loadHardwareCapturePlan, loadHardwareTarget, loadObjective, loadResearch, loadResearchLab, loadTask, loadTraining, loadTrainingResearch, objectiveSchema, portableArtifactLockSchema, programControllerInterfaceIssues, projectInceptionStudySchema, researchBriefSchema, researchProposalSchema, researchReviewSchema, scenarioSchema, sha256, taskSchema, trainingSchema, validateProject, verifyCandidateChanges } from "./index";

const project = resolve(import.meta.dir, "../../../examples/quadruped");

describe("Robot Assembly compiler", () => {
  test("portable Artifact locks expose clean-clone execution closure", async () => {
    for (const fixture of ["hexapod", "quadruped"]) {
      const inspection = await inspectPortableClosure(resolve(import.meta.dir, `../../../examples/${fixture}`));
      expect(inspection.portable).toBe(true);
      expect(inspection.counts.missing).toBe(0);
      expect(inspection.counts["integrity-failed"]).toBe(0);
      expect(inspection.counts.undeclared).toBe(0);
      expect(() => assertPortableClosure(inspection, "portable")).not.toThrow();
    }
    expect(() => portableArtifactLockSchema.parse({
      version: 1,
      kind: "mujica-portable-artifact-lock",
      project: "fixture",
      archives: [],
      artifacts: [{
        kind: "policy",
        id: "policy-a",
        path: "policies/policy-a",
        hash: "0".repeat(64),
        source: { kind: "archive", archive: "missing-archive" },
      }],
    })).toThrow("unknown archive 'missing-archive'");
  });

  test("Project inception is a source- and license-qualified executable gate", async () => {
    const inception = await assessProjectInception(project);
    expect(inception).toMatchObject({
      status: "RESEARCH_COMPLETE",
      mode: "robot-development",
      study: {
        project: "quadruped",
        decision: {
          route: "adapt",
          selectedSources: [
            "odri-solo12-hardware",
            "odri-solo12-model",
            "mujoco-menagerie-go2",
          ],
          assetReuse: { authorized: false, attributionRecords: [] },
          humanReviewRequired: true,
        },
      },
    });
    if (inception.status !== "RESEARCH_COMPLETE") throw new Error("expected research-complete inception");
    expect(inception.study.sources).toHaveLength(7);
    expect(inception.study.inspection.repositories).toHaveLength(7);
    expect(inception.study.discovery.tracks.map((track) => track.id)).toEqual([
      "open-physical-architecture",
      "mujoco-first-simulation",
      "fall-recovery-precedent",
      "whole-system-integration",
      "reuse-boundary",
    ]);
    expect(inception.study.discovery.refreshTriggers).toContain("structural-failure");
    expect(inception.study.supplementalEvidence.map((item) => item.id)).toContain(
      "anymal-robust-recovery",
    );
    expect(inception.studyHash).toBe(hashJson(inception.study));
    expect(() => projectInceptionStudySchema.parse({
      ...inception.study,
      decision: {
        ...inception.study.decision,
        route: "fork",
        selectedSources: ["undeclared-robot"],
      },
    })).toThrow("selected source 'undeclared-robot' is not declared");
    expect(() => projectInceptionStudySchema.parse({
      ...inception.study,
      decision: {
        ...inception.study.decision,
        assetReuse: { authorized: true, attributionRecords: [] },
      },
    })).toThrow("authorized asset reuse requires at least one attribution record");
    expect(() => projectInceptionStudySchema.parse({
      ...inception.study,
      discovery: {
        ...inception.study.discovery,
        tracks: inception.study.discovery.tracks.map((track, index) => index === 0
          ? { ...track, evidence: [track.evidence[0], "imaginary-robot"] }
          : track),
      },
    })).toThrow("references undeclared evidence 'imaginary-robot'");
  });

  test("Authority Profiles keep supervisor state outside the Policy observation ABI", async () => {
    const profile = await loadAuthorityProfile(
      project,
      "runtime-deadline-closed-recovery",
    );
    expect(profile.policy).toBe("articulated-inverted-escape-7165992fb1a9b8bc");
    expect(profile.residualGate.requiredRuntimeState).toEqual({
      recoveryDeadlineExpired: 0,
    });
    expect(profile.residualGate.requiredObservation).not.toHaveProperty(
      "recovery-deadline-expired",
    );
    expect(() => authorityProfileSchema.parse({
      ...profile,
      residualGate: {
        ...profile.residualGate,
        requiredRuntimeState: { recoveryDeadlineExpired: Number.NaN },
      },
    })).toThrow();
    expect(authorityProfileSchema.parse({
      ...profile,
      residualGate: {
        ...profile.residualGate,
        additionalRoutes: [{
          allowedModes: ["locomotion"],
          minimumTelemetry: {
            absoluteLateralVelocityMps: 0.25,
            absoluteRollRateRadPerSec: 1.5,
            modeDwellSeconds: 1,
          },
        }],
      },
    }).residualGate.additionalRoutes).toHaveLength(1);
    expect(() => authorityProfileSchema.parse({
      ...profile,
      residualGate: {
        ...profile.residualGate,
        additionalRoutes: [{ allowedModes: [] }],
      },
    })).toThrow();
  });

  test("Development Reviews and Work Orders preserve typed requirement-to-lane evidence", async () => {
    const reviewPointer = JSON.parse(await readFile(join(project, "development-reviews/current.json"), "utf8"));
    const review = developmentReviewSchema.parse(JSON.parse(await readFile(join(project, "development-reviews", reviewPointer.id, "review.json"), "utf8")));
    const workPointer = JSON.parse(await readFile(join(project, "development-work-orders/current.json"), "utf8"));
    const workOrder = developmentWorkOrderSchema.parse(JSON.parse(await readFile(join(project, "development-work-orders", workPointer.id, "work-order.json"), "utf8")));
    expect(review.subject).toMatchObject({
      assembly: "solo12-informed",
      controller: "solo12-running-analytic",
    });
    expect(review.summary).toMatchObject({
      status: "DEVELOPMENT_REQUIRED",
      passedStages: 2,
      violationCount: 38,
      worstCase: {
        benchmark: "solo12-support-phase-impact-robustness",
        case: "slippery-tilted-support-phase",
      },
    });
    expect(review.stages.find((stage) => stage.id === "source-grounded-standing")).toMatchObject({
      observedStatus: "PASS",
    });
    expect(review.stages.find((stage) => stage.id === "source-grounded-locomotion")).toMatchObject({
      observedStatus: "FAIL",
    });
    expect(review.stages.find((stage) => stage.id === "command-foundation")).toMatchObject({
      observedStatus: "FAIL",
    });
    expect(review.stages.find((stage) => stage.id === "transition-quality")).toMatchObject({
      observedStatus: "PASS",
    });
    expect(review.stages.find((stage) => stage.id === "continuous-resilience")).toMatchObject({
      observedStatus: "NOT_EVALUATED",
    });
    expect(review.northStar).toMatchObject({
      stage: "robust-transfer",
      benchmark: "solo12-support-phase-impact-robustness",
      satisfied: false,
      numericalSatisfied: false,
      humanReviewStatus: "REQUIRED",
      stageStatus: "FAIL",
      benchmarkStatus: "FAIL",
    });
    expect(workOrder.review.id).toBe(reviewPointer.id);
    expect(workOrder.status).toBe("PARTIALLY_ROUTED");
    expect(workOrder.blockers).toHaveLength(11);
    expect(workOrder.blockers[0]).toMatchObject({
      benchmark: "solo12-support-phase-impact-robustness",
      case: "slippery-tilted-support-phase",
    });
    expect(workOrder.blockers[0]?.violations.map((violation) => violation.id)).toEqual(expect.arrayContaining([
      "commanded-planar-cross-track",
      "locomotion-deceleration-reduction",
      "running-airborne-phase-count",
      "running-airborne-duration",
    ]));
    expect(workOrder.lanes).toHaveLength(31);
    expect(workOrder.lanes.find((lane) =>
      lane.id === "controller-code-solo12-running-impact-touchdown"
    )).toMatchObject({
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
        policy: "reject-on-gate-regression",
        promotionAuthority: false,
      },
    });
    expect(workOrder.lanes.find((lane) =>
      lane.id === "controller-code-solo12-running-flight-transition"
    )).toMatchObject({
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
        policy: "reject-on-gate-regression-or-protected-failure",
        promotionAuthority: false,
      },
    });
    expect(workOrder.uncoveredSurfaces.map((surface) => surface.surface)).toEqual([
      "assembly",
    ]);
    expect(workOrder.inception).toBeNull();
    expect(workOrder.authorityBoundary.experimentDecision).toBe("locked-judge");
  });

  test("component addition evolves the observation ABI without changing actions", async () => {
    const comparison = await compareAssemblies(project, "baseline", "force-sensing");
    expect(comparison.components.added.map((item) => item.componentId)).toEqual(["foot-force-sensor"]);
    expect(comparison.observations.added.map((item) => item.name)).toEqual(["foot-contact-force"]);
    expect(comparison.actions.added).toEqual([]);
    expect(comparison.from.observationContract.size).toBe(33);
    expect(comparison.to.observationContract.size).toBe(37);
    expect(comparison.to.actionContract.size).toBe(8);
    expect(comparison.massDeltaKg).toBeCloseTo(0.08);
    expect(comparison.to.components.find((item) => item.componentId === "foot-force-sensor")?.sensors.map((item) => item.name)).toEqual(["foot-force-fl", "foot-force-fr", "foot-force-rl", "foot-force-rr"]);
  });

  test("self-righting compares an honest topology change under one executable contract", async () => {
    const task = await loadTask(project, "self-right");
    expect(taskSchema.parse(task)).toMatchObject({
      version: 4,
      recoveryTarget: { minimumBaseHeightM: 0.32, maximumBodyTiltRad: 0.35, holdSeconds: 0.5 },
    });
    const comparison = await compareAssemblies(project, "self-righting-rigid-3dof", "self-righting-waist-3dof");
    expect(comparison.base).toMatchObject({
      changed: true,
      from: { id: "quadruped-3dof" },
      to: { id: "quadruped-waist-3dof" },
    });
    expect(comparison.massDeltaKg).toBeCloseTo(0.24);
    expect(comparison.observations.changed.map((item) => [item.from.name, item.from.size, item.to.size])).toEqual([
      ["joint-position", 12, 14],
      ["joint-velocity", 12, 14],
    ]);
    expect(comparison.actions.changed).toHaveLength(1);
    expect(comparison.actions.changed[0]).toMatchObject({ from: { name: "joint-torque", size: 12 }, to: { name: "joint-torque", size: 14 } });
  });

  test("compiled morphology carries contact evidence without assuming four legs", async () => {
    const hexapod = resolve(import.meta.dir, "../../../examples/hexapod");
    const assembly = await compileAssembly(hexapod, "hexapod");
    expect(assembly.morphology).toMatchObject({ class: "legged", limbCount: 6, baseBody: "torso" });
    expect(assembly.morphology.contactPoints.map((point) => point.id)).toEqual([
      "front-left", "front-right", "middle-left", "middle-right", "rear-left", "rear-right",
    ]);
    expect(assembly.observationContract.channels.find((channel) => channel.name === "foot-contact-force")?.size).toBe(6);
    expect(assembly.actionContract.size).toBe(12);
  });

  test("components expose physical and kinematic inventory without changing executable MJCF", async () => {
    const component = await loadComponent(project, "body-imu");
    expect(component.manifest.physical.inertiaDiagonalKgM2).toEqual([0.00001, 0.00001, 0.00001]);
    expect(component.manifest.geometry).toEqual([]); expect(component.manifest.joints).toEqual([]); expect(component.manifest.actuators).toEqual([]);
    expect(component.manifest.sensors.map((item) => item.name)).toEqual(["body-gyro", "body-accelerometer"]);
    const assembly = await compileAssembly(project, "force-sensing-3dof");
    expect(assembly.modelHash).toBe("9690d57de5ea56e19d3c970b2acdda352a69e42a95bbe19797f963b8131ff0ea"); expect(assembly.executionHash).toHaveLength(64);
  });

  test("compiled robot design preserves source evidence and unresolved hypotheses", async () => {
    const assembly = await compileAssembly(project, "solo12-informed");
    expect(assembly.observationContract.size).toBe(52);
    expect(assembly.observationContract.channels.find((channel) =>
      channel.name === "self-collision-margin"
    )).toMatchObject({
      kind: "runtime-state",
      size: 4,
      unit: "m",
    });
    expect(assembly.designProvenance.basis).toBe("adapted");
    expect(assembly.designProvenance.sources.map((source) => source.id)).toEqual([
      "odri-solo12-hardware",
      "odri-solo12-model",
      "mujoco-menagerie-go2",
    ]);
    expect(assembly.designProvenance.assumptions.find((item) =>
      item.id === "torso-collision-envelope")).toMatchObject({
        status: "derived",
        sourceIds: ["odri-solo12-model"],
      });
    expect(assembly.designProvenance.assumptions.find((item) =>
      item.id === "limb-collision-envelope")).toMatchObject({
        status: "derived",
        sourceIds: ["odri-solo12-model"],
      });
  });

  test("plant identity ignores comments and inter-tag layout but preserves MJCF semantics", async () => {
    expect(canonicalPlantXml("<mujoco><!-- runtime only --><worldbody>\n  <body mass=\"1\" />\n</worldbody></mujoco>"))
      .toBe("<mujoco><worldbody><body mass=\"1\" /></worldbody></mujoco>");
    expect(sha256(canonicalPlantXml("<mujoco><body mass=\"1\" /></mujoco>")))
      .not.toBe(sha256(canonicalPlantXml("<mujoco><body mass=\"2\" /></mujoco>")));
    const ordinary = await compileAssembly(project, "force-sensing-3dof");
    const history = await compileAssembly(project, "force-sensing-history-3dof");
    expect(history.modelHash).not.toBe(ordinary.modelHash);
    expect(history.plantHash).toBe(ordinary.plantHash);
    expect(history.plantHash).toHaveLength(64);
  });

  test("typed Component config is resolved into MJCF and appears in semantic diffs", async () => {
    const comparison = await compareAssemblies(project, "filtered-imu-default", "filtered-imu-fast");
    expect(comparison.from.components[0]?.config).toEqual({ cutoffHz: 50 }); expect(comparison.to.components[0]?.config).toEqual({ cutoffHz: 200 });
    expect(comparison.components.changed).toHaveLength(1); expect(comparison.observations.changed).toEqual([]); expect(comparison.actions.changed).toEqual([]);
    expect(await readFile(comparison.from.modelPath, "utf8")).toContain('cutoff="50"'); expect(await readFile(comparison.to.modelPath, "utf8")).toContain('cutoff="200"');
    expect(comparison.from.modelHash).not.toBe(comparison.to.modelHash); expect(comparison.from.executionHash).not.toBe(comparison.to.executionHash);
  });

  test("a mount fragment adds physical geometry at an explicit Base slot", async () => {
    const comparison = await compareAssemblies(project, "baseline", "payload-equipped"); const payload = comparison.components.added[0];
    expect(payload?.componentId).toBe("torso-payload-module"); expect(payload?.mount).toBe("torso-payload"); expect(payload?.geometry).toEqual([{ name: "torso-payload-geom", kind: "box", collision: false }]);
    expect(comparison.massDeltaKg).toBeCloseTo(0.2); expect(comparison.costDelta).toBe(2); expect(comparison.observations.added).toEqual([]); expect(comparison.actions.added).toEqual([]);
    const model = await readFile(comparison.to.modelPath, "utf8"); expect(model).toContain('name="torso-payload-geom"'); expect(model).not.toContain("MUJICA_MOUNT");
  });

  test("Component config fails closed when a value is out of range or unbound", async () => {
    const root = await mkdtemp(join(tmpdir(), "mujica-component-config-"));
    try {
      await mkdir(join(root, "assemblies"), { recursive: true }); await mkdir(join(root, "components"), { recursive: true }); await mkdir(join(root, "robots"), { recursive: true });
      await cp(join(project, "mujica.json"), join(root, "mujica.json")); await cp(join(project, "morphology.json"), join(root, "morphology.json")); await cp(join(project, "robots/quadruped-base"), join(root, "robots/quadruped-base"), { recursive: true }); await cp(join(project, "components/filtered-body-imu"), join(root, "components/filtered-body-imu"), { recursive: true });
      await writeFile(join(root, "assemblies/invalid.robot.json"), JSON.stringify({ version: 1, id: "invalid", name: "Invalid config", base: "quadruped-base", components: [{ id: "body-imu", component: "filtered-body-imu", mount: "torso-sensor", config: { cutoffHz: 1001 } }] }));
      await expect(compileAssembly(root, "invalid")).rejects.toThrow("value must be at most 1000");
      await writeFile(join(root, "assemblies/invalid.robot.json"), JSON.stringify({ version: 1, id: "invalid", name: "Invalid config", base: "quadruped-base", components: [{ id: "body-imu", component: "filtered-body-imu", mount: "torso-sensor" }] }));
      const manifestPath = join(root, "components/filtered-body-imu/component.json"); const manifest = JSON.parse(await readFile(manifestPath, "utf8")); manifest.configSchema.properties.deadParameter = { type: "number", default: 1 }; await writeFile(manifestPath, JSON.stringify(manifest));
      await expect(compileAssembly(root, "invalid")).rejects.toThrow("configuration property 'deadParameter' is not bound");
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  test("development candidates declare the compiled hardware and contract diff", async () => {
    const candidate = await loadCandidate(project, "foot-force-recovery");
    const verified = await verifyCandidateChanges(project, candidate);
    expect(verified.actual.components.added).toEqual(["foot-force-sensor"]);
    expect(verified.actual.observations.added).toEqual(["foot-contact-force"]);
    expect(verified.actual.actions.added).toEqual([]);
    const dishonest = structuredClone(candidate);
    dishonest.changes.observations.added = [];
    await expect(verifyCandidateChanges(project, dishonest)).rejects.toThrow("do not match compiled Assembly diff");
  });

  test("actuator telemetry is an explicit observation-only component", async () => {
    const comparison = await compareAssemblies(project, "force-sensing-3dof", "force-sensing-telemetry-3dof");
    expect(comparison.components.added.map((item) => item.componentId)).toEqual(["actuator-telemetry"]);
    expect(comparison.observations.added.map((item) => item.name)).toEqual(["last-commanded-action", "last-applied-action"]);
    expect(comparison.from.observationContract.size).toBe(45);
    expect(comparison.to.observationContract.size).toBe(69);
    expect(comparison.actions.changed).toEqual([]);
    expect(comparison.massDeltaKg).toBe(0);
  });

  test("Program Controller interfaces reject missing observations before runtime", async () => {
    const controller = await loadController(project, "latency-aware-spatial-gait");
    const ordinary = await compileAssembly(project, "force-sensing-3dof"); const history = await compileAssembly(project, "force-sensing-history-3dof");
    expect(programControllerInterfaceIssues(controller.definition, ordinary)).toEqual([{
      code: "observation.missing", channel: "actuator-delay-steps",
      message: "Program Controller 'latency-aware-spatial-gait' requires Observation 'actuator-delay-steps' (size 1), but Assembly 'force-sensing-3dof' does not provide it",
    }]);
    expect(programControllerInterfaceIssues(controller.definition, history)).toEqual([]);
    const commanded = await loadController(project, "command-conditioned-spatial-gait"); const commandAssembly = await compileAssembly(project, "command-conditioned-history-3dof");
    expect(programControllerInterfaceIssues(commanded.definition, history).map((issue) => issue.channel)).toEqual(["motion-command"]);
    expect(programControllerInterfaceIssues(commanded.definition, commandAssembly)).toEqual([]);
  });

  test("Program Controller multi-rate schedules are finite and unambiguous", () => {
    const definition = {
      version: 1,
      id: "scheduled-controller",
      name: "Scheduled Controller",
      kind: "program",
      entry: "controller.py",
      interface: {
        requiredObservations: [{ name: "sensor", size: 1 }],
        actionChannels: [{
          name: "joint-torque",
          size: 1,
          low: -1,
          high: 1,
        }],
      },
      execution: {
        kind: "deterministic-multi-rate-v1",
        stages: [
          { id: "estimator", periodSteps: 1, phaseSteps: 0 },
          { id: "planner", periodSteps: 20, phaseSteps: 0 },
          { id: "wbc", periodSteps: 2, phaseSteps: 0 },
        ],
      },
      config: {},
    } as const;
    const parsed = controllerSchema.parse(definition);
    if (parsed.kind !== "program") throw new Error("Expected Program Controller");
    expect(parsed.execution?.stages).toEqual([
      ...definition.execution.stages,
    ]);
    expect(() => controllerSchema.parse({
      ...definition,
      execution: {
        ...definition.execution,
        stages: [
          { id: "wbc", periodSteps: 2, phaseSteps: 0 },
          { id: "wbc", periodSteps: 4, phaseSteps: 0 },
        ],
      },
    })).toThrow("Controller execution stage ids must be unique");
    expect(() => controllerSchema.parse({
      ...definition,
      execution: {
        ...definition.execution,
        stages: [
          { id: "planner", periodSteps: 20, phaseSteps: 20 },
        ],
      },
    })).toThrow("phaseSteps must be smaller than periodSteps");
  });

  test("Policy actor cadence has deterministic zero-order-hold semantics", () => {
    const definition = {
      version: 1,
      id: "slow-parameter-policy",
      name: "Slow parameter Policy",
      kind: "policy",
      policy: "frozen-policy",
      deterministic: true,
      execution: {
        kind: "deterministic-actor-hold-v1",
        periodSteps: 20,
        phaseSteps: 0,
        hold: "zero-order-hold",
      },
    } as const;
    const parsed = controllerSchema.parse(definition);
    if (parsed.kind !== "policy") throw new Error("Expected Policy Controller");
    expect(parsed.execution).toEqual(definition.execution);
    expect(() => controllerSchema.parse({
      ...definition,
      execution: { ...definition.execution, periodSteps: 0 },
    })).toThrow();
    expect(() => controllerSchema.parse({
      ...definition,
      execution: { ...definition.execution, phaseSteps: 1 },
    })).toThrow();
    expect(() => controllerSchema.parse({
      ...definition,
      execution: { ...definition.execution, hold: "interpolate" },
    })).toThrow();
  });

  test("checked-in Program Controller declarations cover their direct Observation reads", async () => {
    for (const id of ["baseline-gait", "force-aware-gait", "forward-gait", "spatial-forward-gait", "latency-aware-spatial-gait", "command-conditioned-spatial-gait", "rigid-self-right", "waist-self-right"]) {
      const controller = await loadController(project, id); if (controller.definition.kind !== "program") throw new Error(`${id} is not a Program Controller`);
      const source = await readFile(join(controller.rootDir, controller.definition.entry), "utf8");
      const reads = [...source.matchAll(/observation\["([a-z0-9-]+)"\]/g)].map((match) => match[1]!).sort();
      expect(controller.definition.interface.requiredObservations.map((channel) => channel.name).sort()).toEqual([...new Set(reads)]);
    }
  });

  test("identical source compiles to an identical content address", async () => {
    const first = await compileAssembly(project, "baseline");
    const second = await compileAssembly(project, "baseline");
    expect(second.assemblyHash).toBe(first.assemblyHash);
    expect(second.modelPath).toBe(first.modelPath);
  });

  test("the complete example project resolves", async () => {
    const result = await validateProject(project);
    expect(result.project.manifest.id).toBe("quadruped");
    expect(result.project.manifest.defaults.assembly).toBe("solo12-informed");
    expect(result.project.manifest.defaults.controller).toBe("solo12-running-analytic");
    expect(result.assemblies.map((item) => item.id)).toEqual(["baseline", "command-conditioned-history-3dof", "filtered-imu-default", "filtered-imu-fast", "force-sensing", "force-sensing-3dof", "force-sensing-history-3dof", "force-sensing-telemetry-3dof", "payload-equipped", "resilient-command-conditioned-history-3dof", "resilient-command-conditioned-waist-3dof", "resilient-command-conditioned-waist-history-3dof", "self-righting-balanced-3dof", "self-righting-balanced-waist-3dof", "self-righting-balanced-waist-overcenter-3dof", "self-righting-rigid-3dof", "self-righting-waist-3dof", "solo12-informed", "solo12-recovery-cage", "solo12-recovery-rocker", "solo12-recovery-rocker-skids", "solo12-recovery-spine-active", "solo12-recovery-spine-roll"]);
    const spatial = result.assemblies.find((item) => item.id === "force-sensing-3dof");
    expect(spatial?.observationContract.size).toBe(45);
    expect(spatial?.actionContract.size).toBe(12);
    const telemetry = result.assemblies.find((item) => item.id === "force-sensing-telemetry-3dof");
    expect(telemetry?.observationContract.size).toBe(69);
    expect(telemetry?.actionContract.size).toBe(12);
    const history = result.assemblies.find((item) => item.id === "force-sensing-history-3dof");
    expect(history?.observationContract.size).toBe(142);
    expect(history?.actionContract.size).toBe(12);
    const commanded = result.assemblies.find((item) => item.id === "command-conditioned-history-3dof");
    expect(commanded?.observationContract.channels.at(-1)).toMatchObject({ name: "foot-contact-force", size: 4 });
    expect(commanded?.observationContract.channels.find((channel) => channel.name === "motion-command")).toMatchObject({ kind: "command", size: 3, source: "task:motion-command" });
    expect(commanded?.observationContract.size).toBe(145);
    const missionState = result.assemblies.find((item) => item.id === "resilient-command-conditioned-waist-history-3dof");
    expect(missionState?.observationContract.channels.filter((channel) => channel.kind === "runtime-state")).toEqual([
      expect.objectContaining({ name: "recovery-target-satisfied", size: 1, source: "task:recovery-target-satisfied" }),
      expect.objectContaining({ name: "recovery-stable-progress", size: 1, source: "task:recovery-stable-progress" }),
      expect.objectContaining({ name: "recovery-stable-latched", size: 1, source: "task:recovery-stable-latched" }),
      expect.objectContaining({ name: "recovery-deadline-expired", size: 1, source: "task:recovery-deadline-expired" }),
    ]);
    expect(missionState?.observationContract.size).toBe(185);
  });

  test("Domain Profiles are bounded provenance-carrying Training inputs", async () => {
    const profile = await loadDomainProfile(project, "quadruped-pre-hil-v2");
    expect(profile.provenance.kind).toBe("synthetic");
    expect(profile.provenance.evidence).toBeNull();
    expect(profile.parameters.actuatorStrengthScale).toEqual({ minimum: 0.85, maximum: 1.15 });
    const training = await loadTraining(project, "sim-to-real-residual-locomotion");
    expect(training.domainProfile).toBe(profile.id);
    expect(profile.parameters.bodyMassScale).toEqual({ minimum: 0.9, maximum: 1.1 });
    expect(profile.parameters.actuatorDelayJitterSteps).toEqual({ minimum: 0, maximum: 3 });
    expect(domainProfileSchema.safeParse({ ...profile, parameters: { bodyMassScale: { minimum: 1.1, maximum: 0.9 } } }).success).toBe(false);
    expect(domainProfileSchema.safeParse({ ...profile, provenance: { kind: "real", evidence: null, notes: "" } }).success).toBe(false);
  });

  test("Calibration definitions preserve provenance and whole-source validation", async () => {
    const calibration = await loadCalibration(project, "quadruped-synthetic-hidden-plant");
    expect(calibration.provenance).toMatchObject({ kind: "synthetic", device: null });
    expect(calibration.sources).toHaveLength(3);
    expect(calibration.optimizer.validationSources).toBe(1);
    expect(calibration.optimizer.maximumValidationLoss).toBe(0.01);
    expect(calibration.parameters.actuatorDelaySteps).toEqual({ minimum: 0, maximum: 3 });
    expect(calibrationSchema.safeParse({ ...calibration, provenance: { ...calibration.provenance, kind: "real" } }).success).toBe(false);
    expect(calibrationSchema.safeParse({ ...calibration, optimizer: { ...calibration.optimizer, validationSources: 3 } }).success).toBe(false);
    expect(calibrationSchema.safeParse({ ...calibration, optimizer: { ...calibration.optimizer, samplesPerAxis: 4 } }).success).toBe(false);
  });

  test("Hardware Capture Plans bound finite episodes and physical authorization", async () => {
    const driver = await loadDriverPackage(project, "mujoco-protocol-simulator");
    expect(driver.definition).toMatchObject({
      executable: "driver.py",
      environments: ["dry-run"],
      device: { vendor: "Mujica", model: "Protocol simulator" },
    });
    expect(driver.definition.capabilities).toContain("latched-stop-health");
    expect(driver.definition.capabilities).toContain("command-lease");
    expect(driverPackageSchema.safeParse({ ...driver.definition, executable: "../escape.py" }).success).toBe(false);
    expect(driverPackageSchema.safeParse({ ...driver.definition, capabilities: [...driver.definition.capabilities, "stop-ack"] }).success).toBe(false);
    const plan = await loadHardwareCapturePlan(project, "quadruped-dry-run-identification");
    expect(plan.target).toBe("spatial-dry-run");
    expect(plan.bundle).toMatch(/^hardware-/);
    expect(plan.mode).toBe("actuate");
    expect(plan.episodes.map((episode) => episode.id)).toEqual(["fit-a", "fit-b", "validation"]);
    expect(plan.action).toEqual({ scale: 1, maximumSlewPerSecond: 400 });
    expect(hardwareCapturePlanSchema.safeParse({ ...plan, id: "shadow-plan", mode: "shadow" }).success).toBe(true);
    expect(hardwareCapturePlanSchema.safeParse({ ...plan, safety: { ...plan.safety, maximumDecisionLatencyMs: 5 } }).success).toBe(true);
    expect(hardwareCapturePlanSchema.safeParse({ ...plan, safety: { ...plan.safety, maximumDecisionLatencyMs: 0 } }).success).toBe(false);
    expect(hardwareCapturePlanSchema.safeParse({ ...plan, safety: { ...plan.safety, minimumBaseHeightM: 0.9, maximumBaseHeightM: 0.8 } }).success).toBe(false);
    const hostLossPlan = await loadHardwareCapturePlan(project, "quadruped-host-loss-trip");
    expect(hostLossPlan.hostLossTest).toEqual({ episode: "host-loss-trip", afterStateStep: 1 });
    expect(hardwareCapturePlanSchema.safeParse({ ...hostLossPlan, hostLossTest: { episode: "missing", afterStateStep: 1 } }).success).toBe(false);
    expect(hardwareCapturePlanSchema.safeParse({ ...hostLossPlan, hostLossTest: { episode: "host-loss-trip", afterStateStep: 10 } }).success).toBe(false);
    const authorization = {
      version: 1, plan: plan.id, planHash: "a".repeat(64), target: "physical-target", bundleHash: "b".repeat(64), environment: "real",
      device: { vendor: "Vendor", model: "Robot", serial: "robot-001" }, operator: "Operator",
      approvedAt: "2026-07-23T10:00:00.000Z", expiresAt: "2026-07-23T10:10:00.000Z", maximumEpisodes: 3, notes: "",
    };
    expect(hardwareCaptureAuthorizationSchema.safeParse(authorization).success).toBe(true);
    expect(hardwareCaptureAuthorizationSchema.safeParse({ ...authorization, environment: "dry-run" }).success).toBe(false);
    const policyTarget = await loadHardwareTarget(project, "history-policy-shadow-dry-run");
    expect(policyTarget).toMatchObject({
      revision: "quadruped-p-ed7ad2ff20dd",
      revisionKind: "policy",
      assembly: "force-sensing-history-3dof",
      controller: "capture-calibrated-history-residual-gait",
      driver: "mujoco-protocol-simulator",
      safety: {
        commandLeaseMs: 100,
        maximumCommandLeaseOverrunMs: 25,
        requireDecisionDeadline: true,
        requireDeviceHealth: true,
        maximumMotorTemperatureC: 80,
        maximumMotorCurrentA: 20,
        minimumBusVoltageV: 20,
        maximumBusVoltageV: 30,
        requirePostStopHealthCheck: true,
        postStopHealthySamples: 3,
        postStopMinimumHealthyDurationMs: 20,
      },
    });
    expect(hardwareTargetSchema.safeParse({ ...policyTarget, safety: { ...policyTarget.safety, maximumMotorTemperatureC: undefined } }).success).toBe(false);
    expect(hardwareTargetSchema.safeParse({ ...policyTarget, safety: { ...policyTarget.safety, minimumBusVoltageV: 31 } }).success).toBe(false);
    expect(hardwareTargetSchema.safeParse({ ...policyTarget, safety: { ...policyTarget.safety, requireDeviceHealth: false } }).success).toBe(false);
    expect(hardwareTargetSchema.safeParse({ ...policyTarget, safety: { ...policyTarget.safety, postStopHealthySamples: undefined } }).success).toBe(false);
    expect(hardwareTargetSchema.safeParse({ ...policyTarget, safety: { ...policyTarget.safety, requirePostStopHealthCheck: false } }).success).toBe(false);
    expect(hardwareTargetSchema.safeParse({ ...policyTarget, safety: { ...policyTarget.safety, maximumCommandLeaseOverrunMs: undefined } }).success).toBe(false);
  });

  test("research definitions expose a bounded editable surface", async () => {
    const research = await loadResearch(project, "support-controller");
    expect(research.editable.path).toBe("controllers/force-aware-gait/controller.json");
    expect(research.editable.parameters.map((item) => item.path)).toContain("/config/contactGain");
    expect(researchProposalSchema.safeParse({ strategy: "badStrategy", hypothesis: "x", expectedEffect: "y", values: { "/config/kp": 26 } }).success).toBe(false);
    const compound = await loadResearch(project, "compound-recovery"); expect(compound.assembly).toBe("force-sensing-history-3dof"); expect(compound.editable.parameters.map((item) => item.path)).toContain("/config/lateralVelocityGain");
  });

  test("human observations stay typed as source-bound hypotheses", () => {
    const draft = {
      version: 1,
      kind: "mujica-human-observation-draft",
      source: { kind: "run-frame", runId: "run-example", resultHash: "a".repeat(64), timeSeconds: 0.04 },
      assessment: { category: "motion", severity: "investigate", confidence: "medium", summary: "The front foot appears to slap." },
    };
    expect(humanObservationDraftSchema.safeParse(draft).success).toBe(true);
    expect(humanObservationDraftSchema.safeParse({ ...draft, assessment: { ...draft.assessment, severity: "verified" } }).success).toBe(false);
    expect(humanObservationDraftSchema.safeParse({
      ...draft,
      source: { ...draft.source, comparisonRunId: "run-subject" },
    }).success).toBe(false);
    expect(humanObservationDraftSchema.safeParse({
      ...draft,
      source: {
        kind: "hardware-capture-frame",
        captureId: "capture-example",
        captureHash: "b".repeat(64),
        bundleHash: "c".repeat(64),
        episodeId: "commissioning",
        episodeHash: "d".repeat(64),
        timeSeconds: 0.08,
      },
    }).success).toBe(true);
    expect(humanObservationDraftSchema.safeParse({
      ...draft,
      source: {
        kind: "digital-twin-audit-transition",
        auditId: "twin-audit-example",
        auditHash: "e".repeat(64),
        captureId: "capture-example",
        captureHash: "b".repeat(64),
        bundleHash: "c".repeat(64),
        episodeId: "commissioning",
        episodeHash: "d".repeat(64),
        transitionIndex: 6,
      },
    }).success).toBe(true);
  });

  test("Research Briefs preserve hypothesis and Judge authority boundaries", async () => {
    const lab = await loadResearchLab(project, "motion-quality-residual-policy");
    const context = { version: 1, kind: "mujica-run-frame-context", authority: "immutable-evidence", contextHash: "c".repeat(64) };
    const brief = {
      version: 1,
      kind: "mujica-research-brief",
      authority: "derived-handoff",
      claimKind: "research-prioritization",
      lab: { definition: lab, labHash: "a".repeat(64), programHash: "b".repeat(64), benchmarkLockHash: "d".repeat(64) },
      observations: [{
        id: "observation-example",
        observationHash: "e".repeat(64),
        contextHash: context.contextHash,
        draftHash: "f".repeat(64),
        observer: "Human reviewer",
        recordedAt: "2026-07-23T12:00:00.000Z",
        source: { kind: "run-frame", runId: "run-example", resultHash: "1".repeat(64), timeSeconds: 0.04 },
        assessment: { category: "motion", severity: "investigate", confidence: "medium", summary: "The front foot appears to slap." },
        context,
      }],
      authorityBoundary: { humanInput: "hypothesis-only", sourceContext: "immutable-evidence", sourceEdits: "lab-closure-only", promotion: "locked-judge-only" },
    };
    expect(researchBriefSchema.safeParse(brief).success).toBe(true);
    expect(researchBriefSchema.safeParse({
      ...brief,
      authorityBoundary: { ...brief.authorityBoundary, promotion: "human-approved" },
    }).success).toBe(false);
    expect(researchBriefSchema.safeParse({ ...brief, observations: [] }).success).toBe(false);
  });

  test("Research Reviews preserve visual interpretation below locked Judge authority", () => {
    const decision = {
      verdict: "REVERT",
      gateReasons: ["delayed-braking: lateral-drift regressed from passing to failing"],
      previousViolationCount: 0,
      candidateViolationCount: 1,
      previousViolationSeverity: 0,
      candidateViolationSeverity: 0.25,
      feasibilityImproved: false,
      severityImproved: false,
      scoreImproved: true,
      selectionReason: "gate-regression",
    };
    const run = (role: "accepted" | "candidate", digit: string) => ({
      role,
      id: `run-${role}`,
      runKey: digit.repeat(64),
      resultHash: digit.repeat(64),
      artifactHash: digit.repeat(64),
      manifestHash: digit.repeat(64),
      metricsHash: digit.repeat(64),
      scoreHash: digit.repeat(64),
      assembly: "review-assembly",
      controller: `review-${role}`,
      score: role === "accepted" ? 60 : 61,
    });
    const review = {
      version: 1,
      kind: "mujica-research-review",
      authority: "derived-human-review",
      claimKind: "visual-witness",
      lineage: {
        researchId: "review-lab",
        labHash: "1".repeat(64),
        programHash: "2".repeat(64),
        benchmarkLockHash: "3".repeat(64),
        researchBriefId: "brief-example",
        researchBriefHash: "4".repeat(64),
        observationIds: ["observation-example"],
        sessionId: "session-example",
        experimentId: "001-example",
        experimentHash: "5".repeat(64),
      },
      proposal: { strategy: "review-test", hypothesis: "Test a visible change.", expectedEffect: "The Judge and human see the same candidate." },
      judge: { verdict: "REVERT", decision, decisionHash: "6".repeat(64) },
      selectedCase: {
        benchmark: "review-benchmark",
        id: "delayed-braking",
        task: "brake",
        scenario: "delay",
        seed: 7,
        weight: 1,
        gating: true,
        selectionPolicy: "first-primary-gate-regression",
        selectionReason: "The locked Judge named this case first.",
        candidateScoreDelta: 1,
        weightedScoreDelta: 1,
      },
      accepted: run("accepted", "a"),
      candidate: run("candidate", "b"),
      authorityBoundary: {
        visualInterpretation: "hypothesis-only",
        simulationEvidence: "immutable-runs",
        experimentDecision: "locked-judge",
        sourcePromotion: "verdict-governed",
      },
    };
    expect(researchReviewSchema.safeParse(review).success).toBe(true);
    expect(researchReviewSchema.safeParse({
      ...review,
      authorityBoundary: { ...review.authorityBoundary, experimentDecision: "human-overridable" },
    }).success).toBe(false);
  });

  test("training research names one bounded Training definition", async () => {
    const research = await loadTrainingResearch(project, "residual-policy");
    expect(research.editable.path).toBe("training/force-residual-locomotion.training.json");
    expect(research.editable.parameters.find((item) => item.path === "/totalSteps")?.integer).toBe(true);
    expect(research.seed).toBe(42);
    const spatial = await loadTrainingResearch(project, "spatial-residual-policy");
    expect(spatial.editable.parameters.find((item) => item.path === "/residualScale")?.maximum).toBe(1);
    const generalized = await loadTrainingResearch(project, "spatial-generalized-policy");
    expect(generalized.editable.parameters.find((item) => item.path === "/residualPenalty")?.maximum).toBe(0.2);
    const historyLab = await loadResearchLab(project, "capture-calibrated-history-policy");
    expect(historyLab.execution).toMatchObject({ kind: "policy", referenceController: "latency-aware-spatial-gait" });
    const curriculum = await loadTraining(project, "integrated-resilience-curriculum");
    expect(curriculum).toMatchObject({
      version: 3,
      promotionBenchmark: "integrated-resilience-mission",
      mission: {
        task: "integrated-resilience-mission",
        scenarios: ["mission-impact-left", "mission-impact-right"],
      },
      progression: [
        { id: "recover-resume-and-redirect-exact", throughPhase: "redirect", untilStep: 2600 },
        { id: "complete-mission-exact", throughPhase: "stop", untilStep: 4400 },
        { id: "complete-mission-randomized", throughPhase: "stop", untilStep: 8192 },
      ],
      missionReward: { commandProgress: 3, velocityTracking: 0.5, stopStability: 1 },
    });
    if (curriculum.version !== 3) throw new Error("Expected Mission Progression Training");
    const {
      mission: _mission,
      progression: _progression,
      progressionSampling: _progressionSampling,
      deterministicCheckpoint: _missionCheckpoint,
      ...sharedTraining
    } = curriculum;
    const mixedCurriculum = {
      ...sharedTraining,
      version: 2 as const,
      curriculumSampling: "step-share" as const,
      curriculum: [
        {
          id: "forward",
          role: "skill" as const,
          task: "forward-locomotion",
          scenarios: ["nominal"],
          weight: 1,
        },
        {
          id: "tour",
          role: "mission" as const,
          task: "command-tour",
          scenarios: ["nominal", "lateral-push"],
          weight: 2,
        },
      ],
      deterministicCheckpoint: {
        scope: "curriculum-suite" as const,
        everySteps: 2048,
        minimumSteps: 4096,
        includeInitialProgramPolicy: true as const,
        probesPerScenario: 2,
        actorExecution: {
          kind: "deterministic-actor-hold-v1" as const,
          periodSteps: 20,
          phaseSteps: 0 as const,
          hold: "zero-order-hold" as const,
        },
      },
    };
    expect(trainingSchema.safeParse(mixedCurriculum).success).toBe(true);
    expect(trainingSchema.safeParse({
      ...mixedCurriculum,
      recoveryReward: {
        upright: 10,
        height: 2,
        stillness: 0,
        support: 4,
        taskTargetProgress: 60,
        taskTargetEntry: 180,
        allowedProgramModes: ["locomotion"],
      },
    }).success).toBe(true);
    expect(trainingSchema.safeParse({
      ...mixedCurriculum,
      curriculum: mixedCurriculum.curriculum.map((entry) => ({
        ...entry,
        weight: entry.role === "mission" ? 0 : entry.weight,
      })),
    }).success).toBe(true);
    expect(trainingSchema.safeParse({
      ...mixedCurriculum,
      deterministicCheckpoint: undefined,
      curriculum: mixedCurriculum.curriculum.map((entry) => ({
        ...entry,
        weight: entry.role === "mission" ? 0 : entry.weight,
      })),
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...mixedCurriculum,
      curriculum: mixedCurriculum.curriculum.map((entry) => ({
        ...entry,
        weight: entry.role === "skill" ? 0 : entry.weight,
      })),
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...mixedCurriculum,
      curriculum: mixedCurriculum.curriculum.map((entry, index) => (
        index === 0
          ? { ...entry, episodeStartPhase: "impact" }
          : entry
      )),
    }).success).toBe(true);
    expect(trainingSchema.safeParse({
      ...mixedCurriculum,
      priorController: undefined,
      curriculum: mixedCurriculum.curriculum.map((entry, index) => (
        index === 0
          ? { ...entry, episodeStartPhase: "impact" }
          : entry
      )),
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...mixedCurriculum,
      curriculum: mixedCurriculum.curriculum.map((entry, index) => (
        index === 1
          ? { ...entry, episodeStartPhase: "impact" }
          : entry
      )),
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...mixedCurriculum,
      deterministicCheckpoint: {
        ...mixedCurriculum.deterministicCheckpoint,
        actorExecution: {
          ...mixedCurriculum.deterministicCheckpoint.actorExecution,
          phaseSteps: 1,
        },
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...mixedCurriculum,
      deterministicCheckpoint: {
        ...mixedCurriculum.deterministicCheckpoint,
        actorExecution: {
          ...mixedCurriculum.deterministicCheckpoint.actorExecution,
          hold: "linear-interpolation",
        },
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...mixedCurriculum,
      curriculumKind: "bounded-skills",
      curriculum: mixedCurriculum.curriculum.map((entry) => ({
        ...entry,
        role: "skill" as const,
      })),
    }).success).toBe(true);
    expect(trainingSchema.safeParse({
      ...mixedCurriculum,
      curriculumKind: "bounded-skills",
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...mixedCurriculum,
      deterministicCheckpoint: {
        ...mixedCurriculum.deterministicCheckpoint,
        scope: "complete-mission",
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...mixedCurriculum,
      deterministicCheckpoint: {
        ...mixedCurriculum.deterministicCheckpoint,
        probesPerScenario: 5,
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...mixedCurriculum,
      deterministicCheckpoint: {
        ...mixedCurriculum.deterministicCheckpoint,
        everySteps: mixedCurriculum.totalSteps + 1,
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      progression: curriculum.progression.map((stage) => ({ ...stage, untilStep: stage.untilStep - 1 })),
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      missionReward: { ...curriculum.missionReward, commandProgress: 21 },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      missionReward: { ...curriculum.missionReward, recoveryRelapsePenalty: 300 },
    }).success).toBe(true);
    expect(trainingSchema.safeParse({
      ...curriculum,
      missionReward: { ...curriculum.missionReward, recoveryRelapsePenalty: 501 },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      eliteReplay: {
        trigger: "actor-contributed-recovery-target-entry",
        scope: "complete-mission",
        tailSteps: 64,
        capacity: 4096,
        minibatchSize: 64,
        coefficient: 0.05,
      },
    }).success).toBe(true);
    expect(trainingSchema.safeParse({
      ...curriculum,
      eliteReplay: {
        trigger: "actor-recovery-target-entry",
        scope: "complete-mission",
        tailSteps: 64,
        capacity: 4096,
        minibatchSize: 64,
        coefficient: 0.05,
      },
    }).success).toBe(true);
    expect(trainingSchema.safeParse({
      ...curriculum,
      eliteReplay: {
        trigger: "actor-recovery-target-entry",
        scope: "complete-mission",
        tailSteps: 0,
        capacity: 4096,
        minibatchSize: 64,
        coefficient: 0.05,
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      reflexDistillation: {
        search: "reflex-search-14bfde9424ff7831",
        minibatchSize: 24,
        coefficient: 0.05,
        untilStep: 8192,
      },
    }).success).toBe(true);
    expect(trainingSchema.safeParse({
      ...curriculum,
      reflexDistillation: {
        search: "reflex-search-14bfde9424ff7831",
        minibatchSize: 0,
        coefficient: 0.05,
        untilStep: 8192,
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      reflexDistillation: {
        search: "reflex-search-14bfde9424ff7831",
        minibatchSize: 24,
        coefficient: 0.05,
        untilStep: curriculum.totalSteps + 1,
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      warmStart: {
        policy: "accepted-policy-0123456789abcdef",
        checkpointSteps: 65536,
        normalizer: "frozen",
        trustRegion: {
          kind: "reverse-kl-to-frozen-policy",
          coefficient: 0.1,
          maximumMeanKl: 0.01,
        },
      },
      deterministicCheckpoint: {
        scope: "complete-mission",
        everySteps: 2048,
        includeWarmStartPolicyBaseline: true,
      },
    }).success).toBe(true);
    expect(trainingSchema.safeParse({
      ...curriculum,
      warmStart: {
        policy: "accepted-policy-0123456789abcdef",
        checkpointSteps: -1,
        normalizer: "frozen",
        trustRegion: {
          kind: "reverse-kl-to-frozen-policy",
          coefficient: 0.1,
          maximumMeanKl: 0.01,
        },
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      deterministicCheckpoint: {
        scope: "complete-mission",
        everySteps: 2048,
        includeWarmStartPolicyBaseline: true,
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      warmStart: {
        policy: "accepted-policy-0123456789abcdef",
        normalizer: "frozen",
        trustRegion: {
          kind: "reverse-kl-to-frozen-policy",
          coefficient: 0.1,
          maximumMeanKl: 0.01,
        },
      },
      deterministicCheckpoint: {
        scope: "complete-mission",
        everySteps: 2048,
        includeInitialProgramPolicy: true,
        includeWarmStartPolicyBaseline: true,
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      warmStart: {
        policy: "accepted-policy-0123456789abcdef",
        normalizer: "updating",
        trustRegion: {
          kind: "reverse-kl-to-frozen-policy",
          coefficient: 0.1,
          maximumMeanKl: 0.01,
        },
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      warmStart: {
        policy: "accepted-policy-0123456789abcdef",
        normalizer: "frozen",
        trustRegion: {
          kind: "reverse-kl-to-frozen-policy",
          coefficient: 0.1,
          maximumMeanKl: 0,
        },
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      deterministicCheckpoint: {
        scope: "complete-mission",
        everySteps: 2048,
        minimumSteps: 4096,
        includeInitialProgramPolicy: true,
      },
      programReference: {
        scope: "complete-mission-active-states",
        maximumSamples: 512,
        coefficient: 0.1,
        maximumAppliedResidualRms: 0.05,
      },
    }).success).toBe(true);
    expect(trainingSchema.safeParse({
      ...curriculum,
      programReference: {
        scope: "complete-mission-active-states",
        maximumSamples: 512,
        coefficient: 0.1,
        maximumAppliedResidualRms: 0.05,
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      warmStart: {
        policy: "accepted-policy-0123456789abcdef",
        normalizer: "frozen",
        trustRegion: {
          kind: "reverse-kl-to-frozen-policy",
          coefficient: 0.1,
          maximumMeanKl: 0.01,
        },
      },
      deterministicCheckpoint: {
        scope: "complete-mission",
        everySteps: 2048,
        includeInitialProgramPolicy: true,
      },
      programReference: {
        scope: "complete-mission-active-states",
        maximumSamples: 512,
        coefficient: 0.1,
        maximumAppliedResidualRms: 0.05,
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      deterministicCheckpoint: {
        scope: "complete-mission",
        everySteps: 2048,
        includeInitialProgramPolicy: false,
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      deterministicCheckpoint: {
        scope: "all-progression",
        everySteps: 2048,
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      deterministicCheckpoint: {
        scope: "complete-mission",
        everySteps: curriculum.totalSteps + 1,
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      deterministicCheckpoint: {
        scope: "complete-mission",
        everySteps: 2048,
        minimumSteps: curriculum.totalSteps + 1,
      },
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      progressionSampling: "interleaved-step-share",
    }).success).toBe(true);
    expect(trainingSchema.safeParse({
      ...curriculum,
      progressionSampling: "random-stage",
    }).success).toBe(false);
    expect(trainingSchema.safeParse({
      ...curriculum,
      progression: curriculum.progression.slice(0, 2),
    }).success).toBe(false);
  });

  test("robustness benchmarks distinguish promotion gates from scored challenges", async () => {
    const benchmark = await loadBenchmark(project, "forward-locomotion");
    expect(benchmark.cases.find((item) => item.id === "nominal")?.gating).toBe(true);
    expect(benchmark.cases.find((item) => item.id === "actuator-delay")?.gating).toBe(false);
    const spatial = await loadBenchmark(project, "spatial-robustness");
    expect(spatial.cases.find((item) => item.id === "actuator-delay")?.gating).toBe(true);
    expect(spatial.cases.find((item) => item.id === "strong-lateral-push")?.gating).toBe(true);
  });

  test("scheduled motion commands are bounded and aligned to exact control steps", () => {
    const task = { version: 3, id: "brake", name: "Brake", durationSeconds: 4, controlHz: 50, healthyHeight: [0.19, 0.7], terminateOnFall: true, motionCommandSchedule: [
      { atSeconds: 0, command: { frame: "world", linearVelocityMps: [0.25, 0], yawRateRadPerSec: 0 } },
      { atSeconds: 2, command: { frame: "world", linearVelocityMps: [0, 0], yawRateRadPerSec: 0 } },
    ] };
    expect(taskSchema.safeParse(task).success).toBe(true);
    expect(taskSchema.safeParse({ ...task, motionCommandSchedule: [{ ...task.motionCommandSchedule[0], atSeconds: 0.01 }] }).success).toBe(false);
    expect(taskSchema.safeParse({ ...task, motionCommandSchedule: [task.motionCommandSchedule[0], { ...task.motionCommandSchedule[1], atSeconds: 1.999 }] }).success).toBe(false);
    expect(taskSchema.safeParse({ ...task, motionCommandSchedule: Array.from({ length: 17 }, (_, index) => ({ atSeconds: index * 0.02, command: task.motionCommandSchedule[0]!.command })) }).success).toBe(false);
  });

  test("command evidence tolerances cannot classify zero motion as tracking", async () => {
    const objective = await loadObjective(project, "solo12-command-foundation");
    expect(objective.selection).toEqual({
      protectedGates: [
        "commanded-planar-progress",
        "commanded-yaw-progress",
      ],
      maximumProtectedSeverityRegression: 0,
    });
    expect(objectiveSchema.safeParse({
      ...objective,
      selection: {
        protectedGates: ["not-a-real-gate"],
        maximumProtectedSeverityRegression: 0,
      },
    }).success).toBe(false);
    const tasks = await Promise.all([
      loadTask(project, "solo12-command-lateral"),
      loadTask(project, "solo12-command-yaw"),
      loadTask(project, "solo12-command-tour"),
    ]);
    expect(() => assertCommandEvidenceDiscriminating(
      objective,
      tasks,
      "solo12-command-foundation",
    )).not.toThrow();
    expect(() => assertCommandEvidenceDiscriminating(
      {
        ...objective,
        transientMeasurement: {
          ...objective.transientMeasurement,
          planarToleranceMps: 0.06,
        },
      },
      tasks,
      "non-discriminating-planar",
    )).toThrow("zero motion could satisfy command tracking");

    const residualTraining = await loadTraining(
      project,
      "solo12-command-residual",
    );
    expect(residualTraining).toMatchObject({
      version: 2,
      curriculumSampling: "step-share",
      promotionBenchmark: "solo12-command-foundation",
    });
    if (residualTraining.version !== 2) {
      throw new Error("Expected curriculum Training");
    }
    const mission = residualTraining.curriculum.find(
      (entry) => entry.role === "mission",
    );
    expect(mission?.task).toBe("solo12-command-tour");
    expect((await loadTask(project, mission!.task)).version).toBe(3);
    expect(() => assertCommandEvidenceDiscriminating(
      {
        ...objective,
        transientMeasurement: {
          ...objective.transientMeasurement,
          yawRateToleranceRadPerSec: 0.25,
        },
      },
      tasks,
      "non-discriminating-yaw",
    )).toThrow("zero rotation could satisfy command tracking");
  });

  test("scheduled recovery Tasks lock recovery and post-recovery commands together", () => {
    const task = {
      version: 5, id: "recover-forward", name: "Recover then walk", durationSeconds: 8, controlHz: 50,
      healthyHeight: [0.05, 0.8], terminateOnFall: false,
      motionCommandSchedule: [
        { atSeconds: 0, command: { frame: "world", linearVelocityMps: [0, 0], yawRateRadPerSec: 0 } },
        { atSeconds: 5, command: { frame: "world", linearVelocityMps: [0.2, 0], yawRateRadPerSec: 0 } },
      ],
      mobilityMeasurementStartSeconds: 5,
      recoveryTarget: {
        minimumBaseHeightM: 0.32, maximumBodyTiltRad: 0.35,
        maximumLinearSpeedMps: 0.2, maximumAngularSpeedRadPerSec: 0.5, holdSeconds: 0.5,
      },
    };
    expect(taskSchema.safeParse(task).success).toBe(true);
    expect(taskSchema.safeParse({ ...task, motionCommandSchedule: [{ ...task.motionCommandSchedule[0], atSeconds: 0.01 }] }).success).toBe(false);
    expect(taskSchema.safeParse({ ...task, recoveryTarget: { ...task.recoveryTarget, holdSeconds: 0.51 } }).success).toBe(false);
    expect(taskSchema.safeParse({ ...task, mobilityMeasurementStartSeconds: 5.01 }).success).toBe(false);
  });

  test("continuous resilience Tasks bind one mission to vector disturbances and randomized timing", async () => {
    const task = await loadTask(project, "resilient-forward-mission");
    expect(taskSchema.parse(task)).toMatchObject({
      version: 6,
      recoveryEvaluationStartSeconds: 2.7,
      mobilityMeasurementStartSeconds: 8,
    });
    if (task.version !== 6) throw new Error("Expected continuous resilience Task");
    expect(taskSchema.safeParse({
      ...task,
      mobilityMeasurementStartSeconds: task.recoveryEvaluationStartSeconds,
    }).success).toBe(false);
    expect(taskSchema.safeParse({
      ...task,
      recoveryEvaluationStartSeconds: 2.71,
    }).success).toBe(false);

    const scenario = JSON.parse(await readFile(join(project, "scenarios/mission-impact-left.scenario.json"), "utf8"));
    expect(scenarioSchema.parse(scenario)).toMatchObject({
      version: 2,
      externalPush: { forceNewton: 51, directionXY: [0, 1] },
    });
    expect(scenarioSchema.safeParse({
      ...scenario,
      externalPush: { ...scenario.externalPush, directionXY: [0, 0] },
    }).success).toBe(false);

    const supportTriggeredScenario = JSON.parse(await readFile(
      join(project, "scenarios/solo12-envelope-lateral-impact.scenario.json"),
      "utf8",
    ));
    expect(scenarioSchema.parse(supportTriggeredScenario)).toMatchObject({
      version: 3,
      externalPush: {
        trigger: {
          kind: "measured-support",
          notBeforeSeconds: 6.24,
          minimumSupportingFeet: 2,
          contactForceThresholdNewton: 1,
          minimumTotalForceNewton: 10,
          minimumDwellSeconds: 0.01,
        },
      },
    });
    expect(scenarioSchema.safeParse({
      ...supportTriggeredScenario,
      externalPush: {
        ...supportTriggeredScenario.externalPush,
        trigger: {
          ...supportTriggeredScenario.externalPush.trigger,
          minimumSupportingFeet: 0,
        },
      },
    }).success).toBe(false);
    expect(scenarioSchema.safeParse({
      ...supportTriggeredScenario,
      externalPush: {
        ...supportTriggeredScenario.externalPush,
        trigger: {
          ...supportTriggeredScenario.externalPush.trigger,
          minimumDwellSeconds: 0,
        },
      },
    }).success).toBe(false);

    const profile = await loadDomainProfile(project, "quadruped-resilient-mission-v1");
    expect(profile.parameters).toMatchObject({
      pushTimeOffsetSeconds: { minimum: -0.3, maximum: 0.3 },
      pushForceScale: { minimum: 0.75, maximum: 1.25 },
      pushDirectionJitterRad: { minimum: -0.35, maximum: 0.35 },
    });
    expect(domainProfileSchema.safeParse({
      ...profile,
      parameters: {
        ...profile.parameters,
        pushForceScale: { minimum: 0, maximum: 1 },
      },
    }).success).toBe(false);
  });

  test("integrated Mission Suites name every no-reset phase and required capability", async () => {
    const task = await loadTask(project, "integrated-resilience-mission");
    expect(task).toMatchObject({ version: 8, durationSeconds: 20 });
    if (task.version !== 8) throw new Error("Expected causal integrated Mission Task");
    expect(task.missionPhases.slice(0, 4).map((phase) => ({ id: phase.id, intent: phase.intent }))).toEqual([
      { id: "approach", intent: "operate" },
      { id: "impact", intent: "disturbance" },
      { id: "recover", intent: "recover" },
      { id: "resume", intent: "resume" },
    ]);
    expect(task.missionPhases.at(-1)).toMatchObject({ id: "stop", intent: "stop" });
    expect(task.recoveryRelapse).toEqual({
      minimumBaseHeightM: 0.24,
      maximumBodyTiltRad: 0.7,
      holdSeconds: 0.1,
    });
    expect(taskSchema.safeParse({
      ...task,
      recoveryTarget: {
        ...task.recoveryTarget,
        maximumPlanarTrackingErrorMps: 0.08,
        maximumYawRateTrackingErrorRadPerSec: 0.15,
        measurementWindowSeconds: 0.5,
      },
    }).success).toBe(true);
    expect(taskSchema.safeParse({
      ...task,
      recoveryTarget: {
        ...task.recoveryTarget,
        measurementWindowSeconds: 0.505,
      },
    }).success).toBe(false);
    expect(taskSchema.safeParse({
      ...task,
      missionPhases: task.missionPhases.map((phase, index) => index === 0
        ? { ...phase, exit: { kind: "external-push-start", timeoutSeconds: 3.51 } }
        : phase),
    }).success).toBe(false);
    expect(taskSchema.safeParse({
      ...task,
      missionPhases: task.missionPhases.filter((phase) => phase.intent !== "recover"),
    }).success).toBe(false);
    expect(taskSchema.safeParse({
      ...task,
      missionPhases: task.missionPhases.map((phase, index) => index === 2
        ? { ...phase, exit: { kind: "elapsed", afterSeconds: 5.5 } }
        : phase),
    }).success).toBe(false);
    expect(taskSchema.safeParse({
      ...task,
      recoveryRelapse: { ...task.recoveryRelapse, holdSeconds: 0.11 },
    }).success).toBe(false);
    expect(taskSchema.safeParse({
      ...task,
      recoveryRelapse: { ...task.recoveryRelapse, minimumBaseHeightM: 0.33 },
    }).success).toBe(false);
    expect(taskSchema.safeParse({
      ...task,
      recoveryRelapse: { ...task.recoveryRelapse, maximumBodyTiltRad: 0.3 },
    }).success).toBe(false);

    const benchmark = await loadBenchmark(project, "integrated-resilience-mission");
    expect(benchmark).toMatchObject({
      version: 2,
      kind: "mission-suite",
      resetPolicy: "between-cases",
      requiredCapabilities: expect.arrayContaining(["walking", "self-righting", "controlled-stop"]),
    });
    expect(benchmark.cases).toHaveLength(4);
    const objective = await loadObjective(project, "integrated-resilience-mission");
    expect(objective.weights.recoveryRelapse).toBe(20);
    expect(objective.gates.maximumRecoveryRelapses).toBe(0);
  });

  test("Program Controller identity covers local helper modules, not only the entry file", async () => {
    const root = await mkdtemp(join(tmpdir(), "mujica-controller-identity-"));
    try {
      const controllerRoot = join(root, "controllers", "composed");
      await mkdir(controllerRoot, { recursive: true });
      await writeFile(join(controllerRoot, "controller.json"), `${JSON.stringify({
        version: 1, id: "composed", name: "Composed", kind: "program", entry: "controller.py",
        interface: {
          requiredObservations: [{ name: "joint-position", size: 1 }],
          actionChannels: [{ name: "joint-torque", size: 1, low: -1, high: 1 }],
        },
        config: {},
      })}\n`);
      await writeFile(join(controllerRoot, "controller.py"), "from .helper import VALUE\n");
      await writeFile(join(controllerRoot, "helper.py"), "VALUE = 1\n");
      const before = await controllerSourceIdentity(root, "composed");
      await writeFile(join(controllerRoot, "helper.py"), "VALUE = 2\n");
      const after = await controllerSourceIdentity(root, "composed");
      expect(after.hash).not.toBe(before.hash);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
