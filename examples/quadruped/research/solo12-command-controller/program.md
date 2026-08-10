# Solo12 contact-synchronized mechanism research

Improve `solo12-command-crawl` against the locked
`solo12-command-foundation` Benchmark. The complete stand, atomic forward,
reverse, lateral, yaw, command-tour, delayed-tour, and disturbed-tour suite is
the authority.

The compiled morphology matches the inspected upstream Solo12. Small gait
rewrites and a fully exposed residual Policy did not close the command-progress
failure. A model-derived Cartesian body-twist crawl was worse because analytic
IK alone did not create the planned contact exchange.

The accepted multi-rate head retains a fixed time-driven four-beat oscillator.
The 50 Hz planner only copies the motion command, and WBC removes the
time-selected swing leg from its planned support set without checking whether
that foot has physically unloaded. In current disturbed-tour Run
`run-aa368beaa952946e`, the nominal swing foot remains above the 1 N measured
contact threshold for 82–95% of planned swing samples and carries roughly
3.1–5.1 N on average. The solver therefore controls an imagined three-foot
plant while MuJoCo still constrains four loaded feet. The repeated closed
fixed-world loops are a causal symptom, not merely a small gain error.

Do not propose another scalar blend or callback-rate change. Test one
mechanism-level hypothesis:

1. Preserve the compiled plant, 2.5 Nm actuator envelope, Tasks, Scenarios,
   Objectives, Benchmark locks, accepted four-percent additive model torque,
   and Runtime-owned 1 kHz / 50 Hz / 500 Hz schedule.
2. Before lifting each leg, move the body target away from that leg and into
   the remaining three-foot support region.
3. Use measured contact to witness unload, then execute a deliberately visible
   Cartesian lift and placement. Use measured contact again to witness
   touchdown before transferring load and selecting the next leg.
4. Persist planned leg, mechanism phase, actual contact vector, completed step
   count, and unload/touchdown timeout counts so failure is attributable.
5. Interpret absolute Task outcome before delta. A reproducible millimetre
   improvement or higher aggregate score is not capable locomotion.

The hypothesis is supported only if every leg demonstrates real unload and
touchdown, a complete step sequence produces materially directed displacement
rather than a closed loop, and the locked standing, jerk, collision,
saturation, disturbance-standing, and readable-locomotion protections remain
intact. It is falsified by persistent unload timeouts, four-foot dragging,
falling, or another immaterial delta. Failure routes the next budget to a
licensed centroidal MPC stack or a full-action RL/teacher-student lane rather
than another local gait parameter.

Return one JSON proposal containing kebab-case `strategy`, `hypothesis`, and
`expectedEffect`.
