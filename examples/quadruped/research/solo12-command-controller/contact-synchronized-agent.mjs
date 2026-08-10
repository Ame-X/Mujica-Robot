import { copyFile, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-command-controller") {
  throw new Error(
    "This bounded researcher only accepts the solo12-command-controller Lab",
  );
}

const strategy = "contact-synchronized-quasi-static-crawl";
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
const templatePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "contact-synchronized-controller.py",
);
await copyFile(
  templatePath,
  resolve(controllerRoot, "contact_synchronized.py"),
);

const multiratePath = resolve(controllerRoot, "multirate.py");
const multirate = await readFile(multiratePath, "utf8");
const updatedMultirate = multirate
  .replace(
    "from .controller import Solo12CommandCrawlController",
    "from .contact_synchronized import Solo12ContactSynchronizedCrawlController",
  )
  .replace(
    "self.inner = Solo12CommandCrawlController(config, runtime_context)",
    "self.inner = Solo12ContactSynchronizedCrawlController(config, runtime_context)",
  );
if (updatedMultirate === multirate) {
  throw new Error("Could not install contact-synchronized Controller");
}
await writeFile(multiratePath, updatedMultirate);

const definitionPath = resolve(controllerRoot, "controller.json");
const definition = JSON.parse(await readFile(definitionPath, "utf8"));
definition.name = "Solo12 contact-synchronized quasi-static crawl";
definition.config.contactSynchronizedCrawl = {
  shiftLongitudinalM: 0.018,
  shiftLateralM: 0.012,
  forwardStepM: 0.055,
  lateralStepM: 0.035,
  yawStepM: 0.025,
  clearanceM: 0.055,
  shiftSeconds: 0.18,
  unloadSeconds: 0.12,
  maximumUnloadSeconds: 0.24,
  swingSeconds: 0.18,
  lowerSeconds: 0.12,
  maximumLowerSeconds: 0.24,
  transferSeconds: 0.12,
  contactDwellSeconds: 0.02,
};
await writeFile(
  definitionPath,
  `${JSON.stringify(definition, null, 2)}\n`,
);

process.stdout.write(JSON.stringify({
  strategy,
  hypothesis:
    "The accepted gait excludes a time-selected swing leg from WBC while that foot remains physically loaded for 82-95% of its planned swing samples. Shifting the body into the three-foot support region, witnessing measured unload, placing the foot with visible clearance, witnessing touchdown, and transferring load before the next leg should replace the four-foot force conflict with a causal step mechanism.",
  expectedEffect:
    "Every leg should exhibit measured unload and touchdown, unload/touchdown timeouts should remain bounded, one complete step sequence should create materially directed root displacement instead of a closed oscillatory loop, and standing, joint-jerk, collision, saturation, disturbance-standing, and readable-locomotion regressions must remain protected.",
}));
