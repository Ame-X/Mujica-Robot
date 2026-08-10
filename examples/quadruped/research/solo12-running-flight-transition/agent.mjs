import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(
  await new Response(Bun.stdin.stream()).text(),
);
if (request.lab?.id !== "solo12-running-flight-transition") {
  throw new Error(
    "This researcher only accepts the Solo12 running flight-transition Lab",
  );
}

const strategy = "honor-configured-flight-duty-floor";
const tried = new Set(
  (Array.isArray(request.history) ? request.history : [])
    .filter((entry) => entry?.verdict !== "CRASH")
    .map((entry) => entry?.proposal?.strategy)
    .filter((value) => typeof value === "string"),
);
if (tried.has(strategy)) {
  process.stdout.write("null");
  process.exit(0);
}

const implementationPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/trajectory_trot.py",
);
const implementation = await readFile(implementationPath, "utf8");
const oldClamp = `                0.5,
                0.7,
            )
        )
        self.swing_clearance = float(`;
const newClamp = `                min(self.governor_flight_duty_factor, 0.5),
                0.7,
            )
        )
        self.swing_clearance = float(`;
if (!implementation.includes(oldClamp)) {
  throw new Error(
    "Cannot wire the configured flight duty: clamp anchor is missing",
  );
}
if (implementation.includes(newClamp)) {
  throw new Error(
    "Configured flight-duty clamp is already wired",
  );
}
await writeFile(
  implementationPath,
  implementation.replace(oldClamp, newClamp),
);

process.stdout.write(
  JSON.stringify({
    strategy,
    hypothesis:
      "The Controller validates and authors a 0.42 high-speed flight duty, but a later hard 0.50 lower clamp silently removes the planned double-swing interval. Honoring the configured bounded floor should let the existing smooth launch create physical flight without changing gains, actuator authority, or the impact controller.",
    expectedEffect:
      "Create both measured high-speed flight witnesses in the nominal case and reveal whether the already-authored transition transfers across load and friction while preserving recovery, motion quality, braking, and stop gates.",
  }),
);
