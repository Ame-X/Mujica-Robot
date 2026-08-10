# Solo12 trajectory-teacher hybrid residual Policy

The accepted Program now produces material four-direction locomotion and
passes nominal, delayed, noisy, low-friction, payload, walking-push, and
standing-push gates. Learning is no longer responsible for inventing gait
topology.

Train one bounded residual actor around this frozen Program prior:

1. Keep the analytic diagonal contact trajectory, compliant foot material,
   filtered state estimator, 2.5 Nm actuator limit, and Runtime-owned
   multi-rate schedule authoritative.
2. Give the learned actor at most 0.20 Nm residual torque per actuator. Enable
   it in locomotion and stand modes so it can learn both command tracking and
   post-impact balance, with a short deterministic entry ramp.
3. Use step-share sampling across forward nominal/degraded/push, reverse,
   lateral, yaw, complete nominal/delayed/disturbed tours, and seven authored
   standing-push conditions.
4. Evaluate the zero-residual Program at step 0 and every 32,768 transitions
   on independent deterministic probes of the complete Curriculum. Persist
   every checkpoint and restore only a checkpoint that improves absolute
   outcomes without a new fall, path, tilt, collision, joint, jerk, slew,
   saturation, slip, or impact regression.
5. The locked command-foundation Judge and disturbance/readable regressions
   retain promotion authority. Reward curves are diagnostic only.

If step 0 wins, the correct result is REVERT: the Program already saturates
this residual hypothesis. Do not escalate authority merely to force a learned
checkpoint to win.

Return one JSON proposal containing kebab-case `strategy`, `hypothesis`, and
`expectedEffect`.
