import { cp, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  assessProjectInception,
  atomicDirectory,
  compileAssembly,
  confined,
  developmentReviewSchema,
  developmentWorkOrderSchema,
  hashJson,
  idSchema,
  listDesignExperimentSeriesIds,
  listResearchLabIds,
  listWorkspaceProjects,
  loadBenchmark,
  loadCandidate,
  loadDesignExperimentSeries,
  loadDevelopmentCharter,
  loadObjective,
  loadProject,
  loadResearchLab,
  loadTraining,
  loadWorkspace,
  resolveProjectDirectory,
  sha256,
  validateProject,
  validateProjectDefinitions,
  writeJson,
  type DevelopmentReview,
  type DevelopmentWorkOrder,
} from "@mujica/core";
import { success } from "./contract";
import { pruneWorkspaceStudioCache, writeWorkspaceStudioSnapshot, type StudioCachePruneOptions } from "@mujica/studio";
import { controllerIdentity, designExperimentSeriesCommand, diagnosticGates, diagnosticHypotheses, evaluatePair, requireBenchmarkLock } from "./commands";
import { policyLabBaselineResolution, type PolicyLabBaselineResolution } from "./research-lab";

async function exists(path: string): Promise<boolean> {
  try { await stat(path); return true; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error; }
}

async function currentDesignExperimentSeries(projectRoot: string) {
  const seriesRoot = join(projectRoot, ".mujica", "design-series");
  const pointerPath = join(seriesRoot, "current.json");
  if (!(await exists(pointerPath))) return null;
  const pointer = JSON.parse(await readFile(pointerPath, "utf8"));
  if (
    pointer.version !== 1
    || typeof pointer.id !== "string"
    || !/^design-series-[a-f0-9]{16}$/.test(pointer.id)
  ) throw new Error("Current Design Experiment Series pointer is invalid");
  const artifactRoot = confined(seriesRoot, pointer.id);
  const manifest = JSON.parse(await readFile(join(artifactRoot, "manifest.json"), "utf8"));
  const resultBytes = await readFile(join(artifactRoot, "result.json"));
  const result = JSON.parse(resultBytes.toString("utf8"));
  if (
    manifest.id !== pointer.id
    || manifest.kind !== "mujica-design-experiment-series-result"
    || manifest.completed !== true
    || manifest.resultHash !== sha256(resultBytes)
    || result.id !== pointer.id
    || result.kind !== manifest.kind
    || result.definition !== pointer.definition
    || result.stage !== pointer.stage
    || result.protectedMechanism?.passed !== true
    || result.route?.trainingAuthorized !== false
  ) throw new Error(`Design Experiment Series '${pointer.id}' failed integrity verification`);
  const definition = await loadDesignExperimentSeries(projectRoot, result.definition);
  if (hashJson(definition) !== result.definitionHash) return null;
  if (
    manifest.definitionHash !== result.definitionHash
    || manifest.retainedProbe !== result.retainedProbe
  ) throw new Error(`Design Experiment Series '${pointer.id}' manifest differs from its immutable result`);
  for (let index = 0; index < manifest.probeIds.length; index += 1) {
    const probeId = manifest.probeIds[index];
    const probeManifest = JSON.parse(await readFile(confined(
      join(projectRoot, ".mujica", "design-probes"),
      `${probeId}/manifest.json`,
    ), "utf8"));
    if (
      probeManifest.id !== probeId
      || probeManifest.completed !== true
      || probeManifest.resultHash !== manifest.probeResultHashes[index]
    ) throw new Error(`Design Experiment Series '${pointer.id}' Probe '${probeId}' identity changed`);
  }
  return {
    id: pointer.id as string,
    hash: manifest.resultHash as string,
    definition: result.definition as string,
    stage: result.stage as string,
    study: result.study as string,
    candidate: result.candidate as string,
    retainedProbe: result.retainedProbe as string,
    exhaustedInterventionClasses: result.exhaustedInterventionClasses as string[],
    sourceClosureComplete: result.sourceClosureComplete as boolean,
    route: result.route,
  };
}

export const PROJECT_TEMPLATES = [{
  id: "hexapod",
  name: "Six-legged walking robot",
  description: "Executable MuJoCo hexapod with a readable tripod gait, nominal capability stage, and contact evidence from six feet.",
}] as const;

export function researchLaneRegressionCoverage(
  applicableBenchmarks: readonly string[],
  primaryBenchmark: string,
  declaredRegressions: readonly string[],
) {
  const required = [...new Set(
    applicableBenchmarks.filter((id) => id !== primaryBenchmark),
  )].sort();
  const declared = [...new Set(declaredRegressions)].sort();
  const declaredSet = new Set(declared);
  const missing = required.filter((id) => !declaredSet.has(id));
  return {
    required,
    declared,
    missing,
    complete: missing.length === 0,
  };
}

async function developmentReviewIds(projectDirectory: string): Promise<string[]> {
  const roots = [join(projectDirectory, "development-reviews")];
  const override = await projectedArtifactRoot(
    projectDirectory,
    "MUJICA_DEVELOPMENT_REVIEW_ROOT",
  );
  if (override !== roots[0]) roots.push(override);
  const ids = new Set<string>();
  for (const root of roots) {
    if (!(await exists(root))) continue;
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (entry.isDirectory() && !entry.isSymbolicLink() && entry.name.startsWith("development-review-") && await exists(join(root, entry.name, "manifest.json"))) ids.add(entry.name);
    }
  }
  return [...ids].sort();
}

