# Solo12 self-righting inception

Updated: 2026-07-29

## Outcome

Mujica has discriminated four exact Solo12 embodiments with reproducible
static and bounded dynamic evidence. The rigid body has no complete recovery
mechanism, the square cage creates a stable side face, and an open upper-half
gravity rocker plus readable Controller safely self-rights from front and back.
Left and right falls now reorient to about `0.23 rad` and retain
collision-free four-foot support for about `6.5 s`, but remain in a low
`0.49 rad` crouch rather than rising. Joint interpolation, differential
extension, body-frame Cartesian offsets, and a fixed-world-foot base-pose
trajectory all failed to preserve that support through rise under the sourced
plant. A side-pad variant avoids leg collision but removes side reorientation;
its earlier longitudinal-skid form collided throughout the leg sweep. The
retained candidate therefore returns to `design-reassessment` for a new
side-rise force path or articulation, not an invitation to spend RL budget.

## Context

The current Development Work Order routes the first Solo12-qualified
self-righting capability. The inherited static Design Study reports two or
three collision-free foot contacts in every frozen orientation, but that
screen does not establish a continuous force path from a body resting on the
floor. Its best front/back configurations already place the centre of mass
roughly 0.41–0.44 m above the floor. Human review independently identifies the
same missing leverage problem.

The project-inception refresh found a useful counterexample: published ANYmal
evidence returned a rigid-torso 12-DoF robot from arbitrary fallen
configurations using leg swing, multiple ground contacts, and a separate
stand-up behavior. This means the discriminating question is not “does the
robot have a waist?” but “can this exact Solo12 plant create the required
energy/contact transition inside its torque, collision, and joint envelope?”

The Work Order previously labelled every capability after the first passing
stage `behavior-heavy`. That inference is invalid for a new recovery mechanism
and must be replaced by the Charter stage's authored inception contract.

## Scope

- Keep the sourced Solo12 dimensions, leg kinematics, 2.5 Nm actuator envelope,
  sensors, and qualified command Controller fixed.
- Add Solo12-specific front, back, left, and right resting scenarios and one
  stable-standing recovery target.
- Add one readable, torque-bounded reach/brace/rise probe grounded in the
  current static analysis; do not tune it into a capability Controller.
- Compare the rigid baseline, minimal passive perimeter cage, gravity rocker,
  and one explicit side-support candidate under identical static samples and
  dynamic probe inputs.
- Preserve standing, readable-locomotion, and command-foundation Benchmarks as
  regressions for any later morphology promotion.
- Do not authorize RL, claim physical self-righting, widen actuator limits, or
  promote the cage from this feasibility slice.

## Development emphasis

`design-reassessment`. All four frozen falls now create collision-free
reorientation and retain the authored support dwell on the open rocker;
front/back continue through stable rise, while left/right remain in a safe,
low four-foot crouch. The tested joint-space and Cartesian hand-offs cannot
carry that retained support into standing under the sourced plant. Preserve
the demonstrated support mechanism and return to morphology for an explicit
side-rise force path or added articulation. Training remains unauthorized
until design evidence makes that transition reachable or a later Work Order
names a different bounded learning question.

## Acceptance

- The Charter owns a typed self-righting inception contract whose emphasis,
  rationale, required artifacts, and switch condition are copied into the Work
  Order.
- The Work Order explicitly requires a Design Study and keeps Training
  unauthorized.
- Solo12 recovery Tasks and Scenarios use plant-appropriate height, control
  rate, compatibility, and frozen initial poses.
- One Design Study compares the exact rigid baseline and passive-cage candidate
  with identical samples, expectations, Controller, Task, Scenarios, and
  dynamic gates.
- The readable probe exposes pose, phase, support-foot count, tilt, and
  recovery-target telemetry.
- Static and dynamic results name the observed mechanism coverage and next
  development emphasis without turning feasibility into capability.
- Existing accepted Solo12 regressions remain the promotion boundary.
- Harness requirements uncovered by this slice are resolved or entered in the
  project ledger.
- `mujica validate`, affected tests, and repository checks pass.

## Work

1. Replace pass-count-based Work Order emphasis with stage-authored inception.
2. Freeze Solo12 recovery scenarios, target, objective, and readable probe.
3. Add the minimal passive-cage Assembly candidate and comparative Study.
4. Run static Study and dynamic probes; inspect mechanism witnesses.
5. Record the design decision, regenerate Review/Work Order, verify, commit,
   and push.

