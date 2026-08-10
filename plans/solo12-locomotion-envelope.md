# Solo12 continuous locomotion envelope

Updated: 2026-07-30

## Outcome

The fixed `solo12-informed` robot executes one no-reset motion episode from
standstill through controlled start, increasing forward speed, fast trot,
deceleration, low-speed travel, braking, and stable stop. Mujica preserves
phase-local world-frame evidence that the robot actually became faster and
slower instead of awarding the capability from joint motion, root path length,
or one favorable endpoint.

## Context

The current trajectory teacher can walk, absorb a bounded lateral push, recover,
resume, and stop, but its authored gait frequency, duty factor, clearance, and
stride were tuned around one `0.12 m/s` command. Commands above that value were
previously clipped onto the same physical trajectory. The existing phase
metrics prove signed travel and stopping but do not directly state whether
successive speed commands produced successive measured-speed changes.

The sourced Solo12 body has collision clearance, joint margin, contact sensing,
and actuator headroom in the existing locked command and disturbance suites.
This makes speed-conditioned behavior the cheapest discriminating lane before
changing the embodiment or allocating a large RL budget.

## Scope

- Keep the `solo12-informed` Assembly, model, sensors, and `2.5 Nm` action
  authority fixed.
- Extend the readable diagonal trajectory teacher with a bounded,
  speed-conditioned gait envelope.
- Add one integrated no-reset Task and a multi-case Benchmark covering nominal,
  reset perturbation, and degraded plant/runtime conditions.
- Add Runtime, Objective, CLI, and Studio evidence needed to judge acceleration,
  deceleration, peak speed, braking, and final hold honestly.
- Permit a low-dimensional residual-learning lane only after the analytic
  teacher establishes the complete mechanism and one localized deficit remains.
- Do not loosen a gate after observing a candidate merely to publish a pass.

## Development emphasis

`behavior-heavy`, with a readable Controller as executable prior. Existing
evidence shows a physically capable sourced plant and stable contact mechanism;
the measured limitation is a single-speed trajectory schedule rather than
missing reach, contacts, sensing, or torque.

Exit this emphasis when the complete no-reset Benchmark passes with measured
speed ordering and the existing command/disturbance regressions remain passing.
Switch to bounded residual RL only for a localized tracking or transition
deficit with explicit finite authority. Switch to `design-reassessment` if
meaningfully different gait schedules cannot create the requested peak speed
without falls, saturation, collision, joint-limit use, or predominantly
sliding motion.

## Acceptance

- A checked-in Task commands stop, at least three increasing non-zero speeds,
  at least two decreasing non-zero speeds, and a final stop without reset.
- Phase evidence proves positive directed displacement, efficient paths,
  increasing measured speed during acceleration, decreasing measured speed
  during deceleration, a material peak speed, bounded braking drift, and stable
  survival.
- The command tolerance is strictly smaller than the smallest non-zero command.
- Nominal and degraded/reset cases pass a locked Benchmark.
- Existing standing, command-foundation, readable-locomotion, and
  walk-push-resume gates do not regress.
- One complete representative run is inspected in Studio and its exact
  artifact plus human-visible observation is recorded here.
- Any uncovered Harness deficit is recorded in
  `examples/quadruped/HARNESS_REQUIREMENTS.md`.

## Work

1. Implement and validate a speed-conditioned analytic trajectory teacher.
2. Tune the integrated no-reset envelope from phase-local evidence.
3. Add explicit acceleration, deceleration, and peak-speed Runtime gates.
4. Run the locked envelope suite and existing capability regressions.
5. Inspect the exact replay in Studio and document the behavior.
6. Decide whether a localized residual Policy is warranted.

## Findings and decisions

- `walk`, `run`, `decelerate`, and `stop` are one locomotion control domain,
  not independent reset-separated skills. A motion intent is converted into a
  speed trajectory, gait schedule, whole-body target, and actuator action.
- The first implementation uses continuous interpolation across authored speed
  knots rather than separate Controller modes. Regime names are telemetry for
  diagnosis, not hard switches.
