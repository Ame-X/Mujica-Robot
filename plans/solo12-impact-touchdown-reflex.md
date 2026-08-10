# Solo12 impact touchdown reflex

Status: active

## Outcome

The current `solo12-running-analytic` Controller has a subject-matched,
Agent-runnable Research Lab that can test impact-recovery mechanisms without
weakening the complete start, acceleration, fast gait, recovery, deceleration,
and stop mission. The first governed whole-body contact mechanism is now kept:
a direction-conditioned, debounced measured-contact WBC capture pulse improves
the loaded backward-impact response and leaves unrelated primary cases exact.

## Context

Development Review `development-review-5b844f6f719bdb48` evaluates the current
running Controller rather than the historical crawl head. It passes 2 of 8
stages and records 38 locked-gate violations. The original Work Order had no
eligible lane because every existing Solo12 control/Policy Lab was explicitly
bound to `solo12-command-crawl`. Work Order
`development-work-order-51cc2fc7dfb56c91` now routes the current subject into
the complete `solo12-running-impact-touchdown` Controller lane and leaves only
the Assembly surface uncovered.

The loaded-backward support-phase case misses moving recovery by only 151 ms.
At the deadline, height, tilt, mean linear speed, planar tracking, and yaw
tracking pass; the causal 0.5 s mean angular-speed window is the only failed
recovery component. Existing global and direction-only angular damping probes
regressed another support phase and were reverted.

Trajectory inspection first showed the contact-aware diagonal touchdown
synchronizer is disabled whenever stability override removes ordinary flight
authority. Bounded continuous and event-triggered experiments have now shown
that restoring or resetting oscillator phase is not enough: the Controller can
improve local support while pushing whole-body pitch, tilt, yaw, and impact
load in the wrong direction. The next discriminator must coordinate contact
choice with body momentum and feasible foothold/force targets.

## Development emphasis

`behavior-heavy`. The source-grounded Assembly creates the required contacts,
survives all four locked impact cases, retains joint and actuator authority,
and already completes the continuous command mission. The next budget targets
a constrained foothold or whole-body contact target in the readable
Controller; it must not assume that oscillator phase alone determines a safe
recovery contact.

Exit this slice with a governed KEEP only if the locked primary Judge improves
the current subject without regressing any passing gate or declared regression
suite. Switch to a constrained offline foothold/whole-body initializer if all
three bounded impact-sync authorities revert. Switch to
`design-reassessment` only if materially different contact-aware Controller
and constrained-target mechanisms repeatedly expose missing reach, torque,
support, or sensing authority.

## Scope

- Keep Assembly, Tasks, Scenarios, Objectives, Benchmark locks, impact clocks,
  actuator limits, motion profile, and ordinary gait unchanged.
- Edit only `controllers/solo12-running-analytic/**` through Research Lab V2.
- Preserve the existing diagonal-pair synchronizer during ordinary flight.
- Treat the completed continuous touchdown, late-recovery phase guard, and
  one-shot contact-phase reset groups as falsified mechanism classes.
- Do not spend another scalar sweep on oscillator timing. A successor
  experiment must predeclare a materially different constrained foothold,
  centroidal/whole-body contact, or offline target-initialization mechanism.
- Screen loaded-backward first, then lateral, slippery-tilted, and the
  adversarial diagonal-gap case.
- Preserve command, standing, readable-locomotion, speed-envelope, robust-speed,
  and walk-push-resume regressions.

## Acceptance

- `project work` exposes at least one complete, subject-matched lane for
  `solo12-running-analytic`.
- Research executes in an isolated workspace and publishes immutable source,
  screening, Judge, and review evidence.
- Zero impact authority is behavior-equivalent to the current Program.
- A KEEP reduces a protected primary failure materially without reopening any
  passing primary or regression gate.
- A representative accepted/candidate Run is opened in Studio and inspected
  through impact, recovery deadline, resumption, and stop.
- The Plan records an honest KEEP, REVERT, or route change; aggregate score
  alone cannot claim the capability.

## Work

