import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { CompiledAssembly } from "@mujica/core";
import { hashDirectory, hashJson, sha256, stableJson } from "@mujica/core";

const runtimeRoot = resolve(import.meta.dir, "../../../runtime");
export const runtimeVersion = "0.3.0";
export const defaultReplaySettings = {
  width: 640,
  height: 480,
  stride: 1,
  displaySampling: {
    kind: "deterministic-time-semantic-v2",
    targetFramesPerSecond: 60,
    maximumFrames: 600,
    footContactThresholdNewton: 1,
  },
  camera: {
    azimuth: 135,
    elevation: -22,
    distance: 1.4,
  },
} as const;
let sourceHashPromise: Promise<string> | undefined;
let harnessHashPromise: Promise<string> | undefined;
let harnessDependencyHashPromise: Promise<string> | undefined;
let evaluatorHashPromise: Promise<string> | undefined;
let trainingHashPromise: Promise<string> | undefined;
let deploymentHashPromise: Promise<string> | undefined;

export function runtimeSourceHash(): Promise<string> {
  sourceHashPromise ??= hashDirectory(join(runtimeRoot, "src", "mujica_runtime"));
  return sourceHashPromise;
}

async function productionTreeHash(root: string): Promise<string> {
  const chunks: string[] = [];
  async function walk(directory: string, prefix: string): Promise<void> {
    const entries = (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.includes(".test.") || entry.name === "__pycache__" || entry.name === ".DS_Store") continue;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name; const absolute = join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`Harness source contains a symlink: ${absolute}`);
      if (entry.isDirectory()) await walk(absolute, relative); else if (entry.isFile()) chunks.push(`${relative}\0${sha256(await readFile(absolute))}`);
    }
  }
  await walk(root, ""); return sha256(chunks.join("\n"));
}

export type SourceRegion = {
  path: string;
  name: string;
};

export async function sourceClosureHash(
  repositoryRoot: string,
  kind: string,
  files: readonly string[],
  regions: readonly SourceRegion[],
): Promise<string> {
  const entries = await Promise.all([
    ...files.map(async (path) => ({
      kind: "file" as const,
      path,
      hash: sha256(await readFile(resolve(repositoryRoot, path))),
    })),
    ...regions.map(async ({ path, name }) => {
      const source = await readFile(resolve(repositoryRoot, path), "utf8");
      const startMarker = `authority-source:${name}:start`;
      const endMarker = `authority-source:${name}:end`;
      const start = source.indexOf(startMarker);
      const end = source.indexOf(endMarker);
      if (start < 0 || end < 0 || end <= start) {
        throw new Error(
          `Authority source region '${name}' is missing or malformed in ${path}`,
        );
      }
      return {
        kind: "region" as const,
        path,
        name,
        hash: sha256(source.slice(start + startMarker.length, end)),
      };
    }),
  ]);
  return hashJson({
    version: 1,
    kind,
    entries: entries.sort((left, right) => {
      const leftKey = `${left.path}:${"name" in left ? left.name : ""}`;
      const rightKey = `${right.path}:${"name" in right ? right.name : ""}`;
      return leftKey.localeCompare(rightKey);
    }),
  });
}

export function evaluatorSourceHash(): Promise<string> {
  evaluatorHashPromise ??= sourceClosureHash(
    resolve(runtimeRoot, ".."),
    "mujica-evaluator-source",
    [
      "runtime/src/mujica_runtime/cli.py",
      "runtime/src/mujica_runtime/collisions.py",
      "runtime/src/mujica_runtime/controllers.py",
      "runtime/src/mujica_runtime/environment.py",
      "runtime/src/mujica_runtime/geometry.py",
      "runtime/src/mujica_runtime/io.py",
      "runtime/src/mujica_runtime/replay.py",
      "runtime/src/mujica_runtime/simulation.py",
    ],
    [
      { path: "packages/mujica-cli/src/runtime.ts", name: "runtime-execution" },
      { path: "packages/mujica-cli/src/commands.ts", name: "evaluator-request" },
      { path: "packages/mujica-cli/src/commands.ts", name: "benchmark-judge" },
      { path: "packages/mujica-cli/src/commands.ts", name: "diagnostic-judge" },
      { path: "packages/mujica-cli/src/commands.ts", name: "research-judge" },
    ],
  );
  return evaluatorHashPromise;
}

