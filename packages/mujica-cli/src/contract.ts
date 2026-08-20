import type { MujicaValidationError, ProjectContext } from "@mujica/core";

export const CLI_SCHEMA_VERSION = 1 as const;
export interface Artifact { kind: "compiled-assembly" | "design-preview" | "design-analysis" | "design-study" | "design-probe" | "design-experiment-series" | "simulation-run" | "simulation-replay" | "hardware-replay" | "digital-twin-audit" | "training-run" | "policy" | "calibration-run" | "hardware-capture" | "benchmark-lock" | "research-session" | "research-experiment" | "research-review" | "training-research-experiment" | "policy-revision" | "revision" | "studio-snapshot" | "workspace-studio-snapshot" | "hardware-bundle" | "hardware-verification" | "human-observation" | "research-brief" | "development-review" | "development-work-order" | "authority-counterfactual" | "reflex-search"; id: string; path: string; immutable: boolean }
export interface NextAction { id: string; description: string; argv: string[]; effect: "read-only" | "creates-artifact" | "mutates-project" }

export function success<T>(command: string, data: T, project?: ProjectContext, artifacts: Artifact[] = [], nextActions: NextAction[] = []) {
  return { schemaVersion: CLI_SCHEMA_VERSION, ok: true as const, command, context: project ? { scope: "project" as const, project: { id: project.manifest.id, name: project.manifest.name, rootDir: project.rootDir } } : { scope: "global" as const }, data, diagnostics: [], artifacts, nextActions };
}

export function failure(command: string, error: unknown) {
  const validation = error && typeof error === "object" && (error as { name?: string }).name === "MujicaValidationError" ? error as MujicaValidationError : undefined;
  const nextActions = error && typeof error === "object" && Array.isArray((error as { nextActions?: unknown }).nextActions)
    ? (error as { nextActions: NextAction[] }).nextActions
    : [];
  return { schemaVersion: CLI_SCHEMA_VERSION, ok: false as const, command, context: { scope: "global" as const }, error: { code: validation ? "validation.failed" : "operation.failed", message: error instanceof Error ? error.message : String(error), retryable: false, issues: validation?.issues ?? [] }, nextActions };
}
