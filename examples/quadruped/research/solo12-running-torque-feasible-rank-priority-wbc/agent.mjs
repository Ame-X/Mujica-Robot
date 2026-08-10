import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (
  request.lab?.id
  !== "solo12-running-torque-feasible-rank-priority-wbc"
) {
  throw new Error("This researcher only accepts the rank-priority WBC Lab");
}
const completedHistory = (Array.isArray(request.history) ? request.history : [])
  .filter((entry) => entry?.verdict !== "CRASH");
if (completedHistory.length > 0) {
  process.stdout.write("null");
  process.exit(0);
}

const priorAgent = resolve(
  import.meta.dir,
  "../solo12-running-rank-aware-contact-force/agent.mjs",
);
const priorRequest = {
  ...request,
  lab: { ...request.lab, id: "solo12-running-rank-aware-contact-force" },
  history: [],
};
const child = Bun.spawn(["bun", "run", priorAgent], {
  cwd: request.workspace,
  stdin: "pipe",
  stdout: "pipe",
  stderr: "pipe",
});
child.stdin.write(JSON.stringify(priorRequest));
child.stdin.end();
const [exitCode, stdout, stderr] = await Promise.all([
  child.exited,
  new Response(child.stdout).text(),
  new Response(child.stderr).text(),
]);
if (exitCode !== 0) {
  throw new Error(`Rank-aware composition failed: ${stderr || stdout}`);
}
JSON.parse(stdout);

const replaceExactlyOnce = (source, before, after, label) => {
  const first = source.indexOf(before);
  if (first < 0 || source.indexOf(before, first + before.length) >= 0) {
    throw new Error(`Expected exactly one ${label} anchor`);
  }
  return source.slice(0, first) + after + source.slice(first + before.length);
};

const basePath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.py",
);
let base = await readFile(basePath, "utf8");

const stateAnchor = `        self.last_contact_forces = np.zeros((4, 3), dtype=np.float64)\n`;
base = replaceExactlyOnce(
  base,
  stateAnchor,
  `${stateAnchor}        self.rank_priority_solve_enabled = False\n        self.last_rank_priority_task_weights = np.ones(6, dtype=np.float64)\n        self.last_rank_priority_force_map_rank = 0\n        self.last_rank_priority_desired_wrench = np.zeros(6, dtype=np.float64)\n        self.last_rank_priority_achieved_wrench = np.zeros(6, dtype=np.float64)\n`,
  "rank-priority base state",
);

const telemetryAnchor = `            "desiredContactForcesN": self.last_contact_forces.tolist(),\n`;
base = replaceExactlyOnce(
  base,
  telemetryAnchor,
  `${telemetryAnchor}            "rankPriorityTaskWeights": (\n                self.last_rank_priority_task_weights.tolist()\n            ),\n            "rankPriorityForceMapRank": (\n                self.last_rank_priority_force_map_rank\n            ),\n            "rankPriorityDesiredWrench": (\n                self.last_rank_priority_desired_wrench.tolist()\n            ),\n            "rankPriorityAchievedWrench": (\n                self.last_rank_priority_achieved_wrench.tolist()\n            ),\n`,
  "rank-priority base telemetry",
);

const methodAnchor = `    def _inverse_dynamics_action(\n`;
base = replaceExactlyOnce(
  base,
  methodAnchor,
  `    def _rank_priority_task_weights(\n        self, active_contact_count: int\n    ) -> np.ndarray:\n        if not self.rank_priority_solve_enabled:\n            return np.ones(6, dtype=np.float64)\n        if active_contact_count <= 2:\n            return np.asarray(\n                [0.20, 0.20, 3.0, 4.0, 4.0, 6.0],\n                dtype=np.float64,\n            )\n        return np.asarray(\n            [0.50, 0.50, 2.0, 3.0, 3.0, 4.0],\n            dtype=np.float64,\n        )\n\n${methodAnchor}`,
  "rank-priority weight method",
);

