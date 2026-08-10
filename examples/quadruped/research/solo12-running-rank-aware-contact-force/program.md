# Solo12 rank-aware current-contact force allocation

Compose the exact `solo12-running-ground-contact-momentum-damping` `v3`
candidate. Preserve its lateral-screen post-reflex planar improvement, landing
compliance, motion profile, gait and flight transition, force/friction ceilings,
hard torque and slew limits, Tasks, Scenarios, Objective, and locked Judge.

That candidate passed the lateral screen, then failed loaded recovery while a
stale two-contact latch commanded force through only one physically loaded foot.
Immediate fail-closed invalidation also failed: it alternated between phantom
support and no ground task while yaw momentum grew. Both boolean routes are
exhausted.

Perform one rank-aware intervention. During the Runtime-owned recovery contact
window, use the exact current measured contact mask on every WBC solve. A
one-foot set is a valid rank-one constrained solve, not an excuse to invent a
second contact or disable all contact force. A contact swap changes the solve on
the same causal measurement clock. Zero measured contacts still yield zero
contact-force authority. Outside the recovery window, preserve the planned
contact route. Do not change the force threshold, force ceiling, friction,
motion profile, gait, planar damping, recovery blend, landing compliance, torque
limits, or slew limits.

Publish the current contact mask/count, active force mask/count, source, and
base-force-map rank. A source probe must establish exact current-mask authority,
support for one current contact, zero authority for zero current contacts, and
no stale latch or planned fallback inside the recovery window.

The lateral and loaded screens must both pass before proceeding. All slippery
Cases and regressions must preserve passing and protected gates. Only a complete
zero-violation Judge may KEEP. A failure exhausts instantaneous rank-aware
allocation and routes the next budget to a stateful kinematic/force contact
estimator; do not tune thresholds or begin Policy/RL.

## Result

`2026-07-31` — `REVERT`.

Session `session-7dac945ce4597bc4`, Experiment `001-ee590f114e13`, retained
the lateral screen at score `111.315` and then failed the loaded-backward screen
at `46.023`. Candidate `run-eedf3a1518095575` increased loaded violations from
`11 -> 19` and protected severity from `4.331 -> 8.400`; forward progress,
planar efficiency, deceleration, tilt, yaw settling, overshoot, and stable
recovery all regressed. Instantaneous exact-rank allocation therefore did not
provide a coherent contact swap even though it removed both phantom contacts
and zero-authority one-foot gaps.

Studio `studio-c313857721e8ee72` replayed completely through `1165/1165` at
`2x`. At the `8.42 s` recovery deadline the candidate remained upright but
visibly twisted and dynamically unsettled; the warning/error console was empty.
The next route is a stateful estimator that fuses measured force with causal
foot kinematics and publishes confidence/transition witnesses. Do not revisit
instantaneous masks, latch dwell, or minimum-contact thresholds.
