# Solo12 torque-feasible rank-priority recovery WBC

Compose the exact post-reflex planar-momentum and instantaneous measured-contact
candidate from `solo12-running-rank-aware-contact-force`. Preserve its motion
profile, flight phases, contact-force and friction cones, landing compliance,
Tasks, Scenarios, Objective, locked Judge, actuator torque limit, and actuator
slew limit.

Frozen loaded-contact analysis shows that the compiled plant has enough yaw
authority in the failing one- and two-contact interval. The current equal-weight
six-axis least-squares solve nevertheless spends deficient contact rank without
an authored hierarchy, while the ordinary two-percent inverse-dynamics blend
hides most of any changed allocation. Stale, fail-closed, and instantaneous
contact-mask policies are already exhausted; do not change contact thresholds,
dwell, or masks in this Lab.

Perform one structural intervention. Solve the same base wrench twice on the
same exact measured support: first with the ordinary all-one task weights, then
with a contact-count-aware priority that protects vertical force and roll/pitch,
prioritizes yaw damping next, and spends remaining rank on planar tracking. Both
solutions remain inside the existing convex contact-force cone. Convert only
their joint-torque difference into a post-reflex correction. Apply one uniform
scale so the interpolated contact force and final Action remain inside the exact
actuator torque and per-step slew boxes; never clip joints independently.
Outside Runtime recovery, the scale and correction must be exactly zero.

Publish active support count and force-map rank, ordinary and priority task
weights, ordinary and priority achieved wrench, requested and applied Action
residual, allocation scale, torque margin, and whether downstream slew changed
the supposedly feasible result. A source probe must prove that one- and
two-contact sets are accepted, all later Action constraints use one scalar
interpolation, and no threshold/latch route changed.

The lateral and loaded screens must both pass before proceeding. All remaining
support-phase Cases and regressions preserve passing and protected gates. Only a
complete zero-violation Judge may KEEP. If the mechanism executes with material
scale but still fails, the weighted hierarchy is exhausted and the next
architecture must use an explicit constrained hierarchical optimizer; do not
tune the weights or begin Policy/RL.

## Result

`2026-08-01` — `REVERT`.

Session `session-8278bfa328197579`, Experiment `001-daa890c767c7`, passed the
lateral screen at `111.374` and then failed the loaded-backward screen at
`-47.897`. Candidate `run-0fd594855275e1a5` regressed from `11 -> 29`
violations, increased protected severity from `4.331 -> 16.518`, reached
`0.930 rad` maximum tilt, made only `0.048 m` forward progress, and never
re-established stable-standing dwell.

The mechanism executed exactly on the intended `6.417–8.416 s` recovery
window. It covered `400` one-contact, `1010` two-contact, and `590`
three-contact samples with force-map ranks `3`, `5`, and `6`. One uniform
interpolation kept downstream slew modification below numerical noise
(`6.94e-18 Nm`) and applied at most `0.100 Nm`, but mean allocation scale was
only `0.00615`. The correction repeatedly occupied the available per-step slew
boundary while omitting joint-tracking authority from the priority problem.
Thus per-step torque feasibility did not imply a dynamically coherent Action
sequence.

Complete Studio `studio-f5c8b9914b6c18dc` reached `1161/1161` at `2x`. At the
`8.415 s` deadline the candidate was visibly crouched and twisted while the
accepted Run remained upright; at terminal stop it was still asymmetric on
three measured contacts. The current browser-control surface did not expose
retrospective warning/error messages, so console cleanliness is unproven and
is recorded as a Harness inspection gap rather than silently assumed.

Weighted contact-rank priorities plus post-reflex torque differencing are
exhausted. The next architecture must optimize joint tracking, contact/base
dynamics, force cones, torque, and slew in one explicit hierarchy; another
weight, blend, or scalar-authority sweep and Policy/RL remain unauthorized.
