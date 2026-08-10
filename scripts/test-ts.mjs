import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const repositoryRoot = resolve(import.meta.dirname, "..");
const temporaryRoot = await mkdtemp(join(tmpdir(), "mujica-ts-tests-"));
const cliSuite = join(temporaryRoot, "mujica-cli-suite.test.ts");

try {
  await writeFile(
    cliSuite,
    [
      `import ${JSON.stringify(resolve(repositoryRoot, "packages/mujica-cli/src/commands.test.ts"))};`,
      `import ${JSON.stringify(resolve(repositoryRoot, "packages/mujica-cli/src/runtime.test.ts"))};`,
      "",
    ].join("\n"),
  );
  const child = Bun.spawn([
    "bun",
    "test",
    "--parallel=1",
    "packages/mujica-core",
    "packages/mujica-studio",
    cliSuite,
  ], {
    cwd: repositoryRoot,
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  });
  process.exitCode = await child.exited;
} finally {
  await rm(temporaryRoot, { recursive: true, force: true });
}