1. Add the subject-matched Research Lab and predeclared researcher.
2. Verify Work Order routing and Lab source closure.
3. Run the bounded impact touchdown experiments.
4. Inspect exact scalar and Studio evidence.
5. Persist any Harness requirement exposed by the real run.

## Findings and decisions

- The first intervention reuses an existing measured geometric correction;
  it does not add a second gait, preview the Scenario, or consume Judge state.
- Impact authority is the maximum of ordinary flight authority and a
  disturbance/recovery-only bounded route. Outside those phases the candidate
  is exactly the existing Controller.
- The Lab uses reject-only screening for regressions, while the complete locked
  primary suite remains the sole KEEP authority.
- Continuous pair-height synchronization is now rejected as the recovery
  mechanism class. Full impact authority proved it can remove the timeout, but
  it also removed required flight and crossed the tilt gate; low-tilt
  late-recovery activation created a destabilizing feedback loop.
- Continuous support-mismatch phase slowdown is also rejected. Small slowdown
  produced only a marginal score change while losing required airborne motion
  and worsening tilt/stable-time evidence; larger slowdown broadly regressed
  the case.
- A one-shot causal contact-pair phase reset is rejected as well. It improved
  local support count, slip, and joint jerk in the inspected frame, but doubled
  pitch/tilt, raised contact impact, and drove the weakest recovery component
  from nearly-satisfied angular speed to almost-unsatisfied yaw tracking.
- The next behavior mechanism must solve a whole-body contact allocation or
  constrained foothold/target problem. The evidence does not support another
  oscillator-phase authority sweep.
- Continuous measured-contact WBC is also rejected. At `0.02` blend it switched
  support sets 129 times in two seconds and eventually diverged; larger blends
  regressed or fell. Contact choice is a hybrid state estimate, not a raw
  threshold to feed into an optimizer every millisecond.
- A `20 ms` contact-set debounce plus physical handoff made the mechanism
  useful, but recovery-global authority still damaged the lateral case. The
  final route uses the Controller's existing causal
  `backward-impact-capture-prior` latch; it does not inspect Scenario identity.
- The Research Judge must align evidence by case id. Cached accepted evidence
  and ordered screening can legitimately enumerate the same locked cases in
  different orders; comparing by array index fabricated cross-case gate
  regressions and is now covered by a permutation test.
- The kept mechanism is a partial capability improvement. It lowers tilt,
  stable-recovery time, slip, mean joint jerk, mean body angular jerk, Action
  slew, and final stop excursion, but does not remove the Mission recovery
  timeout or satisfy the required two measured flight phases.

## Progress log

- 2026-07-31: Current Work Order
  `development-work-order-df55287227923a62` correctly returned
  `NO_ELIGIBLE_LANES`; historical crawl Labs were not allowed to masquerade as
  running-controller work.
- 2026-07-31: Loaded Run `run-f89c42ff32f0f8c6` was sampled across the exact
  impact/recovery window. The existing touchdown-pair synchronizer produced
  only ordinary-flight corrections and went to zero through most high-tilt
  recovery states despite centimetre-scale diagonal foot-height error and
  multi-radian-per-second roll/pitch motion.
- 2026-07-31: Session `session-8eafbe2a433994ba` reverted all three continuous
  impact authorities. The `1.0` candidate raised loaded score from `92.0313`
  to `95.7092`, removed the recovery timeout, shortened stable recovery from
  `2.151 s` to `1.754 s`, and reduced protected severity from `3.0510` to
  `2.1540`; it still reverted because the required airborne-phase severity
  rose from `0.5` to `1.0` and peak tilt crossed `0.35 rad` by `0.0025 rad`.
- 2026-07-31: Session `session-94554732a3f07515` tested causal late-recovery
  body-tilt ceilings `0.08`, `0.10`, and `0.12 rad`. All reverted on the
  loaded screen: the first two caused falls and broad gate regressions; the
  third retained survival but increased violations from `7` to `14` and
  severity from `4.1598` to `9.4102`. The Program source and aggregate score
  remain unchanged at `97.2941`.
