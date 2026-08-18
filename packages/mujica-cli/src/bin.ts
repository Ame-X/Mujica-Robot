#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { loadProject, resolveProjectDirectory, WORKSPACE_MANIFEST } from "@mujica/core";
import { failure } from "./contract";
import { hardwareCaptureCommand, hardwareCaptureInspectCommand, hardwareCapturePlanInspectCommand, hardwareCapturePlanListCommand, hardwareExportCommand, hardwareVerifyCommand } from "./hardware";
import {
  assemblyCompareCommand, assemblyCompileCommand, assemblyInspectCommand, benchmarkLockCommand, calibrateCommand, calibrationInspectCommand, calibrationListCommand, calibrationPromoteCommand, candidateCommand, componentInspectCommand, componentListCommand, controllerInspectCommand, controllerListCommand, designAnalyzeCommand, designExperimentSeriesCommand, designProbeCommand, designRenderCommand, designStudyCommand, diagnoseCommand, domainInspectCommand, domainListCommand, driverInspectCommand, driverListCommand, evaluateCommand, inspectCommand,
  policiesCommand, policyInspectCommand, policyRequalifyCommand, policyRevisionInspectCommand, policyRevisionsCommand, researchCommand, revisionInspectCommand, revisionsCommand, formatSimulateHuman, simulateCommand, studioCaptureCommand, studioCommand, studioGcCommand, studioLiveCommand, studioStorageCommand, trainCommand, trainingResearchCommand, validateCommand,
} from "./commands";
import { researchBriefCommand, researchBriefInspectCommand, researchLabInspectCommand, researchLabListCommand, researchLabRunCommand, researchLabStatusCommand, researchReviewInspectCommand, researchTimelineStudioCommand } from "./research-lab";
import { evidenceInspectCommand, observationInspectCommand, observationListCommand, observationRecordCommand } from "./evidence";
import { projectCreateCommand, projectInspectCommand, projectListCommand, projectReviewCommand, projectWorkCommand, workspaceStudioCommand, workspaceStudioGcCommand } from "./project";
import { twinAuditCommand, twinInspectCommand, twinStudioCommand } from "./twin";
import { authorityCounterfactualCommand, authorityCounterfactualStudioCommand } from "./authority";
import { reflexSearchCommand } from "./reflex";
import { artifactsCheckCommand, artifactsHydrateCommand, artifactsInspectCommand } from "./artifacts";

const HELP = `mujica — AI-native robot development harness

USAGE
  mujica project list <workspace> [--json]
  mujica project inspect <workspace-or-project> [--project ID] [--json]
  mujica project create <workspace> --id ID --name NAME --template hexapod [--json]
  mujica project review <workspace-or-project> [--project ID] [--assembly ID] [--controller ID] [--json]
  mujica project work <workspace-or-project> [--project ID] [--review ID] [--json]
  mujica validate <project> [--runtime-ready] [--json]
  mujica inspect <project> [--json]
  mujica artifacts inspect <project> [--json]
  mujica artifacts check <project> [--runtime-ready] [--json]
  mujica artifacts hydrate <project> [--json]
  mujica component list <project> [--json]
  mujica component inspect <project> --component ID [--json]
  mujica domain list <project> [--json]
  mujica domain inspect <project> --domain ID [--json]
  mujica driver list <project> [--json]
  mujica driver inspect <project> --driver ID [--json]
  mujica calibration list <project> [--json]
  mujica calibration inspect <project> --calibration ID [--json]
  mujica calibration promote <project> --run ID [--json]
  mujica calibrate <project> --calibration ID [--json]
  mujica controller list <project> [--json]
  mujica controller inspect <project> --controller ID [--json]
  mujica assembly inspect|compile <project> --assembly ID [--json]
  mujica assembly compare <project> --from ID --to ID [--json]
  mujica design render <project> --assembly ID [--json]
  mujica design analyze <project> --assembly ID [--samples N] [--json]
  mujica design study <project> --study ID [--json]
  mujica design probe <project> --study ID --candidate ID [--json]
  mujica design series <project> --series ID [--json]
  mujica simulate <project> [--assembly ID] [--controller ID] [--task ID] [--scenario ID] [--seed N] [--checkpoint-steps N] [--full-trajectory]
  mujica studio <project> [--run ID] [--compare-run ID] [--json]
  mujica studio <project> --live [--assembly ID] [--controller ID] [--task ID] [--scenario ID] [--objective ID] [--seed N] [--port N] [--diagnostic-trace] [--json]
  mujica studio <project> --research-lab ID [--session ID [--experiment ID]] [--json]
  mujica studio <project> --capture ID --episode ID [--json]
  mujica studio <project> --twin-audit ID [--json]
  mujica studio <project> --authority-counterfactual ID [--case ID] [--json]
  mujica studio storage <project> ([--run ID] | --all) [--apply] [--json]
  mujica studio gc <workspace-or-project> [--project ID] [--keep N] [--dry-run] [--preserve ID] [--json]
  mujica twin audit <project> --capture ID --episode ID [--json]
  mujica twin inspect <project> --audit ID [--transition N] [--json]
  mujica evidence inspect <project> (--run ID --time S [--compare-run ID] | --capture ID (--event N | --episode ID --time S)) [--json]
  mujica observation list <project> [--json]
  mujica observation inspect <project> --observation ID [--json]
  mujica observation record <project> --input PATH --observer NAME [--json]
  mujica hardware export <project> --target ID [--json]
  mujica hardware verify <project> --bundle ID --evidence PATH [--json]
  mujica capture list <project> [--json]
  mujica capture inspect <project> (--plan ID | --capture ID) [--json]
  mujica capture run <project> --plan ID --operator NAME [--driver PATH] [--driver-arg ARG] [--driver-input PATH] [--authorization PATH] [--json]
  mujica train <project> --training ID [--seed N]
  mujica train-research <project> --research ID [--iterations N] [--agent-command CMD] [--json]
  mujica policies <project> [--json]
  mujica policy inspect <project> --policy ID [--json]
  mujica policy requalify <project> --policy ID --assembly ID [--json]
  mujica policy counterfactual <project> --assembly ID --controller ID --policy ID --benchmark ID --profile ID [--json]
  mujica policy reflex-search <project> --assembly ID --controller ID --policy ID --benchmark ID --task ID --scenarios CSV --case-seed-base N --action-axes CSV [--seeds-per-scenario N] [--samples N] [--seed N] [--segments N] [--reflex-duration S] [--outcome-horizon S] [--maximum-delta X] [--json]
  mujica policy-revisions <project> [--json]
  mujica policy-revision inspect <project> --revision ID [--json]
  mujica benchmark lock <project> --benchmark ID [--json]
  mujica evaluate <project> [--assembly ID] [--controller ID] [--benchmark ID] [--checkpoint-steps N] [--json]
  mujica diagnose <project> [--assembly ID] [--controller ID] [--benchmark ID] [--checkpoint-steps N] [--json]
  mujica candidate <project> --candidate ID [--apply] [--json]
  mujica research list <project> [--json]
  mujica research inspect|status <project> --lab ID [--json]
  mujica research brief <project> --lab ID --observation ID [--observation ID] [--json]
  mujica research brief inspect <project> --brief ID [--json]
  mujica research review inspect <project> --lab ID --session ID --experiment ID [--json]
  mujica research run <project> --lab ID [--brief ID] --iterations N --agent-command CMD [--json]
  mujica research <project> --research ID [--iterations N] [--agent-command CMD] [--json]
  mujica revisions <project> [--json]
  mujica revision inspect <project> --revision ID [--json]
`;

