import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.lab?.id !== "solo12-running-coherent-contact-qp") {
  throw new Error("This researcher only accepts the coherent contact-QP Lab");
}
const completedHistory = (Array.isArray(request.history) ? request.history : [])
  .filter((entry) => entry?.verdict !== "CRASH");
if (completedHistory.length > 0) {
  process.stdout.write("null");
  process.exit(0);
}

const priorAgent = resolve(
  import.meta.dir,
  "../solo12-running-recovery-priority-wbc/agent.mjs",
);
const priorRequest = {
  ...request,
  lab: { ...request.lab, id: "solo12-running-recovery-priority-wbc" },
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
  throw new Error(`Recovery-priority WBC composition failed: ${stderr || stdout}`);
}
JSON.parse(stdout);

const controllerPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/controller.py",
);
let controller = await readFile(controllerPath, "utf8");
const replaceControllerOnce = (before, after, label) => {
  const first = controller.indexOf(before);
  if (first < 0 || controller.indexOf(before, first + before.length) >= 0) {
    throw new Error(`Expected exactly one ${label} anchor`);
  }
  controller = controller.slice(0, first) + after
    + controller.slice(first + before.length);
};

const stateAnchor = `        self.last_effective_inverse_dynamics_blend = (
            self.inverse_dynamics_blend
        )
`;
replaceControllerOnce(
  stateAnchor,
  `${stateAnchor}        self.last_coherent_contact_qp_requested = False
        self.last_coherent_contact_qp_active = False
        self.last_coherent_contact_qp_active_contacts = 0
        self.last_coherent_contact_qp_torque_residual_norm = 0.0
        self.last_coherent_contact_qp_maximum_torque_error_nm = 0.0
`,
  "coherent contact-QP state",
);

const telemetryAnchor = `            "inverseDynamicsComposition": (
                self.inverse_dynamics_composition
            ),
`;
replaceControllerOnce(
  telemetryAnchor,
  `${telemetryAnchor}            "coherentContactQpRequested": (
                self.last_coherent_contact_qp_requested
            ),
            "coherentContactQpActive": (
                self.last_coherent_contact_qp_active
            ),
            "coherentContactQpActiveContacts": (
                self.last_coherent_contact_qp_active_contacts
            ),
            "coherentContactQpTorqueResidualNorm": (
                self.last_coherent_contact_qp_torque_residual_norm
            ),
            "coherentContactQpMaximumTorqueErrorNm": (
                self.last_coherent_contact_qp_maximum_torque_error_nm
            ),
`,
  "coherent contact-QP telemetry",
);

const controllerSignature = `        target_velocity: np.ndarray,
        planned_contacts: np.ndarray,
    ) -> np.ndarray:
`;
replaceControllerOnce(
  controllerSignature,
  `        target_velocity: np.ndarray,
        planned_contacts: np.ndarray,
        joint_torque_reference: np.ndarray | None = None,
    ) -> np.ndarray:
`,
  "base inverse-dynamics signature",
);

const contextAnchor = `        data = self.model_data
        desired_acceleration = np.zeros(self.model.nv, dtype=np.float64)
`;
replaceControllerOnce(
  contextAnchor,
  `        data = self.model_data
        coherent_qp_requested = bool(
            getattr(self, "recovery_gait_active", False)
            and self.runtime_state.get("missionRecoveryActive", 0.0) >= 0.5
        )
        coherent_qp_active = bool(
            coherent_qp_requested
            and getattr(self, "last_recovery_contact_wbc_active", False)
            and joint_torque_reference is not None
        )
        self.last_coherent_contact_qp_requested = coherent_qp_requested
        self.last_coherent_contact_qp_active = coherent_qp_active
        self.last_coherent_contact_qp_active_contacts = 0
        self.last_coherent_contact_qp_torque_residual_norm = 0.0
        self.last_coherent_contact_qp_maximum_torque_error_nm = 0.0
        desired_acceleration = np.zeros(self.model.nv, dtype=np.float64)
`,
  "coherent QP authority",
);

