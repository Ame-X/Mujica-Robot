# Solo12 recovery monotonic contact-event load transfer

Compose the exact shared continuous-load mechanism from
`solo12-running-continuous-contact-load-transfer`, including its frozen
physical-running seed, hard torque/slew constraints, two-flight-phase prior,
force-ceiling integration, shared landing torque scale, Tasks, Scenarios,
Objective, and evaluator.

Its lateral screen established a strong causal benefit, but its loaded backward
screen exposed a positive unloading feedback: current measured force directly
set the next requested-force ceiling. A lightly loaded foot therefore lost
authority and became lighter. Do not change geometry, gait phase, WBC blend,
force ceiling, torque scale endpoints, contact onset, or the Runtime's discrete
measured-contact authority.

Replace only the activation's causal state. Measured force above `1 N` opens a
per-foot contact event. Contacts already loaded when recovery begins enter at
full activation. A new event advances monotonically from zero to one with a C2
smootherstep over `40 ms`; current force cannot lower its activation during the
same event. Close an event only after force stays below `0.5 N` for `5 ms`, at
which point authority becomes exactly zero before a future event may start.
Use the event activation for both the inverse-dynamics force ceiling and the
landing torque scale.

Publish per-foot latch state, event age, loss dwell, and activation. A source
probe must establish the hysteretic thresholds, monotonic C2 rise, full
activation for recovery-entry supports, zero authority after qualified loss,
and shared use by force and landing paths.

Run the same locked screen. Lateral recovery must retain the prior mechanism's
new benefits: no timeout, recovery below `1.6 s`, two peak-speed flight phases
of at least `15 ms`, upright termination, and no ordinary settling regression.
The loaded backward Case must not lose previously passing path, tilt,
transition, deceleration, or stable-stand gates. Only a complete zero-violation
Judge can KEEP. Failure exhausts this event activation as authored; do not sweep
duration/hysteresis and do not authorize Policy/RL.

## Result — 2026-07-31

Session `session-71a989b6ae2e77b7`, Experiment `001-4770531d5826`, and
candidate Run `run-19c9ec35141104d3` were reverted on the first lateral
screen. The robot stayed upright and collision-free, maximum tilt improved
from `0.353` to `0.228 rad`, and it produced two strong `41–51 ms` measured
flight phases. But stable recovery regressed `1.402 -> 3.416 s`, the Mission
timed out, signed progress fell `0.997 -> 0.820`, drift rose
`0.0005 -> 0.0923 m`, and maximum planar settling reached `3.0 s`.

Complete Studio `studio-193741a553404519` reached frame `1158/1158` at `2x`
with an empty browser warning/error console. At the `8.395 s` deadline both
robots were upright; the accepted Run was stable-latched while the candidate
still held a visibly spread, asymmetric stance and residual planar motion.

The event form removed the unloading feedback and preserved physical running,
but its coupled force-ceiling change still redirected too much recovery
momentum. Do not tune event duration or hysteresis. The next discriminator must
separate the two authored effects: retain continuous landing-joint compliance
but restore full hard force ceiling immediately after the existing measured and
debounced WBC contact gate. Policy/RL remains unauthorized.
