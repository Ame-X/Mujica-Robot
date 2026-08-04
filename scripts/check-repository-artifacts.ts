import { readFileSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";

type FixtureCatalog = {
  maximumTrackedFileBytes: number;
  maximumFixtureBytes: number;
  generatedRoots: string[];
  allowedPrefixes: string[];
};

const catalog = JSON.parse(
  readFileSync(new URL("../examples/artifact-fixtures.json", import.meta.url), "utf8"),
) as FixtureCatalog;

const listed = spawnSync("git", ["ls-files", "-z"], { encoding: "buffer" });
if (listed.status !== 0) {
  throw new Error(listed.stderr.toString("utf8") || "git ls-files failed");
}

const tracked = listed.stdout.toString("utf8").split("\0").filter(Boolean);
const generatedMarkers = catalog.generatedRoots.map((root) => `/${root}/`);
const isGenerated = (path: string) => path.startsWith("examples/")
  && generatedMarkers.some((marker) => path.includes(marker));
const isAllowed = (path: string) => catalog.allowedPrefixes.some(
  (prefix) => path === prefix || path.startsWith(`${prefix}/`),
);

const failures: string[] = [];
let fixtureBytes = 0;
let fixtureFiles = 0;

for (const path of tracked) {
  const bytes = statSync(path).size;
  if (bytes > catalog.maximumTrackedFileBytes) {
    failures.push(`${path}: ${bytes} bytes exceeds the tracked-file limit`);
  }
  if (!isGenerated(path)) continue;
  if (!isAllowed(path)) {
    failures.push(`${path}: generated artifact is outside the fixture catalog`);
    continue;
  }
  fixtureBytes += bytes;
  fixtureFiles += 1;
}

for (const prefix of catalog.allowedPrefixes) {
  if (!tracked.some((path) => path === prefix || path.startsWith(`${prefix}/`))) {
    failures.push(`${prefix}: catalog entry does not resolve to a tracked fixture`);
  }
}

if (fixtureBytes > catalog.maximumFixtureBytes) {
  failures.push(
    `fixture catalog uses ${fixtureBytes} bytes; limit is ${catalog.maximumFixtureBytes}`,
  );
}

if (failures.length > 0) {
  console.error("Repository artifact audit failed:\n");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(
  `Repository artifact audit passed: ${fixtureFiles} fixture files, ${fixtureBytes} bytes.`,
);
