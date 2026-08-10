import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-command-controller") {
  throw new Error("screening fixture only accepts solo12-command-controller");
}
if (
  request.proposalContract?.properties?.strategy?.pattern
  !== "^[a-z0-9][a-z0-9._-]*$"
) {
  throw new Error("research request did not expose the proposal contract");
}

const path = resolve(
  request.workspace,
  "controllers/solo12-command-crawl/controller.json",
);
const definition = JSON.parse(await readFile(path, "utf8"));
definition.config.inverseDynamicsBlend = 0.15;
await writeFile(path, `${JSON.stringify(definition, null, 2)}\n`);

process.stdout.write(JSON.stringify({
  strategy: "screening-fixture-contact-id-015",
  hypothesis:
    "The known 15% additive inverse-dynamics residual should reopen the forward joint-jerk gate.",
  expectedEffect:
    "Reject on the locked stand/forward screen without evaluating the remaining six cases.",
}));