const CAPABILITIES = [
  { id: "project.list", usage: "mujica project list <workspace> [--json]", effect: "read-only" },
  { id: "project.inspect", usage: "mujica project inspect <workspace-or-project> [--project ID] [--json]", effect: "read-only" },
  { id: "project.create", usage: "mujica project create <workspace> --id ID --name NAME --template hexapod [--json]", effect: "mutates-project" },
  { id: "project.review", usage: "mujica project review <workspace-or-project> [--project ID] [--assembly ID] [--controller ID] [--json]", effect: "creates-artifact" },
  { id: "project.work", usage: "mujica project work <workspace-or-project> [--project ID] [--review ID] [--json]", effect: "creates-artifact" },
  { id: "validate", usage: "mujica validate <project> [--runtime-ready] [--json]", effect: "read-only" },
  { id: "inspect", usage: "mujica inspect <project> [--json]", effect: "read-only" },
  { id: "artifacts.inspect", usage: "mujica artifacts inspect <project> [--json]", effect: "read-only" },
  { id: "artifacts.check", usage: "mujica artifacts check <project> [--runtime-ready] [--json]", effect: "read-only" },
  { id: "artifacts.hydrate", usage: "mujica artifacts hydrate <project> [--json]", effect: "creates-artifact" },
  { id: "component.list", usage: "mujica component list <project> [--json]", effect: "read-only" },
  { id: "component.inspect", usage: "mujica component inspect <project> --component ID [--json]", effect: "read-only" },
  { id: "domain.list", usage: "mujica domain list <project> [--json]", effect: "read-only" },
  { id: "domain.inspect", usage: "mujica domain inspect <project> --domain ID [--json]", effect: "read-only" },
  { id: "driver.list", usage: "mujica driver list <project> [--json]", effect: "read-only" },
  { id: "driver.inspect", usage: "mujica driver inspect <project> --driver ID [--json]", effect: "read-only" },
  { id: "calibration.list", usage: "mujica calibration list <project> [--json]", effect: "read-only" },
  { id: "calibration.inspect", usage: "mujica calibration inspect <project> --calibration ID [--json]", effect: "read-only" },
  { id: "calibration.promote", usage: "mujica calibration promote <project> --run ID [--json]", effect: "mutates-project" },
  { id: "calibrate", usage: "mujica calibrate <project> --calibration ID [--json]", effect: "creates-artifact" },
  { id: "controller.list", usage: "mujica controller list <project> [--json]", effect: "read-only" },
  { id: "controller.inspect", usage: "mujica controller inspect <project> --controller ID [--json]", effect: "read-only" },
  { id: "assembly.inspect", usage: "mujica assembly inspect <project> --assembly ID [--json]", effect: "read-only" },
  { id: "assembly.compile", usage: "mujica assembly compile <project> --assembly ID [--json]", effect: "creates-artifact" },
  { id: "assembly.compare", usage: "mujica assembly compare <project> --from ID --to ID [--json]", effect: "read-only" },
  { id: "design.render", usage: "mujica design render <project> --assembly ID [--json]", effect: "creates-artifact" },
  { id: "design.analyze", usage: "mujica design analyze <project> --assembly ID [--samples N] [--json]", effect: "creates-artifact" },
  { id: "design.study", usage: "mujica design study <project> --study ID [--json]", effect: "creates-artifact" },
  { id: "design.probe", usage: "mujica design probe <project> --study ID --candidate ID [--json]", effect: "creates-artifact" },
  { id: "design.series", usage: "mujica design series <project> --series ID [--json]", effect: "creates-artifact" },
  { id: "simulate", usage: "mujica simulate <project> [--assembly ID] [--controller ID] [--task ID] [--scenario ID] [--seed N] [--checkpoint-steps N] [--full-trajectory] [--json]", effect: "creates-artifact" },
  { id: "studio", usage: "mujica studio <project> ([--run ID] [--compare-run ID] | --live [--assembly ID] [--controller ID] [--task ID] [--scenario ID] | --research-lab ID [--session ID [--experiment ID]] | --capture ID --episode ID | --twin-audit ID | --authority-counterfactual ID [--case ID]) [--json]", effect: "creates-artifact" },
  { id: "studio.live", usage: "mujica studio <project> --live [--assembly ID] [--controller ID] [--task ID] [--scenario ID] [--objective ID] [--seed N] [--port N] [--diagnostic-trace] [--json]", effect: "runs-local-service" },
  { id: "studio.storage", usage: "mujica studio storage <project> ([--run ID] | --all) [--apply] [--json]", effect: "mode-dependent" },
  { id: "studio.gc", usage: "mujica studio gc <workspace-or-project> [--project ID] [--keep N] [--dry-run] [--preserve ID] [--json]", effect: "mutates-local-cache" },
  { id: "twin.audit", usage: "mujica twin audit <project> --capture ID --episode ID [--json]", effect: "creates-artifact" },
  { id: "twin.inspect", usage: "mujica twin inspect <project> --audit ID [--transition N] [--json]", effect: "read-only" },
  { id: "evidence.inspect", usage: "mujica evidence inspect <project> (--run ID --time S [--compare-run ID] | --capture ID (--event N | --episode ID --time S)) [--json]", effect: "read-only" },
  { id: "observation.list", usage: "mujica observation list <project> [--json]", effect: "read-only" },
  { id: "observation.inspect", usage: "mujica observation inspect <project> --observation ID [--json]", effect: "read-only" },
  { id: "observation.record", usage: "mujica observation record <project> --input PATH --observer NAME [--json]", effect: "creates-artifact" },
  { id: "hardware.export", usage: "mujica hardware export <project> --target ID [--json]", effect: "creates-artifact" },
  { id: "hardware.verify", usage: "mujica hardware verify <project> --bundle ID --evidence PATH [--json]", effect: "creates-artifact" },
  { id: "capture.list", usage: "mujica capture list <project> [--json]", effect: "read-only" },
  { id: "capture.inspect", usage: "mujica capture inspect <project> (--plan ID | --capture ID) [--json]", effect: "read-only" },
  { id: "capture.run", usage: "mujica capture run <project> --plan ID --operator NAME [--driver PATH] [--driver-arg ARG] [--driver-input PATH] [--authorization PATH] [--json]", effect: "creates-artifact" },
  { id: "train", usage: "mujica train <project> --training ID [--seed N] [--json]", effect: "creates-artifact" },
  { id: "train-research", usage: "mujica train-research <project> --research ID [--iterations N] [--agent-command CMD] [--json]", effect: "mutates-project" },
  { id: "policies", usage: "mujica policies <project> [--json]", effect: "read-only" },
  { id: "policy.inspect", usage: "mujica policy inspect <project> --policy ID [--json]", effect: "read-only" },
  { id: "policy.requalify", usage: "mujica policy requalify <project> --policy ID --assembly ID [--json]", effect: "creates-artifact" },
  { id: "policy.counterfactual", usage: "mujica policy counterfactual <project> --assembly ID --controller ID --policy ID --benchmark ID --profile ID [--json]", effect: "creates-artifact" },
  { id: "policy.reflex-search", usage: "mujica policy reflex-search <project> --assembly ID --controller ID --policy ID --benchmark ID --task ID --scenarios CSV --case-seed-base N --action-axes CSV [--seeds-per-scenario N] [--samples N] [--seed N] [--segments N] [--reflex-duration S] [--outcome-horizon S] [--maximum-delta X] [--json]", effect: "creates-artifact" },
  { id: "policy-revisions", usage: "mujica policy-revisions <project> [--json]", effect: "read-only" },
  { id: "policy-revision.inspect", usage: "mujica policy-revision inspect <project> --revision ID [--json]", effect: "read-only" },
  { id: "benchmark.lock", usage: "mujica benchmark lock <project> --benchmark ID [--json]", effect: "mutates-project" },
  { id: "evaluate", usage: "mujica evaluate <project> [--assembly ID] [--controller ID] [--benchmark ID] [--checkpoint-steps N] [--json]", effect: "creates-artifact" },
  { id: "diagnose", usage: "mujica diagnose <project> [--assembly ID] [--controller ID] [--benchmark ID] [--checkpoint-steps N] [--json]", effect: "read-only" },
  { id: "candidate", usage: "mujica candidate <project> --candidate ID [--apply] [--json]", effect: "mode-dependent" },
  { id: "research.list", usage: "mujica research list <project> [--json]", effect: "read-only" },
  { id: "research.inspect", usage: "mujica research inspect <project> --lab ID [--json]", effect: "read-only" },
  { id: "research.status", usage: "mujica research status <project> --lab ID [--json]", effect: "read-only" },
  { id: "research.brief", usage: "mujica research brief <project> --lab ID --observation ID [--observation ID] [--json]", effect: "creates-artifact" },
  { id: "research.brief.inspect", usage: "mujica research brief inspect <project> --brief ID [--json]", effect: "read-only" },
  { id: "research.review.inspect", usage: "mujica research review inspect <project> --lab ID --session ID --experiment ID [--json]", effect: "read-only" },
  { id: "research.run", usage: "mujica research run <project> --lab ID [--brief ID] [--iterations N] --agent-command CMD [--json]", effect: "mutates-project" },
  { id: "research", usage: "mujica research <project> --research ID [--iterations N] [--agent-command CMD] [--json]", effect: "mutates-project" },
  { id: "revisions", usage: "mujica revisions <project> [--json]", effect: "read-only" },
  { id: "revision.inspect", usage: "mujica revision inspect <project> --revision ID [--json]", effect: "read-only" },
] as const;