export function trainingSourceHash(): Promise<string> {
  trainingHashPromise ??= sourceClosureHash(
    resolve(runtimeRoot, ".."),
    "mujica-training-source",
    [
      "runtime/src/mujica_runtime/cli.py",
      "runtime/src/mujica_runtime/controllers.py",
      "runtime/src/mujica_runtime/environment.py",
      "runtime/src/mujica_runtime/io.py",
      "runtime/src/mujica_runtime/training.py",
      "packages/mujica-cli/src/policy-artifact.ts",
      "packages/mujica-cli/src/reflex-artifact.ts",
    ],
    [
      { path: "packages/mujica-cli/src/runtime.ts", name: "runtime-execution" },
      { path: "packages/mujica-cli/src/commands.ts", name: "training-orchestration" },
    ],
  );
  return trainingHashPromise;
}

export function deploymentSourceHash(): Promise<string> {
  deploymentHashPromise ??= sourceClosureHash(
    resolve(runtimeRoot, ".."),
    "mujica-deployment-source",
    [
      "runtime/src/mujica_runtime/cli.py",
      "runtime/src/mujica_runtime/collisions.py",
      "runtime/src/mujica_runtime/controllers.py",
      "runtime/src/mujica_runtime/environment.py",
      "runtime/src/mujica_runtime/geometry.py",
      "runtime/src/mujica_runtime/hardware_capture.py",
      "runtime/src/mujica_runtime/io.py",
      "packages/mujica-cli/src/hardware.ts",
    ],
    [
      { path: "packages/mujica-cli/src/runtime.ts", name: "runtime-execution" },
    ],
  );
  return deploymentHashPromise;
}

export function harnessSourceHash(): Promise<string> {
  harnessHashPromise ??= Promise.all([
    runtimeSourceHash(), productionTreeHash(resolve(runtimeRoot, "../packages/mujica-core/src")), productionTreeHash(resolve(runtimeRoot, "../packages/mujica-cli/src")),
  ]).then(([runtime, core, cli]) => hashJson({ runtime, core, cli }));
  return harnessHashPromise;
}

export function harnessDependencyLockHash(): Promise<string> {
  harnessDependencyHashPromise ??= Promise.all([dependencyLockHash(), readFile(resolve(runtimeRoot, "../bun.lock"))]).then(([python, bun]) => hashJson({ python, bun: sha256(bun) }));
  return harnessDependencyHashPromise;
}

export function runtimeCompiled(assembly: CompiledAssembly): Record<string, unknown> {
  const actionLow = assembly.actionContract.channels.flatMap((channel) => Array(channel.size).fill(channel.low ?? -1));
  const actionHigh = assembly.actionContract.channels.flatMap((channel) => Array(channel.size).fill(channel.high ?? 1));
  return {
    version: assembly.version, id: assembly.id, assemblyHash: assembly.assemblyHash, executionHash: assembly.executionHash, modelHash: assembly.modelHash, plantHash: assembly.plantHash, baseId: assembly.baseId, baseHash: assembly.baseHash, designProvenance: assembly.designProvenance, catalogHash: assembly.catalogHash,
    morphology: assembly.morphology, totalMassKg: assembly.totalMassKg, componentCost: assembly.componentCost, components: assembly.components,
    observationContract: assembly.observationContract, actionContract: assembly.actionContract,
    observationContractHash: hashJson(assembly.observationContract), actionContractHash: hashJson(assembly.actionContract),
    actionLow, actionHigh, sensorChannelCount: assembly.observationContract.channels.filter((channel) => channel.kind === "sensor").reduce((sum, channel) => sum + channel.size, 0),
  };
}