## Findings and decisions

- The existing `modern-architecture-baseline` Study passes Solo12 because it
  measures collision-free contact opportunity, not transition reachability.
  Its front/back selected configurations already assume an elevated body, so
  they cannot justify behavior-heavy development by themselves.
- A passing earlier capability says nothing about the initial emphasis of a
  later capability. The Development Charter is the correct durable owner of
  that decision because it already defines the proposition, scenario sequence,
  and exit criteria.
- Barkour raises the whole-system reference standard but is not a clean fork
  target: software is Apache-2.0 while non-software material is CC BY-NC.
  No third-party asset enters this Study.
- ANYmal recovery prevents a premature morphology verdict. Four-foot static
  reach is insufficient, but a failed first readable trajectory is also
  insufficient; the dynamic probe must preserve closest-to-upright, support,
  collision, joint-margin, and saturation witnesses before routing the plant.
- The square perimeter cage is not a recovery mechanism. Dynamic probe
  `design-probe-046908df27dedc16` left it resting on a flat side while the rigid
  baseline rolled nearly inverted. It improved an aggregate scalar without
  satisfying a single recovery gate.
- The first full-hoop rocker passed the static Study but obstructed the legs
  during dynamic sweep. Removing the lower arcs retained the restoring
  curvature without occupying the qualified leg workspace. This is the direct
  evidence behind requirements `design-study-swept-clearance` and
  `component-runtime-mass-conformance`.
- The final readable probe first created a sagittal collision-free corridor by
  pre-cocking at an open knee and splaying only the fallen-end leg pair to
  `1.6 rad`. It created a side mechanism by loading the grounded pair against
  the rocker, extending the airborne pair, and latching observed four-foot
  contact before attempting balance.
- Strict-force probe `design-probe-ebf1925ef1048ed1` exposed the earlier
  promotion bug: left/right four-foot contact lasted only about `0.026 s`, so
  only 2/4 Scenarios retained support. The current slower readable landing
  `design-probe-0c5974ac04a760fe` reaches about `0.313 rad` tilt and improves
  the best side dwell only to `0.028–0.030 s`; front/back still recover in
  about `2.40 s` with zero disallowed collision and roughly `0.148 rad`
  minimum joint margin.
- The longitudinal landing-skid predecessor was falsified by
  `design-probe-ec544a57fa472853`: all four Scenarios were unsafe and each
  accumulated `386–501` collision samples against named upper/lower leg
  geometry. Compact remote pads removed those collisions, but
  `design-probe-62c09500d7e0bc47` lost side reorientation entirely while
  preserving the two sagittal recoveries.
- Contact-triggered damping and still-slower landing variants reduced retained
  support and were reverted. This is now a low-information parameter lane;
  the next experiment must change the side support force path or the
  embodiment–Controller hand-off, not merely add optimizer steps.
- Strict-dwell Studio `studio-f2515bbd474a3cd6` was inspected from the frozen
  start through the complete `8.00 s` replay with no browser console warning or
  error. Side Run `run-23c2cad617b251d2` visibly reaches a near-upright,
  four-foot hand-off and then rolls back onto the same side; sagittal Run
  `run-d01312c5f927ae22` rises and remains standing. The visual result agrees
  with the immutable force-dwell and final-tilt evidence.
- The side hand-off now has a concrete force-path hypothesis rather than
  another blind timing search. At the closest-upright witness, the base lateral
  coordinate is about `0.096 m`; the loaded pair is at about `0.090 m` while
  the landing pair is near `0.366 m`. The centre of mass therefore crosses only
  a roughly `6 mm` inner lever before roll velocity reverses. Move the loaded
  pair to the already joint-safe `1.25 rad` support abduction during the plant,
  before the airborne feet land. Falsify this change if it fails to extend
  retained four-foot dwell without collision or joint-margin regression.
- Probe `design-probe-fc184132ff80a63e` supports that force-path hypothesis.
  Left/right retained measured four-foot support for `6.492–6.508 s`, versus
  `0.028–0.030 s` before the change, with zero disallowed collision and about
  `0.390 rad` minimum joint margin. Both cases remain safely crouched at about
  `0.491 rad` final tilt instead of rising, so the evidence moves development
  from `design-reassessment` to `balanced` embodiment–Controller co-design.
