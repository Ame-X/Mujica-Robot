import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-compliant-support-load") {
  throw new Error("This researcher only accepts the compliant support-load Lab");
}
const completedHistory = (Array.isArray(request.history) ? request.history : [])
  .filter((entry) => entry?.verdict !== "CRASH");
const bracket = [1.0, 2.0];
if (completedHistory.length >= bracket.length) {
  process.stdout.write("null");
  process.exit(0);
}
const maximumLoadBiasNewton = bracket[completedHistory.length];

const childRequest = {
  ...request,
  lab: {
    ...request.lab,
    id: "solo12-running-contact-anchor-event-dwell",
  },
  history: [],
};
const child = Bun.spawn(
  ["bun", resolve(import.meta.dir, "../solo12-running-contact-anchor-event-dwell/agent.mjs")],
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
    `Retained-support mechanism installation failed with ${exitCode}: ${stderr || stdout}`,
  );
}

const controllerPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.json",
);
const controller = JSON.parse(await readFile(controllerPath, "utf8"));
const support = controller.config.locomotionGovernor.recoveryThirdContactRetention;
support.name = "measured-contact-compliant-support-load-v1";
support.maximumNormalLoadBiasNewton = maximumLoadBiasNewton;
support.loadBiasEntryRateNewtonPerSecond = 10.0;
support.loadBiasReleaseRateNewtonPerSecond = 20.0;
await writeFile(controllerPath, `${JSON.stringify(controller, null, 2)}\n`);

const trajectoryPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/trajectory_trot.py",
);
let source = await readFile(trajectoryPath, "utf8");
const replaceOnce = (before, after, label) => {
  const first = source.indexOf(before);
  if (first < 0 || source.indexOf(before, first + before.length) >= 0) {
    throw new Error(`Expected exactly one ${label} anchor`);
  }
  source = source.slice(0, first) + after + source.slice(first + before.length);
};

const loadConfigAnchor = `        self.recovery_third_contact_release_support_dwell = float(
            third_contact["releaseSupportDwellSeconds"]
        )
`;
replaceOnce(
  loadConfigAnchor,
  `${loadConfigAnchor}        self.recovery_support_maximum_load_bias = float(
            third_contact["maximumNormalLoadBiasNewton"]
        )
        self.recovery_support_load_bias_entry_rate = float(
            third_contact["loadBiasEntryRateNewtonPerSecond"]
        )
        self.recovery_support_load_bias_release_rate = float(
            third_contact["loadBiasReleaseRateNewtonPerSecond"]
        )
`,
  "compliant-load configuration",
);

replaceOnce(
  `            and 0.005 <= self.recovery_third_contact_release_support_dwell <= 0.05
`,
  `            and 0.005 <= self.recovery_third_contact_release_support_dwell <= 0.05
            and 0.25 <= self.recovery_support_maximum_load_bias <= 2.0
            and 1.0 <= self.recovery_support_load_bias_entry_rate <= 40.0
            and 1.0 <= self.recovery_support_load_bias_release_rate <= 80.0
`,
  "compliant-load validation",
);

const loadStateAnchor = `        self.recovery_third_contact_extension = np.zeros(
            4, dtype=np.float64
        )
`;
replaceOnce(
  loadStateAnchor,
  `${loadStateAnchor}        self.recovery_support_load_bias_leg = -1
        self.recovery_support_load_bias = 0.0
        self.last_recovery_support_requested_load_bias = 0.0
        self.last_recovery_support_applied_load_bias = 0.0
        self.last_recovery_support_allocation_scale = 0.0
        self.last_recovery_support_saturated = False
        self.last_recovery_support_active_contacts = np.zeros(
            4, dtype=bool
        )
        self.last_recovery_support_force_increment = np.zeros(
            (4, 3), dtype=np.float64
        )
        self.last_recovery_support_protected_residual = np.zeros(
            6, dtype=np.float64
        )
`,
  "compliant-load state",
);