- 2026-07-31: The real Lab exposed the then-open
  `screened-candidate-review-witness` Harness gap. Screening retained exact
  scalar decisions and patches but no replayable candidate Run, so a
  scientifically useful REVERT could not be inspected in Studio without
  reconstructing untrusted source.
- 2026-07-31: Session `session-f52ec5bb4ca0a4dd` tested recovery-only
  support-mismatch phase rates `0.90`, `0.75`, and `0.50`. All reverted. The
  `0.90` candidate moved score only from `92.0313` to `92.1602` while losing a
  required flight phase and worsening tilt/stable-time gates; stronger
  slowdowns regressed the case broadly.
- 2026-07-31: The first screened-Review capture attempt failed closed for all
  three experiments because a partial evaluation wrapper omitted `runKey`.
  The Harness now derives that identity only from the verified imported Run
  manifest when the wrapper does not carry it.
- 2026-07-31: Session `session-b85af62f62cb2e67` tested one-shot causal
  contact-pair phase-reset caps `0.15`, `0.30`, and `0.60 rad`. All reverted.
  The candidates scored `72.0221`, `86.9750`, and `86.9750` on the
  loaded-backward screen versus `92.0313`; the Program aggregate remains
  exactly `97.2941`.
- 2026-07-31: Every experiment in that session now has an exact
  `non-promoting-screening` Research Review. Studio
  `studio-4a6a9d1636e6ccbf` compared accepted
  `run-f89c42ff32f0f8c6` with candidate `run-4fef97feed47291e`. At the
  `8.340 s` recovery deadline the candidate had three support feet, lower slip
  (`0.028` versus `0.165`) and lower joint jerk, yet worse pitch
  (`-0.157` versus `-0.076 rad`), body tilt (`0.187` versus `0.092 rad`), and
  contact impact (`454.0` versus `307.1`). Its weakest recovery gate was yaw
  tracking at `2%`, while the accepted Run's angular-speed gate was already at
  `91%`. Visual inspection and the browser console reported no frontend error.
- 2026-07-31: Direct measured-contact WBC at `0.02`, `0.04`, and `0.08`
  all reverted. The smallest candidate switched support sets 129 times in
  `2 s`, exposing contact-state chatter rather than insufficient scalar gain.
  A `20 ms` debounce and physical exit latch reduced switching to 13 and
  recovered in `1.199 s`, but crossed the tilt gate and removed the sole
  physical flight witness.
- 2026-07-31: Interior blends `0.0125`, `0.015`, and `0.0175` were
  non-monotonic and all reverted. A `0.25 s` entry ramp preserved the loaded
  flight witness and passed the first screen, while `0.50 s` retained protected
  regressions and `0.75 s` broadly failed.
- 2026-07-31: Accumulated screening exposed an index-alignment Judge defect:
  accepted cases were `[lateral, loaded]` while candidate cases were
  `[loaded, lateral]`. The Harness compared unlike cases and reported five
  false loaded regressions. `researchGateReasons` and violation summaries now
  join evidence by case id; the reordered-case test passes.
- 2026-07-31: Session `session-d989a0a7489d03f6` **KEPT**
  `backward-impact-contact-wbc-entry-ramp-025`. Primary aggregate score rose
  `97.2941 -> 97.7227`; violation count remained `25`, total severity fell
  `14.9990 -> 14.5955`, and protected severity fell
  `8.7036 -> 8.4836`. The selected case improved
  `92.0313 -> 94.3888`; lateral, slippery, and diagonal-gap results were exact
  accepted evidence. Robot Revision `quadruped-r-fd89e55801ae` is the current
  source head.
- 2026-07-31: Exact Review `c636a764d294012e21becc7589319dde4b52e2e09527b4c7be49f888e5d694a0`
  compares accepted Run `run-1a70ff3d1dd83667` with candidate
  `run-e9dbf4d5f2ba2a81` in Studio `studio-30d9603f8e51afb7`.
  Visual inspection covered impact, peak tilt, physical handoff, recovery, and
  resumption; the browser console was clean. WBC was active only
  `6.375–7.030 s`, with seven debounced support-set changes before latch-off.