function required(value: string | undefined, option: string): string { if (!value) throw new Error(`Missing required --${option}`); return value; }

type ProjectDefaultName = "assembly" | "controller" | "task" | "scenario" | "objective" | "benchmark";

function presentOption(value: string | undefined): string | undefined {
  return value && value.trim() !== "" ? value : undefined;
}

function looseProjectDefaults(raw: unknown): Partial<Record<ProjectDefaultName, string>> {
  const defaults = raw && typeof raw === "object" && "defaults" in raw
    ? (raw as { defaults?: unknown }).defaults
    : undefined;
  if (!defaults || typeof defaults !== "object") return {};
  const record = defaults as Record<string, unknown>;
  const resolved: Partial<Record<ProjectDefaultName, string>> = {};
  for (const name of ["assembly", "controller", "task", "scenario", "objective", "benchmark"] as const) {
    const value = record[name];
    const present = typeof value === "string" ? presentOption(value) : undefined;
    if (present) resolved[name] = present;
  }
  return resolved;
}

async function projectCommandDefaults(projectDir: string): Promise<Partial<Record<ProjectDefaultName, string>>> {
  try {
    return (await loadProject(projectDir)).manifest.defaults;
  } catch (error) {
    try {
      return looseProjectDefaults(JSON.parse(await Bun.file(`${projectDir}/mujica.json`).text()));
    } catch {
      throw error;
    }
  }
}

function requiredFromProjectDefaults<K extends string>(
  values: Partial<Record<K, string | undefined>>,
  defaults: Partial<Record<K, string | undefined>>,
  options: readonly K[],
): Record<K, string> {
  const resolved = {} as Record<K, string>;
  const missing: K[] = [];
  for (const option of options) {
    const value = presentOption(values[option]) ?? presentOption(defaults[option]);
    if (value) resolved[option] = value;
    else missing.push(option);
  }
  if (missing.length > 0) {
    throw new Error(`Missing required ${missing.map((option) => `--${option}`).join(", ")}`);
  }
  return resolved;
}