async function projectedArtifactRoot(
  projectDirectory: string,
  environmentName:
    | "MUJICA_DEVELOPMENT_REVIEW_ROOT"
    | "MUJICA_DEVELOPMENT_WORK_ORDER_ROOT",
): Promise<string> {
  const override = process.env[environmentName]?.trim();
  if (!override) {
    return join(
      projectDirectory,
      environmentName === "MUJICA_DEVELOPMENT_REVIEW_ROOT"
        ? "development-reviews"
        : "development-work-orders",
    );
  }
  const project = await loadProject(projectDirectory);
  return join(resolve(override), project.manifest.id);
}

export async function projectListCommand(workspaceDirectory: string) {
  const workspace = await loadWorkspace(workspaceDirectory);
  const projects = [];
  for (const project of await listWorkspaceProjects(workspace.rootDir)) {
    const charter = await loadDevelopmentCharter(project.rootDir);
    const inception = await assessProjectInception(project.rootDir);
    projects.push({
      id: project.manifest.id,
      name: project.manifest.name,
      rootDir: project.rootDir,
      isDefault: project.isDefault,
      proposition: charter.proposition,
      northStar: charter.northStar,
      morphology: charter.morphology,
      capabilityStages: charter.capabilityStages.map((stage) => ({ id: stage.id, name: stage.name, status: stage.status })),
      inception: inception.status === "RESEARCH_COMPLETE"
        ? { status: inception.status, route: inception.study.decision.route, studyHash: inception.studyHash }
        : inception,
    });
  }
  return success("project.list", { workspace: workspace.manifest, projects, templates: PROJECT_TEMPLATES });
}

export async function projectInspectCommand(input: string, projectId?: string) {
  const projectDirectory = await resolveProjectDirectory(input, projectId);
  const project = await loadProject(projectDirectory);
  const charter = await loadDevelopmentCharter(project.rootDir);
  const validation = await validateProject(project.rootDir);
  const definitions = await validateProjectDefinitions(project.rootDir);
  const inception = await assessProjectInception(project.rootDir);
  const developmentReviews = await developmentReviewIds(project.rootDir);
  return success("project.inspect", {
    project: project.manifest,
    inception,
    charter,
    assemblies: validation.assemblies.map((assembly) => ({
      id: assembly.id,
      morphology: assembly.morphology,
      observationSize: assembly.observationContract.size,
      actionSize: assembly.actionContract.size,
    })),
    definitions,
    developmentReviews,
  }, project);
}

function resourceAssessment(id: string, label: string, comparator: "<=" | "==", value: number, threshold: number, unit: string) {
  const margin = comparator === "<=" ? threshold - value : -Math.abs(value - threshold);
  return { id, label, comparator, value, threshold, unit, margin, passed: comparator === "<=" ? value <= threshold : value === threshold };
}

type DevelopmentBenchmarkCase = {
  id: string;
  task: string;
  scenario: string;
  seed: number;
  gating: boolean;
  score: number;
  scoreDelta: number;
  resultHash: string;
  metrics: Record<string, any>;
  gates: Array<Record<string, any>>;
  violations: Array<Record<string, any>>;
  violationSeverity: number;
  findings: Array<Record<string, any>>;
  hypotheses: Array<{ kind: "hypothesis"; surface: "controller" | "assembly" | "training"; description: string; rationale: string }>;
  reproduceArgv: string[];
};

type DevelopmentBenchmarkReview = {
  id: string;
  lockHash: string;
  objective: string;
  subject: { assembly: string; controller: string };
  baseline: { assembly: string; controller: string };
  aggregateScore: number;
  aggregateDelta: number;
  status: "PASS" | "FAIL";
  violationCount: number;
  violations: Array<Record<string, any>>;
  worstCase: string | null;
  cases: DevelopmentBenchmarkCase[];
};