const selectionAnchor = `                    self.recovery_third_contact_selected_leg = selected
                    self.recovery_third_contact_selected_one_hot[:] = 0.0
`;
replaceOnce(
  selectionAnchor,
  `                    self.recovery_third_contact_selected_leg = selected
                    self.recovery_support_load_bias_leg = selected
                    self.recovery_third_contact_selected_one_hot[:] = 0.0
`,
  "load-leg latch",
);

replaceOnce(
  `            self.recovery_third_contact_current_dwell = 0.0
            extension_target = np.zeros(4, dtype=np.float64)
`,
  `            self.recovery_third_contact_current_dwell = 0.0
            self.recovery_support_load_bias_leg = -1
            self.recovery_support_load_bias = 0.0
            extension_target = np.zeros(4, dtype=np.float64)
            target_load_bias = 0.0
`,
  "inactive load reset",
);

const holdingAnchor = `            self.recovery_third_contact_override_contacts[:] = False
            extension_target = np.zeros(4, dtype=np.float64)
            if holding:
                extension_target[selected] = (
                    self.recovery_third_contact_maximum_extension
                )
                self.recovery_third_contact_override_contacts[selected] = (
                    measured_contacts[selected]
                )
`;
replaceOnce(
  holdingAnchor,
  `            self.recovery_third_contact_override_contacts[:] = False
            extension_target = np.zeros(4, dtype=np.float64)
            target_load_bias = 0.0
            if holding:
                selected_is_measured = bool(measured_contacts[selected])
                target_load_bias = (
                    self.recovery_support_maximum_load_bias
                    if selected_is_measured
                    else 0.0
                )
                self.recovery_third_contact_override_contacts[selected] = (
                    selected_is_measured
                )
`,
  "position-free load target",
);

const rampAnchor = `        else:
            self.recovery_third_contact_extension = extension_target.copy()
        support_reflex_enabled = bool(
`;
replaceOnce(
  rampAnchor,
  `        else:
            self.recovery_third_contact_extension = extension_target.copy()
        if delta_seconds > 0.0:
            load_rate = (
                self.recovery_support_load_bias_entry_rate
                if target_load_bias >= self.recovery_support_load_bias
                else self.recovery_support_load_bias_release_rate
            )
            self.recovery_support_load_bias += float(np.clip(
                target_load_bias - self.recovery_support_load_bias,
                -load_rate * delta_seconds,
                load_rate * delta_seconds,
            ))
        else:
            self.recovery_support_load_bias = target_load_bias
        if not recovery_third_contact_active:
            self.recovery_support_load_bias_leg = -1
        elif (
            self.recovery_support_load_bias <= 1e-12
            and target_load_bias <= 1e-12
            and not holding
        ):
            self.recovery_support_load_bias_leg = -1
        support_reflex_enabled = bool(
`,
  "compliant-load ramp",
);

replaceOnce(
  `        adjusted_home_feet[:, 2] -= (
            self.recovery_third_contact_extension
        )
`,
  `        # Contact retention is force-only. No foot-position target is changed.
`,
  "positional anchor removal",
);

replaceOnce(
  `    def _inverse_dynamics_action(
`,
  `    def _inverse_dynamics_action_with_yaw_prior(
`,
  "inverse-dynamics wrapper rename",
);