const weightedTargetAnchor = `        weighted_force_map = task_weights[:, None] * base_force_map
        weighted_target_base_force = task_weights * target_base_force
        force = np.zeros(3 * active_legs.size, dtype=np.float64)
`;
replaceControllerOnce(
  weightedTargetAnchor,
  `        weighted_force_map = task_weights[:, None] * base_force_map
        weighted_target_base_force = task_weights * target_base_force
        joint_force_map = np.concatenate(
            [
                jacobian[:, self.actuated_dofs].T
                for jacobian in jacobians
            ],
            axis=1,
        )
        torque_limits = np.maximum(
            np.asarray(self.maximum_torque, dtype=np.float64).reshape(-1),
            1e-6,
        )
        torque_reference = (
            np.asarray(joint_torque_reference, dtype=np.float64).reshape(-1)
            if coherent_qp_active
            else np.zeros(self.model.nu, dtype=np.float64)
        )
        target_joint_contact_force = (
            required_generalized_force[self.actuated_dofs]
            - torque_reference
        )
        weighted_joint_force_map = (
            joint_force_map / torque_limits[:, None]
        )
        weighted_target_joint_contact_force = (
            target_joint_contact_force / torque_limits
        )
        force = np.zeros(3 * active_legs.size, dtype=np.float64)
`,
  "joint torque-reference task",
);

const hessianAnchor = `        hessian = (
            weighted_force_map.T @ weighted_force_map
            + self.contact_force_regularization * np.eye(force.size)
        )
`;
replaceControllerOnce(
  hessianAnchor,
  `        hessian = (
            weighted_force_map.T @ weighted_force_map
            + (
                weighted_joint_force_map.T @ weighted_joint_force_map
                if coherent_qp_active
                else 0.0
            )
            + self.contact_force_regularization * np.eye(force.size)
        )
`,
  "coherent QP Hessian",
);

const gradientAnchor = `            gradient = (
                weighted_force_map.T
                @ (
                    weighted_force_map @ force
                    - weighted_target_base_force
                )
            )
`;
replaceControllerOnce(
  gradientAnchor,
  `            gradient = (
                weighted_force_map.T
                @ (
                    weighted_force_map @ force
                    - weighted_target_base_force
                )
            )
            if coherent_qp_active:
                gradient += (
                    weighted_joint_force_map.T
                    @ (
                        weighted_joint_force_map @ force
                        - weighted_target_joint_contact_force
                    )
                )
`,
  "coherent QP gradient",
);

const returnAnchor = `        return (
            required_generalized_force - generalized_contact_force
        )[self.actuated_dofs]
`;
replaceControllerOnce(
  returnAnchor,
  `        inverse_dynamics_torque = (
            required_generalized_force - generalized_contact_force
        )[self.actuated_dofs]
        if coherent_qp_active:
            torque_error = inverse_dynamics_torque - torque_reference
            self.last_coherent_contact_qp_active_contacts = int(
                active_legs.size
            )
            self.last_coherent_contact_qp_torque_residual_norm = float(
                np.linalg.norm(torque_error / torque_limits)
            )
            self.last_coherent_contact_qp_maximum_torque_error_nm = float(
                np.max(np.abs(torque_error))
            )
        return inverse_dynamics_torque
`,
  "coherent QP torque result",
);

const callAnchor = `                target,
                target_velocity,
                planned_contacts,
            ).reshape(4, 3)
`;
replaceControllerOnce(
  callAnchor,
  `                target,
                target_velocity,
                planned_contacts,
                pd_torque.reshape(-1),
            ).reshape(4, 3)
`,
  "coherent QP torque reference call",
);

