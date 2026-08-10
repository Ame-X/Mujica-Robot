import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-command-controller") {
  throw new Error(
    "This bounded researcher only accepts the solo12-command-controller Lab",
  );
}

const tried = new Set(
  (Array.isArray(request.history) ? request.history : [])
    .map((entry) => entry?.proposal?.strategy)
    .filter((value) => typeof value === "string"),
);

const candidates = [
  {
    strategy: "contact-velocity-support-residual-010",
    amplitude: 0.01,
    hypothesis:
      "The full monotonic rewrite prevented every swing foot from unloading. Retaining the accepted sine/knee release and adding only a 0.01 rad directionally monotonic residual should bias stance propulsion without destroying clearance.",
    expectedEffect:
      "Improve protected tour progress with essentially unchanged contact exchange, jerk, impact, slip, and torque.",
  },
  {
    strategy: "contact-velocity-support-residual-020",
    amplitude: 0.02,
    hypothesis:
      "If the 0.01 rad residual is safe but below the measurable propulsion threshold, 0.02 rad should add a useful stance bias while remaining far below the rejected full 0.11 rad sweep.",
    expectedEffect:
      "Increase protected phase progress and path efficiency while preserving all passing safety and motion-quality gates.",
  },
  {
    strategy: "contact-velocity-support-residual-030",
    amplitude: 0.03,
    hypothesis:
      "A 0.03 rad residual is the largest bounded probe justified after the full-sweep failure: it is small enough to preserve legacy swing release but large enough to distinguish missing directional bias from missing plant authority.",
    expectedEffect:
      "Reduce protected progress severity without new jerk, impact, support, collision, or actuator failures.",
  },
];

const candidate = candidates.find((item) => !tried.has(item.strategy));
if (!candidate) {
  throw new Error("The bounded support-residual hypotheses are exhausted");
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

if (!controller.includes("support_residual_wave")) {
  controller = replaceExact(
    controller,
    `        self.contact_threshold = float(config["contactThresholdNewton"])
        # FL, RR, FR, RL swing in sequence, preserving a support triangle.
`,
    `        self.contact_threshold = float(config["contactThresholdNewton"])
        self.support_residual_amplitude = float(
            config["supportResidualAmplitudeRad"]
        )
        self.support_residual_velocity_gain = float(
            config["supportResidualVelocityGain"]
        )
        self.support_residual_contact_floor = float(
            config["supportResidualContactFloor"]
        )
        self.support_residual_force_scale = float(
            config["supportResidualForceScaleNewton"]
        )
        # FL, RR, FR, RL swing in sequence, preserving a support triangle.
`,
    "support residual config",
  );
  controller = replaceExact(
    controller,
    `        self.last_basis = "stand"
        self.last_joint_target = self.home.copy()
`,
    `        self.last_basis = "stand"
        self.last_joint_target = self.home.copy()
        self.last_support_residual_drive = 0.0
`,
    "support residual reset",
  );
  controller = replaceExact(
    controller,
    `            "commandBasis": self.last_basis,
            "swingLegs": self.last_swing_legs,
`,
    `            "commandBasis": self.last_basis,
            "supportResidualDrive": self.last_support_residual_drive,
            "swingLegs": self.last_swing_legs,
`,
    "support residual telemetry",
  );
  controller = replaceExact(
    controller,
    `        target = self.home.copy()
        foot_targets = self.home_feet.copy()
`,
    `        base_velocity = np.asarray(
            observation["base-velocity"], dtype=np.float64
        )
        body_planar_velocity = world_to_body @ base_velocity[:2]
        support_residual_drive = float(
            np.clip(
                forward
                + self.support_residual_velocity_gain
                * (
                    body_planar_command[0]
                    - body_planar_velocity[0]
                )
                / self.nominal_command[0],
                -1.0,
                1.0,
            )
        )
        if basis != "longitudinal":
            support_residual_drive = 0.0
        self.last_support_residual_drive = support_residual_drive
        contacts = np.asarray(
            observation["foot-contact-force"], dtype=np.float64
        )
        contact_load = np.tanh(
            contacts / self.support_residual_force_scale
        )
        target = self.home.copy()
        foot_targets = self.home_feet.copy()
`,
    "causal velocity and contact inputs",
  );
  controller = replaceExact(
    controller,
    `                target[leg, 2] += (
                    activity
                    * self.knee_sign[leg]
                    * self.knee_lift
                    * (
                        np.sin(
                            np.pi
                            * (
                                (cycle_fraction - self.duty_factor)
                                / (1.0 - self.duty_factor)
                            )
                        )
                        ** 2
                        if not stance
                        else 0.0
                    )
                )
`,
    `                target[leg, 2] += (
                    activity
                    * self.knee_sign[leg]
                    * self.knee_lift
                    * (
                        np.sin(
                            np.pi
                            * (
                                (cycle_fraction - self.duty_factor)
                                / (1.0 - self.duty_factor)
                            )
                        )
                        ** 2
                        if not stance
                        else 0.0
                    )
                )
                if stance:
                    support_residual_wave = -np.cos(
                        np.pi * stance_progress
                    )
                    support_residual_weight = (
                        self.support_residual_contact_floor
                        + (
                            1.0
                            - self.support_residual_contact_floor
                        )
                        * contact_load[leg]
                    )
                else:
                    support_residual_wave = np.cos(
                        np.pi * swing_progress
                    )
                    support_residual_weight = 1.0
                target[leg, 1] += (
                    self.support_residual_amplitude
                    * support_residual_drive
                    * support_residual_wave
                    * support_residual_weight
                )
`,
    "contact-coupled support residual",
  );
  controller = replaceExact(
    controller,
    `        contacts = np.asarray(
            observation["foot-contact-force"], dtype=np.float64
        )
        self.last_contacts = contacts >= self.contact_threshold
`,
    `        self.last_contacts = contacts >= self.contact_threshold
`,
    "single contact sample",
  );
}

definition.config.supportResidualAmplitudeRad = candidate.amplitude;
definition.config.supportResidualVelocityGain = 0.25;
definition.config.supportResidualContactFloor = 0.75;
definition.config.supportResidualForceScaleNewton = 5;

await writeFile(controllerPath, controller);
await writeFile(definitionPath, `${JSON.stringify(definition, null, 2)}\n`);

process.stdout.write(
  JSON.stringify({
    strategy: candidate.strategy,
    hypothesis: candidate.hypothesis,
    expectedEffect: candidate.expectedEffect,
  }),
);