const targetAnchor = `        target_base_force = required_generalized_force[self.base_dofs]\n        force = np.zeros(3 * active_legs.size, dtype=np.float64)\n`;
base = replaceExactlyOnce(
  base,
  targetAnchor,
  `        target_base_force = required_generalized_force[self.base_dofs]\n        task_weights = self._rank_priority_task_weights(\n            int(active_legs.size)\n        )\n        weighted_force_map = task_weights[:, None] * base_force_map\n        weighted_target_base_force = task_weights * target_base_force\n        force = np.zeros(3 * active_legs.size, dtype=np.float64)\n`,
  "rank-priority target",
);
base = replaceExactlyOnce(
  base,
  `            base_force_map.T @ base_force_map\n`,
  `            weighted_force_map.T @ weighted_force_map\n`,
  "rank-priority Hessian",
);
base = replaceExactlyOnce(
  base,
  `                base_force_map.T\n                @ (base_force_map @ force - target_base_force)\n`,
  `                weighted_force_map.T\n                @ (\n                    weighted_force_map @ force\n                    - weighted_target_base_force\n                )\n`,
  "rank-priority gradient",
);

const resultAnchor = `        generalized_contact_force = np.zeros(\n            self.model.nv,\n            dtype=np.float64,\n        )\n`;
base = replaceExactlyOnce(
  base,
  resultAnchor,
  `        self.last_rank_priority_task_weights = task_weights.copy()\n        self.last_rank_priority_force_map_rank = int(\n            np.linalg.matrix_rank(base_force_map)\n        )\n        self.last_rank_priority_desired_wrench = target_base_force.copy()\n        self.last_rank_priority_achieved_wrench = (\n            base_force_map @ force\n        )\n${resultAnchor}`,
  "rank-priority result telemetry",
);
await writeFile(basePath, base);

const trajectoryPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/trajectory_trot.py",
);
let trajectory = await readFile(trajectoryPath, "utf8");

const trajectoryStateAnchor = `        self.ground_damping_direct_action_residual = np.zeros(\n            12, dtype=np.float64\n        )\n`;
trajectory = replaceExactlyOnce(
  trajectory,
  trajectoryStateAnchor,
  `${trajectoryStateAnchor}        self.rank_priority_direct_action_residual = np.zeros(\n            12, dtype=np.float64\n        )\n        self.last_rank_priority_requested_action_residual = np.zeros(\n            12, dtype=np.float64\n        )\n        self.last_rank_priority_applied_action_residual = np.zeros(\n            12, dtype=np.float64\n        )\n        self.last_rank_priority_allocation_scale = 0.0\n        self.last_rank_priority_minimum_torque_margin_nm = 0.0\n        self.last_rank_priority_downstream_slew_delta_nm = 0.0\n        self.last_rank_priority_active = False\n        self.last_rank_priority_unweighted_wrench = np.zeros(\n            6, dtype=np.float64\n        )\n        self.last_rank_priority_weighted_wrench = np.zeros(\n            6, dtype=np.float64\n        )\n`,
  "rank-priority trajectory state",
);

const nominalSolveAnchor = `        self.inverse_dynamics_planar_acceleration_residual[:] = 0.0\n        nominal_action = super()._inverse_dynamics_action(\n            position,\n            velocity,\n            orientation,\n            base_height,\n            base_velocity,\n            body_planar_command,\n            yaw_command,\n            target,\n            target_velocity,\n            force_contacts,\n        )\n`;
trajectory = replaceExactlyOnce(
  trajectory,
  nominalSolveAnchor,
  `        self.inverse_dynamics_planar_acceleration_residual[:] = 0.0\n        self.rank_priority_solve_enabled = False\n        unweighted_action = super()._inverse_dynamics_action(\n            position,\n            velocity,\n            orientation,\n            base_height,\n            base_velocity,\n            body_planar_command,\n            yaw_command,\n            target,\n            target_velocity,\n            force_contacts,\n        )\n        self.last_rank_priority_unweighted_wrench = (\n            self.last_rank_priority_achieved_wrench.copy()\n        )\n        self.rank_priority_solve_enabled = bool(\n            capture_active and use_measured_contacts\n        )\n        nominal_action = super()._inverse_dynamics_action(\n            position,\n            velocity,\n            orientation,\n            base_height,\n            base_velocity,\n            body_planar_command,\n            yaw_command,\n            target,\n            target_velocity,\n            force_contacts,\n        )\n        self.last_rank_priority_weighted_wrench = (\n            self.last_rank_priority_achieved_wrench.copy()\n        )\n        self.last_rank_priority_active = bool(\n            self.rank_priority_solve_enabled\n        )\n        self.rank_priority_solve_enabled = False\n        self.rank_priority_direct_action_residual = (\n            np.asarray(nominal_action, dtype=np.float64)\n            - np.asarray(unweighted_action, dtype=np.float64)\n            if self.last_rank_priority_active\n            else np.zeros(12, dtype=np.float64)\n        )\n        self.last_rank_priority_requested_action_residual = (\n            self.rank_priority_direct_action_residual.copy()\n        )\n`,
  "rank-priority dual solve",
);