- The next bounded Controller-interface hypothesis is that the rise latch is
  now stricter than the demonstrated mechanism: side recovery reaches
  `0.2346 rad`, but `sideStandCaptureTiltRad` requires `0.2 rad`, leaving the
  Controller in `support-balance` for the rest of the Run. Raise only that latch
  to `0.3 rad` while preserving the measured four-foot requirement and the
  existing two-second rise. Falsify it on any loss of retained support,
  collision/joint regression, or failure to reach stable stand.
- Probe `design-probe-95ca8401dfc9d56f` falsified that first latch hypothesis
  without changing the safe mechanism. The `0.2346 rad` witness occurs before
  the authored continuous-support latch; support becomes qualified only after
  the body settles near `0.49 rad`, so a `0.3 rad` stand gate is never observed
  in the eligible state. The next bounded correction is to accept the actual
  qualified `0.49 rad` four-foot state at `0.55 rad`, then test the unchanged
  two-second rise. This is a state-order correction, not an Objective change.
- Probe `design-probe-f4a03cb4d9a16b49` falsified immediate rise from that
  qualified crouch: retained four-foot dwell fell to `0.128 s`, final tilt
  regressed to about `1.391 rad`, and only the loaded pair remained on the
  ground. The next experiment isolates support-polygon transfer by restoring
  the inert `0.3 rad` stand gate and moving the loaded pair from `1.25` to the
  already scanned `1.60 rad` support abduction while holding the crouch.
  Falsify it unless final tilt/support geometry improves with collision and
  joint margin still inside the authored gates.
- Probe `design-probe-70faf17c71e53dce` falsified the larger support
  abduction: it lifted the landing pair to about `0.042 m`, reduced continuous
  four-foot dwell to `0.052 s`, and consumed joint margin without producing a
  stand. Restore the proven `1.25 rad` support geometry.
- The next hand-off hypothesis follows directly from both failures: the
  existing rise interpolates the captured asymmetric abduction to zero at the
  same time as it extends the hips and knees, erasing the lateral force path
  before vertical load transfer completes. Split the rise into two phases:
  first extend hips/knees while holding the captured abduction, then centre the
  abduction over one second. Falsify it on support loss, collision/joint
  regression, or failure to produce stable standing.
- Probe `design-probe-a0b8e53eb0cb1a76` partially supports the split: holding
  abduction through vertical extension improves side tilt from about `0.499`
  to `0.399 rad`, but time-driven centring still begins before the body is
  level and collapses the robot. The captured pose also shows the loaded pair
  at about `2.303 rad` knee magnitude versus `1.247 rad` on the landing pair.
  The next readable levelling hypothesis extends only the loaded pair to
  `1.2 rad` knee magnitude, holds captured abduction, and permits centring only
  after measured tilt reaches the authored upright threshold with at least
  three supporting feet. Falsify it on loss of the proven mechanism or failure
  to cross that feedback gate.
- Probe `design-probe-ef5f404306735e13` falsified direct differential knee
  targets. The supposed loaded-leg extension moved those feet from the floor
  to about `0.033 m` while the body stayed near `0.398 rad`; joint-space
  interpolation is not a trustworthy proxy for the required Cartesian contact
  path.
- The next representation-level hypothesis derives the exact Solo12 link
  geometry from the compiled MuJoCo model, captures each foot in body
  coordinates at the qualified hand-off, and uses analytic inverse kinematics
  for a bounded downward body-rise path. Measured roll supplies a limited
  left/right height differential; centring remains contact/tilt gated and
  occurs in Cartesian foot space. Falsify this controller representation if it
  cannot preserve contact while increasing height and reducing roll under the
  same torque, collision, and joint gates.
- Probe `design-probe-6a0aa3906245b3c6` validates the model/IK path but
  falsifies the first roll-correction sign: positive side-fall roll drove the
  airborne pair to about `0.195 m` above the floor and increased final tilt to
  about `1.039 rad`. Reverse only the Cartesian roll differential so the
  airborne/high-side pair extends while the loaded pair yields. Falsify the
  corrected sign if measured tilt does not decrease while support is retained.