const compositionAnchor = `            if self.inverse_dynamics_composition == "additive":
                torque = (
                    pd_torque
                    + effective_inverse_dynamics_blend
                    * inverse_dynamics_torque
                )
            else:
                torque = (
                    (1.0 - effective_inverse_dynamics_blend) * pd_torque
                    + effective_inverse_dynamics_blend
                    * inverse_dynamics_torque
                )
`;
replaceControllerOnce(
  compositionAnchor,
  `            if self.last_coherent_contact_qp_active:
                torque = inverse_dynamics_torque
            elif self.inverse_dynamics_composition == "additive":
                torque = (
                    pd_torque
                    + effective_inverse_dynamics_blend
                    * inverse_dynamics_torque
                )
            else:
                torque = (
                    (1.0 - effective_inverse_dynamics_blend) * pd_torque
                    + effective_inverse_dynamics_blend * inverse_dynamics_torque
                )
`,
  "single coherent torque output",
);

const noIdAnchor = `        else:
            torque = pd_torque
            self.last_contact_forces[:] = 0.0
`;
replaceControllerOnce(
  noIdAnchor,
  `        else:
            torque = pd_torque
            self.last_coherent_contact_qp_requested = False
            self.last_coherent_contact_qp_active = False
            self.last_coherent_contact_qp_active_contacts = 0
            self.last_coherent_contact_qp_torque_residual_norm = 0.0
            self.last_coherent_contact_qp_maximum_torque_error_nm = 0.0
            self.last_contact_forces[:] = 0.0
`,
  "non-inverse-dynamics QP reset",
);

await writeFile(controllerPath, controller);

const trajectoryPath = resolve(
  request.workspace,
  "controllers/solo12-running-analytic/trajectory_trot.py",
);
let trajectory = await readFile(trajectoryPath, "utf8");
const replaceTrajectoryOnce = (before, after, label) => {
  const first = trajectory.indexOf(before);
  if (first < 0 || trajectory.indexOf(before, first + before.length) >= 0) {
    throw new Error(`Expected exactly one ${label} anchor`);
  }
  trajectory = trajectory.slice(0, first) + after
    + trajectory.slice(first + before.length);
};

replaceTrajectoryOnce(
  controllerSignature,
  `        target_velocity: np.ndarray,
        planned_contacts: np.ndarray,
        joint_torque_reference: np.ndarray | None = None,
    ) -> np.ndarray:
`,
  "trajectory inverse-dynamics signature",
);
const superCallAnchor = `            target,
            target_velocity,
            force_contacts,
        )
`;
replaceTrajectoryOnce(
  superCallAnchor,
  `            target,
            target_velocity,
            force_contacts,
            joint_torque_reference,
        )
`,
  "trajectory torque-reference forwarding",
);
await writeFile(trajectoryPath, trajectory);

for (const path of [controllerPath, trajectoryPath]) {
  const compile = Bun.spawn(["python3", "-m", "py_compile", path], {
    cwd: request.workspace,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (await compile.exited !== 0) {
    throw new Error(await new Response(compile.stderr).text());
  }
}
if (
  controller.match(/"coherentContactQpActive":/g)?.length !== 1
  || controller.match(/if self\.last_coherent_contact_qp_active:/g)?.length !== 1
  || controller.match(/weighted_joint_force_map\.T @ weighted_joint_force_map/g)?.length !== 1
  || !controller.includes("torque = inverse_dynamics_torque")
  || !trajectory.includes("joint_torque_reference,")
) {
  throw new Error("Coherent contact-QP source probe failed");
}

process.stdout.write(JSON.stringify({
  strategy: "runtime-bounded-coherent-contact-force-qp",
  hypothesis:
    "One contact-force QP can preserve the recovery-priority base wrench while choosing dynamically consistent joint torque close to the readable PD reference, avoiding post-hoc torque conflict.",
  expectedEffect:
    "Recover below 1.6 s without timeout, preserve two physical flight phases, settle within 1.5 s, remain upright, and expose finite contact-QP wrench and torque-reference residuals only during measured-contact Runtime recovery.",
}));
