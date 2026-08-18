import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { PortableArtifactKind, PortableArtifactLock } from "./schemas";
import { portableArtifactLockSchema } from "./schemas";
import { listAuthorityProfileIds, listControllerIds, loadAuthorityProfile, loadController } from "./definitions";
import { loadProject } from "./workspace";
import { confined, hashDirectory, hashJson, readJson } from "./utils";

export type PortableArtifactRequirement = {
  kind: PortableArtifactKind;
  id: string;
  path: string;
  requiredBy: string[];
};

export type PortableArtifactState =
  | "present"
  | "recoverable"
  | "missing"
  | "integrity-failed"
  | "undeclared"
  | "unreferenced";

export type PortableArtifactInspection = PortableArtifactRequirement & {
  state: PortableArtifactState;
  expectedHash: string | null;
  actualHash: string | null;
  source: PortableArtifactLock["artifacts"][number]["source"] | null;
};

export type PortableClosureInspection = {
  version: 1;
  kind: "mujica-portable-closure-inspection";
  project: string;
  lockPath: string;
  lockHash: string;
  portable: boolean;
  runtimeReady: boolean;
  counts: Record<PortableArtifactState, number>;
  artifacts: PortableArtifactInspection[];
};

async function currentPointer(
  projectDir: string,
  kind: "development-review" | "development-work-order",
): Promise<PortableArtifactRequirement | null> {
  const root = kind === "development-review" ? "development-reviews" : "development-work-orders";
  const pointerPath = confined(projectDir, `${root}/current.json`);
  if (!(await Bun.file(pointerPath).exists())) return null;
  const raw = JSON.parse(await readFile(pointerPath, "utf8")) as { version?: unknown; id?: unknown };
  if (raw.version !== 1 || typeof raw.id !== "string") throw new Error(`Current ${kind} pointer is invalid`);
  return { kind, id: raw.id, path: `${root}/${raw.id}`, requiredBy: [`${root}/current.json`] };
}

export async function loadPortableArtifactLock(projectDir: string): Promise<PortableArtifactLock> {
  const project = await loadProject(projectDir);
  const path = confined(project.rootDir, project.manifest.artifactLock);
  const lock = await readJson(path, portableArtifactLockSchema);
  if (lock.project !== project.manifest.id) throw new Error(`Artifact lock project '${lock.project}' must match Mujica project '${project.manifest.id}'`);
  return lock;
}

export async function portableArtifactRequirements(projectDir: string): Promise<PortableArtifactRequirement[]> {
  const project = await loadProject(projectDir);
  const requirements = new Map<string, PortableArtifactRequirement>();
  const requireArtifact = (kind: PortableArtifactKind, id: string, requiredBy: string) => {
    const roots = {
      policy: "policies",
      "development-review": "development-reviews",
      "development-work-order": "development-work-orders",
    } as const;
    const key = `${kind}:${id}`;
    const existing = requirements.get(key);
    if (existing) {
      if (!existing.requiredBy.includes(requiredBy)) existing.requiredBy.push(requiredBy);
      return;
    }
    requirements.set(key, { kind, id, path: `${roots[kind]}/${id}`, requiredBy: [requiredBy] });
  };
  for (const id of await listControllerIds(project.rootDir)) {
    const controller = await loadController(project.rootDir, id);
    if (controller.definition.kind === "policy") requireArtifact("policy", controller.definition.policy, `controllers/${id}/controller.json`);
  }
  for (const id of await listAuthorityProfileIds(project.rootDir)) {
    const profile = await loadAuthorityProfile(project.rootDir, id);
    requireArtifact("policy", profile.policy, `authority-profiles/${id}.authority.json`);
  }
  for (const pointer of await Promise.all([
    currentPointer(project.rootDir, "development-review"),
    currentPointer(project.rootDir, "development-work-order"),
  ])) if (pointer) requireArtifact(pointer.kind, pointer.id, pointer.requiredBy[0]!);
  return [...requirements.values()]
    .map((item) => ({ ...item, requiredBy: item.requiredBy.sort() }))
    .sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`));
}

async function actualDirectoryHash(path: string): Promise<{ exists: boolean; hash: string | null }> {
  try {
    const value = await lstat(path);
    if (!value.isDirectory() || value.isSymbolicLink()) return { exists: true, hash: null };
    return { exists: true, hash: await hashDirectory(path) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { exists: false, hash: null };
    return { exists: true, hash: null };
  }
}

export async function inspectPortableClosure(projectDir: string): Promise<PortableClosureInspection> {
  const project = await loadProject(projectDir);
  const lock = await loadPortableArtifactLock(project.rootDir);
  const requirements = await portableArtifactRequirements(project.rootDir);
  const locked = new Map(lock.artifacts.map((artifact) => [`${artifact.kind}:${artifact.id}`, artifact]));
  const requiredKeys = new Set(requirements.map((item) => `${item.kind}:${item.id}`));
  const artifacts: PortableArtifactInspection[] = [];
  for (const requirement of requirements) {
    const entry = locked.get(`${requirement.kind}:${requirement.id}`);
    if (!entry) {
      artifacts.push({ ...requirement, state: "undeclared", expectedHash: null, actualHash: null, source: null });
      continue;
    }
    const actual = await actualDirectoryHash(confined(project.rootDir, entry.path));
    const state: PortableArtifactState = actual.exists
      ? actual.hash === entry.hash ? "present" : "integrity-failed"
      : entry.source.kind === "archive" ? "recoverable" : "missing";
    artifacts.push({ ...requirement, path: entry.path, state, expectedHash: entry.hash, actualHash: actual.hash, source: entry.source });
  }
  for (const entry of lock.artifacts) {
    if (requiredKeys.has(`${entry.kind}:${entry.id}`)) continue;
    artifacts.push({ kind: entry.kind, id: entry.id, path: entry.path, requiredBy: [], state: "unreferenced", expectedHash: entry.hash, actualHash: null, source: entry.source });
  }
  artifacts.sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`));
  const counts: Record<PortableArtifactState, number> = { present: 0, recoverable: 0, missing: 0, "integrity-failed": 0, undeclared: 0, unreferenced: 0 };
  for (const artifact of artifacts) counts[artifact.state]++;
  const required = artifacts.filter((item) => item.state !== "unreferenced");
  return {
    version: 1,
    kind: "mujica-portable-closure-inspection",
    project: project.manifest.id,
    lockPath: project.manifest.artifactLock,
    lockHash: hashJson(lock),
    portable: required.every((item) => item.state === "present" || item.state === "recoverable"),
    runtimeReady: required.every((item) => item.state === "present"),
    counts,
    artifacts,
  };
}