function one(positionals: string[], usage: string): string { if (positionals.length !== 1 || !positionals[0]) throw new Error(`Usage: ${usage}`); return positionals[0]; }
function printHuman(command: string, data: any, projectRootDir?: string): void {
  if (command === "project.list") process.stdout.write(`${data.projects.map((project: any) => `${project.isDefault ? "*" : " "}\t${project.id}\t${project.morphology.class}/${project.morphology.limbCount}\t${project.name}`).join("\n")}\n`);
  else if (command === "project.inspect") process.stdout.write(`project=${data.project.id}\nproposition=${data.charter.proposition}\nmorphology=${data.charter.morphology.class}/${data.charter.morphology.limbCount}\nstages=${data.charter.capabilityStages.map((stage: any) => `${stage.id}:${stage.status}`).join(",")}\n`);
  else if (command === "project.create") process.stdout.write(`project=${data.project.id}\ntemplate=${data.template}\npath=${data.path}\nnext=mujica benchmark lock ${JSON.stringify(data.path)} --benchmark ${data.project.defaults.benchmark}\n`);
  else if (command === "project.review") process.stdout.write(`review=${data.id}\nstatus=${data.review.summary.status}\ndesign=${data.review.summary.designPassed ? "PASS" : "FAIL"}\nstages=${data.review.summary.passedStages}/${data.review.summary.totalStages}\nviolations=${data.review.summary.violationCount}\npath=${data.path}\n`);
  else if (command === "validate") process.stdout.write(`Valid Mujica project '${data.project.id}'\nvalidation=${data.validation}\nruntime_ready=${data.closure.runtimeReady}\nassemblies=${data.assemblies.length} components=${data.components.length}\n`);
  else if (command === "artifacts.inspect" || command === "artifacts.check") process.stdout.write(
    `portable=${data.portable}\nruntime_ready=${data.runtimeReady}\npresent=${data.counts.present}\nrecoverable=${data.counts.recoverable}\nmissing=${data.counts.missing}\nintegrity_failed=${data.counts["integrity-failed"]}\nundeclared=${data.counts.undeclared}\n`,
  );
  else if (command === "artifacts.hydrate") process.stdout.write(`hydrated=${data.hydrated.length}\nreused=${data.reused}\nruntime_ready=${data.closure.runtimeReady}\n`);
  else if (command === "controller.list") process.stdout.write(`${data.controllers.map((controller: any) => `${controller.id}\t${controller.kind}\tcompatible=${controller.compatibleAssemblies.join(",") || "none"}`).join("\n")}\n`);
  else if (command === "domain.list") process.stdout.write(`${data.profiles.map((profile: any) => `${profile.id}\t${profile.provenance.kind}\t${profile.hash.slice(0, 16)}`).join("\n")}\n`);
  else if (command === "domain.inspect") process.stdout.write(`domain=${data.definition.id}\nprovenance=${data.definition.provenance.kind}\nhash=${data.hash}\nparameters=${Object.keys(data.definition.parameters).join(",")}\n`);
  else if (command === "calibration.list") process.stdout.write(`${data.calibrations.map((calibration: any) => `${calibration.definition.id}\t${calibration.definition.provenance.kind}\t${calibration.hash.slice(0, 16)}`).join("\n")}\n`);
  else if (command === "calibration.inspect") process.stdout.write(`calibration=${data.definition.id}\nprovenance=${data.definition.provenance.kind}\nhash=${data.hash}\nsources=${data.definition.sources.length}\nparameters=${Object.keys(data.definition.parameters).join(",")}\n`);
  else if (command === "calibrate") process.stdout.write(`calibration_run=${data.calibrationRunId}\nprofile=${data.profileId}\nfit_loss=${data.fit.loss}\nvalidation_loss=${data.validation.loss}\nartifact=${data.artifactPath}\n`);
  else if (command === "calibration.promote") process.stdout.write(`calibration_run=${data.run}\nprofile=${data.profile.id}\nhash=${data.hash}\npath=${data.path}\n`);
  else if (command === "controller.inspect") process.stdout.write(`controller=${data.definition.id}\nkind=${data.definition.kind}\nhash=${data.hash}\ncompatible=${data.compatibleAssemblies.join(",") || "none"}\nincompatible=${data.incompatibleAssemblies.length}\n`);
  else if (command === "assembly.compare") process.stdout.write(`Assembly ${data.from.id} -> ${data.to.id}\nbase ${data.base.from.id} -> ${data.base.to.id} changed=${data.base.changed}\ncomponents +${data.components.added.length} -${data.components.removed.length} ~${data.components.changed.length}\nobservations +${data.observations.added.length} -${data.observations.removed.length}\nactions +${data.actions.added.length} -${data.actions.removed.length}\nmass_delta_kg=${data.massDeltaKg}\ncost_delta=${data.costDelta}\n`);
  else if (command === "design.render") process.stdout.write(`design_preview=${data.id}\nassembly=${data.assembly.id}\nviews=${data.images.length}\ncached=${data.cached}\nopen=${data.primaryImagePath}\nartifact=${data.path}\n`);
  else if (command === "design.analyze") process.stdout.write(
    `design_analysis=${data.id}\n`
    + `assembly=${data.assembly.id}\n`
    + `outcome=${data.screeningOutcome}\n`
    + `${data.restingPoses.map((pose: any) => `${pose.id}=${pose.best.simultaneousFootContacts}/${data.assembly.contactPoints.length}:${pose.screeningOutcome}`).join("\n")}\n`
    + `cached=${data.cached}\n`
    + `open=${data.htmlPath}\n`
    + `artifact=${data.path}\n`,
  );
  else if (command === "design.study") process.stdout.write(
    `design_study=${data.id}\n`
    + `outcome=${data.outcome}\n`
    + `${data.candidates.map((candidate: any) => `${candidate.id}=${candidate.verdict}`).join("\n")}\n`
    + `cached=${data.cached}\n`
    + `open=${data.htmlPath}\n`
    + `artifact=${data.path}\n`,
  );
  else if (command === "design.probe") process.stdout.write(
    `design_probe=${data.id}\n`
    + `outcome=${data.outcome}\n`
    + `scenarios=${data.successfulScenarios}/${data.scenarios.length}\n`
    + `next_emphasis=${data.nextDevelopmentEmphasis}\n`
    + `cached=${data.cached}\n`
    + `open=${data.htmlPath}\n`
    + `artifact=${data.path}\n`,
  );
  else if (command === "design.series") process.stdout.write(
    `design_series=${data.id}\n`
    + `stage=${data.stage}\n`
    + `retained_probe=${data.retainedProbe}\n`
    + `exhausted=${data.exhaustedInterventionClasses.join(",")}\n`
    + `next=${data.route.nextDevelopmentEmphasis}/${data.route.nextSurface}\n`
    + `source_closure=${data.sourceClosureComplete ? "complete" : "legacy-result-only"}\n`
    + `cached=${data.cached}\n`
    + `open=${data.htmlPath}\n`
    + `artifact=${data.path}\n`,
  );
  else if (command === "simulate") process.stdout.write(formatSimulateHuman(data, projectRootDir));
  else if (command === "studio.live") process.stdout.write(`live_session=${data.sessionId}\nopen=${data.openPath}\nsubject=${data.subject.assembly}/${data.subject.controller}/${data.subject.task}/${data.subject.scenario}\n`);
  else if (command === "studio.storage") {
    if (data.kind === "mujica-run-compaction-result") process.stdout.write(
      `dry_run=${data.dryRun}\n`
      + `eligible_runs=${data.eligibleRuns}\n`
      + `compacted_runs=${data.compactedRuns}\n`
      + `source_trajectory_bytes=${data.sourceTrajectoryBytes}\n`
      + `retained_compact_bytes=${data.retainedCompactBytes}\n`
      + `reclaimed_bytes=${data.reclaimedBytes}\n`,
    );
    else process.stdout.write(
      `dry_run=${data.dryRun}\n`
      + `historical_runs=${data.totals.historicalRuns}\n`
      + `live_sessions=${data.totals.liveSessions}\n`
      + `verified_live_sessions=${data.live.verifiedSessions}\n`
      + `invalid_live_sessions=${data.live.invalidSessions.length}\n`
      + `total_logical_bytes=${data.totals.logicalBytes}\n`
      + `trajectory_bytes=${data.classes.trajectory.logicalBytes}\n`
      + `compact_replay_bytes=${data.classes["compact-replay"].logicalBytes}\n`
      + `diagnostic_trace_bytes=${data.classes["diagnostic-trace"].logicalBytes}\n`
      + `supporting_evidence_bytes=${data.classes["supporting-evidence"].logicalBytes}\n`
      + `fixture_protected_runs=${data.historical.fixtureProtectedRuns}\n`
      + `rerunnable_recipe_runs=${data.historical.rerunnableRecipeRuns}\n`
      + `unclassified_runs=${data.historical.unclassifiedRuns}\n`
      + `files_deleted=${data.recoveryBoundary.filesDeleted}\n`,
    );
  }
  else if (command === "studio") process.stdout.write(`studio=${data.id}\nsource=${data.twinAudit?.id ?? (data.hardwareCapture ? `${data.hardwareCapture.id}/${data.hardwareCapture.episodeId}` : data.selectedRun ?? "none")}\nopen=${data.openPath ?? data.indexPath}\nartifact=${data.indexPath}\n`);
  else if (command === "studio.gc") process.stdout.write(`studio_cache=${data.studioRoot}\ndry_run=${data.dryRun}\nbefore=${data.beforeCount}\nkept=${data.keptCount}\nremoved=${data.removedCount}\nremoved_logical_bytes=${data.removedLogicalBytes}\n`);
  else if (command === "twin.audit") process.stdout.write(`twin_audit=${data.id}\ntransitions=${data.transitionCount}\njoint_position_rmse_rad=${data.metrics.jointPositionRad.rmse}\nartifact=${data.path}\n`);
  else if (command === "twin.inspect") process.stdout.write(`twin_audit=${data.manifest.id}\ntransitions=${data.manifest.transitionCount}\n${data.transition ? `transition=${data.transition.index}\nbase_position_m=${data.transition.residual.basePositionNormM}\njoint_position_rad=${data.transition.residual.jointPositionNormRad}\n` : ""}path=${data.path}\n`);
  else if (command === "evidence.inspect") process.stdout.write(`context=${data.contextHash}\nkind=${data.kind}\nsource=${data.baseline?.runId ?? data.capture?.id}\n`);
  else if (command === "observation.list") process.stdout.write(`${data.observations.map((observation: any) => `${observation.id}\t${observation.assessment.severity}\t${observation.assessment.category}\t${observation.assessment.summary}`).join("\n")}\n`);
  else if (command === "observation.inspect") process.stdout.write(`observation=${data.manifest.id}\nclaim=${data.manifest.claimKind}\ncontext=${data.manifest.contextHash}\nsummary=${data.manifest.assessment.summary}\npath=${data.path}\n`);
  else if (command === "observation.record") process.stdout.write(`observation=${data.id}\nclaim=${data.manifest.claimKind}\ncontext=${data.manifest.contextHash}\nartifact=${data.path}\n`);
  else if (command === "hardware.export") process.stdout.write(`bundle=${data.id}\nhash=${data.bundleHash}\nstatus=${data.verificationStatus}\nartifact=${data.path}\n`);
  else if (command === "hardware.verify") process.stdout.write(`verification=${data.id}\nstatus=${data.status}\nhardware_verified=${data.hardwareVerified}\nartifact=${data.path}\n`);
  else if (command === "capture.list") process.stdout.write(`${[
    ...data.plans.map((plan: any) => `plan\t${plan.definition.id}\t${plan.definition.target}\t${plan.hash.slice(0, 16)}`),
    ...data.captures.map((capture: any) => `capture\t${capture.id}\t${capture.status}\teligible=${capture.calibrationEligible}`),
  ].join("\n")}\n`);
  else if (command === "capture.inspect") process.stdout.write(data.definition
    ? `plan=${data.definition.id}\ntarget=${data.definition.target}\nbundle=${data.definition.bundle}\nepisodes=${data.definition.episodes.length}\nhash=${data.hash}\n`
    : `capture=${data.manifest.id}\nstatus=${data.manifest.status}\nenvironment=${data.manifest.environment}\ncalibration_eligible=${data.manifest.calibrationEligible}\npath=${data.path}\n`);
  else if (command === "capture.run") process.stdout.write(`capture=${data.captureId}\nstatus=${data.status}\nenvironment=${data.environment}\nepisodes=${data.episodes.filter((episode: any) => episode.completed).length}/${data.episodes.length}\ncalibration_eligible=${data.calibrationEligible}\nartifact=${data.artifactPath}\n`);
  else if (command === "train") process.stdout.write(`training_run=${data.trainingRunId}\npolicy=${data.policyId}\nsteps=${data.trainingMetrics.totalSteps}\n${data.trainingMetrics.warmStartPolicy ? `warm_start=${data.trainingMetrics.warmStartPolicy}\nmaximum_observed_mean_kl=${data.trainingMetrics.maximumObservedMeanKl}\n` : ""}${data.trainingMetrics.programReferenceMaximumObservedAppliedResidualRms != null ? `program_reference_maximum_applied_residual_rms=${data.trainingMetrics.programReferenceMaximumObservedAppliedResidualRms}\n` : ""}${data.trainingMetrics.selectedCheckpointSteps != null ? `checkpoint=${data.trainingMetrics.selectedCheckpointSteps}/${data.trainingMetrics.totalSteps}${data.trainingMetrics.restoredEarlierCheckpoint ? " restored" : " final"}\nprogram_equivalent_initial_policy=${data.trainingMetrics.selectedProgramEquivalentInitialPolicy ? "true" : "false"}\n` : ""}artifact=${data.policyPath}\n`);
  else if (command === "policy.requalify") process.stdout.write(`policy=${data.id}\nsource=${data.sourcePolicyId}\nassembly=${data.assembly}\nartifact=${data.path}\n`);
  else if (command === "policy.counterfactual") process.stdout.write(`counterfactual=${data.id}\nresult=${data.evaluation.causalAssessment.direction}\nscore_delta=${data.evaluation.delta.aggregateScore}\nviolations=${data.evaluation.delta.baselineViolationCount}->${data.evaluation.delta.candidateViolationCount}\nartifact=${data.path}\n`);
  else if (command === "evaluate") process.stdout.write(
    `benchmark=${data.benchmark}\n`
    + `score=${data.evaluation.aggregateScore}\n`
    + `lock=${data.lockHash}\n`
    + data.evidence.cases.map(
      (item: any) => `case=${item.case}\trun=${item.runId}\tstudio=mujica ${item.studioArgv.map((value: string) => JSON.stringify(value)).join(" ")}`,
    ).join("\n")
    + "\n",
  );
  else if (command === "diagnose") {
    const worst = data.cases[0]; const violationLines = worst?.violations.map((gate: any) => `${gate.id}: ${gate.metric}=${gate.value} ${gate.comparator} ${gate.threshold} margin=${gate.margin}`).join("\n") ?? ""; const hypotheses = worst?.hypotheses.map((item: any) => `hypothesis[${item.surface}]=${item.description}`).join("\n") ?? "";
    process.stdout.write(`benchmark=${data.benchmark}\nstatus=${data.status}\nscore=${data.aggregateScore}\ndelta=${data.aggregateDelta}\nviolations=${data.violationCount}\nworst_case=${data.worstCase ?? "none"}\n${violationLines}${violationLines ? "\n" : ""}${hypotheses}${hypotheses ? "\n" : ""}${worst ? `reproduce=mujica ${worst.reproduceArgv.map((value: string) => JSON.stringify(value)).join(" ")}\n` : ""}`);
  }
  else if (command.startsWith("candidate")) process.stdout.write(`candidate=${data.candidate.id}\nbaseline_score=${data.baseline.aggregateScore}\ncandidate_score=${data.proposed.aggregateScore}\nscore_delta=${data.scoreDelta}\nverdict=${data.verdict}\n${data.revisionId ? `revision=${data.revisionId}\n` : ""}`);
  else if (command === "research") process.stdout.write(`research=${data.research}\ninitial_score=${data.initialScore}\nfinal_score=${data.finalScore}\nscore_delta=${data.scoreDelta}\niterations=${data.iterationsCompleted}\nexhausted=${data.exhausted}\nrevision_head=${data.revisionHead ?? "none"}\nledger=${data.ledgerPath}\n`);
  else if (command === "train-research") process.stdout.write(`training_research=${data.research}\ninitial_score=${data.initialScore}\nfinal_score=${data.finalScore}\nscore_delta=${data.scoreDelta}\niterations=${data.iterationsCompleted}\nexhausted=${data.exhausted}\npolicy_revision_head=${data.policyRevisionHead ?? "none"}\nledger=${data.ledgerPath}\n`);
  else if (command === "research.list") process.stdout.write(`${data.labs.map((lab: any) => `${lab.id}\t${lab.execution.kind}\t${lab.name}`).join("\n")}\n`);
  else if (command === "research.inspect") process.stdout.write(`lab=${data.lab.id}\nlane=${data.lab.execution.kind}\nbenchmark=${data.lab.benchmark}\nlock=${data.benchmarkLockHash}\nprogram=${data.programHash}\neditable=${data.lab.editable.paths.join(",")}\n`);
  else if (command === "research.status") process.stdout.write(`lab=${data.lab}\nsessions=${data.sessions.length}\nhead=${data.head?.id ?? "none"}\n`);
  else if (command === "research.brief" || command === "research.brief.inspect") process.stdout.write(`brief=${data.id}\nlab=${data.brief.lab.definition.id}\nobservations=${data.brief.observations.map((item: any) => item.id).join(",")}\nhash=${data.briefHash}\n`);
  else if (command === "research.review.inspect") process.stdout.write(`experiment=${data.review.lineage.experimentId}\nverdict=${data.review.judge.verdict}\ncase=${data.review.selectedCase.id}\naccepted=${data.review.accepted.id}\ncandidate=${data.review.candidate.id}\nhash=${data.reviewHash}\n`);
  else if (command === "research.run") process.stdout.write(`lab=${data.researchId}\nsession=${data.id}\ninitial_score=${data.initialScore}\nfinal_score=${data.finalScore}\nscore_delta=${data.scoreDelta}\niterations=${data.iterationsCompleted}\nledger=${data.ledgerPath}\n`);
  else process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
}