- Command acceleration and braking limits are expressed in physical units
  (`m/s²` and `rad/s²`) rather than as a percentage of the Controller's maximum
  command. Raising the top speed must not silently make every low-speed
  transition more abrupt.
- Gait clearance activity is normalized by a physical full-clearance speed,
  independently from maximum command authority. The first implementation tied
  both values together; increasing the top speed then reduced foot lift at the
  already-qualified `0.12 m/s` gait and regressed reverse and tour cases.
- Disturbance braking is a separate, tilt-gated response. Ordinary authored
  stops retain the nominal physical deceleration limit, while a zero command
  issued during a material body tilt may use stronger braking. This preserves
  clean stopping without weakening push recovery.
- The analytic teacher remains responsible for safe contacts and bounded action.
  Any future learned Policy should correct a typed, low-dimensional target
  rather than replace the complete actuator command without evidence.
- No residual Policy is warranted for this slice: the readable teacher passes
  the complete locked envelope and every declared regression. A future learned
  lane must name a remaining protected deficit before receiving authority.
- The achieved high-speed regime is a `0.28 m/s` commanded fast trot, not a
  demonstrated ballistic running gait with a measured flight phase.

## Progress log

- 2026-07-30: Added the first `crawl-to-fast-trot-v1` envelope. Forward command
  authority now reaches `0.28 m/s`; gait frequency interpolates from `1.3` to
  `2.0 Hz`, duty factor from `0.62` to `0.55`, and swing clearance from `0.05`
  to `0.065 m`.
- 2026-07-30: Nominal probe `run-027f92384dfde2aa` survived the complete
  start/accelerate/decelerate/stop schedule. The `0.28 m/s` phase achieved
  `0.9016` directed progress and the final stop drifted only `0.0060 m`.
  The `0.08 m/s` deceleration phase reached only `0.4661` progress, localizing
  the first tuning deficit to low-speed stride authority.
- 2026-07-30: Rejected the original `0.08 m/s` transient tolerance because it
  equalled the smallest non-zero command and could classify standing still as
  acceptable. The authored tolerance is now `0.05 m/s`.
- 2026-07-30: Added phase-local commanded speed, mean directed speed, adjacent
  acceleration/deceleration transitions, peak phase speed, minimum acceleration
  gain, and minimum deceleration reduction to Runtime evidence and typed
  Objective gates.
- 2026-07-30: Locked `solo12-locomotion-envelope` passes all three nominal,
  reset-perturbed, and degraded cases. The final representative Run
  `run-73c244d0b7d8c61d` reaches `0.2474 m/s` peak phase-mean speed, preserves a
  minimum `0.0805 m/s` acceleration gain and `0.0699 m/s` deceleration
  reduction, keeps worst phase progress at `0.7005`, and limits final stop
  drift to `0.0173 m`.
- 2026-07-30: The same final Controller passes 27/27 subject cases across
  locomotion-envelope, command-foundation, readable-locomotion,
  walk-push-resume, and disturbance-standing with zero gate violations.
- 2026-07-30: Human-facing Studio inspection of
  `studio-6f15ddc3803e7fbd` / `run-73c244d0b7d8c61d` covered the complete
  14.5-second Run. At the `0.28 m/s` phase the body remained upright with
  visible leg exchange; the final frame remained healthy and standing. The
  fixed-world witness recorded `1.738 m` net planar travel, `1.963 m` root
  path, `89.2%` directed path, and `0.017 m` stop excursion, ruling out a
  tracking-camera-only illusion.
- 2026-07-30: Final Studio projection
  `studio-a39bdfd2efef758b` adds a replay-synchronized locomotion-envelope
  panel for the same Run. It exposes `0.247 m/s` peak measured phase speed,
  two material acceleration and two material deceleration transitions, weakest
  gain/reduction of `0.081/0.070 m/s`, and every authored threshold without
  requiring JSON inspection. Browser inspection also caught and corrected a
  layout regression: Play remains immediately above the robot replay, while
  the detailed envelope follows it.