export async function projectReviewCommand(input: string, options: { project?: string; assembly?: string; controller?: string }) {
  const projectDirectory = await resolveProjectDirectory(input, options.project);
  const project = await loadProject(projectDirectory);
  const charter = await loadDevelopmentCharter(project.rootDir);
  const assemblyId = options.assembly ?? project.manifest.defaults.assembly;
  const controllerId = options.controller ?? project.manifest.defaults.controller;
  const assembly = await compileAssembly(project.rootDir, assemblyId);
  const controller = await controllerIdentity(project.rootDir, controllerId);
  const constraints = charter.designConstraints;
  const design = {
    subject: {
      totalMassKg: assembly.totalMassKg,
      componentCost: assembly.componentCost,
      actionSize: assembly.actionContract.size,
      observationSize: assembly.observationContract.size,
      contactPointCount: assembly.morphology.contactPoints.length,
    },
    constraints: [
      resourceAssessment("total-mass", "Total compiled mass", "<=", assembly.totalMassKg, constraints.maximumTotalMassKg, "kg"),
      resourceAssessment("component-cost", "Component cost proxy", "<=", assembly.componentCost, constraints.maximumComponentCost, "cost"),
      resourceAssessment("action-size", "Action width", "<=", assembly.actionContract.size, constraints.maximumActionSize, "channels"),
      resourceAssessment("observation-size", "Observation width", "<=", assembly.observationContract.size, constraints.maximumObservationSize, "channels"),
      resourceAssessment("contact-points", "Declared contact points", "==", assembly.morphology.contactPoints.length, constraints.requiredContactPointCount, "points"),
    ],
  };
  const benchmarkIds = [...new Set(charter.capabilityStages.flatMap((stage) => stage.scenarios.map((witness) => witness.benchmark)))].sort();
  const benchmarkReviews: DevelopmentBenchmarkReview[] = [];
  for (const benchmarkId of benchmarkIds) {
    const benchmark = await loadBenchmark(project.rootDir, benchmarkId);
    const compatibleAssemblies = benchmark.compatibleAssemblies ?? [benchmark.baseline.assembly];
    if (!compatibleAssemblies.includes(assemblyId)) continue;
    const lock = await requireBenchmarkLock(project, benchmark);
    const objective = await loadObjective(project.rootDir, benchmark.objective);
    const baseline = await evaluatePair(project, benchmark, benchmark.baseline.assembly, benchmark.baseline.controller);
    const evaluation = assemblyId === benchmark.baseline.assembly && controllerId === benchmark.baseline.controller
      ? baseline
      : await evaluatePair(project, benchmark, assemblyId, controllerId);
    const cases = evaluation.cases.map((item, index) => {
      const gates = diagnosticGates(objective, item, baseline.cases[index]);
      const violations = gates.filter((gate) => gate.enforced && !gate.passed);
      return {
        id: item.case.id,
        task: item.case.task,
        scenario: item.case.scenario,
        seed: item.case.seed,
        gating: item.case.gating !== false,
        score: item.score.total,
        scoreDelta: item.score.total - (baseline.cases[index]?.score.total ?? item.score.total),
        resultHash: item.resultHash,
        metrics: item.metrics,
        gates,
        violations,
        violationSeverity: violations.reduce((sum, gate) => sum + gate.severity, 0),
        findings: violations.map((gate) => ({ kind: "evidence" as const, code: `gate.${gate.id}`, metric: gate.metric, value: gate.value, comparator: gate.comparator, threshold: gate.threshold, margin: gate.margin })),
        hypotheses: diagnosticHypotheses(violations),
        reproduceArgv: ["simulate", project.rootDir, "--assembly", assemblyId, "--controller", controllerId, "--task", item.case.task, "--scenario", item.case.scenario, "--objective", benchmark.objective, "--seed", String(item.case.seed)],
      };
    });
    const gatingCases = cases.filter((item) => item.gating);
    const violations = gatingCases.flatMap((item) => item.violations.map((gate) => ({ case: item.id, ...gate })));
    const ranked = [...gatingCases].sort((left, right) => right.violationSeverity - left.violationSeverity || left.scoreDelta - right.scoreDelta || left.id.localeCompare(right.id));
    benchmarkReviews.push({
      id: benchmark.id,
      lockHash: lock.lockHash,
      objective: benchmark.objective,
      subject: { assembly: assemblyId, controller: controllerId },
      baseline: benchmark.baseline,
      aggregateScore: evaluation.aggregateScore,
      aggregateDelta: evaluation.aggregateScore - baseline.aggregateScore,
      status: violations.length ? "FAIL" as const : "PASS" as const,
      violationCount: violations.length,
      violations,
      worstCase: ranked[0]?.id ?? null,
      cases,
    });
  }
  const stages = charter.capabilityStages.map((stage) => {
    const stageBenchmarkIds = [...new Set(stage.scenarios.map((witness) => witness.benchmark))];
    const reviews = stageBenchmarkIds
      .map((id) => benchmarkReviews.find((review) => review.id === id))
      .filter((review): review is DevelopmentBenchmarkReview => review !== undefined);
    const witnesses = stage.scenarios.map((witness) => {
      const review = benchmarkReviews.find((item) => item.id === witness.benchmark);
      const cases = review?.cases.filter((item) => item.task === witness.task && item.scenario === witness.scenario) ?? [];
      return {
        ...witness,
        applicable: review !== undefined,
        cases: cases.map((item) => item.id),
        passed: review === undefined
          ? null
          : cases.length > 0 && cases.every((item) => item.violations.length === 0),
      };
    });
    return {
      id: stage.id,
      name: stage.name,
      authoredStatus: stage.status,
      observedStatus: reviews.length === 0
        ? "NOT_EVALUATED" as const
        : reviews.every((review) => review.status === "PASS")
          ? "PASS" as const
          : "FAIL" as const,
      benchmarks: reviews.map((review) => ({ id: review.id, status: review.status, lockHash: review.lockHash, violationCount: review.violationCount })),
      witnesses,
      exitCriteria: stage.exitCriteria,
    };
  });
  const designPassed = design.constraints.every((constraint) => constraint.passed);
  const northStarStage = stages.find((stage) => stage.id === charter.northStar.stage)!;
  const northStarBenchmark = benchmarkReviews.find((review) => review.id === charter.northStar.benchmark);
  const northStarBenchmarkStatus = northStarBenchmark?.status ?? "NOT_EVALUATED" as const;
  const numericalNorthStarSatisfied = designPassed && northStarStage.observedStatus === "PASS" && northStarBenchmarkStatus === "PASS";
  const northStarSatisfied = numericalNorthStarSatisfied && !charter.northStar.requireHumanReview;
  const worstCases = benchmarkReviews.flatMap((review) => review.cases.filter((item) => item.gating).map((item) => ({ benchmark: review.id, ...item })))
    .filter((item) => item.violationSeverity > 0)
    .sort((left, right) => right.violationSeverity - left.violationSeverity || left.id.localeCompare(right.id));
  const interventionSurfaces = [
    ...(!designPassed ? [{ surface: "design" as const, rationale: "One or more compiled design resource constraints failed." }] : []),
    ...[...new Map(worstCases.flatMap((item) => item.hypotheses).map((hypothesis) => [hypothesis.surface, { surface: hypothesis.surface, rationale: hypothesis.rationale }])).values()],
    ...(numericalNorthStarSatisfied && charter.northStar.requireHumanReview ? [{ surface: "human-review" as const, rationale: "Numerical gates pass; inspect the authoritative replay before accepting the capability claim." }] : []),
  ];
  const review = developmentReviewSchema.parse({
    version: 1,
    kind: "mujica-development-review",
    project: project.manifest.id,
    charterHash: hashJson(charter),
    morphologyHash: hashJson(assembly.morphology),
    subject: { assembly: assemblyId, assemblyHash: assembly.assemblyHash, controller: controllerId, controllerHash: controller.hash, controllerKind: controller.definition.kind },
    design,
    benchmarks: benchmarkReviews,
    stages,
    northStar: {
      ...charter.northStar,
      satisfied: northStarSatisfied,
      numericalSatisfied: numericalNorthStarSatisfied,
      humanReviewStatus: charter.northStar.requireHumanReview ? "REQUIRED" as const : "NOT_REQUIRED" as const,
      designPassed,
      stageStatus: northStarStage.observedStatus,
      benchmarkStatus: northStarBenchmarkStatus,
    },
    summary: {
      status: northStarSatisfied
        ? "NORTH_STAR_SATISFIED" as const
        : numericalNorthStarSatisfied && charter.northStar.requireHumanReview
          ? "HUMAN_REVIEW_REQUIRED" as const
          : "DEVELOPMENT_REQUIRED" as const,
      designPassed,
      passedStages: stages.filter((stage) => stage.observedStatus === "PASS").length,
      totalStages: stages.length,
      violationCount: benchmarkReviews.reduce((sum, review) => sum + review.violationCount, 0),
      worstCase: worstCases[0] ? { benchmark: worstCases[0].benchmark, case: worstCases[0].id, severity: worstCases[0].violationSeverity } : null,
      interventionSurfaces,
    },
  });
  const reviewHash = hashJson(review);
  const id = `development-review-${reviewHash.slice(0, 16)}`;
  const reviewRoot = await projectedArtifactRoot(
    project.rootDir,
    "MUJICA_DEVELOPMENT_REVIEW_ROOT",
  );
  const target = join(reviewRoot, id);
  if (!(await exists(join(target, "manifest.json")))) await atomicDirectory(target, async (directory) => {
    await writeJson(join(directory, "review.json"), review);
    await writeJson(join(directory, "manifest.json"), {
      version: 1,
      id,
      kind: review.kind,
      project: project.manifest.id,
      reviewHash,
      charterHash: review.charterHash,
      subject: review.subject,
      status: review.summary.status,
      northStarSatisfied,
      completed: true,
    });
    const stageLines = stages.map((stage) => `- ${stage.observedStatus}: ${stage.id} (${stage.benchmarks.map((benchmark) => benchmark.id).join(", ")})`).join("\n");
    const constraintLines = design.constraints.map((constraint) => `- ${constraint.passed ? "PASS" : "FAIL"}: ${constraint.label} ${constraint.value} ${constraint.comparator} ${constraint.threshold} ${constraint.unit}`).join("\n");
    await writeFile(join(directory, "report.md"), `# Development Review ${id}\n\nNorth star: **${review.summary.status}**\n\n## Design envelope\n\n${constraintLines}\n\n## Capability stages\n\n${stageLines}\n`);
  });
  await writeJson(join(reviewRoot, "current.json"), { version: 1, id, reviewHash });
  const nextActions = [];
  if (!designPassed) nextActions.push({ id: "inspect-assembly", description: "Inspect the compiled Assembly and resource inventory before changing behavior", argv: ["assembly", "inspect", project.rootDir, "--assembly", assemblyId], effect: "read-only" as const });
  if (worstCases[0]) {
    nextActions.push({ id: "diagnose-worst-benchmark", description: `Diagnose the worst locked case '${worstCases[0].id}'`, argv: ["diagnose", project.rootDir, "--assembly", assemblyId, "--controller", controllerId, "--benchmark", worstCases[0].benchmark], effect: "read-only" as const });
    nextActions.push({ id: "reproduce-worst-case", description: "Persist the worst case for trajectory and visual inspection", argv: worstCases[0].reproduceArgv, effect: "creates-artifact" as const });
  }
  nextActions.push({ id: "open-studio", description: "Project this Review beside the authoritative robot replay", argv: ["studio", project.rootDir], effect: "creates-artifact" as const });
  return success("project.review", { id, reviewHash, path: target, review }, project, [{ kind: "development-review", id, path: target, immutable: true }], nextActions);
}

