import { copyFile, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-command-controller") {
  throw new Error(
    "This bounded researcher only accepts the solo12-command-controller Lab",
  );
}
if (
  request.proposalContract?.properties?.strategy?.pattern
  !== "^[a-z0-9][a-z0-9._-]*$"
) {
  throw new Error("Research request did not expose the proposal contract");
}

const strategy = "runtime-owned-estimator-planner-wbc-1000-50-500";
const tried = new Set(
  (Array.isArray(request.history) ? request.history : [])
    .map((entry) => entry?.proposal?.strategy)
    .filter((value) => typeof value === "string"),
);
if (tried.has(strategy)) {
  process.stdout.write("null");
  process.exit(0);
}

const controllerRoot = resolve(
  request.workspace,
  "controllers/solo12-command-crawl",
);
const definitionPath = resolve(controllerRoot, "controller.json");
const definition = JSON.parse(await readFile(definitionPath, "utf8"));
const templatePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "multirate-controller.py",
);
await copyFile(templatePath, resolve(controllerRoot, "multirate.py"));

definition.entry = "multirate.py";
definition.execution = {
  kind: "deterministic-multi-rate-v1",
  stages: [
    { id: "state-estimator", periodSteps: 1, phaseSteps: 0 },
    { id: "command-planner", periodSteps: 20, phaseSteps: 0 },
    { id: "whole-body-control", periodSteps: 2, phaseSteps: 0 },
  ],
};
await writeFile(
  definitionPath,
  `${JSON.stringify(definition, null, 2)}\n`,
);

process.stdout.write(JSON.stringify({
  strategy,
  hypothesis:
    "The accepted contact inverse-dynamics direction is useful but recomputing the complete model/contact solve at every 1 kHz actuator tick creates unnecessary host cost and couples command ingestion to the WBC loop. Runtime-owned 1 kHz state refresh, 50 Hz command planning, and 500 Hz WBC with a 1 kHz zero-order-hold actuator head should preserve the physical mechanism while making the control architecture explicit and cheaper.",
  expectedEffect:
    "Preserve every passing gate and protected command progress, keep command boundaries deterministic, and reduce mean Controller host time while exposing exact stage cadence. Host timing is diagnostic and cannot compensate for a behavior regression.",
}));
