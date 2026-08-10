import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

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

const tried = new Set(
  (Array.isArray(request.history) ? request.history : [])
    .map((entry) => entry?.proposal?.strategy)
    .filter((value) => typeof value === "string"),
);
const candidates = [
  {
    strategy: "accepted-support-plus-reaction-delta-005",
    blend: -0.05,
    hypothesis:
      "The accepted four-percent model torque supplies useful posture/contact support, while the isolated positive command delta damped every no-reset direction. Retaining that support and adding a five-percent reaction-sign delta should recover directed motion without crossing the narrow forward jerk margin.",
    expectedEffect:
      "Improve protected tour progress and lateral/yaw phase response while preserving the accepted support, standing, forward jerk, slip, collision, and actuator gates.",
  },
  {
    strategy: "accepted-support-plus-reaction-delta-010",
    blend: -0.1,
    hypothesis:
      "If the five-percent reaction delta is safe but below measurable authority, ten percent should strengthen the same isolated effect while remaining below the magnitude already screened safely in the opposite direction.",
    expectedEffect:
      "Reduce protected progress severity across nominal, delayed, and disturbed tours without reopening atomic motion-quality gates.",
  },
  {
    strategy: "accepted-support-plus-reaction-delta-015",
    blend: -0.15,
    hypothesis:
      "Fifteen percent is the final bounded reaction-sign probe justified by the positive-delta evidence. Failure would route the next budget away from scalar contact-torque decomposition.",
    expectedEffect:
      "Produce a gate-safe protected improvement or decisively falsify this local reaction-delta direction.",
  },
];
const candidate = candidates.find((item) => !tried.has(item.strategy));
if (!candidate) {
  process.stdout.write("null");
  process.exit(0);
}

const controllerPath = resolve(
  request.workspace,
  "controllers/solo12-command-crawl/controller.py",
);
const definitionPath = resolve(
  request.workspace,
  "controllers/solo12-command-crawl/controller.json",
);
let controller = await readFile(controllerPath, "utf8");
const definition = JSON.parse(await readFile(definitionPath, "utf8"));

function replaceExact(source, before, after, label) {
  const occurrences = source.split(before).length - 1;
  if (occurrences !== 1) {
    throw new Error(`${label} expected one source match, found ${occurrences}`);
  }
  return source.replace(before, after);
}

if (!controller.includes("inverse_dynamics_command_delta_blend")) {
  controller = replaceExact(
    controller,
    `        self.inverse_dynamics_composition = str(
            config.get("inverseDynamicsComposition", "convex")
        )
`,
    `        self.inverse_dynamics_composition = str(
            config.get("inverseDynamicsComposition", "convex")
        )
        self.inverse_dynamics_command_delta_blend = float(
            config.get("inverseDynamicsCommandDeltaBlend", 0.0)
        )
        if not (
            -0.15
            <= self.inverse_dynamics_command_delta_blend
            <= 0.15
        ):
            raise RuntimeError(
                "inverseDynamicsCommandDeltaBlend must be between "
                "-0.15 and 0.15"
            )
`,
    "command delta configuration",
  );
  controller = replaceExact(
    controller,
    `            "inverseDynamicsComposition": (
                self.inverse_dynamics_composition
            ),
`,
    `            "inverseDynamicsComposition": (
                self.inverse_dynamics_composition
            ),
            "inverseDynamicsCommandDeltaBlend": (
                self.inverse_dynamics_command_delta_blend
            ),
`,
    "command delta telemetry",
  );
  controller = replaceExact(
    controller,
    `            inverse_dynamics_torque = self._inverse_dynamics_action(
                position,
                velocity,
                orientation,
                base_height,
                base_velocity,
                command[:2],
                float(command[2]),
                target,
                target_velocity,
                planned_contacts,
            ).reshape(4, 3)
            if self.inverse_dynamics_composition == "additive":
                torque = (
                    pd_torque
                    + self.inverse_dynamics_blend
                    * inverse_dynamics_torque
                )
`,
    `            reference_torque = None
            if abs(self.inverse_dynamics_command_delta_blend) > 0.0:
                reference_torque = self._inverse_dynamics_action(
                    position,
                    velocity,
                    orientation,
                    base_height,
                    base_velocity,
                    base_velocity[:2],
                    float(base_velocity[5]),
                    target,
                    target_velocity,
                    planned_contacts,
                ).reshape(4, 3)
            inverse_dynamics_torque = self._inverse_dynamics_action(
                position,
                velocity,
                orientation,
                base_height,
                base_velocity,
                command[:2],
                float(command[2]),
                target,
                target_velocity,
                planned_contacts,
            ).reshape(4, 3)
            if self.inverse_dynamics_composition == "additive":
                torque = (
                    pd_torque
                    + self.inverse_dynamics_blend
                    * inverse_dynamics_torque
                )
                if reference_torque is not None:
                    torque += (
                        self.inverse_dynamics_command_delta_blend
                        * (
                            inverse_dynamics_torque
                            - reference_torque
                        )
                    )
`,
    "accepted additive plus command delta",
  );
}

definition.config.inverseDynamicsCommandDeltaBlend = candidate.blend;

await writeFile(controllerPath, controller);
await writeFile(definitionPath, `${JSON.stringify(definition, null, 2)}\n`);

process.stdout.write(
  JSON.stringify({
    strategy: candidate.strategy,
    hypothesis: candidate.hypothesis,
    expectedEffect: candidate.expectedEffect,
  }),
);
