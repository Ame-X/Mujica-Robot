# Solo12 contact-constrained base-task recovery residual

Reuse the exact coordinated recovery gait, measured-contact WBC hold, and
observable recovery-priority six-axis contact solve at the retained `0.02`
configuration. Change no contact schedule, wrench weight, actuator, friction,
Task, Scenario, or handoff parameter.

The additive Controller currently combines joint PD with an inverse-dynamics
torque that contains another desired joint-acceleration objective. Raising its
blend magnified disagreement; replacing PD with that complete answer caused the
robot to invert. This experiment removes that duplicated objective rather than
tuning another scalar.

During authored Runtime recovery only, after the measured-contact WBC is valid,
compute inverse dynamics with zero desired acceleration on every actuated joint.
Keep the six-axis base acceleration target, gravity/bias terms, measured contact
constraints, friction projection, and force ceiling. Add that resulting
contact-constrained base-task residual to the unchanged joint PD torque through
the existing `250 ms` recovery entry ramp. Outside that exact authority window,
execute the ordinary additive Controller byte-for-byte. Publish requested,
active, and applied residual authority.

The first locked lateral-impact case requires no recovery timeout, recovery
below `1.6 s`, two peak-speed flight phases of at least `15 ms`, planar settling
at most `1.5 s`, upright terminal stance, and no passing-gate or protected
regression loss. A failure exhausts this zero-duplication additive mechanism;
do not tune the ramp or begin Policy Training. A success still requires the
full suite, complete Studio playback, and browser-console inspection.

## Result

- `2026-07-31`: initial Session `session-7dd26987fe19d75c` crashed before a
  physical result because the Researcher kept the recovery-active flag as a
  method-local value while the outer torque composition referenced it. The
  immutable CRASH was retained; publishing the flag through Controller state
  repaired the executable boundary without changing the hypothesis.
- Session `session-ed4d669c8079f211`, Experiment `001-b45e64289fe4`, was
  rejected by the first locked lateral-impact screen. Candidate Run
  `run-390790ad2ba88434` remained upright and finished standing, but violations
  rose `4 -> 10`, protected failures rose `2 -> 4`, recovery timed out, stable
  recovery rose to `4.079 s`, planar settling reached `3.0 s`, cross-track
  excursion reached `0.209 m`, and signed progress fell to `0.769`. Only one
  peak-speed flight phase qualified. Residual authority reached `1.0` from
  `6.643–8.396 s`; at the deadline three contacts were active, weighted base
  wrench residual remained `1.634`, body tilt was `0.125 rad`, and yaw rate was
  `-0.376 rad/s`.
- Complete Studio `studio-fb3c789189414df9` reached `1163/1163` at `2x` with
  a clean browser console. The candidate was upright at the `8.395 s` deadline
  and terminal stop, but the complete replay and fixed-world path showed the
  large off-axis recovery excursion that the final pose hides. Full-authority
  additive base-task residual is exhausted. Do not tune its entry ramp or train
  a Policy on it; a future Controller experiment must implement one coherent
  hierarchical contact solve rather than add independently clipped joint- and
  base-task torques after the fact.