async function verifiedDevelopmentReview(projectDirectory: string, requestedId?: string): Promise<{ id: string; reviewHash: string; review: DevelopmentReview; path: string }> {
  const projectRoot = join(projectDirectory, "development-reviews");
  const projectedRoot = await projectedArtifactRoot(
    projectDirectory,
    "MUJICA_DEVELOPMENT_REVIEW_ROOT",
  );
  const root = requestedId
    ? await exists(join(projectedRoot, requestedId, "manifest.json"))
      ? projectedRoot
      : projectRoot
    : await exists(join(projectedRoot, "current.json"))
      ? projectedRoot
      : projectRoot;
  let id = requestedId;
  let pointer: Record<string, any> | null = null;
  if (!id) {
    const currentPointer: Record<string, any> = JSON.parse(await readFile(join(root, "current.json"), "utf8"));
    if (currentPointer.version !== 1 || typeof currentPointer.id !== "string") throw new Error("Current Development Review pointer is invalid");
    pointer = currentPointer;
    id = currentPointer.id;
  }
  if (!/^development-review-[a-f0-9]{16}$/.test(id)) throw new Error(`Invalid Development Review id '${id}'`);
  const path = confined(root, id);
  const manifest = JSON.parse(await readFile(join(path, "manifest.json"), "utf8"));
  const review = developmentReviewSchema.parse(JSON.parse(await readFile(join(path, "review.json"), "utf8")));
  const reviewHash = hashJson(review);
  if (
    manifest.version !== 1
    || manifest.id !== id
    || manifest.kind !== review.kind
    || manifest.project !== review.project
    || manifest.reviewHash !== reviewHash
    || manifest.completed !== true
    || id !== `development-review-${reviewHash.slice(0, 16)}`
    || (pointer !== null && (pointer.id !== id || pointer.reviewHash !== reviewHash))
  ) throw new Error(`Development Review '${id}' failed integrity verification`);
  const project = await loadProject(projectDirectory);
  if (review.project !== project.manifest.id) throw new Error(`Development Review '${id}' belongs to another project`);
  const charter = await loadDevelopmentCharter(projectDirectory);
  if (review.charterHash !== hashJson(charter)) throw new Error(`Development Review '${id}' is stale because the Development Charter changed`);
  const assembly = await compileAssembly(projectDirectory, review.subject.assembly);
  if (review.subject.assemblyHash !== assembly.assemblyHash || review.morphologyHash !== hashJson(assembly.morphology)) {
    throw new Error(`Development Review '${id}' is stale because Assembly '${review.subject.assembly}' changed`);
  }
  const controller = await controllerIdentity(projectDirectory, review.subject.controller);
  if (review.subject.controllerHash !== controller.hash || review.subject.controllerKind !== controller.definition.kind) {
    throw new Error(`Development Review '${id}' is stale because Controller '${review.subject.controller}' changed`);
  }
  for (const benchmark of review.benchmarks) {
    const lock = JSON.parse(await readFile(confined(projectDirectory, `benchmarks/${benchmark.id}.lock.json`), "utf8"));
    if (lock.lockHash !== benchmark.lockHash) {
      throw new Error(`Development Review '${id}' is stale because Benchmark lock '${benchmark.id}' changed`);
    }
  }
  return { id, reviewHash, review, path };
}

