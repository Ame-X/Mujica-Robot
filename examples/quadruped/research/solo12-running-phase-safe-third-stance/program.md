# Solo12 phase-safe measured third stance

Reconstruct the exact retained-support event Program and remove its downward
foot extension. When one unplanned foot has carried measured load for `20 ms`
during Runtime recovery, keep that Program-selected foot in a local stance
schedule instead of letting the global diagonal gait lift it immediately.

The measured late-swing contact maps continuously to stance start: both have
zero clearance and the same forward stroke endpoint. Advance the retained leg
through `85%` of stance over the existing `150 ms` minimum hold, then wait for
the global gait to enter stance within `0.03` cycle fraction. Release only
after that phase match and the existing `10 ms` continuous three-contact dwell;
retain the `350 ms` fail-safe. The local phase override must drive both the
Cartesian foot target and WBC planned-contact set, publish global/retained phase
and handoff error, and be exactly absent outside Runtime recovery.

The cheapest locked lateral-impact screen requires release by the measured
phase-safe handoff, at least `145 ms` continuous measured three-contact support,
recovery below `1.6 s` without timeout, both peak-speed flight phases at least
`15 ms`, planar deceleration settling at most `1.5 s`, and no passing-gate or
regression loss. Failure routes away from scalar contact timing; success may
authorize a Policy to refine only the bounded continuous retained-phase rate or
handoff fraction while Program keeps foot choice, contact gate, and release.

## Result

Session `session-9d8a507e82a6e138`, Experiment
`001-9359e1ee2dda`, and candidate Run `run-688072c5d32966b2` were REVERTED.
The candidate preserved two `41 ms` peak-speed flight phases, but the
single-leg local phase detached one leg from the diagonal gait coordination.
Score fell from `101.468` to `-104.968`; violations rose from 4 to 23; signed
progress reversed to `-0.237`; cross-track reached `0.205 m`; recovery timed
out; final tilt reached `pi rad`; and final base height fell to `0.0419 m`.

Complete Studio `studio-0c76963591ca1bab` reached the terminal frame at 2x and
the browser console contained no warnings or errors. At the `8.395 s` recovery
deadline, the candidate was retreating at `-0.306 m/s` with only one measured
support foot. By `17.35 s` it was visibly inverted while the accepted Run was
upright. A local phase override is therefore not a valid interface for this
mechanism. Do not sweep its rate or handoff fraction and do not authorize a
timing Policy. The next Program must switch the complete contact schedule into
a coordinated recovery gait and hand the whole gait back atomically.
