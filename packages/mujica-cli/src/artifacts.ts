import { cp, lstat, mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { x as extractTar } from "tar";
import {
  assertPortableClosure,
  atomicDirectory,
  confined,
  hashDirectory,
  inspectPortableClosure,
  loadPortableArtifactLock,
  loadProject,
  sha256,
} from "@mujica/core";
import { success } from "./contract";

function safeArchivePath(value: string): boolean {
  const normalized = value.replaceAll("\\", "/");
  return normalized.length > 0
    && !normalized.startsWith("/")
    && !/^[A-Za-z]:\//.test(normalized)
    && !normalized.split("/").includes("..");
}

function ignoredArchiveMetadata(value: string): boolean {
  return value.replaceAll("\\", "/").split("/").some((segment) => (
    segment === ".DS_Store"
    || segment === "__pycache__"
    || segment.startsWith("._")
    || segment.endsWith(".pyc")
  ));
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

async function copyDirectoryContents(source: string, target: string): Promise<void> {
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) throw new Error(`Hydrated artifact contains symlink '${entry.name}'`);
    await cp(join(source, entry.name), join(target, entry.name), { recursive: true, errorOnExist: true, force: false });
  }
}

export async function artifactsInspectCommand(projectDir: string) {
  const project = await loadProject(projectDir);
  return success("artifacts.inspect", await inspectPortableClosure(project.rootDir), project);
}

export async function artifactsCheckCommand(projectDir: string, runtimeReady: boolean) {
  const project = await loadProject(projectDir);
  const inspection = await inspectPortableClosure(project.rootDir);
  assertPortableClosure(inspection, runtimeReady ? "runtime-ready" : "portable");
  return success("artifacts.check", { ...inspection, checked: runtimeReady ? "runtime-ready" : "portable" }, project);
}

export async function artifactsHydrateCommand(projectDir: string) {
  const project = await loadProject(projectDir);
  const lock = await loadPortableArtifactLock(project.rootDir);
  const before = await inspectPortableClosure(project.rootDir);
  const recoverable = before.artifacts.filter((artifact) => artifact.state === "recoverable");
  const lockEntries = new Map(lock.artifacts.map((entry) => [`${entry.kind}:${entry.id}`, entry]));
  const archiveById = new Map(lock.archives.map((archive) => [archive.id, archive]));
  const grouped = new Map<string, typeof recoverable>();
  for (const artifact of recoverable) {
    const entry = lockEntries.get(`${artifact.kind}:${artifact.id}`)!;
    if (entry.source.kind !== "archive") continue;
    const items = grouped.get(entry.source.archive) ?? [];
    items.push(artifact);
    grouped.set(entry.source.archive, items);
  }
  const hydrated: string[] = [];
  const temporaryRoot = confined(project.rootDir, `.mujica/tmp/artifact-hydrate-${process.pid}-${Date.now()}`);
  await rm(temporaryRoot, { recursive: true, force: true });
  await mkdir(temporaryRoot, { recursive: true });
  try {
    for (const [archiveId, artifacts] of grouped) {
      const archive = archiveById.get(archiveId);
      if (!archive) throw new Error(`Artifact archive '${archiveId}' is not declared`);
      const response = await fetch(archive.url, { redirect: "follow" });
      if (!response.ok) throw new Error(`Artifact archive '${archiveId}' download failed: HTTP ${response.status}`);
      if (new URL(response.url).protocol !== "https:") throw new Error(`Artifact archive '${archiveId}' redirected outside HTTPS`);
      const declaredLength = response.headers.get("content-length");
      if (declaredLength !== null && Number(declaredLength) !== archive.bytes) throw new Error(`Artifact archive '${archiveId}' HTTP content length differs from lock`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength !== archive.bytes) throw new Error(`Artifact archive '${archiveId}' byte length differs from lock`);
      if (sha256(bytes) !== archive.sha256) throw new Error(`Artifact archive '${archiveId}' SHA-256 differs from lock`);
      const archivePath = join(temporaryRoot, `${archiveId}.tar.gz`);
      const extractedRoot = join(temporaryRoot, archiveId);
      await Bun.write(archivePath, bytes);
      await mkdir(extractedRoot, { recursive: true });
      let expandedBytes = 0;
      await extractTar({
        cwd: extractedRoot,
        file: archivePath,
        gzip: true,
        strict: true,
        preservePaths: false,
        filter: (path, entry) => {
          if (!safeArchivePath(path)) throw new Error(`Artifact archive '${archiveId}' contains unsafe path '${path}'`);
          if (ignoredArchiveMetadata(path)) return false;
          const entryType = "type" in entry
            ? entry.type
            : entry.isDirectory() ? "Directory" : entry.isFile() ? "File" : "Other";
          if (entryType !== "File" && entryType !== "Directory") throw new Error(`Artifact archive '${archiveId}' contains unsupported entry '${path}' (${entryType})`);
          if (entryType === "File") {
            expandedBytes += entry.size;
            if (expandedBytes > archive.expandedBytes) throw new Error(`Artifact archive '${archiveId}' expands beyond its locked byte length`);
          }
          return true;
        },
      });
      if (expandedBytes !== archive.expandedBytes) throw new Error(`Artifact archive '${archiveId}' expanded byte length differs from lock`);
      for (const artifact of artifacts) {
        const entry = lockEntries.get(`${artifact.kind}:${artifact.id}`)!;
        const extracted = confined(extractedRoot, entry.path);
        const stat = await lstat(extracted);
        if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`Hydrated artifact '${entry.kind}/${entry.id}' is not a real directory`);
        const actualHash = await hashDirectory(extracted);
        if (actualHash !== entry.hash) throw new Error(`Hydrated artifact '${entry.kind}/${entry.id}' content hash differs from lock`);
        const target = confined(project.rootDir, entry.path);
        if (await pathExists(target)) throw new Error(`Hydration refuses to overwrite existing artifact '${entry.kind}/${entry.id}'`);
        await atomicDirectory(target, async (temporary) => await copyDirectoryContents(extracted, temporary));
        hydrated.push(`${entry.kind}/${entry.id}`);
      }
    }
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
  const after = await inspectPortableClosure(project.rootDir);
  assertPortableClosure(after, "runtime-ready");
  return success("artifacts.hydrate", { hydrated, reused: after.counts.present - hydrated.length, closure: after }, project);
}