function laneKind(kind: "controller" | "policy" | "development") {
  return kind === "controller" ? "controller-code" as const : kind === "policy" ? "rl-policy" as const : "complete-design" as const;
}

function laneCoversSurface(kind: "controller-code" | "rl-policy" | "complete-design", surface: string): boolean {
  if (surface === "controller") return kind === "controller-code" || kind === "rl-policy";
  if (surface === "training") return kind === "rl-policy";
  if (surface === "assembly" || surface === "design") return kind === "complete-design";
  return false;
}

export async function projectWorkCommand(input: string, options: { project?: string; review?: string }) {
  const projectDirectory = await resolveProjectDirectory(input, options.project);
  const project = await loadProject(projectDirectory);
  const projectInception = await assessProjectInception(project.rootDir);
  if (projectInception.status !== "RESEARCH_COMPLETE") {
    throw new Error(
      `Project '${project.manifest.id}' is a demo fixture. Complete and declare a Prior Art Study before generating autonomous Development Work Orders.`,
    );
  }
  const verified = await verifiedDevelopmentReview(project.rootDir, options.review);
  const { review } = verified;
  const charter = await loadDevelopmentCharter(project.rootDir);
  const blockers = review.benchmarks.flatMap((benchmark) => benchmark.cases
    .filter((item) => item.gating && item.violations.length > 0)
    .map((item) => ({
      benchmark: benchmark.id,
      case: item.id,
      severity: item.violationSeverity,
      violations: item.violations,
      hypotheses: item.hypotheses,
      reproduceArgv: item.reproduceArgv,
    })))
    .sort((left, right) => right.severity - left.severity || left.benchmark.localeCompare(right.benchmark) || left.case.localeCompare(right.case))
    .map((item, index) => ({ rank: index + 1, ...item }));
  const failingBenchmarks = new Set(blockers.map((item) => item.benchmark));
  const lanes: DevelopmentWorkOrder["lanes"] = [];
  const reviewedController = await controllerIdentity(project.rootDir, review.subject.controller);
  let reviewedProgramPrior: string | null = null;
  if (reviewedController.definition.kind === "policy") {
    const architecture = JSON.parse(await readFile(confined(
      project.rootDir,
      `policies/${reviewedController.definition.policy}/architecture.json`,
    ), "utf8"));
    if (architecture.actionTransform?.kind === "program-controller-residual") {
      reviewedProgramPrior = typeof architecture.actionTransform.controllerId === "string"
        ? architecture.actionTransform.controllerId
        : null;
    }
  }
  for (const labId of await listResearchLabIds(project.rootDir)) {
    const lab = await loadResearchLab(project.rootDir, labId);
    if (!failingBenchmarks.has(lab.benchmark)) continue;
    let compatible = false;
    let subject: { assembly: string; controller: string; training?: string; candidate?: string };
    let followupController: string;
    let baseline: PolicyLabBaselineResolution | null = null;
    if (lab.execution.kind === "controller") {
      compatible = lab.execution.assembly === review.subject.assembly
        && (
          (review.subject.controllerKind === "program" && lab.execution.controller === review.subject.controller)
          || (review.subject.controllerKind === "policy" && lab.execution.controller === reviewedProgramPrior)
        );
      subject = { assembly: lab.execution.assembly, controller: lab.execution.controller };
      followupController = lab.execution.controller;
    } else if (lab.execution.kind === "policy") {
      const training = await loadTraining(project.rootDir, lab.execution.training);
      compatible = training.assembly === review.subject.assembly
        && (review.subject.controllerKind === "policy"
          ? lab.execution.controller === review.subject.controller
          : lab.execution.referenceController === review.subject.controller);
      subject = { assembly: training.assembly, controller: lab.execution.controller, training: lab.execution.training };
      followupController = lab.execution.controller;
      if (compatible) baseline = await policyLabBaselineResolution(project, lab);
    } else {
      const candidate = await loadCandidate(project.rootDir, lab.execution.candidate);
      compatible = (
        candidate.baseline.assembly === review.subject.assembly
        && candidate.baseline.controller === review.subject.controller
      ) || (
        candidate.proposed.assembly === review.subject.assembly
        && candidate.proposed.controller === review.subject.controller
      );
      subject = { assembly: candidate.proposed.assembly, controller: candidate.proposed.controller, candidate: candidate.id };
      followupController = candidate.proposed.controller;
    }
    if (!compatible) continue;
    const program = await readFile(confined(project.rootDir, lab.program));
    const kind = laneKind(lab.execution.kind);
    const blockerCases = blockers.filter((item) => item.benchmark === lab.benchmark).map((item) => item.case);
    const regressionCoverage = researchLaneRegressionCoverage(
      review.benchmarks.map((benchmark) => benchmark.id),
      lab.benchmark,
      lab.regressions,
    );
    lanes.push({
      id: `${kind}-${lab.id}`,
      kind,
      researchLab: lab.id,
      labHash: hashJson(lab),
      programHash: sha256(program),
      primaryBenchmark: lab.benchmark,
      blockerCases,
      regressions: lab.regressions,
      regressionCoverage,
      ...(lab.screening ? {
        screening: {
          ...lab.screening,
          promotionAuthority: false as const,
        },
      } : {}),
      subject,
      ...(baseline ? { baseline: {
        mode: baseline.mode,
        controller: baseline.controller,
        requestedController: baseline.requestedController,
        requestedPolicy: baseline.requestedPolicy,
        issues: baseline.issues,
      } } : {}),
      editablePaths: lab.editable.paths,
      budget: lab.budget,
      promotion: lab.promotion,
      runArgv: ["research", "run", project.rootDir, "--lab", lab.id, "--iterations", "1", "--agent-command", "<agent-command>"],
      reviewArgv: ["project", "review", project.rootDir, "--assembly", subject.assembly, "--controller", followupController],
    });
  }
  lanes.sort((left, right) => {
    const leftRank = Math.min(...left.blockerCases.map((caseId) => blockers.find((item) => item.benchmark === left.primaryBenchmark && item.case === caseId)!.rank));
    const rightRank = Math.min(...right.blockerCases.map((caseId) => blockers.find((item) => item.benchmark === right.primaryBenchmark && item.case === caseId)!.rank));
    return leftRank - rightRank || left.kind.localeCompare(right.kind) || left.researchLab.localeCompare(right.researchLab);
  });
  const uncoveredSurfaces = review.summary.interventionSurfaces.filter((item) => !lanes.some((lane) => laneCoversSurface(lane.kind, item.surface)));
  const lastPassedStageIndex = review.stages.reduce(
    (latest, stage, index) => stage.observedStatus === "PASS" ? index : latest,
    -1,
  );
  const nextUnevaluatedStage = review.stages.find(
    (stage, index) => index > lastPassedStageIndex && stage.observedStatus === "NOT_EVALUATED",
  ) ?? review.stages.find((stage) => stage.observedStatus === "NOT_EVALUATED");
  const inceptionStage = nextUnevaluatedStage
    ? charter.capabilityStages.find((stage) => stage.id === nextUnevaluatedStage.id)
    : undefined;
  let currentSeries = await currentDesignExperimentSeries(project.rootDir);
  if (!currentSeries && inceptionStage) {
    const matchingSeries = [];
    for (const seriesId of await listDesignExperimentSeriesIds(project.rootDir)) {
      const definition = await loadDesignExperimentSeries(project.rootDir, seriesId);
      if (definition.stage === inceptionStage.id) matchingSeries.push(seriesId);
    }
    if (matchingSeries.length > 1) {
      throw new Error(`Capability stage '${inceptionStage.id}' has multiple Design Experiment Series; run the intended 'mujica design series' command explicitly`);
    }
    if (matchingSeries.length === 1) {
      await designExperimentSeriesCommand(project.rootDir, matchingSeries[0]!);
      currentSeries = await currentDesignExperimentSeries(project.rootDir);
    }
  }
  const inceptionSeries = currentSeries?.stage === inceptionStage?.id
    ? currentSeries
    : null;
  const inception: DevelopmentWorkOrder["inception"] = (
    review.summary.status === "DEVELOPMENT_REQUIRED"
    && review.summary.designPassed
    && blockers.length === 0
    && lanes.length === 0
    && uncoveredSurfaces.length === 0
    && inceptionStage !== undefined
  ) ? {
      kind: "capability-inception",
      reason: "next-stage-has-no-applicable-benchmark",
      stage: {
        id: inceptionStage.id,
        name: inceptionStage.name,
        question: inceptionStage.question,
        authoredStatus: inceptionStage.status,
      },
      subject: {
        assembly: review.subject.assembly,
        controller: review.subject.controller,
      },
      referenceEvidenceScopes: inceptionStage.evidenceScopes ?? [],
      regressionBenchmarks: review.benchmarks
        .filter((benchmark) => benchmark.status === "PASS")
        .map((benchmark) => benchmark.id),
      requiredArtifacts: inceptionStage.inception.requiredArtifacts,
      developmentEmphasis:
        inceptionSeries?.route.nextDevelopmentEmphasis
        ?? inceptionStage.inception.developmentEmphasis,
      rationale:
        inceptionSeries?.route.rationale
        ?? inceptionStage.inception.rationale,
      switchCondition:
        inceptionSeries?.route.switchCondition
        ?? inceptionStage.inception.switchCondition,
      experimentSeries: inceptionSeries,
      authorityBoundary: {
        mechanismFirst: true,
        trainingAuthorized: false,
        benchmarkLockRequired: true,
        designFeasibilityRequired:
          inceptionStage.inception.requiredArtifacts.includes("design-study"),
        capabilityClaim: "new-applicable-evidence-required",
      },
      reviewArgv: [
        "project",
        "review",
        project.rootDir,
        "--assembly",
        review.subject.assembly,
        "--controller",
        review.subject.controller,
      ],
    } : null;
  const status = review.summary.status === "NORTH_STAR_SATISFIED"
    ? "NORTH_STAR_SATISFIED" as const
    : review.summary.status === "HUMAN_REVIEW_REQUIRED"
      ? "HUMAN_REVIEW_REQUIRED" as const
      : inception !== null
        ? "CAPABILITY_INCEPTION_REQUIRED" as const
      : lanes.length === 0
        ? "NO_ELIGIBLE_LANES" as const
        : lanes.some((lane) => !lane.regressionCoverage.complete)
          ? "REGRESSION_COVERAGE_REQUIRED" as const
        : uncoveredSurfaces.length
          ? "PARTIALLY_ROUTED" as const
          : "READY" as const;
  const workOrder = developmentWorkOrderSchema.parse({
    version: 1,
    kind: "mujica-development-work-order",
    project: project.manifest.id,
    charterHash: review.charterHash,
    review: { id: verified.id, hash: verified.reviewHash },
    subject: review.subject,
    status,
    blockers,
    lanes,
    uncoveredSurfaces,
    inception,
    authorityBoundary: {
      prioritization: "derived",
      experimentDecision: "locked-judge",
      sourcePromotion: "verdict-governed",
      northStarClaim: "new-development-review-required",
    },
  });
  const workOrderHash = hashJson(workOrder);
  const id = `development-work-order-${workOrderHash.slice(0, 16)}`;
  const workOrderRoot = await projectedArtifactRoot(
    project.rootDir,
    "MUJICA_DEVELOPMENT_WORK_ORDER_ROOT",
  );
  const target = join(workOrderRoot, id);
  if (!(await exists(join(target, "manifest.json")))) await atomicDirectory(target, async (directory) => {
    await writeJson(join(directory, "work-order.json"), workOrder);
    await writeJson(join(directory, "manifest.json"), {
      version: 1,
      id,
      kind: workOrder.kind,
      project: project.manifest.id,
      workOrderHash,
      reviewId: verified.id,
      reviewHash: verified.reviewHash,
      status,
      completed: true,
    });
    const inceptionReport = inception
      ? `\n\n## Capability inception\n\n- Stage: ${inception.stage.id}\n- Question: ${inception.stage.question}\n- Development emphasis: ${inception.developmentEmphasis}\n- Rationale: ${inception.rationale}\n- Required artifacts: ${inception.requiredArtifacts.join(", ")}\n- Switch condition: ${inception.switchCondition}\n- Regression Benchmarks: ${inception.regressionBenchmarks.join(", ") || "none"}\n${inception.experimentSeries ? `- Experiment Series: ${inception.experimentSeries.id}\n- Retained Probe: ${inception.experimentSeries.retainedProbe}\n- Exhausted intervention classes: ${inception.experimentSeries.exhaustedInterventionClasses.join(", ")}\n- Frozen source closure: ${inception.experimentSeries.sourceClosureComplete ? "complete" : "legacy result-only"}\n` : ""}`
      : "";
    await writeFile(join(directory, "report.md"), `# Development Work Order ${id}\n\nStatus: **${status}**\n\nBlockers: ${blockers.length}\n\nEligible lanes: ${lanes.length}\n\n${lanes.map((lane) => `- ${lane.kind}: ${lane.researchLab} → ${lane.primaryBenchmark}${lane.regressionCoverage.complete ? "" : ` · missing regressions: ${lane.regressionCoverage.missing.join(", ")}`}`).join("\n") || "- No eligible Research Lab."}${inceptionReport}\n`);
  });
  await writeJson(join(workOrderRoot, "current.json"), { version: 1, id, workOrderHash });
  return success("project.work", { id, workOrderHash, path: target, workOrder }, project, [{ kind: "development-work-order", id, path: target, immutable: true }], [
    ...lanes.filter((lane) => lane.regressionCoverage.complete).map((lane) => ({ id: `run-${lane.id}`, description: `Run one ${lane.kind} experiment through '${lane.researchLab}'`, argv: lane.runArgv, effect: "mutates-project" as const })),
    ...(inception ? [{
      id: `inspect-${inception.stage.id}-inception`,
      description: inception.experimentSeries
        ? `Inspect the retained mechanism and falsified intervention series before changing the '${inception.stage.id}' capability`
        : `Inspect project definitions before authoring the '${inception.stage.id}' capability artifacts named by this Work Order`,
      argv: inception.experimentSeries
        ? ["design", "series", project.rootDir, "--series", inception.experimentSeries.definition]
        : ["project", "inspect", project.rootDir],
      effect: inception.experimentSeries ? "creates-artifact" as const : "read-only" as const,
    }] : []),
    { id: "open-studio", description: "Inspect blockers and eligible lanes beside robot evidence", argv: ["studio", project.rootDir], effect: "creates-artifact" as const },
  ]);
}

