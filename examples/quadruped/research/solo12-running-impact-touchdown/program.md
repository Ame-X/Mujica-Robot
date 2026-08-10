# Solo12 running impact whole-body contact research

The current subject is the readable `solo12-running-analytic` Program on the
source-grounded `solo12-informed` Assembly. It must retain one continuous
start, acceleration, fast gait, in-motion impact recovery, resumption,
deceleration, and controlled stop. The four-case primary suite includes loaded
backward, ordinary lateral, slippery tilted, and a planned-versus-measured
diagonal support gap.

The loaded-backward case is the cheapest discriminator. It remains upright,
keeps the command, and satisfies every recovery component except the causal
0.5 s mean angular-speed gate, missing the deadline by 151 ms.

Two immutable experiment groups have falsified continuous diagonal foot-height
synchronization. Full impact authority removed the timeout but crossed the
body-tilt gate and removed one required airborne phase. Late-recovery variants
formed an unstable feedback loop; the first two fell and the third doubled
violation count. Do not retry that mechanism or sweep another synchronization
gain.

The next immutable group slowed oscillator phase whenever a planned support
foot lacked measured contact. A `0.90` rate was near-neutral but still lost a
required airborne phase and crossed the body-tilt gate; `0.75` and `0.50`
regressed progressively. Continuous phase-rate feedback is therefore also
falsified.

The next immutable group then reset oscillator phase once from the loaded
diagonal pair. All three caps reverted. Studio showed why: the selected
candidate gained a third support foot and reduced slip and joint jerk, yet
doubled pitch/tilt, increased contact impact, and changed the weakest recovery
component from nearly-satisfied angular speed to almost-unsatisfied yaw
tracking. Oscillator phase is therefore not the missing whole-body objective.

The accepted Controller already contains a model-aware contact-force optimizer,
but two execution boundaries disable it when it matters:

1. it allocates force through oscillator-planned contacts even when measured
   loads identify another support set;
2. the recovery reflex fades the additive inverse-dynamics blend to zero.

The first direct measured-contact group falsified continuous recovery authority:
even `0.02` eventually destabilized the mission, while `0.04` caused a fall.
However, exact trajectory evidence shows a useful early capture: about
`0.86 s` after recovery entry, the `0.02` candidate reduced body tilt from
`0.328` to `0.056 rad`. It then switched force-contact sets 129 times in two
seconds (about `64.5 Hz`) and diverged after `1.1 s`.

Test a recovery capture pulse that retains `0.02` WBC authority for at least
`0.25 s`, then latches it off once causal body tilt is at most `0.08 rad` and
roll/pitch rate is at most `2 rad/s`. The second candidate requires a measured
contact set to dwell for `20 ms` before the solver adopts it. The final
candidate combines that dwell with `0.01` authority. Do not change oscillator
phase, frequency, foot targets, command shaping, or ordinary-gait authority.
Publish the selected force-contact set, source, blend, elapsed time, debounce,
and physical handoff latch as telemetry.

The debounced `0.02` candidate is now the useful boundary: it removes the
recovery timeout in `1.199 s`, reduces enforced violations from seven to six
and protected violations from four to two, but reaches `0.369 rad` peak tilt
and loses the baseline's sole `34 ms` flight phase. The `0.01` candidate peaks
at `0.355 rad` but still times out at `2.413 s`. Test only the evidence-bounded
interior blends `0.0125`, `0.015`, and `0.0175` with identical debounce and
handoff. If none preserve recovery, tilt, and flight together, stop interpolating
and route flight restoration to a separate causal relaunch mechanism.

The interior blend group was non-monotonic: `0.0125` and `0.015` regressed
broadly, while `0.0175` again removed the timeout and reduced violations to six
but retained the same flight/tilt regressions. Its maximum tilt occurs about
`0.60 s` after recovery entry, before the physical handoff. Do not interpolate
again.

The entry-ramp group found one useful mechanism and one Harness defect. A
`0.25 s` smootherstep ramp improved the loaded case, but applying the same
sagittal force objective to lateral recovery regressed that case. The first
accumulated screening decision also compared cases by array position even
though cached accepted evidence and ordered screening used different case
orders. That defect produced false loaded-case regressions. The Judge now
aligns locked, previous, and candidate evidence by immutable case id and has a
permutation regression test.

Session `session-d989a0a7489d03f6` then kept the causal direction-conditioned
mechanism. Measured-contact WBC is enabled only while the already-latched
backward-impact capture route and Runtime recovery phase are both active. It
uses `0.02` maximum blend, a `0.25 s` smootherstep entry, `20 ms` contact-set
debounce, and a physical handoff latch at `0.08 rad` body tilt and `2 rad/s`
roll/pitch rate. The loaded-case score improved from `92.0313` to `94.3888`;
the other three primary cases were exact accepted results. Full aggregate score
improved from `97.2941` to `97.7227`, total violation severity from `14.9990`
to `14.5955`, and protected severity from `8.7036` to `8.4836` without a gate
regression. Robot Revision `quadruped-r-fd89e55801ae` is the governed head.

The exact candidate Run activates measured-contact WBC from `6.375` through
`7.030 s`, adopts seven debounced support-set changes, and then latches the
mechanism off. Peak tilt improves from `0.3482` to `0.3303 rad`, stable recovery
from `2.151` to `1.931 s`, total foot slip from `1.614` to `1.477 m`, mean
joint jerk from `9423` to `8773 rad/s³`, and mean Action slew from `11.057` to
`10.683 /s`. Peak joint jerk and planar excursion worsen but remain inside the
accepted lexicographic tier. The Mission still times out its authored recovery
phase and still lacks the second required airborne phase, so this KEEP is a
bounded recovery improvement rather than capability completion.

Do not edit the Assembly, Task, Scenario, Objective, Benchmark, evaluator,
actuator authority, gait envelope, contact threshold, recovery deadline, or
ordinary-flight controller. A lower aggregate score cannot be exchanged for a
passing-gate regression. The complete locked primary Judge remains the only
KEEP authority; cheap screening has no promotion authority.

Return one JSON proposal containing kebab-case `strategy`, `hypothesis`, and
`expectedEffect`, or `null` after
`backward-impact-contact-wbc-entry-ramp-025` has immutable non-CRASH history.
Infrastructure CRASH records remain immutable but do not exhaust a hypothesis
that never reached a complete Judge.
