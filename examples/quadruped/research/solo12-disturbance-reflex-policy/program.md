# Solo12 state-triggered disturbance reflex Policy

The accepted analytic trajectory teacher already passes every locked command,
walking-robustness, and standing-disturbance gate. Its clearest remaining
balance deficit is the symmetric 20 N lateral push: about 0.077 rad maximum
body tilt, 4.13 cm maximum excursion, and 0.26 s recovery, versus about
0.018 rad tilt under the same forward/backward impulse.

Train one bounded reflex residual around the frozen Program prior:

1. Give the actor authority only in `stand` mode while the Runtime-authored
   recovery target is currently unsatisfied. The gate must fail closed before
   impact and immediately hand control back after the stable envelope is
   regained.
2. Spend 80% of transitions on paired left/right pushes and 20% on forward,
   backward, payload, low-friction, and delayed/noisy pushes. Do not include
   nominal standing or locomotion in the learning curriculum because the gate
   makes the Program exactly authoritative there.
3. Limit residual authority to 0.60 Nm per actuator, retain the 2.5 Nm plant
   limit, and penalize acceleration, slew, saturation, slip, and impact.
4. Evaluate the zero-residual Program at step 0 and every 32,768 transitions.
   A learned checkpoint is eligible only if it materially lowers worst tilt or
   stop-path excursion without a new fall, velocity, tilt, path, yaw, or
   motion-quality regression.
5. The locked disturbance-standing Judge is primary. The complete command and
   readable-locomotion suites are protected regressions. Reward is diagnostic.

If step 0 wins, REVERT. Do not widen the recovery target, raise actuator
authority, or leave the residual active in healthy locomotion to force a win.

Return one JSON proposal containing kebab-case `strategy`, `hypothesis`, and
`expectedEffect`.