const actAnchor = `    def act(self, observation, time_seconds: float):
`;
const loadAllocator = `    def _inverse_dynamics_action(
        self,
        position: np.ndarray,
        velocity: np.ndarray,
        orientation: np.ndarray,
        base_height: float,
        base_velocity: np.ndarray,
        body_planar_command: np.ndarray,
        yaw_command: float,
        target: np.ndarray,
        target_velocity: np.ndarray,
        planned_contacts: np.ndarray,
    ) -> np.ndarray:
        nominal_action = self._inverse_dynamics_action_with_yaw_prior(
            position,
            velocity,
            orientation,
            base_height,
            base_velocity,
            body_planar_command,
            yaw_command,
            target,
            target_velocity,
            planned_contacts,
        )
        self.last_recovery_support_requested_load_bias = 0.0
        self.last_recovery_support_applied_load_bias = 0.0
        self.last_recovery_support_allocation_scale = 0.0
        self.last_recovery_support_saturated = False
        self.last_recovery_support_active_contacts[:] = False
        self.last_recovery_support_force_increment[:] = 0.0
        self.last_recovery_support_protected_residual[:] = 0.0

        recovery_active = bool(
            self.runtime_state.get("missionRecoveryActive", 0.0) >= 0.5
        )
        selected = int(self.recovery_support_load_bias_leg)
        active_mask = np.asarray(
            self.last_recovery_contact_wbc_contacts, dtype=bool
        )
        requested_load = float(self.recovery_support_load_bias)
        self.last_recovery_support_active_contacts = active_mask.copy()
        if (
            not recovery_active
            or selected < 0
            or not active_mask[selected]
            or not self.recovery_third_contact_measured_contacts[selected]
            or requested_load <= 1e-12
        ):
            return nominal_action
        active_legs = np.flatnonzero(active_mask)
        if active_legs.size < 3:
            return nominal_action
        selected_matches = np.flatnonzero(active_legs == selected)
        if selected_matches.size != 1:
            return nominal_action
        selected_contact = int(selected_matches[0])
        self.last_recovery_support_requested_load_bias = requested_load

        jacobians = []
        for leg in active_legs:
            jacobian_position = np.zeros(
                (3, self.model.nv), dtype=np.float64
            )
            jacobian_rotation = np.zeros_like(jacobian_position)
            mujoco.mj_jacSite(
                self.model,
                self.model_data,
                jacobian_position,
                jacobian_rotation,
                int(self.foot_site_ids[leg]),
            )
            jacobians.append(jacobian_position)
        base_force_map = np.concatenate(
            [jacobian[:, self.base_dofs].T for jacobian in jacobians],
            axis=1,
        )
        _, singular_values, vh = np.linalg.svd(
            base_force_map, full_matrices=True
        )
        singular_scale = (
            float(singular_values[0]) if singular_values.size else 0.0
        )
        rank_threshold = (
            max(base_force_map.shape)
            * np.finfo(np.float64).eps
            * singular_scale
        )
        rank = int(np.count_nonzero(singular_values > rank_threshold))
        nullspace_basis = vh[rank:, :].T
        if nullspace_basis.shape[1] == 0:
            return nominal_action

        desired_force = np.zeros(3 * active_legs.size, dtype=np.float64)
        desired_force[3 * selected_contact + 2] = requested_load
        shared_unload = requested_load / float(active_legs.size - 1)
        for contact_index in range(active_legs.size):
            if contact_index != selected_contact:
                desired_force[3 * contact_index + 2] = -shared_unload
        projected_force = nullspace_basis @ (
            nullspace_basis.T @ desired_force
        )
        selected_gain = float(projected_force[3 * selected_contact + 2])
        if selected_gain <= 1e-12:
            return nominal_action
        incremental_force = requested_load / selected_gain * projected_force
        incremental_by_contact = incremental_force.reshape(-1, 3)

        def allocation_feasible(scale: float) -> bool:
            for contact_index, leg in enumerate(active_legs):
                candidate = (
                    self.last_contact_forces[leg]
                    + scale * incremental_by_contact[contact_index]
                )
                vertical = float(candidate[2])
                tangent_bound = self.contact_friction * vertical
                if (
                    vertical < -1e-9
                    or vertical > self.maximum_contact_force + 1e-9
                    or abs(float(candidate[0])) > tangent_bound + 1e-9
                    or abs(float(candidate[1])) > tangent_bound + 1e-9
                ):
                    return False
            return True

        allocation_scale = 1.0
        if not allocation_feasible(allocation_scale):
            lower = 0.0
            upper = 1.0
            for _ in range(24):
                middle = 0.5 * (lower + upper)
                if allocation_feasible(middle):
                    lower = middle
                else:
                    upper = middle
            allocation_scale = lower
        applied_force = allocation_scale * incremental_force
        protected_residual = base_force_map @ applied_force
        if float(np.linalg.norm(protected_residual, ord=np.inf)) > 1e-9:
            raise RuntimeError(
                "Compliant support-load allocation leaked base wrench"
            )
        applied_by_contact = applied_force.reshape(-1, 3)
        generalized_contact_force = np.zeros(
            self.model.nv, dtype=np.float64
        )
        for contact_index, leg in enumerate(active_legs):
            contact_force = applied_by_contact[contact_index]
            generalized_contact_force += (
                jacobians[contact_index].T @ contact_force
            )
            self.last_contact_forces[leg] += contact_force
            self.last_recovery_support_force_increment[leg] = contact_force
        self.last_recovery_support_applied_load_bias = float(
            applied_by_contact[selected_contact, 2]
        )
        self.last_recovery_support_allocation_scale = allocation_scale
        self.last_recovery_support_saturated = allocation_scale < 1.0 - 1e-9
        self.last_recovery_support_protected_residual = (
            protected_residual.copy()
        )
        return (
            nominal_action
            - generalized_contact_force[self.actuated_dofs]
        )

${actAnchor}`;
replaceOnce(actAnchor, loadAllocator, "compliant-load allocator");