async function copyTemplate(templateRoot: string, destination: string): Promise<void> {
  for (const entry of await readdir(templateRoot, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) throw new Error(`Project template contains a symlink: ${entry.name}`);
    await cp(join(templateRoot, entry.name), join(destination, entry.name), { recursive: true });
  }
}

export async function projectCreateCommand(workspaceDirectory: string, input: { id: string; name: string; template: string }) {
  const id = idSchema.parse(input.id);
  const name = input.name.trim();
  if (!name) throw new Error("Project name must not be empty");
  const template = PROJECT_TEMPLATES.find((item) => item.id === input.template);
  if (!template) throw new Error(`Unknown project template '${input.template}'`);
  const workspace = await loadWorkspace(workspaceDirectory);
  const target = join(workspace.projectsDir, id);
  if (await exists(target)) throw new Error(`Workspace project '${id}' already exists`);
  const templateRoot = resolve(import.meta.dir, "..", "templates", template.id);
  if (!(await exists(join(templateRoot, "mujica.json")))) throw new Error(`Project template '${template.id}' is unavailable`);
  await atomicDirectory(target, async (temporary) => {
    await copyTemplate(templateRoot, temporary);
    for (const filename of ["mujica.json", "mujica-artifacts.json", "development-charter.json", "morphology.json"]) {
      const path = join(temporary, filename);
      const rendered = (await readFile(path, "utf8"))
        .replaceAll("__PROJECT_ID__", id)
        .replaceAll("__PROJECT_NAME__", name);
      await writeFile(path, rendered);
    }
    await validateProject(temporary);
    await validateProjectDefinitions(temporary);
  });
  const project = await loadProject(target);
  const charter = await loadDevelopmentCharter(target);
  const inception = await assessProjectInception(target);
  return success("project.create", {
    project: project.manifest,
    inception,
    charter,
    template: template.id,
    path: target,
  }, project, [], [
    { id: "project.inception", description: "Complete a source- and license-verified Prior Art Study before promoting this fixture into autonomous robot development", argv: ["project", "inspect", target], effect: "read-only" },
    { id: "benchmark.lock", description: "Freeze the starter capability benchmark before evaluation", argv: ["benchmark", "lock", target, "--benchmark", project.manifest.defaults.benchmark], effect: "mutates-project" },
    { id: "simulate", description: "Run the starter scenario", argv: ["simulate", target, "--assembly", project.manifest.defaults.assembly, "--controller", project.manifest.defaults.controller, "--task", project.manifest.defaults.task, "--scenario", project.manifest.defaults.scenario], effect: "creates-artifact" },
    { id: "studio.workspace", description: "Regenerate the Workspace Studio to include the project", argv: ["studio", workspace.rootDir], effect: "creates-artifact" },
  ]);
}

