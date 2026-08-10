# Solo12 recovery-priority WBC bounded authority

Reuse the exact coordinated recovery gait, Runtime-bounded WBC hold, and
observable recovery-priority six-axis solve. Change no contact, gait, task
weight, force, friction, actuator, or handoff parameter.

The prioritized candidate restored both qualifying high-speed flight phases,
reduced violations from six to three, and improved stable recovery from
`3.292 s` to `2.445 s`. At the deadline it achieved `0.700 Nm` of a requested
`0.703 Nm` yaw wrench with only `0.387` weighted residual norm, yet the body
still carried `-0.643 rad/s` yaw. The planned wrench was therefore feasible,
but the inverse-dynamics action entered the final actuator command at only
about `1.94%` mean blend during recovery.

Run one causal authority test: raise only
`recoveryMeasuredContactWbc.inverseDynamicsBlend` from `0.02` to `0.06`, well
inside the existing hard maximum `0.12`. It remains ramped, measured-contact
qualified, and active only during authored Runtime recovery. All ordinary gait
authority and the post-recovery handoff remain exact.

The locked lateral-impact screen requires no recovery timeout, recovery below
`1.6 s`, both peak-speed flight phases at least `15 ms`, planar settling at
most `1.5 s`, upright terminal stance, and no passing-gate or protected
regression loss. Failure exhausts this fixed authority test; do not sweep the
blend or train a Policy. Success still requires complete Studio playback and
console inspection before any promotion decision.

## Result

Session `session-722ecf6b18ec5f31`, Experiment `001-c1be3c9143c5`, produced
candidate Run `run-b0e128bcc2a690a6` and was reverted. Raising the blend to
`0.06` amplified the conflict rather than converting planned wrench into fast
recovery: score fell to `85.486`, violations rose from three to six relative
to the prioritized candidate, protected failures rose to four, recovery took
`2.860 s`, planar settling took `1.954 s`, drift rose to `0.0666 m`, and only
one peak-speed phase retained flight. The robot remained upright, completed
the Mission, and ended standing on four feet.

Complete Studio `studio-c4464134a826d2e4` reached frame `1162/1162` at 2x and
showed the candidate oscillating through recovery before an upright stop; the
browser console was clean. Do not sweep this blend. The ordinary PD action and
inverse-dynamics action are competing objectives combined after both are
computed, so increasing the latter scales disagreement as well as useful
wrench. Any next architecture must compose task-space and joint-space control
before saturation, or learn a bounded correction around one coherent Program
prior rather than mixing two independent torque answers.