// authority-source:runtime-execution:start
export async function readDerivedEvaluationCache(
  request: Record<string, unknown>,
): Promise<any | null> {
  const settings = request.evaluationCache as
    | {
      root?: unknown;
      key?: unknown;
      keyMaterial?: unknown;
      identity?: unknown;
    }
    | undefined;
  if (!settings) return null;
  const projectDir = String(request.projectDir ?? "");
  const root = resolve(String(settings.root ?? ""));
  const expectedRoot = resolve(
    projectDir,
    ".mujica",
    "evaluation-cache",
  );
  const key = String(settings.key ?? "");
  const keyMaterial = String(settings.keyMaterial ?? "");
  if (
    root !== expectedRoot
    || !/^[0-9a-f]{64}$/.test(key)
    || typeof settings.identity !== "object"
    || settings.identity === null
    || stableJson(settings.identity) !== keyMaterial
    || sha256(keyMaterial) !== key
  ) {
    throw new Error(
      "Evaluation cache request does not bind the project-derived identity",
    );
  }
  const target = join(root, `evaluation-${key}`);
  const manifestPath = join(target, "manifest.json");
  const resultPath = join(target, "result.json");
  const manifestExists = await Bun.file(manifestPath).exists();
  const resultExists = await Bun.file(resultPath).exists();
  if (!manifestExists && !resultExists) return null;
  if (!manifestExists || !resultExists) {
    throw new Error(`Evaluation cache '${key.slice(0, 16)}' is incomplete`);
  }
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const resultBytes = await readFile(resultPath);
  const result = JSON.parse(resultBytes.toString("utf8"));
  if (
    manifest.version !== 1
    || manifest.kind !== "derived-evaluation-cache"
    || manifest.completed !== true
    || manifest.cacheKey !== key
    || hashJson(manifest.identity) !== key
    || sha256(resultBytes) !== manifest.payloadHash
    || result.runKey !== manifest.runKey
    || result.resultHash !== manifest.resultHash
    || result.runId !== `run-${String(result.runKey).slice(0, 16)}`
  ) {
    throw new Error(
      `Evaluation cache '${key.slice(0, 16)}' failed integrity verification`,
    );
  }
  return {
    ...result,
    cached: true,
    cacheKind: "derived-evaluation",
  };
}

export async function invokeRuntime(operation: "validate" | "simulate" | "evaluate-case" | "train" | "calibrate" | "hardware-capture" | "render-replay" | "render-design-preview" | "analyze-design" | "audit-twin" | "describe-state" | "search-reflex", request: Record<string, unknown>, timeoutMs?: number): Promise<any> {
  if (operation === "evaluate-case") {
    const cached = await readDerivedEvaluationCache(request);
    if (cached !== null) return cached;
  }
  const directory = await mkdtemp(join(tmpdir(), "mujica-request-"));
  const requestPath = join(directory, "request.json");
  await writeFile(requestPath, JSON.stringify(request));
  try {
    const child = Bun.spawn(["uv", "run", "--project", runtimeRoot, "python", "-m", "mujica_runtime.cli", operation, "--request", requestPath], {
      cwd: resolve(runtimeRoot, ".."),
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, PYTHONPATH: join(runtimeRoot, "src") },
    });
    let timedOut = false;
    const timer = timeoutMs === undefined
      ? undefined
      : setTimeout(() => {
        timedOut = true;
        child.kill();
      }, Math.max(1, Math.floor(timeoutMs)));
    const stdoutPromise = new Response(child.stdout).text();
    const stderrPromise = (async (): Promise<string> => {
      const reader = child.stderr.getReader();
      const decoder = new TextDecoder();
      let tail = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        process.stderr.write(chunk);
        tail = (tail + chunk).slice(-65_536);
      }
      const finalChunk = decoder.decode();
      if (finalChunk) {
        process.stderr.write(finalChunk);
        tail = (tail + finalChunk).slice(-65_536);
      }
      return tail;
    })();
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      stdoutPromise,
      stderrPromise,
    ]);
    if (timer !== undefined) clearTimeout(timer);
    if (exitCode !== 0) {
      throw new Error(
        `Python Runtime ${operation} failed${timedOut ? " (timeout)" : ""}`
        + `${stderr ? `:\n${stderr.trim()}` : ""}`,
      );
    }
    try { return JSON.parse(stdout); }
    catch { throw new Error(`Python Runtime returned invalid JSON: ${stdout.slice(0, 500)}`); }
  } finally { await rm(directory, { recursive: true, force: true }); }
}
// authority-source:runtime-execution:end

export async function dependencyLockHash(): Promise<string> {
  const { sha256 } = await import("@mujica/core");
  const lock = join(runtimeRoot, "uv.lock");
  return sha256(await readFile(await Bun.file(lock).exists() ? lock : join(runtimeRoot, "pyproject.toml")));
}

export function getRuntimeRoot(): string { return runtimeRoot; }