- Probe `design-probe-6d9b3ea1c3168650` also falsified the reversed
  body-frame differential: dwell improved to about `0.49 s`, but one pair still
  lifted and final tilt grew to about `0.741 rad`. Both signs fail because a
  vertical target in the rotating body frame does not preserve a ground-fixed
  foot.
- Replace the heuristic differential with the actual kinematic contract:
  capture each foot in world coordinates at the qualified support state, plan
  the base from captured roll/height to `0 rad` and `+0.12 m`, transform every
  fixed world foot back into each leg frame, and solve analytic IK. Hold the
  resulting wide stand instead of centring before the recovery Objective has
  latched. Falsify it if world-fixed support, height, and tilt do not improve
  together.
- Probe `design-probe-899c1fe36cb2429a` falsified the open-loop fixed-foot base
  trajectory under the sourced `2.5 Nm` plant: the target remained
  collision-safe but could not keep all four feet loaded, reached only about
  `0.125 m` height, and ended near `0.758 rad` tilt. Together with the
  joint-space and Cartesian variants, this is sufficient evidence to stop
  controller micro-iteration.
- Retain the simplest proven support mechanism from
  `design-probe-fc184132ff80a63e`: `1.25 rad` plant/support abduction,
  conservative stand latch, and more than six seconds of safe four-foot
  support. Return the next Work Order to embodiment design for an explicit
  side-rise force path or additional articulation; do not retain dormant failed
  Cartesian machinery or authorize RL over an unreachable transition.
- Locked feasibility Judge `54308fa7d42b782b...` scores the rocker
  `38.669253` versus the rigid baseline's `-21.200091`. This is mechanism
  evidence, not promotion: the two side cases remain negative, and successful
  sagittal recovery travels about `0.63 m` while accumulating almost `pi rad`
  of yaw. A later capability Benchmark must bound recovery excursion, yaw,
  slip, and motion quality instead of inheriting this deliberately narrow
  feasibility Objective.
- A minimum split-torso discriminator now tests whether topology alone was the
  missing ingredient. `solo12-spine-roll` divides the sourced torso into front
  and rear halves around one passive spring-centred roll joint while preserving
  all twelve leg actuators, their `2.5 Nm` limit, the rocker, the frozen falls,
  and the readable leg targets. Static Study
  `design-study-10b373495b84e907` passed collision-free contact opportunity in
  all four resting poses.
- The first dynamic attempt exposed a Harness assumption rather than a robot
  result: Runtime multiplied twelve actuator commands by all thirteen
  non-root generalized velocities. Runtime now supports ordinary
  underactuation and measures mechanical effort in MuJoCo transmission space
  as `abs(actuator_force * actuator_velocity)`; the `nv - 6 = 13`, `nu = 12`
  Assembly has an executable regression test.
- Dynamic probe `design-probe-23bfe559442c11c5` falsified passive articulation
  as the missing side-rise mechanism. Left/right still retain four-foot
  support for `6.490–6.502 s` and remain collision/joint safe, but end at
  `0.4912/0.4908 rad` tilt and about `0.097 m` height, effectively identical to
  the rigid rocker. The passive joint itself moves only about
  `-0.070..+0.071 rad` in the side cases and returns to zero. Front/back still
  recover in `2.424/2.502 s`.
- Studio `studio-9ecafb5d2de6d92b` was played from the frozen start through
  `8.000 s` at `2x`; the browser console was empty. The final side views are
  visually indistinguishable low four-foot crouches. The next design
  hypothesis is therefore not “more RL” or another passive spring value: add
  bounded active roll authority at the waist and use it to create an explicit
  front/rear ground-reaction couple. The active candidate must beat the
  `0.491 rad` side witness without losing either sagittal recovery, exceeding
  the collision/joint gates, or silently changing the leg torque limit.
- `solo12-recovery-spine-active` adds exactly one `1 Nm` roll motor while
  preserving the twelve `2.5 Nm` leg channels as a separate Action contract.
  Both static contact screening and compilation pass at `nq=20`, `nv=19`,
  `nu=13`. The first dynamic sign drove the wrong front/rear couple and ended
  near `1.37 rad`; reversing only that sign reached `0.130/0.132 rad` side
  tilt, proving the active joint can cross a state the passive joint never
  reached.