const correctedSolveAnchor = `            corrected_action = super()._inverse_dynamics_action(\n`;
trajectory = replaceExactlyOnce(
  trajectory,
  correctedSolveAnchor,
  `            self.rank_priority_solve_enabled = bool(\n                capture_active and use_measured_contacts\n            )\n${correctedSolveAnchor}`,
  "rank-priority corrected solve entry",
);
const correctedResetAnchor = `            self.inverse_dynamics_planar_acceleration_residual[:] = 0.0\n            self.ground_damping_direct_action_residual = (\n`;
trajectory = replaceExactlyOnce(
  trajectory,
  correctedResetAnchor,
  `            self.rank_priority_solve_enabled = False\n${correctedResetAnchor}`,
  "rank-priority corrected solve exit",
);

const applicationAnchor = `        self.last_landing_torque_scales = landing_torque_scales\n`;
trajectory = replaceExactlyOnce(
  trajectory,
  applicationAnchor,
  `${applicationAnchor}        self.last_rank_priority_applied_action_residual[:] = 0.0\n        self.last_rank_priority_allocation_scale = 0.0\n        self.last_rank_priority_minimum_torque_margin_nm = 0.0\n        self.last_rank_priority_downstream_slew_delta_nm = 0.0\n        if self.last_rank_priority_active:\n            base_action = np.asarray(\n                raw_action, dtype=np.float64\n            ).reshape(-1)\n            torque_lower = -np.asarray(\n                self.maximum_torque, dtype=np.float64\n            ).reshape(-1)\n            torque_upper = np.asarray(\n                self.maximum_torque, dtype=np.float64\n            ).reshape(-1)\n            if (\n                self.maximum_torque_slew > 0.0\n                and self.last_teacher_action is not None\n                and delta_seconds > 0.0\n            ):\n                reachable_delta = (\n                    self.maximum_torque_slew * delta_seconds\n                )\n                previous_action = np.asarray(\n                    self.last_teacher_action, dtype=np.float64\n                ).reshape(-1)\n                torque_lower = np.maximum(\n                    torque_lower, previous_action - reachable_delta\n                )\n                torque_upper = np.minimum(\n                    torque_upper, previous_action + reachable_delta\n                )\n            base_action = np.clip(\n                base_action, torque_lower, torque_upper\n            )\n            requested_residual = np.asarray(\n                self.rank_priority_direct_action_residual,\n                dtype=np.float64,\n            ).reshape(-1)\n            allocation_scale = 1.0\n            for action_value, residual_value, lower, upper in zip(\n                base_action,\n                requested_residual,\n                torque_lower,\n                torque_upper,\n                strict=True,\n            ):\n                if residual_value > 1e-12:\n                    allocation_scale = min(\n                        allocation_scale,\n                        float((upper - action_value) / residual_value),\n                    )\n                elif residual_value < -1e-12:\n                    allocation_scale = min(\n                        allocation_scale,\n                        float((lower - action_value) / residual_value),\n                    )\n            allocation_scale = float(\n                np.clip(allocation_scale, 0.0, 1.0)\n            )\n            applied_residual = allocation_scale * requested_residual\n            raw_action = base_action + applied_residual\n            self.last_rank_priority_allocation_scale = allocation_scale\n            self.last_rank_priority_applied_action_residual = (\n                applied_residual.copy()\n            )\n            self.last_rank_priority_minimum_torque_margin_nm = float(\n                min(\n                    np.min(raw_action - torque_lower),\n                    np.min(torque_upper - raw_action),\n                )\n            )\n`,
  "rank-priority torque-feasible application",
);

