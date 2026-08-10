# Solo12 WBC-space disturbance reflex

The accepted diagonal trajectory teacher already passes every locked
locomotion and standing gate. Its weakest standing cases are symmetric 20 N
lateral pushes at roughly 0.077 rad maximum tilt and 0.26 s recovery.

The direct torque-residual actor found a real tilt reduction but introduced
uncommanded yaw and oscillation. A four-HAA actor did not preserve that gain.
Simple global base-tilt gain tuning changed peak tilt by less than 0.00004 rad
and did not change recovery time. This Lab therefore keeps the analytic
contact-force allocator authoritative and adds a smooth nonlinear reflex to
the base roll/pitch acceleration target consumed by that allocator. The
reflex has no direct yaw output and must return exactly to zero below bounded
tilt and angular-rate thresholds. The initial reflex-only study was diluted
by the accepted controller's fixed 0.08 inverse-dynamics blend. Increasing
that blend to 0.25, 0.40, and 0.60 made recovery faster but monotonically
worsened the first lateral tilt peak. A direct ablation with zero new reflex
target reproduced the failure, while temporarily reducing the blend to zero
lowered peak and mean tilt. This Lab now tests bounded suppression of the
adverse additive branch while retaining the same state trigger and exact
nominal hand-back.

Try at most three bounded authority hypotheses:

1. Suppress the additive inverse-dynamics branch completely during recovery.
2. Retain a 0.02 blend to test the recovery-time trade.
3. Retain a 0.04 blend to establish monotonicity and minimum intervention.

The left and right push cases are reject-only screens. Only the complete
disturbance Benchmark plus command-foundation and readable-locomotion
regressions may KEEP. Do not change the plant, contact model, actuator limit,
trajectory, task, scenario, objective, or gate.

Return one JSON proposal containing kebab-case `strategy`, `hypothesis`, and
`expectedEffect`.
