# Solo12 coherent recovery contact QP

Reuse the exact coordinated recovery gait, measured-contact WBC hold, and
observable recovery-priority six-axis wrench weights. Change no Task, Scenario,
contact schedule, wrench target, friction cone, force ceiling, gait handoff,
actuator limit, or ordinary locomotion behavior.

Two post-hoc torque compositions are exhausted. Replacing PD with a base-only
contact inverse-dynamics residual still created large cross-axis motion, while
replacing PD with full inverse dynamics inverted the robot. The next experiment
must produce one dynamically coherent torque rather than add independently
clipped answers.

During authored Runtime recovery only, after measured-contact WBC becomes
valid, solve one convex contact-force QP. Its variables are the three force
components at each measured supporting foot. The primary term is the existing
weighted six-axis base-wrench residual. A second term asks the resulting
inverse-dynamics joint torque to remain near the readable PD torque, normalized
per actuator by its declared torque limit. The existing regularizer, projected
friction cone, non-negative normal force, contact-force ceiling, and fixed
iteration budget remain authoritative. Output the single inverse-dynamics
torque induced by the selected contact forces; do not blend it with PD after the
solve. The existing actuator clip and declared torque-slew limiter remain the
only output shaping.

Publish requested/active state, measured contact count, normalized torque
reference residual, and maximum per-joint torque-reference error. Outside the
exact recovery/contact authority window, execute the ordinary additive
Controller byte-for-byte.

The first locked lateral-impact case requires no recovery timeout, recovery
below `1.6 s`, two peak-speed flight phases of at least `15 ms`, planar settling
at most `1.5 s`, upright terminal stance, and no passing-gate or protected
regression loss. Failure rejects this contact-force QP formulation; do not tune
weights or begin Policy Training. Success still requires the full suite,
complete Studio playback, and browser-console inspection.

## Result — rejected

Session `session-69e60f1555f40ffa`, Experiment `001-e36982c2abde`, and
candidate Run `run-8f772b0656d7898d` rejected the soft coherent contact-force
QP on the locked lateral-impact screen. Violations increased from `4` to `22`
and protected failures from `2` to `5`; recovery timed out, stable recovery
took `13.605 s`, final body tilt reached `3.142 rad`, signed progress fell to
`0.014`, and planar settling reached the full `3.0 s` bound.

The QP was requested for `1980` samples and active for `1978` samples from
`6.419–8.396 s`, with two measured contacts for `732` samples and three for
`1246`. Its normalized joint-torque residual averaged `8.977`, maximum
per-joint torque-reference error reached `25.683 Nm`, and weighted base-wrench
residual averaged `6.975` with a `56.134` maximum. At the `8.394 s` recovery
deadline the robot had `2.955 rad` body tilt, two active contacts, `23.395 Nm`
maximum torque-reference error, and `16.505` weighted wrench residual. The
declared actuator limit is only `2.5 Nm`, so downstream clipping invalidated
the force solution's assumed dynamics.

Complete Studio `studio-06ca2ef3ab893484` reached frame `1161/1161` at `2x`.
It visibly showed the candidate on its side with two legs raised at the
recovery deadline and fully inverted at the terminal stop; the browser console
had no warnings or errors. Do not tune the two soft objective weights or begin
Policy Training. The next architecture must make actuator feasibility a hard
constraint inside the contact solve, before output clipping.