- Keeping the active bend through leg rise removed four-foot support entirely,
  so the waist is not a substitute for landing. Extending only the two high-side
  landing legs (`0.2 rad` hip, `0.8 rad` knee magnitude) then produced the best
  retained active mechanism in probe `design-probe-0ec77f7afa6646e5`:
  left/right four-foot support lasts `6.510/6.494 s`, final tilt improves from
  the passive `0.4912/0.4908 rad` to `0.4476/0.4478 rad`, final height improves
  from about `0.097 m` to `0.103 m`, and both cases remain collision-free with
  at least `0.278 rad` joint margin. Front/back recovery remains unchanged.
- A predeclared three-second simultaneous leg rise and waist release was
  falsified by `design-probe-c10685796a692685`: the four-foot mechanism lasted
  only `0.528 s` before the high side unloaded and the robot rolled back.
  The checked-in Controller therefore retains the simpler stable low support
  mechanism rather than the failed time-driven rise.
- Studio `studio-ad89920e9a08f760` was played through the complete passive/active
  side comparison at `2x`; the browser console was empty. The active split
  torso visibly forms a different, more upright support wedge, but it is still
  a crouch and not a self-righting success. The next bounded surface is a
  contact- and force-aware whole-body transition that treats waist angle,
  front/rear support forces, body height, and roll as one feedback state.
  Another scalar time sweep or RL budget is not authorized by this evidence.
- The contact/force-aware transition was then exercised as a bounded
  falsification series rather than retained as speculative Controller code.
  `design-probe-51ed9e2c0f93e27c` advanced only about `3%` because normal
  four-foot load variation was treated as a hard retreat; pausing instead of
  retreating exposed the deeper issue in `design-probe-a2b773a6da882fea`.
  At about `89%` nominal hip/knee extension, side tilt improved to roughly
  `0.395 rad`, but base height fell from `0.103 m` to `0.090 m`: with the
  captured `1.25 rad` HAA spread, the ordinary stand joint target is a lower
  crouch rather than a vertical rise.
- Force-imbalance-gated HAA centring and active-waist compensation
  (`design-probe-bf68c418a3404bba`,
  `design-probe-f4c40c9aed5d8feb`, and
  `design-probe-9deba24c62371a98`) reached only about `10–12%` centring before
  unloading a side; final height stayed near `0.096–0.097 m` and final tilt
  stayed near `0.43–0.47 rad`. Reversing waist load-feedback direction without
  phase isolation also proved why the known landing mechanism must remain
  protected: it destroyed the initial four-foot latch and ended near
  `1.36 rad`.
- The checked-in Controller has therefore been restored to the simplest
  retained active mechanism, re-confirmed by
  `design-probe-a9e21027127788b1`: left/right again hold four-foot support for
  `6.510/6.494 s` at `0.4476/0.4478 rad`, while front/back recover in about
  `2.4–2.5 s`. The experiment series now rules out a scalar state-machine or
  nominal-joint-target fix. The next embodiment question must change the
  feasible side-rise geometry or available roll/vertical authority; a later
  Controller should use model-based contact force allocation only after that
  force path exists.

## Progress log

- 2026-07-28: Opened from Development Work Order
  `development-work-order-b0f6f87583f1ad5a`.
- 2026-07-28: Re-ran Design Study
  `modern-architecture-baseline`; Solo12 remained
  `SUPPORTED_WITHIN_SCREEN` with 3/3/2/2 sampled foot contacts, confirming that
  the current screen cannot answer the continuous self-righting question.
- 2026-07-28: Triggered a capability-specific Stage 0 refresh. Added Barkour's
  exact source boundary plus ANYmal and dynamic self-righting primary research;
  retained the Solo12 adaptation but changed the probe from a presumed
  morphology rejection into a mechanism-discrimination experiment.
- 2026-07-29: Corrected passive-cage Runtime mass, added an exact Solo12
  gravity-rocker candidate, and refreshed static Study
  `design-study-bd68fd5712c1d9e1`; all three candidates remain
  `SUPPORTED_WITHIN_SCREEN`.
- 2026-07-29: Dynamic evidence rejected the square cage's stable side face and
  the first full hoop's swept-workspace obstruction. The open rocker plus
  trajectory-derived readable Controller reached safe front/back recovery and
  safe four-foot side support in probe `design-probe-81c2d70e24faa23d`.
- 2026-07-29: Refreshed feasibility lock
  `54308fa7d42b782b...`; full locked evaluation confirms a material mechanism
  delta over rigid Solo12 while retaining a 2/4 absolute failure boundary.