const telemetryAnchor = `            "locomotionRecoveryThirdContactMaximumDwellSeconds": (
                self.recovery_third_contact_maximum_dwell
            ),
`;
replaceOnce(
  telemetryAnchor,
  `${telemetryAnchor}            "locomotionRecoverySupportLoadBiasLeg": (
                self.recovery_support_load_bias_leg
            ),
            "locomotionRecoverySupportLoadBiasNewton": (
                self.recovery_support_load_bias
            ),
            "locomotionRecoverySupportRequestedLoadBiasNewton": (
                self.last_recovery_support_requested_load_bias
            ),
            "locomotionRecoverySupportAppliedLoadBiasNewton": (
                self.last_recovery_support_applied_load_bias
            ),
            "locomotionRecoverySupportAllocationScale": (
                self.last_recovery_support_allocation_scale
            ),
            "locomotionRecoverySupportSaturated": (
                self.last_recovery_support_saturated
            ),
            "locomotionRecoverySupportActiveContacts": (
                self.last_recovery_support_active_contacts.tolist()
            ),
            "locomotionRecoverySupportForceIncrementNewton": (
                self.last_recovery_support_force_increment.tolist()
            ),
            "locomotionRecoverySupportProtectedWrenchResidual": (
                self.last_recovery_support_protected_residual.tolist()
            ),
`,
  "compliant-load telemetry",
);

await writeFile(trajectoryPath, source);
const compile = Bun.spawn(
  ["python3", "-m", "py_compile", trajectoryPath],
  { cwd: request.workspace, stdout: "pipe", stderr: "pipe" },
);
const [compileCode, compileOut, compileErr] = await Promise.all([
  compile.exited,
  new Response(compile.stdout).text(),
  new Response(compile.stderr).text(),
]);
if (compileCode !== 0) {
  throw new Error(`Compliant-load source failed to compile: ${compileErr || compileOut}`);
}
if (
  source.includes("adjusted_home_feet[:, 2] -= (\n            self.recovery_third_contact_extension")
  || !source.includes("nullspace_basis.T @ desired_force")
  || !source.includes("locomotionRecoverySupportProtectedWrenchResidual")
  || !source.includes("Compliant support-load allocation leaked base wrench")
) {
  throw new Error("Compliant-load source probe failed");
}

process.stdout.write(JSON.stringify({
  strategy: `measured-contact-compliant-support-load-${Math.round(maximumLoadBiasNewton)}n`,
  hypothesis:
    `A ${maximumLoadBiasNewton.toFixed(1)} N selected-foot load redistribution in the full base-wrench null space can retain real support without the discontinuous geometry and release failures of positional anchoring.`,
  expectedEffect:
    "Recover below 1.6 s without timeout, preserve both physical-flight phases, close planar deceleration settling, and keep every protected wrench residual below 1e-9 with zero authority outside recovery.",
}));