const slewAnchor = `        self.last_teacher_action = np.asarray(\n            action, dtype=np.float64\n        ).copy()\n`;
trajectory = replaceExactlyOnce(
  trajectory,
  slewAnchor,
  `        if self.last_rank_priority_active:\n            self.last_rank_priority_downstream_slew_delta_nm = float(\n                np.max(\n                    np.abs(\n                        np.asarray(action, dtype=np.float64).reshape(-1)\n                        - np.asarray(raw_action, dtype=np.float64).reshape(-1)\n                    )\n                )\n            )\n${slewAnchor}`,
  "rank-priority downstream witness",
);

const trajectoryTelemetryAnchor = `            "locomotionRankAwareContactSource": (\n                self.last_rank_aware_contact_source\n            ),\n`;
trajectory = replaceExactlyOnce(
  trajectory,
  trajectoryTelemetryAnchor,
  `${trajectoryTelemetryAnchor}            "locomotionRankPriorityWbcActive": (\n                self.last_rank_priority_active\n            ),\n            "locomotionRankPriorityUnweightedWrench": (\n                self.last_rank_priority_unweighted_wrench.tolist()\n            ),\n            "locomotionRankPriorityWeightedWrench": (\n                self.last_rank_priority_weighted_wrench.tolist()\n            ),\n            "locomotionRankPriorityRequestedActionResidualNm": (\n                self.last_rank_priority_requested_action_residual.tolist()\n            ),\n            "locomotionRankPriorityAppliedActionResidualNm": (\n                self.last_rank_priority_applied_action_residual.tolist()\n            ),\n            "locomotionRankPriorityAllocationScale": (\n                self.last_rank_priority_allocation_scale\n            ),\n            "locomotionRankPriorityMinimumTorqueMarginNm": (\n                self.last_rank_priority_minimum_torque_margin_nm\n            ),\n            "locomotionRankPriorityDownstreamSlewDeltaNm": (\n                self.last_rank_priority_downstream_slew_delta_nm\n            ),\n`,
  "rank-priority trajectory telemetry",
);

await writeFile(trajectoryPath, trajectory);

for (const path of [basePath, trajectoryPath]) {
  const compile = Bun.spawn(["python3", "-m", "py_compile", path], {
    cwd: request.workspace,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (await compile.exited !== 0) {
    throw new Error(await new Response(compile.stderr).text());
  }
}
for (const required of [
  "def _rank_priority_task_weights(",
  "active_contact_count <= 2",
  "weighted_force_map.T @ weighted_force_map",
  "capture_active and use_measured_contacts",
  "allocation_scale * requested_residual",
  "strict=True",
  "locomotionRankPriorityDownstreamSlewDeltaNm",
]) {
  if (!base.includes(required) && !trajectory.includes(required)) {
    throw new Error(`Rank-priority source probe missed ${required}`);
  }
}
if (
  !trajectory.includes("force_contacts = measured_contacts.copy()")
  || !trajectory.includes("measured-rank-")
  || !trajectory.includes("np.clip(allocation_scale, 0.0, 1.0)")
) {
  throw new Error("Rank-priority contact/torque authority source probe failed");
}

process.stdout.write(JSON.stringify({
  strategy: "torque-feasible-measured-rank-priority-wbc-v1",
  hypothesis:
    "The loaded contact swap has sufficient physical yaw authority, but equal-weight low-rank allocation and a two-percent blend hide it. A recovery-only rank-aware priority solve, applied by one torque-feasible interpolation after the reflex, should arrest yaw without sacrificing vertical or tilt support.",
  expectedEffect:
    "Retain the lateral screen, pass loaded recovery and progress gates, apply non-zero priority authority through one- and two-contact intervals, preserve flight, and report zero downstream slew modification.",
}));
