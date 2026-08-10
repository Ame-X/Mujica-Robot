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
    strategy: "command-delta-contact-id-020",
    blend: 0.2,
    hypothesis:
      "The accepted additive inverse-dynamics residual double-counts joint tracking and posture support. Subtracting an otherwise identical measured-motion reference should isolate command-conditioned contact torque and permit more planar authority without reopening forward jerk.",
    expectedEffect:
      "Improve forward and composite-tour command progress while preserving standing, joint jerk, slip, collision, saturation, and already passing gates.",
  },
  {
    strategy: "command-delta-contact-id-040",
    blend: 0.4,
    hypothesis:
      "If a 20% pure command delta is gate-safe but too weak, 40% should increase directed contact impulse without adding the joint-acceleration and gravity terms that caused the full additive residual to fail jerk.",
    expectedEffect:
      "Reduce protected tour-progress severity and atomic tracking error with no new motion-quality or safety violation.",
  },
  {
    strategy: "command-delta-contact-id-060",
    blend: 0.6,
    hypothesis:
      "A 60% command-only delta is the largest authority allowed by this bounded experiment. It tests whether under-response is caused by insufficient command wrench rather than by contact schedule or embodiment.",
    expectedEffect:
      "Cross the forward progress threshold or provide decisive evidence that the existing contact plan cannot turn additional model-based command wrench into efficient motion.",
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

if (!controller.includes('"command-delta-additive"')) {
  controller = replaceExact(
    controller,
    `        if self.inverse_dynamics_composition not in (
            "convex",
            "additive",
        ):
            raise RuntimeError(
                "inverseDynamicsComposition must be convex or additive"
            )
`,
    `        if self.inverse_dynamics_composition not in (
            "convex",
            "additive",
            "command-delta-additive",
        ):
            raise RuntimeError(
                "inverseDynamicsComposition must be convex, additive, "
                "or command-delta-additive"
            )
`,
    "command-delta composition declaration",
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
            else:
                torque = (
                    (1.0 - self.inverse_dynamics_blend) * pd_torque
                    + self.inverse_dynamics_blend
                    * inverse_dynamics_torque
                )
`,
    `            if (
                self.inverse_dynamics_composition
                == "command-delta-additive"
            ):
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
                commanded_torque = self._inverse_dynamics_action(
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
                inverse_dynamics_torque = (
                    commanded_torque - reference_torque
                )
                torque = (
                    pd_torque
                    + self.inverse_dynamics_blend
                    * inverse_dynamics_torque
                )
            else:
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
                else:
                    torque = (
                        (1.0 - self.inverse_dynamics_blend) * pd_torque
                        + self.inverse_dynamics_blend
                        * inverse_dynamics_torque
                    )
`,
    "command-delta inverse dynamics composition",
  );
}

definition.config.inverseDynamicsComposition = "command-delta-additive";
definition.config.inverseDynamicsBlend = candidate.blend;

await writeFile(controllerPath, controller);
await writeFile(definitionPath, `${JSON.stringify(definition, null, 2)}\n`);

process.stdout.write(
  JSON.stringify({
    strategy: candidate.strategy,
    hypothesis: candidate.hypothesis,
    expectedEffect: candidate.expectedEffect,
  }),
);