function isHelpToken(token: string | undefined): boolean {
  return token === "help" || token === "--help" || token === "-h";
}

function capabilitiesFor(path: string[]): typeof CAPABILITIES[number][] {
  if (path.length === 0) return [...CAPABILITIES];
  const prefix = path.join(".");
  return CAPABILITIES.filter((item) => item.id === prefix || item.id.startsWith(`${prefix}.`));
}

function resolveKnownCommandPath(tokens: string[]): string[] | null {
  if (tokens.length === 0) return [];
  const matches = (parts: string[]): boolean => capabilitiesFor(parts).length > 0;
  if (!matches([tokens[0]!])) return null;
  const path = [tokens[0]!];
  for (const token of tokens.slice(1)) {
    if (!matches([...path, token])) break;
    path.push(token);
  }
  return path;
}

function helpCommandTokens(command: string | undefined, args: string[]): string[] {
  const rest = args.filter((token) => !token.startsWith("-"));
  return isHelpToken(command) || !command ? rest : [command, ...rest];
}

function usageLinesFor(path: string[]): string[] {
  if (path.length === 0) return [];
  const prefix = `  mujica ${path.join(" ")}`;
  const fromHelp = HELP.split("\n").filter((line) => {
    if (!line.startsWith(prefix)) return false;
    const rest = line.slice(prefix.length);
    return rest === "" || /^[\s|<([]/.test(rest);
  });
  if (fromHelp.length > 0) return fromHelp;
  return capabilitiesFor(path).map((item) => `  ${item.usage}`);
}

function writeHelp(path: string[], wantsJson: boolean): void {
  const commands = capabilitiesFor(path);
  if (wantsJson) {
    process.stdout.write(`${JSON.stringify({
      schemaVersion: 1,
      ok: true,
      command: "help",
      context: { scope: path.length === 0 ? "global" : path.join(" ") },
      data: { commands, exitCodes: { success: 0, failure: 1, usage: 2 } },
      diagnostics: [],
      artifacts: [],
      nextActions: [],
    })}\n`);
    return;
  }
  if (path.length === 0) {
    process.stdout.write(HELP);
    return;
  }
  process.stdout.write(`mujica — AI-native robot development harness\n\nUSAGE\n${usageLinesFor(path).join("\n")}\n`);
}

export async function run(argv = process.argv.slice(2)): Promise<void> {
  const args = [...argv]; let command = args.shift();
  if (!command || isHelpToken(command) || args.includes("--help") || args.includes("-h")) {
    const tokens = helpCommandTokens(command, args);
    const path = resolveKnownCommandPath(tokens);
    if (tokens.length === 0 || path) {
      writeHelp(path ?? [], argv.includes("--json"));
      return;
    }
    if (!command || isHelpToken(command)) command = tokens[0];
  }
  let commandId = command; const wantsJson = args.includes("--json");
  try {
    let envelope: any;
    if (command === "project") {
      const action = args.shift(); commandId = `project.${action}`;
      const { values, positionals } = parseArgs({ args, options: { id: { type: "string" }, name: { type: "string" }, template: { type: "string", default: "hexapod" }, project: { type: "string" }, assembly: { type: "string" }, controller: { type: "string" }, review: { type: "string" }, json: { type: "boolean", default: false } }, allowPositionals: true });
      const input = one(positionals, `mujica project ${action} <workspace-or-project>`);
      if (action === "list") envelope = await projectListCommand(input);
      else if (action === "inspect") envelope = await projectInspectCommand(input, values.project);
      else if (action === "create") envelope = await projectCreateCommand(input, { id: required(values.id, "id"), name: required(values.name, "name"), template: values.template });
      else if (action === "review") envelope = await projectReviewCommand(input, {
        ...(values.project === undefined ? {} : { project: values.project }),
        ...(values.assembly === undefined ? {} : { assembly: values.assembly }),
        ...(values.controller === undefined ? {} : { controller: values.controller }),
      });
      else if (action === "work") envelope = await projectWorkCommand(input, {
        ...(values.project === undefined ? {} : { project: values.project }),
        ...(values.review === undefined ? {} : { review: values.review }),
      });
      else throw new Error("Usage: mujica project list|inspect|create|review|work ...");
    } else if (command === "studio" && args[0] === "storage") {
      args.shift();
      commandId = "studio.storage";
      const { values, positionals } = parseArgs({
        args,
        options: {
          apply: { type: "boolean", default: false },
          all: { type: "boolean", default: false },
          run: { type: "string", multiple: true, default: [] },
          json: { type: "boolean", default: false },
          project: { type: "string" },
        },
        allowPositionals: true,
      });
      const input = one(positionals, "mujica studio storage <project>");
      envelope = await studioStorageCommand(
        await resolveProjectDirectory(input, values.project),
        { apply: values.apply, all: values.all, runs: values.run },
      );
    } else if (command === "studio" && args[0] === "gc") {
      args.shift();
      commandId = "studio.gc";
      const { values, positionals } = parseArgs({
        args,
        options: {
          keep: { type: "string" },
          "dry-run": { type: "boolean", default: false },
          preserve: { type: "string", multiple: true, default: [] },
          json: { type: "boolean", default: false },
          project: { type: "string" },
        },
        allowPositionals: true,
      });
      const input = one(positionals, "mujica studio gc <workspace-or-project>");
      const options = {
        ...(values.keep === undefined ? {} : { keep: Number(values.keep) }),
        dryRun: values["dry-run"],
        preserve: values.preserve,
      };
      const workspaceGc = values.project === undefined && await Bun.file(`${input}/${WORKSPACE_MANIFEST}`).exists();
      if (workspaceGc) envelope = await workspaceStudioGcCommand(input, options);
      else envelope = await studioGcCommand(await resolveProjectDirectory(input, values.project), options);
    } else if (command === "artifacts") {
      const action = args.shift(); commandId = `artifacts.${action}`;
      const { values, positionals } = parseArgs({ args, options: { "runtime-ready": { type: "boolean", default: false }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true });
      const project = await resolveProjectDirectory(one(positionals, `mujica artifacts ${action} <project>`), values.project);
      if (action === "inspect") envelope = await artifactsInspectCommand(project);
      else if (action === "check") envelope = await artifactsCheckCommand(project, values["runtime-ready"]);
      else if (action === "hydrate") {
        if (values["runtime-ready"]) throw new Error("artifacts hydrate does not accept --runtime-ready");
        envelope = await artifactsHydrateCommand(project);
      } else throw new Error("Usage: mujica artifacts inspect|check|hydrate ...");
    } else if (command === "validate" || command === "inspect" || command === "policies" || command === "revisions" || command === "policy-revisions" || command === "studio") {
      const { values, positionals } = parseArgs({ args, options: { run: { type: "string" }, "compare-run": { type: "string" }, live: { type: "boolean", default: false }, assembly: { type: "string" }, controller: { type: "string" }, task: { type: "string" }, scenario: { type: "string" }, objective: { type: "string" }, seed: { type: "string", default: "42" }, port: { type: "string" }, "diagnostic-trace": { type: "boolean", default: false }, "research-lab": { type: "string" }, session: { type: "string" }, experiment: { type: "string" }, capture: { type: "string" }, episode: { type: "string" }, "twin-audit": { type: "string" }, "authority-counterfactual": { type: "string" }, case: { type: "string" }, "runtime-ready": { type: "boolean", default: false }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true });
      const input = one(positionals, `mujica ${command} <project>`);
      const workspaceStudio = command === "studio" && values.project === undefined && await Bun.file(`${input}/${WORKSPACE_MANIFEST}`).exists();
      if (workspaceStudio) {
        if ([values.run, values["compare-run"], values.live, values.assembly, values.controller, values.task, values.scenario, values.objective, values["research-lab"], values.session, values.experiment, values.capture, values.episode, values["twin-audit"], values["authority-counterfactual"], values.case].some(Boolean)) {
          throw new Error("Workspace Studio does not accept project evidence selectors; pass --project ID to open one project");
        }
        envelope = await workspaceStudioCommand(input);
      } else {
      const project = await resolveProjectDirectory(input, values.project);
      if (command === "studio") {
        if (values.live) {
          if ([values.run, values["compare-run"], values["research-lab"], values.session, values.experiment, values.capture, values.episode, values["twin-audit"], values["authority-counterfactual"], values.case].some(Boolean)) {
            throw new Error("Live Studio does not accept historical evidence selectors");
          }
          commandId = "studio.live";
          envelope = await studioLiveCommand(project, {
            ...(values.assembly === undefined ? {} : { assembly: values.assembly }),
            ...(values.controller === undefined ? {} : { controller: values.controller }),
            ...(values.task === undefined ? {} : { task: values.task }),
            ...(values.scenario === undefined ? {} : { scenario: values.scenario }),
            ...(values.objective === undefined ? {} : { objective: values.objective }),
            seed: Number(values.seed),
            ...(values.port === undefined ? {} : { port: Number(values.port) }),
            diagnosticTrace: values["diagnostic-trace"],
          });
        } else {
        const reviewSelectorCount = [values["research-lab"], values.session, values.experiment].filter(Boolean).length;
        const captureSelectorCount = [values.capture, values.episode].filter(Boolean).length;
        if (values.case && !values["authority-counterfactual"]) throw new Error("Studio Authority Counterfactual requires --authority-counterfactual when --case is supplied");
        if (reviewSelectorCount && !values["research-lab"]) throw new Error("Studio Research Timeline requires --research-lab");
        if (values.experiment && !values.session) throw new Error("Studio Research Timeline requires --session when --experiment is supplied");
        if (captureSelectorCount !== 0 && captureSelectorCount !== 2) throw new Error("Studio Hardware Capture selection requires --capture and --episode together");
        if ([Boolean(values.run || values["compare-run"]), Boolean(reviewSelectorCount), Boolean(captureSelectorCount), Boolean(values["twin-audit"]), Boolean(values["authority-counterfactual"])].filter(Boolean).length > 1) throw new Error("Studio accepts exactly one explicit Run, Research Review, Hardware Capture, Digital Twin Audit, or Authority Counterfactual source mode");
        if (reviewSelectorCount) {
          envelope = await researchTimelineStudioCommand(project, values["research-lab"]!, values.session, values.experiment);
        } else if (captureSelectorCount) envelope = await studioCaptureCommand(project, values.capture!, values.episode!);
        else if (values["twin-audit"]) envelope = await twinStudioCommand(project, values["twin-audit"]);
        else if (values["authority-counterfactual"]) envelope = await authorityCounterfactualStudioCommand(project, values["authority-counterfactual"], values.case);
        else envelope = await studioCommand(project, values.run, values["compare-run"]);
        }
      } else {
        if (command !== "validate" && values["runtime-ready"]) throw new Error("--runtime-ready is valid only with mujica validate");
        envelope = command === "validate" ? await validateCommand(project, { runtimeReady: values["runtime-ready"] }) : command === "inspect" ? await inspectCommand(project) : command === "policies" ? await policiesCommand(project) : command === "policy-revisions" ? await policyRevisionsCommand(project) : await revisionsCommand(project);
      }
      }
    } else if (command === "twin") {
      const action = args.shift(); commandId = `twin.${action}`;
      const { values, positionals } = parseArgs({ args, options: { capture: { type: "string" }, episode: { type: "string" }, audit: { type: "string" }, transition: { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true });
      const project = await resolveProjectDirectory(one(positionals, `mujica twin ${action} <project>`), values.project);
      if (action === "audit") envelope = await twinAuditCommand(project, required(values.capture, "capture"), required(values.episode, "episode"));
      else if (action === "inspect") envelope = await twinInspectCommand(project, required(values.audit, "audit"), values.transition === undefined ? undefined : Number(values.transition));
      else throw new Error("Usage: mujica twin audit|inspect ...");
    } else if (command === "evidence") {
      const action = args.shift(); commandId = `evidence.${action}`;
      if (action !== "inspect") throw new Error("Usage: mujica evidence inspect ...");
      const { values, positionals } = parseArgs({ args, options: { run: { type: "string" }, time: { type: "string" }, "compare-run": { type: "string" }, capture: { type: "string" }, event: { type: "string" }, episode: { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true });
      const project = await resolveProjectDirectory(one(positionals, "mujica evidence inspect <project>"), values.project);
      envelope = await evidenceInspectCommand(project, {
        ...(values.run === undefined ? {} : { run: values.run }),
        ...(values.time === undefined ? {} : { time: Number(values.time) }),
        ...(values["compare-run"] === undefined ? {} : { compareRun: values["compare-run"] }),
        ...(values.capture === undefined ? {} : { capture: values.capture }),
        ...(values.event === undefined ? {} : { event: Number(values.event) }),
        ...(values.episode === undefined ? {} : { episode: values.episode }),
      });
    } else if (command === "observation") {
      const action = args.shift(); commandId = `observation.${action}`;
      const { values, positionals } = parseArgs({ args, options: { observation: { type: "string" }, input: { type: "string" }, observer: { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true });
      const project = await resolveProjectDirectory(one(positionals, `mujica observation ${action} <project>`), values.project);
      if (action === "list") envelope = await observationListCommand(project);
      else if (action === "inspect") envelope = await observationInspectCommand(project, required(values.observation, "observation"));
      else if (action === "record") envelope = await observationRecordCommand(project, required(values.input, "input"), required(values.observer, "observer"));
      else throw new Error("Usage: mujica observation list|inspect|record ...");
    } else if (command === "component") {
      const action = args.shift(); commandId = `component.${action}`; const { values, positionals } = parseArgs({ args, options: { component: { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true }); const project = await resolveProjectDirectory(one(positionals, `mujica component ${action} <project>`), values.project);
      if (action === "list") envelope = await componentListCommand(project); else if (action === "inspect") envelope = await componentInspectCommand(project, required(values.component, "component")); else throw new Error("Usage: mujica component list|inspect ...");
    } else if (command === "domain") {
      const action = args.shift(); commandId = `domain.${action}`; const { values, positionals } = parseArgs({ args, options: { domain: { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true }); const project = await resolveProjectDirectory(one(positionals, `mujica domain ${action} <project>`), values.project);
      if (action === "list") envelope = await domainListCommand(project); else if (action === "inspect") envelope = await domainInspectCommand(project, required(values.domain, "domain")); else throw new Error("Usage: mujica domain list|inspect ...");
    } else if (command === "driver") {
      const action = args.shift(); commandId = `driver.${action}`; const { values, positionals } = parseArgs({ args, options: { driver: { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true }); const project = await resolveProjectDirectory(one(positionals, `mujica driver ${action} <project>`), values.project);
      if (action === "list") envelope = await driverListCommand(project); else if (action === "inspect") envelope = await driverInspectCommand(project, required(values.driver, "driver")); else throw new Error("Usage: mujica driver list|inspect ...");
    } else if (command === "calibration") {
      const action = args.shift(); commandId = `calibration.${action}`; const { values, positionals } = parseArgs({ args, options: { calibration: { type: "string" }, run: { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true }); const project = await resolveProjectDirectory(one(positionals, `mujica calibration ${action} <project>`), values.project);
      if (action === "list") envelope = await calibrationListCommand(project); else if (action === "inspect") envelope = await calibrationInspectCommand(project, required(values.calibration, "calibration")); else if (action === "promote") envelope = await calibrationPromoteCommand(project, required(values.run, "run")); else throw new Error("Usage: mujica calibration list|inspect|promote ...");
    } else if (command === "calibrate") {
      const { values, positionals } = parseArgs({ args, options: { calibration: { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true }); const project = await resolveProjectDirectory(one(positionals, "mujica calibrate <project>"), values.project);
      envelope = await calibrateCommand(project, required(values.calibration, "calibration"));
    } else if (command === "controller") {
      const action = args.shift(); commandId = `controller.${action}`; const { values, positionals } = parseArgs({ args, options: { controller: { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true }); const project = await resolveProjectDirectory(one(positionals, `mujica controller ${action} <project>`), values.project);
      if (action === "list") envelope = await controllerListCommand(project); else if (action === "inspect") envelope = await controllerInspectCommand(project, required(values.controller, "controller")); else throw new Error("Usage: mujica controller list|inspect ...");
    } else if (command === "assembly") {
      const action = args.shift(); commandId = `assembly.${action}`; const { values, positionals } = parseArgs({ args, options: { assembly: { type: "string" }, from: { type: "string" }, to: { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true }); const project = await resolveProjectDirectory(one(positionals, `mujica assembly ${action} <project>`), values.project);
      if (action === "compile") envelope = await assemblyCompileCommand(project, required(values.assembly, "assembly")); else if (action === "inspect") envelope = await assemblyInspectCommand(project, required(values.assembly, "assembly")); else if (action === "compare") envelope = await assemblyCompareCommand(project, required(values.from, "from"), required(values.to, "to")); else throw new Error("Usage: mujica assembly inspect|compile|compare ...");
    } else if (command === "design") {
      const action = args.shift(); commandId = `design.${action}`;
      const { values, positionals } = parseArgs({ args, options: { assembly: { type: "string" }, study: { type: "string" }, candidate: { type: "string" }, series: { type: "string" }, samples: { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true });
      const project = await resolveProjectDirectory(one(positionals, `mujica design ${action} <project>`), values.project);
      if (action === "render") envelope = await designRenderCommand(project, required(values.assembly, "assembly"));
      else if (action === "analyze") envelope = await designAnalyzeCommand(project, required(values.assembly, "assembly"), { ...(values.samples === undefined ? {} : { samples: Number(values.samples) }) });
      else if (action === "study") envelope = await designStudyCommand(project, required(values.study, "study"));
      else if (action === "probe") envelope = await designProbeCommand(project, required(values.study, "study"), required(values.candidate, "candidate"));
      else if (action === "series") envelope = await designExperimentSeriesCommand(project, required(values.series, "series"));
      else throw new Error("Usage: mujica design render|analyze|study|probe|series <project> (--assembly ID [--samples N] | --study ID [--candidate ID] | --series ID) [--json]");
    } else if (command === "simulate") {
      const { values, positionals } = parseArgs({ args, options: { assembly: { type: "string" }, controller: { type: "string" }, task: { type: "string" }, scenario: { type: "string" }, objective: { type: "string" }, seed: { type: "string", default: "42" }, "checkpoint-steps": { type: "string" }, "full-trajectory": { type: "boolean", default: false }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true }); const project = await resolveProjectDirectory(one(positionals, "mujica simulate <project>"), values.project);
      const selected = requiredFromProjectDefaults(values, await projectCommandDefaults(project), ["assembly", "controller", "task", "scenario"]);
      envelope = await simulateCommand(project, { assembly: selected.assembly, controller: selected.controller, task: selected.task, scenario: selected.scenario, ...(values.objective ? { objective: values.objective } : {}), seed: Number(values.seed), ...(values["checkpoint-steps"] === undefined ? {} : { checkpointSteps: Number(values["checkpoint-steps"]) }), fullTrajectory: values["full-trajectory"] });
    } else if (command === "hardware") {
      const action = args.shift(); commandId = `hardware.${action}`; const { values, positionals } = parseArgs({ args, options: { target: { type: "string" }, bundle: { type: "string" }, evidence: { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true }); const project = await resolveProjectDirectory(one(positionals, `mujica hardware ${action} <project>`), values.project);
      if (action === "export") envelope = await hardwareExportCommand(project, required(values.target, "target")); else if (action === "verify") envelope = await hardwareVerifyCommand(project, required(values.bundle, "bundle"), required(values.evidence, "evidence")); else throw new Error("Usage: mujica hardware export|verify ...");
    } else if (command === "capture") {
      const action = args.shift(); commandId = `capture.${action}`;
      const { values, positionals } = parseArgs({ args, options: { plan: { type: "string" }, capture: { type: "string" }, driver: { type: "string" }, operator: { type: "string" }, "driver-arg": { type: "string", multiple: true, default: [] }, "driver-input": { type: "string", multiple: true, default: [] }, authorization: { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true });
      const project = await resolveProjectDirectory(one(positionals, `mujica capture ${action} <project>`), values.project);
      if (action === "list") envelope = await hardwareCapturePlanListCommand(project);
      else if (action === "inspect") {
        if (Boolean(values.plan) === Boolean(values.capture)) throw new Error("Usage: mujica capture inspect <project> (--plan ID | --capture ID)");
        envelope = values.plan ? await hardwareCapturePlanInspectCommand(project, values.plan) : await hardwareCaptureInspectCommand(project, values.capture!);
      }
      else if (action === "run") envelope = await hardwareCaptureCommand(project, required(values.plan, "plan"), values.driver, values["driver-arg"], values["driver-input"], required(values.operator, "operator"), values.authorization);
      else throw new Error("Usage: mujica capture list|inspect|run ...");
    } else if (command === "train") {
      const { values, positionals } = parseArgs({ args, options: { training: { type: "string" }, seed: { type: "string", default: "42" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true }); const project = await resolveProjectDirectory(one(positionals, "mujica train <project>"), values.project); envelope = await trainCommand(project, required(values.training, "training"), Number(values.seed));
    } else if (command === "train-research") {
      const { values, positionals } = parseArgs({ args, options: { research: { type: "string" }, iterations: { type: "string", default: "1" }, "agent-command": { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true }); const project = await resolveProjectDirectory(one(positionals, "mujica train-research <project>"), values.project); envelope = await trainingResearchCommand(project, required(values.research, "research"), Number(values.iterations), values["agent-command"]);
    } else if (command === "policy" || command === "revision" || command === "policy-revision") {
      const action = args.shift();
      commandId = `${command}.${action}`;
      const policyAction = command === "policy"
        && ["inspect", "requalify", "counterfactual", "reflex-search"].includes(action ?? "");
      if (action !== "inspect" && !policyAction) {
        throw new Error(
          command === "policy"
            ? "Usage: mujica policy inspect|requalify|counterfactual|reflex-search ..."
            : `Usage: mujica ${command} inspect ...`,
        );
      }
      const options = command === "policy"
        ? {
            policy: { type: "string" as const },
            assembly: { type: "string" as const },
            controller: { type: "string" as const },
            benchmark: { type: "string" as const },
            profile: { type: "string" as const },
            task: { type: "string" as const },
            scenarios: { type: "string" as const },
            "case-seed-base": { type: "string" as const },
            "seeds-per-scenario": { type: "string" as const, default: "2" },
            samples: { type: "string" as const, default: "64" },
            seed: { type: "string" as const, default: "42" },
            segments: { type: "string" as const, default: "2" },
            "reflex-duration": { type: "string" as const, default: "0.48" },
            "outcome-horizon": { type: "string" as const, default: "5" },
            "maximum-delta": { type: "string" as const, default: "1" },
            "action-axes": { type: "string" as const },
            json: { type: "boolean" as const, default: false },
            project: { type: "string" as const },
          }
        : {
            revision: { type: "string" as const },
            json: { type: "boolean" as const, default: false },
            project: { type: "string" as const },
          };
      const { values, positionals } = parseArgs({ args, options, allowPositionals: true });
      const project = await resolveProjectDirectory(
        one(positionals, `mujica ${command} ${action} <project>`),
        values.project,
      );
      if (command === "policy" && action === "requalify") {
        envelope = await policyRequalifyCommand(
          project,
          required((values as any).policy, "policy"),
          required((values as any).assembly, "assembly"),
        );
      } else if (command === "policy" && action === "counterfactual") {
        envelope = await authorityCounterfactualCommand(project, {
          assembly: required((values as any).assembly, "assembly"),
          controller: required((values as any).controller, "controller"),
          policy: required((values as any).policy, "policy"),
          benchmark: required((values as any).benchmark, "benchmark"),
          profile: required((values as any).profile, "profile"),
        });
      } else if (command === "policy" && action === "reflex-search") {
        const axes = required(
          (values as any)["action-axes"],
          "action-axes",
        ).split(",").map((value) => Number(value.trim()));
        envelope = await reflexSearchCommand(project, {
          assembly: required((values as any).assembly, "assembly"),
          controller: required((values as any).controller, "controller"),
          policy: required((values as any).policy, "policy"),
          benchmark: required((values as any).benchmark, "benchmark"),
          task: required((values as any).task, "task"),
          scenarios: required(
            (values as any).scenarios,
            "scenarios",
          ).split(",").map((value) => value.trim()).filter(Boolean),
          caseSeedBase: Number(required(
            (values as any)["case-seed-base"],
            "case-seed-base",
          )),
          seedsPerScenario: Number((values as any)["seeds-per-scenario"]),
          samples: Number((values as any).samples),
          seed: Number((values as any).seed),
          segments: Number((values as any).segments),
          reflexDurationSeconds: Number((values as any)["reflex-duration"]),
          outcomeHorizonSeconds: Number((values as any)["outcome-horizon"]),
          maximumRawActionDelta: Number((values as any)["maximum-delta"]),
          actionAxes: axes,
        });
      } else if (command === "policy") {
        envelope = await policyInspectCommand(
          project,
          required((values as any).policy, "policy"),
        );
      } else if (command === "policy-revision") {
        envelope = await policyRevisionInspectCommand(
          project,
          required((values as any).revision, "revision"),
        );
      } else {
        envelope = await revisionInspectCommand(
          project,
          required((values as any).revision, "revision"),
        );
      }
    } else if (command === "benchmark") {
      const action = args.shift(); commandId = `benchmark.${action}`; if (action !== "lock") throw new Error("Usage: mujica benchmark lock ..."); const { values, positionals } = parseArgs({ args, options: { benchmark: { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true }); const project = await resolveProjectDirectory(one(positionals, "mujica benchmark lock <project>"), values.project); envelope = await benchmarkLockCommand(project, required(values.benchmark, "benchmark"));
    } else if (command === "evaluate") {
      const { values, positionals } = parseArgs({ args, options: { assembly: { type: "string" }, controller: { type: "string" }, benchmark: { type: "string" }, "checkpoint-steps": { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true }); const project = await resolveProjectDirectory(one(positionals, "mujica evaluate <project>"), values.project);
      const selected = requiredFromProjectDefaults(values, await projectCommandDefaults(project), ["assembly", "controller", "benchmark"]);
      envelope = await evaluateCommand(project, { assembly: selected.assembly, controller: selected.controller, benchmark: selected.benchmark, ...(values["checkpoint-steps"] === undefined ? {} : { checkpointSteps: Number(values["checkpoint-steps"]) }) });
    } else if (command === "diagnose") {
      const { values, positionals } = parseArgs({ args, options: { assembly: { type: "string" }, controller: { type: "string" }, benchmark: { type: "string" }, "checkpoint-steps": { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true }); const project = await resolveProjectDirectory(one(positionals, "mujica diagnose <project>"), values.project);
      const selected = requiredFromProjectDefaults(values, await projectCommandDefaults(project), ["assembly", "controller", "benchmark"]);
      envelope = await diagnoseCommand(project, { assembly: selected.assembly, controller: selected.controller, benchmark: selected.benchmark, ...(values["checkpoint-steps"] === undefined ? {} : { checkpointSteps: Number(values["checkpoint-steps"]) }) });
    } else if (command === "candidate") {
      const { values, positionals } = parseArgs({ args, options: { candidate: { type: "string" }, apply: { type: "boolean", default: false }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true }); const project = await resolveProjectDirectory(one(positionals, "mujica candidate <project>"), values.project); envelope = await candidateCommand(project, required(values.candidate, "candidate"), values.apply);
    } else if (command === "research") {
      const action = ["list", "inspect", "status", "brief", "review", "run"].includes(args[0] ?? "") ? args.shift() : null;
      if (action) {
        const inspectBrief = action === "brief" && args[0] === "inspect";
        const inspectReview = action === "review" && args[0] === "inspect";
        if (inspectBrief) args.shift();
        if (inspectReview) args.shift();
        commandId = inspectBrief ? "research.brief.inspect" : inspectReview ? "research.review.inspect" : `research.${action}`;
        const { values, positionals } = parseArgs({ args, options: { lab: { type: "string" }, brief: { type: "string" }, observation: { type: "string", multiple: true, default: [] }, session: { type: "string" }, experiment: { type: "string" }, iterations: { type: "string", default: "1" }, "agent-command": { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true });
        const project = await resolveProjectDirectory(one(positionals, `mujica research ${action} <project>`), values.project);
        if (action === "list") envelope = await researchLabListCommand(project);
        else if (action === "inspect") envelope = await researchLabInspectCommand(project, required(values.lab, "lab"));
        else if (action === "status") envelope = await researchLabStatusCommand(project, required(values.lab, "lab"));
        else if (action === "review") {
          if (!inspectReview) throw new Error("Usage: mujica research review inspect <project> --lab ID --session ID --experiment ID");
          envelope = await researchReviewInspectCommand(project, required(values.lab, "lab"), required(values.session, "session"), required(values.experiment, "experiment"));
        }
        else if (action === "brief") envelope = inspectBrief
          ? await researchBriefInspectCommand(project, required(values.brief, "brief"))
          : await researchBriefCommand(project, required(values.lab, "lab"), values.observation);
        else envelope = await researchLabRunCommand(project, required(values.lab, "lab"), Number(values.iterations), required(values["agent-command"], "agent-command"), values.brief);
      } else {
        const { values, positionals } = parseArgs({ args, options: { research: { type: "string" }, iterations: { type: "string", default: "1" }, "agent-command": { type: "string" }, json: { type: "boolean", default: false }, project: { type: "string" } }, allowPositionals: true }); const project = await resolveProjectDirectory(one(positionals, "mujica research <project>"), values.project); envelope = await researchCommand(project, required(values.research, "research"), Number(values.iterations), values["agent-command"]);
      }
    } else throw new Error(`Unknown command '${command}'\n\n${HELP}`);
    if (wantsJson) process.stdout.write(`${JSON.stringify(envelope)}\n`); else printHuman(commandId, envelope.data, envelope.context?.project?.rootDir);
  } catch (error) {
    const envelope = failure(commandId, error); if (wantsJson) process.stderr.write(`${JSON.stringify(envelope)}\n`); else process.stderr.write(`mujica: ${envelope.error.message}\n`); process.exitCode = error instanceof TypeError || (error instanceof Error && error.message.startsWith("Usage:")) ? 2 : 1;
  }
}

if (import.meta.main) await run();