- 2026-07-30: Replaced telemetry/max-frame support promotion with measured
  continuous dwell, added exact collision-pair/phase witnesses, rejected both
  longitudinal skids and remote pads, and retained the best bounded side
  landing probe at 2/4 pending a new force-path hypothesis.
- 2026-07-30: Visually audited strict-dwell Studio
  `studio-f2515bbd474a3cd6`; the side failure is a real loss of the support
  polygon, not a metric or camera artifact. Authored the next bounded
  force-path experiment from the recorded base/foot geometry.
- 2026-07-30: Probe `design-probe-fc184132ff80a63e` converted both side cases
  from transient contact into more than six seconds of retained four-foot
  support. Routing correctly changed to balanced co-design and exposed the
  next exact state-machine mismatch instead of authorizing RL.
- 2026-07-30: Probe `design-probe-95ca8401dfc9d56f` showed that a `0.3 rad`
  rise gate still precedes continuous-support qualification and is therefore
  inert; preserved the mechanism and moved the gate to the measured qualified
  state for the next falsification.
- 2026-07-30: Probe `design-probe-f4a03cb4d9a16b49` showed that immediate
  symmetric rise unloads the landing pair and collapses back to the side.
  Returned to an isolated support-polygon experiment before attempting another
  rise.
- 2026-07-30: Probe `design-probe-70faf17c71e53dce` rejected further loaded-leg
  abduction because it physically lifted the opposite pair. Reverted to the
  proven support geometry and separated vertical extension from lateral
  centring in the Controller hand-off.
- 2026-07-30: Probe `design-probe-a0b8e53eb0cb1a76` showed that separated
  vertical extension does level the body by about `0.10 rad`, while blind
  time-based centring still destroys support. Replaced that timer with a
  measured tilt/contact gate and a differential loaded-leg extension.
- 2026-07-30: Probe `design-probe-ef5f404306735e13` exposed a control
  representation defect: hand-authored joint interpolation lifted the intended
  support feet. Switched the hand-off experiment to model-derived Cartesian
  foot targets plus analytic IK and roll feedback.
- 2026-07-30: Probe `design-probe-6a0aa3906245b3c6` preserved safe model-derived
  execution and exposed an exact feedback-sign error from the foot witnesses;
  reversed the roll differential without changing the Objective or plant.
- 2026-07-30: Probe `design-probe-6d9b3ea1c3168650` showed the opposite sign
  also lifts a foot pair. Reframed the hand-off as a fixed-world-foot/base-pose
  trajectory rather than another body-frame offset.
- 2026-07-30: Probe `design-probe-899c1fe36cb2429a` rejected that open-loop
  fixed-world trajectory under the current plant. Restored the smallest
  six-second support Controller and routed the next experiment back to
  embodiment force-path design.
- 2026-07-30: Re-confirmed the retained Controller as
  `design-probe-813eb473f3ff71f9`: both side falls preserve collision-free,
  measured four-foot support for `6.492–6.508 s` with about `0.49 rad` final
  tilt, while front/back reach stable standing in about `2.4 s`. The four-case
  result remains `2/4` stable stands and does not authorize Training.
- 2026-07-30: Played all `8.000 s` of Studio
  `studio-035f0a8107781ac7` comparing side run
  `run-84ca5a230939c2fc` with recovered front run
  `run-32a2893a6d56a5b7`. The final render visibly agrees with Runtime
  evidence: the side case retains a low, four-foot crouch but is not upright;
  the front case stands and holds the target. The Studio console was empty.
- 2026-07-30: Re-locked the changed benchmark closures, regenerated the
  Solo12-qualified Development Review and capability-inception Work Order,
  refreshed frozen dry-run hardware bundles, and ran the complete repository
  suite: TypeScript `125/125`, Python `109/109`, type checking, and project
  validation all pass. Current Review is
  `development-review-5dbb6f17fc79dddc`; current Work Order is
  `development-work-order-f18ff7a52c4dfd55`.
- 2026-07-30: Ran a contact/force-aware active-waist hand-off series. It
  distinguished noisy support gating, nominal joint-space lowering, and
  force-imbalance-driven HAA centring as three separate failures, then restored
  and re-probed the best safe `6.5 s` low-support Controller instead of leaving
  a regressed experiment checked in.
