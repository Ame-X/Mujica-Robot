# Solo12 measured-contact planar momentum damping

Compose the exact
`solo12-running-landing-compliance-full-contact-force` candidate and its frozen
physical-running seed. Preserve its flight transition, landing compliance,
full force authority behind measured/debounced contact, null-space yaw
allocation, hard friction and force ceilings, torque and slew limits, Tasks,
Scenarios, Objective, and locked Judge.

The strongest retained mechanism has already made physical running and impact
recovery viable. Its remaining blocker is the first flight-to-ground braking
handoff: after touchdown, measured planar velocity oscillates for `2.689 s`.
A phase-coherent capture-step experiment executed correctly but worsened
overshoot and path efficiency, so fixed landing-placement offsets are exhausted.

Perform one structural intervention. When the Program observes a braking-owned
flight-to-ground request, latch a finite landing-damping window. Do not apply
authority in flight or from planned contact. Arm only after the Runtime reports
ground mode, flight authority has substantially drained, and at least three
measured foot contacts have dwelled. During that window, compute body-frame
planar velocity error against the authored motion command and request a bounded
opposing centroidal acceleration. Realize only that incremental planar task as
the difference between two otherwise identical constrained contact-force
solves, compensating for the existing WBC blend exactly once. Preserve the
nominal joint, height, tilt, and yaw solution. The ordinary final torque clip
and Controller slew limiter remain authoritative.

Release after low planar error dwells or at a finite safety timeout. Publish the
state, trigger and release reasons, measured contact mask/count/dwell, command,
body velocity, planar error, requested acceleration, nominal and corrected
inverse-dynamics actions, blend compensation, elapsed time, and timeout state.
A source probe must establish that fewer than three measured contacts provide
zero authority, flight provides zero authority, and the incremental solve is
zero outside the Program-owned window.

The lateral screen must retain two airborne phases of at least `15 ms`, recover
below `1.6 s` without timeout, and settle every enforced planar transition
within `1.5 s`. The remaining loaded and slippery Cases must preserve their
protected gates. Only a complete zero-violation Judge may KEEP. A failure
exhausts this measured-contact planar-force representation; do not tune a gain
sweep or begin Policy/RL.

## Execution note

`2026-07-31`: Session `session-c2b97209ca7533b5`, Experiment
`001-1204a6822644`, produced candidate `run-2ddbcf26944970a8` and was screened
`REVERT`. Its scalar outcome resembled the intended parent mechanism—two
`22–41 ms` flight phases, `0.825 s` recovery, one `2.683 s` settling failure,
and zero protected failures—but telemetry proved the new intervention was a
no-op: non-zero requested planar acceleration and blend compensation were
published while nominal and corrected inverse-dynamics actions were exactly
equal. Both solves had accidentally consumed the residual. This is not evidence
against the mechanism. Version `v2` must explicitly zero the residual for the
nominal solve, restore it only for the corrected solve, and probe that ordering
before one corrected behavioral experiment. The earlier command-path CRASH was
Session `session-af0198225995b4c2` and ran no candidate source.

`2026-07-31`: corrected dual-solve Session
`session-ab772165890f74b6/001-f231c0f0e997` produced candidate
`run-5d930870abe05e86` and was also screened `REVERT`: violations fell
`4 -> 2` and protected failures fell `2 -> 0`, but the first braking phase
reached the full `3.0 s` window and remained unsettled. The intervention still
did not receive its declared authority. At `10.575 s`, it requested about
`1.14 m/s²` and produced a non-zero constrained-solve torque difference, but
the tilt reflex had reduced effective inverse-dynamics blend from nominal
`0.08` to `0.00178`; compensation against the nominal blend left only about
two percent of the intended residual. This exposes an architectural coupling:
attitude reflex suppression also suppresses an independent planar contact task.
Version `v3` must apply only the already constrained planar solve difference
after the attitude-dependent blend and before the unchanged hard torque clip
and slew limiter. This is a control-path correction, not another gain sweep.

`2026-07-31`: post-reflex `v3` Session
`session-c2712245a1aaaa7b/001-d75cf0959a3f` finally delivered non-zero planar
authority and passed the previously blocking lateral screen at score `111.949`.
It then reached the loaded-backward screen for the first time and was reverted
there before the planar braking state ever activated. Loaded candidate
`run-fc983c7f9f09a978` recovered in `5.739 s`, retained only one `8 ms` flight
phase, and fell to signed progress `0.459`. At `6.600 s`, measured force named
only right-rear support while recovery WBC still commanded a stale right-front/
right-rear set; yaw rate then crossed `-1.1 rad/s`. This preserves the useful
result that post-reflex planar decoupling solves the nominal lateral braking
blocker, while routing the next failure to recovery contact-state validity.