export async function workspaceStudioCommand(workspaceDirectory: string) {
  const workspace = await loadWorkspace(workspaceDirectory);
  const result = await writeWorkspaceStudioSnapshot(workspace.rootDir);
  const nextActions = [];
  const seen = new Set<string>();
  for (const project of result.snapshot.projects) {
    for (const action of project.nextActions) {
      const key = action.argv.join("\0");
      if (seen.has(key)) continue;
      seen.add(key);
      nextActions.push(action);
    }
  }
  return success("studio", {
    id: result.id,
    workspace: workspace.manifest,
    projects: result.snapshot.projects.map((project) => ({
      id: project.id,
      name: project.name,
      studio: project.studio?.id ?? null,
      diagnostics: project.diagnostics,
    })),
    indexPath: result.indexPath,
    openPath: result.openPath,
    retention: result.retention,
  }, undefined, [{ kind: "workspace-studio-snapshot", id: result.id, path: result.path, immutable: false }], nextActions);
}

export async function workspaceStudioGcCommand(workspaceDirectory: string, options: StudioCachePruneOptions = {}) {
  const workspace = await loadWorkspace(workspaceDirectory);
  const result = await pruneWorkspaceStudioCache(join(workspace.rootDir, ".mujica", "studio"), options);
  return success("studio.gc", { ...result, workspace: workspace.manifest });
}
