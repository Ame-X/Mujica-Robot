# Solo12 torque-feasible recovery contact solve

Reuse the exact coordinated recovery gait, measured-contact WBC lifetime,
recovery-priority six-axis wrench target, contact model, and ordinary Controller
from the preceding coherent-contact-QP experiment. Change no Task, Scenario,
contact schedule, gait transition, force ceiling, friction coefficient,
actuator declaration, or non-recovery behavior.

The preceding QP treated the joint torque as a soft objective. It produced as
much as `25.683 Nm` torque-reference error for actuators limited to `2.5 Nm`;
the downstream clip therefore destroyed the dynamics assumed by the selected
contact forces. This experiment changes constraint structure, not weights.

During authored Runtime recovery only, after measured-contact WBC becomes
valid, first solve the existing recovery-priority base-wrench contact problem.
Then project its contact-force vector onto the intersection of:

- the existing per-contact unilateral friction cone and force ceiling;
- the declared `+/-2.5 Nm` actuator bounds; and
- the torque interval reachable from the previous applied command under the
  declared torque-slew limit for the current Controller step.

The actuator constraints use the exact affine inverse-dynamics relation
between contact forces and joint torque. If the intersection cannot be reached
within a fixed deterministic projection budget and numerical tolerance, the
strict solve is inactive for that sample and the exact preceding additive
Controller path executes. Never emit an approximately feasible direct torque.
When feasible, emit the one inverse-dynamics torque induced by the projected
contact forces; downstream clip and slew must be mathematical no-ops.

Publish requested, active, and infeasible state, maximum hard-bound violation,
minimum torque margin, and projection cycles. There is no scalar sweep. The
locked lateral-impact screen requires no recovery timeout, recovery below
`1.6 s`, two peak-speed flight phases of at least `15 ms`, planar settling at
most `1.5 s`, upright terminal stance, zero hard-bound violation while active,
and no passing-gate or protected regression loss. Failure rejects this hard
feasibility projection and keeps Policy/RL unauthorized. Success still requires
the complete suite, full Studio playback, and browser-console inspection.

## Result — rejected, but structurally informative

An initial immutable implementation CRASH
`session-1299c2cdae9fc217/001-5594c69a2774` came from an ambiguous source
anchor and produced no candidate. Corrected Session
`session-985e99f3dc1ac26c`, Experiment `001-bf7c8971a3f6`, and candidate Run
`run-0f8ee9f569faa55c` rejected the hard-feasibility projection on the locked
lateral-impact screen. The robot remained upright, completed the Mission,
finished standing at `0.235 m`, limited cross-track to `0.026 m`, and retained
`0.903` signed progress. It nevertheless timed out, recovered in `2.863 s`,
settled in `2.102 s`, and regressed from `4` to `6` violations and from `2` to
`3` protected failures.

The strict solve was requested for `1978` samples but feasible for only `344`.
It was active in three windows (`7.167–7.342 s`, `7.473–7.516 s`, and
`8.273–8.396 s`), exclusively with three or four active contacts. No two-contact
sample admitted the hard actuator-plus-slew constraints. Active samples kept
maximum numerical torque-bound error below `9.73e-6 Nm`; the recovery-deadline
sample was upright at `0.112 rad`, healthy, on three measured contacts, with
`7.29e-6 Nm` bound error and `2.062` weighted wrench residual. Requested but
infeasible samples still had median `0.366 Nm` and maximum `1.306 Nm` residual
constraint violation after the fixed projection budget.

Complete Studio `studio-f54ee16a4f5fa867` reached frame `1163/1163` at `2x`
with no browser warnings or errors. It visibly showed an upright but still
moving candidate at the `8.395 s` deadline and an upright terminal stop. Host
timing remained diagnostic-only: WBC averaged `1.292 ms`, p95 `5.198 ms`, and
missed the nominal `1 ms` host deadline on `12.8%` of Controller samples.

Do not loosen the hard bounds, tune the projection tolerance, or train a
residual. The accepted Controller already recovers this impact in `1.402 s`;
the experimental recovery gait and WBC stack made it slower. The next work
must revisit Program-owned post-impact contact opportunity and mode scheduling,
or remove the replacement recovery stack, rather than add more optimization
inside an underactuated two-contact interval.
