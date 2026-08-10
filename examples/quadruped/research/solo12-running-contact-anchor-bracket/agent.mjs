import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-contact-anchor-bracket") {
  throw new Error("This researcher only accepts the contact-anchor bracket Lab");
}

const completedHistory = (Array.isArray(request.history) ? request.history : [])
  .filter((entry) => entry?.verdict !== "CRASH");
if (completedHistory.length >= 2) {
  process.stdout.write("null");
  process.exit(0);
}
if (
  completedHistory.length === 1
  && completedHistory[0]?.decision?.candidateViolationCount === 0
) {
  process.stdout.write("null");
  process.exit(0);
}

const points = [
  {
    holdSeconds: 0.20,
    maximumExtensionM: 0.015,
    strategy: "measured-contact-anchor-200ms-15mm",
  },
  {
    holdSeconds: 0.15,
    maximumExtensionM: 0.0125,
    strategy: "measured-contact-anchor-150ms-12p5mm",
  },
];
const point = points[completedHistory.length];
const seedPatch = resolve(import.meta.dir, "seed.patch");
const seedPatchHash = new Bun.CryptoHasher("sha256")
  .update(await readFile(seedPatch))
  .digest("hex");
if (seedPatchHash !== "79d57f9c55cb466710ceb1284db6a54e53eec647d8000f1a668638114913b7b3") {
  throw new Error(`Unexpected contact-anchor seed patch hash ${seedPatchHash}`);
}

const childRequest = {
  ...request,
  lab: {
    ...request.lab,
    id: "solo12-running-third-contact-retention",
  },
  history: [],
  seedPatch,
};
const child = Bun.spawn(
  ["bun", resolve(import.meta.dir, "../solo12-running-third-contact-retention/agent.mjs")],
  {
    cwd: request.workspace,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  },
);
child.stdin.write(JSON.stringify(childRequest));
child.stdin.end();
const [exitCode, stdout, stderr] = await Promise.all([
  child.exited,
  new Response(child.stdout).text(),
  new Response(child.stderr).text(),
]);
if (exitCode !== 0) {
  throw new Error(
    `Third-contact mechanism installation failed with ${exitCode}: ${stderr || stdout}`,
  );
}

const controllerPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.json",
);
const controller = JSON.parse(await readFile(controllerPath, "utf8"));
const anchor = controller.config.locomotionGovernor.recoveryThirdContactRetention;
anchor.name = point.strategy;
anchor.holdSeconds = point.holdSeconds;
anchor.maximumExtensionM = point.maximumExtensionM;
await writeFile(controllerPath, `${JSON.stringify(controller, null, 2)}\n`);

process.stdout.write(JSON.stringify({
  strategy: point.strategy,
  hypothesis:
    `A ${Math.round(point.holdSeconds * 1000)} ms measured-foot anchor with `
    + `${point.maximumExtensionM * 1000} mm maximum extension preserves the `
    + "causal recovery benefit while handing support back early enough to avoid "
    + "the prior deceleration-settling regression.",
  expectedEffect:
    "Complete moving recovery below 1.6 s without timeout, retain both physical-flight phases, and return deceleration settling to at most 1.5 s with exact zero added authority outside recovery.",
}));