export function assertPortableClosure(inspection: PortableClosureInspection, mode: "portable" | "runtime-ready"): void {
  const accepted = mode === "portable" ? new Set<PortableArtifactState>(["present", "recoverable", "unreferenced"]) : new Set<PortableArtifactState>(["present", "unreferenced"]);
  const failures = inspection.artifacts.filter((artifact) => !accepted.has(artifact.state));
  if (failures.length === 0) return;
  throw new Error(`${mode === "portable" ? "Portable" : "Runtime-ready"} Artifact closure failed: ${failures.map((item) => `${item.kind}/${item.id}=${item.state}`).join(", ")}`);
}

export type CurrentGovernanceKind = "development-review" | "development-work-order";

export type CurrentArtifactNextAction = {
  id: string;
  description: string;
  argv: string[];
  effect: "creates-artifact";
};

export class MissingCurrentArtifactError extends Error {
  readonly code = "artifact.current-missing" as const;
  readonly kind: CurrentGovernanceKind;
  readonly artifactId: string;
  readonly state: PortableArtifactState | "absent";
  readonly projectDir: string;
  readonly nextActions: CurrentArtifactNextAction[];

  constructor(options: {
    projectDir: string;
    kind: CurrentGovernanceKind;
    id: string;
    state: PortableArtifactState | "absent";
  }) {
    const label = options.kind === "development-review" ? "Development Review" : "Development Work Order";
    const recoverable = options.state === "recoverable";
    super(
      recoverable
        ? `Current ${label} '${options.id}' is a locked recoverable archive artifact and is not present. Restore it with mujica artifacts hydrate ${options.projectDir}`
        : `Current ${label} '${options.id}' is not present`,
    );
    this.name = "MissingCurrentArtifactError";
    this.kind = options.kind;
    this.artifactId = options.id;
    this.state = options.state;
    this.projectDir = options.projectDir;
    this.nextActions = recoverable
      ? [{
          id: "artifacts.hydrate",
          description: `Hydrate locked ${label} '${options.id}' from the project's portable Artifact archive`,
          argv: ["artifacts", "hydrate", options.projectDir],
          effect: "creates-artifact",
        }]
      : [];
  }
}

export async function inspectCurrentArtifactPresence(
  projectDir: string,
  kind: CurrentGovernanceKind,
  id: string,
): Promise<{ state: PortableArtifactState | "absent" }> {
  try {
    const inspection = await inspectPortableClosure(projectDir);
    const artifact = inspection.artifacts.find((item) => item.kind === kind && item.id === id);
    return { state: artifact?.state ?? "absent" };
  } catch {
    return { state: "absent" };
  }
}

export async function missingCurrentArtifactError(
  projectDir: string,
  kind: CurrentGovernanceKind,
  id: string,
): Promise<MissingCurrentArtifactError> {
  const { state } = await inspectCurrentArtifactPresence(projectDir, kind, id);
  return new MissingCurrentArtifactError({ projectDir, kind, id, state });
}
