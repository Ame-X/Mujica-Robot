# Solo12 causal measured-contact release validity

Compose the exact `solo12-running-ground-contact-momentum-damping` `v3`
candidate, including the landing-compliance/full-force seed and the post-reflex
planar constrained-solve residual. Preserve its motion profile, flight
transition, landing compliance, planar damping state machine, force/friction
ceilings, torque and slew limits, Tasks, Scenarios, Objective, and locked Judge.

That candidate passed the previously blocking lateral screen with score
`111.949`, then exposed a new loaded-backward failure before its planar braking
residual ever activated. At `6.600 s`, Runtime force reported only the right-rear
foot loaded, while recovery WBC telemetry retained a stale right-front/right-rear
contact set and granted it full force authority. Yaw rate then oscillated near
`±1.1 rad/s`, recovery took `5.739 s`, progress fell to `0.459`, and the loaded
screen correctly reverted.

Perform one contact-state intervention. Keep measured contact onset debounced,
but make loss of current measured support authoritative immediately. During the
recovery contact window, intersect the latched contact set with the current
measured contact mask on every WBC call. If that intersection has fewer than the
declared minimum contacts, expose zero contact-force authority and clear the
stale latch; never fall back to planned contacts while recovery contact capture
is active. Outside that window, preserve the existing planned-contact route.
Do not change thresholds, debounce duration, landing compliance, planar damping,
gait, force ceiling, WBC blend, torque limits, or slew limits.

Publish current measured contacts, latched contacts, authoritative contacts,
contact count, validity, source, and the exact invalidation reason. A source
probe must establish debounced onset, immediate measured release, set
intersection, minimum-current-contact enforcement, and zero authority rather
than planned fallback during an invalid recovery contact set.

The lateral and loaded screens must both pass before proceeding. All remaining
slippery Cases and regressions must preserve their passing and protected gates.
Only a complete zero-violation Judge may KEEP. A failure exhausts this contact-
validity repair and routes the next work to a unified hybrid contact estimator;
do not weaken a gate or begin Policy/RL.

## Result

`2026-07-31` — `REVERT`.

Session `session-f44c7a2663c8b47b`, Experiment `001-0a5d6d2d2357`, retained
the lateral-screen improvement at score `111.431` but again failed the loaded
screen. Candidate `run-b123ca60ebc11f6c` scored `45.382`, recovered only after
`6.017 s`, reached `0.3795 rad` maximum tilt, retained two failing protected
recovery classes, and completed only `1.804 / 3.136 m` toward the commanded
path. The current-set intersection did invalidate phantom support, but replacing
stale force authority with zero authority during one-contact intervals did not
arrest the rapidly changing yaw momentum.

Studio `studio-ac97154fd435b474` was replayed completely through frame
`1158/1158` at `2x`; at the `8.42 s` deadline both robots remained upright, but
the candidate was visibly asymmetric and still recovering rather than tracking
the mission. Browser warning and error logs were empty. Boolean stale-retention
and boolean fail-closed release are both exhausted. The next contact layer must
represent the current support rank and allocate feasible authority through
one-contact and contact-swap intervals instead of alternating between phantom
two-contact support and no ground task.
