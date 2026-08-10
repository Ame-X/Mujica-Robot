# Solo12 contact-coupled command control

Updated: 2026-07-29

## Outcome

The fixed `solo12-informed` robot turns world-frame velocity commands into
measurable body motion through a readable Controller whose gait phase,
propulsion, and swing clearance causally consume base velocity and foot
contact. The locked phase-honest Judge either promotes a structural improvement
or produces sufficient negative evidence to route the next bounded budget to
RL or embodiment reassessment.

The structural lane is now successful. A contact-feasible continuous diagonal
trot teacher, deterministic 50 Hz state estimator, 500 Hz WBC/contact stage,
1 kHz action head, and locally compliant foot contact move the fixed robot
about `0.4045 m` in the locked forward case with `0.9068` directed-path
efficiency. Forward, reverse, lateral, yaw, no-reset tours, delayed sensing,
surface degradation, and standing disturbances all retain their locked gates.
Session `session-b7be8cb26e5f4e3e` promoted Revision
`quadruped-r-7f65d9fd6240`.

A subsequent 131,072-step low-authority PPO residual experiment selected its
immutable zero-residual checkpoint and REVERTED with no score change. The next
learning lane must target a localized missing recovery mechanism rather than
apply generic residual noise to the entire already-capable trajectory teacher.

That localized lane is now complete. The accepted analytic capture controller
remains the head. A two-parameter actor learned small improvements to sagittal
capture horizon and lateral capture scale, reaching about 1.9% lower worst
tilt at the final checkpoint, but missed the predeclared `0.005 rad`
materiality threshold. Runtime restored the exact zero-residual Program
checkpoint and the learned Policy REVERTED without a gate regression.

## Context

The requalified `solo12-command-crawl` responds with the correct sign on every
axis but remains `FAIL` with 23 violations. In the atomic forward Run
`run-7fa7309bdbb292f4`, it averages about `0.0253 m/s` against a `0.12 m/s`
command. The planned swing foot is still above the 1 N contact threshold for
about 61.7% of its declared swing interval, while planned support feet lose
contact only about 0.32% of the time.

Source inspection found a stronger causal defect: the Controller declares and
reads `base-velocity` and `foot-contact-force`, but base velocity does not
affect any target and contact is sampled only after the action has already been
computed for telemetry. Longitudinal stance uses a sine over a 75% duty cycle,
so the support-foot target reverses direction within the same stance instead
of producing one monotonic propulsive sweep.

The later source audit compared the compiled MJCF against upstream Solo12 at
commit `2201f454f4caffa0cad307fa8cbd1d64dd844008`. Hip mounts, link transforms,
160 mm upper/lower lengths, joint axes, home pose, and mass properties agree.
Published Solo12 controllers also establish that the architecture is capable.
The current blocker is therefore no longer attributed to an arbitrary
brick-with-legs morphology; the simple Controller stack is not a discriminating
test of the sourced body.

## Scope

- Keep Assembly, model, geometry, sensors, 2.5 Nm torque authority, Tasks,
  Scenarios, Objective, cases, seeds, and Benchmark lock fixed.
- Edit only `controllers/solo12-command-crawl/**` through Research Lab V2.
- The Harness Runtime, schema, Studio, and tests may change to add the missing
  deterministic multi-rate execution contract; those changes must not alter
  robot metrics except through an explicitly scheduled Controller candidate.
- Preserve the readable four-beat, one-planned-swing schedule and analytic
  spatial command basis.
- Test at most three cumulative structural hypotheses: monotonic longitudinal
  stance/swing, measured velocity-error feedback, and contact-triggered swing
  release assistance.
- Do not change a gate, relock after seeing a candidate, add morphology, or use
  aggregate score as locomotion evidence.

## Development emphasis

`behavior-heavy` after source-grounded design reassessment. Correctly
signed response, available contact sensing, joint margin, collision clearance,
actuator headroom, exact agreement with the upstream Solo12 model, and published
Solo12 locomotion justify improving the Controller stack before changing the
body. Earlier readable rewrites and one fully exposed mixed-curriculum Policy
failed. The compiled-model inverse-dynamics residual has now established a
positive force-control direction, but its small authority and poor path
efficiency do not justify more scalar blend search.

Exit with a promoted Controller only when protected commanded progress improves
without violating the locked regression boundary. Route to bounded
phase-protected RL if the three readable structures all REVERT but retain safe,
correctly signed response. Route to `design-reassessment` if materially
different control structures cannot create useful progress without saturation,
collision, joint-limit use, or predominantly sliding root path.

## Acceptance

- The Plan records source-level sensor-use and trajectory-level contact
  evidence before proposing a change.
- Every proposal runs in an isolated Lab workspace against the exact eight-case
  lock and publishes an immutable Experiment and review witness.
- Protected planar/yaw progress cannot regress in exchange for jerk, slip, or
  score.
- A KEEP must change the Controller source only through Lab promotion and
  publish Revision lineage.
- The final locked Diagnose, project validation, targeted regressions, and
  Studio witness agree on the outcome.
- Any uncovered Harness requirement is added to
  `examples/quadruped/HARNESS_REQUIREMENTS.md`.

## Work

1. Audit declared observations against causal source use and measured
   gait/contact behavior.
2. Program the three bounded structural hypotheses into Research Lab V2.
3. Run the locked Lab and inspect protected gates, ordinary failures, source
   diffs, and review Runs.
4. Diagnose the accepted head and select Controller, RL, or design lane.
5. Add the Runtime-owned multi-rate stage contract and use it for one isolated
   estimator/planner/WBC Controller candidate.
6. Persist durable Harness rules and verification.

## Findings and decisions

- An Observation declared in the interface is not evidence that the Controller
  uses it causally.
- A periodic joint target can be visually active while reversing the intended
  support-foot direction inside one stance.
- Contact agreement needs phase-local evidence; an episode contact count cannot
  distinguish dragging swing feet from stable support.
- A cheap case may reject a candidate, but only the complete locked suite may
  keep or publish one.
- Host callback timing is deployability evidence, not deterministic behavior
  score. A real-time claim belongs to the target runtime.
- Stage due-ness is deterministic behavior identity; stage wall time is host
  evidence. The Runtime, not Controller floating-point time, owns the former.
- A shared actor can improve mean curriculum reward while destroying the worst
  command. Deterministic per-skill checkpoints and skill-isolated actors make
  that interference observable, but neither one creates a propulsive gait.
- Once multiple bounded Program rewrites and residual architectures produce
  only centimetre-scale closed loops, more residual authority is not the next
  structural hypothesis. The next Controller lane must first synthesize a
  feasible contact/footstep trajectory through trajectory optimization or MPC,
  then use imitation or residual RL for robustness.
- A strong executable teacher changes the learning question. Whole-episode
  residual PPO is retained only when it beats the teacher materially on fixed
  per-skill probes; otherwise step-zero restoration preserves the proven
  Controller and the remaining deficit is localized before another Training
  budget is spent.

## Progress log

- 2026-07-28: Opened from the phase-honest command diagnosis. Audited
  `run-7fa7309bdbb292f4`: mean forward velocity `0.02527 m/s`, mean absolute
  forward velocity `0.03709 m/s`, 60.9% four-foot and 38.9% three-foot
  contact, 61.7% planned-swing contact, and 0.32% planned-support loss after
  the first 0.5 seconds.
- 2026-07-28: Session `session-8767f29311a9c148` rejected the monotonic full
  sweep, velocity-feedback sweep, and contact-release sweep. The simplest
  candidate raised aggregate score but regressed protected progress severity
  from `1.0542` to `5.5358`; feedback variants worsened it further. Review
  Runs showed all planned swing feet remained loaded for 100% of swing, versus
  61.7% at the accepted head, localizing the failure to lost foot release
  rather than missing feedback gain.
- 2026-07-28: Session `session-79af6156cd28a533` rejected 0.01, 0.02, and
  0.03 rad contact/velocity support residuals. Protected severity worsened
  monotonically from `1.0542` to `1.3841`, `1.6753`, and `1.9279`; the largest
  residual also reopened atomic and tour progress gates. The readable
  Controller neighborhood is exhausted and the predeclared route switches to
  bounded residual RL.
- 2026-07-28: RL inception found that `missionReward` silently returned zero
  for Task v3 command schedules because they have no Mission phase id. Runtime
  now applies actor-authorized planar progress/tracking, yaw tracking, and stop
  stability to the same active command contract used by the Judge.
- 2026-07-28: Curriculum validation found that the eight-case command
  Benchmark still used the legacy v1 shape despite governing a complete
  standing/planar/yaw/stop/delay/disturbance suite. Upgraded it to a typed v2
  Mission Suite instead of bypassing the Training contract.
- 2026-07-28: Validation then exposed a second overconstraint: Training v2
  accepted only recovery-oriented Task v7/v8 as its mission entry. A Task v3
  schedule with at least three segments now qualifies as an integrated
  no-reset curriculum mission, so the real forward/reverse/lateral/yaw/stop
  tour no longer needs fake recovery phases.
- 2026-07-28: Mission Suite validation also incorrectly required every case to
  be a full Task v7/v8 Mission. Replaced that rule with capability-labelled
  cases plus at least one integrated no-reset Task, preserving the stronger
  atomic-axis + composite-tour evidence design.
- 2026-07-28: The first two residual Policy experiments were Program-equivalent
  for a causal Harness reason, not an optimization plateau. Their 32,768 and
  49,152-step Training Runs recorded zero active Policy steps in every
  curriculum entry. `rampSeconds` waited for a `modeDwellSeconds` field that
  `solo12-command-crawl` does not publish. Corrected the route to Runtime-owned
  `entryRampSeconds`, made all-zero residual authority abort before Policy
  publication, and added frozen-evaluation actor/applied-residual magnitude so
  gate exposure cannot be mistaken for physical intervention.
- 2026-07-28: The corrected 16,384-step actor earned a small protected-gate
  KEEP (`1.05419` to `1.04835`) with a real mean applied residual of about
  `0.00110` L2 in the delayed-tour review. Its Training ledger then showed
  every atomic curriculum entry at zero steps because the first 20-second tour
  consumed the whole finite budget. Kept the immutable evaluation witness,
  added a fail-closed zero-exposure contract, and raised the next bounded
  candidate to 49,152 transitions.
- 2026-07-28: The 49,152-transition candidate completed the integrated tour,
  completed forward, reverse, lateral, and yaw entries, and recorded nearly
  full actor exposure in every commanded atomic skill. Frozen tour evaluation
  applied a mean residual L2 of `0.00327` (maximum `0.00865`), but protected
  severity regressed from `1.04835` to `1.05069`; all three tour progress
  gates worsened and the candidate REVERTED. The bounded Controller/RL lane is
  exhausted. Development emphasis switches to `design-reassessment`.
- 2026-07-28: Design reassessment confirmed the compiled Solo12 geometry against
  the exact upstream source rather than inventing a morphology candidate. Added
  the opt-in `compiled-mujoco-v1` Program Controller contract across simulation,
  training, frozen Policy prior, reflex-search, and hardware-capture paths.
  `solo12-command-crawl` now derives link lengths, hip origins, mounts, and
  supported axes from its exact model. Run `run-d0d1f313737e75b4` reproduced the
  prior motion metrics exactly, showing that this was a plumbing correction and
  not an ungoverned behavior change.
- 2026-07-28: Locked Research session `session-95b0a7a6cdef14e3` tested a
  model-derived Cartesian body-twist crawl. It REVERTED with aggregate score
  `101.4230 -> 100.6443`, protected violations `3 -> 5`, and protected severity
  `1.0542 -> 6.4307`. The result rejects a trivial full-axis analytic IK rewrite
  and routes the next control budget toward contact estimation, force
  allocation, and whole-body/MPC structure rather than more gait amplitudes.
- 2026-07-28: Added a model-aware contact inverse-dynamics path using the exact
  generalized state, mass matrix, bias force, stance-site Jacobians, bounded
  friction-pyramid force projection, and floating-base dynamics. A 15% convex
  composition REVERTED. A 15% additive composition improved protected gates but
  REVERTED solely because forward joint jerk regressed from passing to failing.
- 2026-07-28: Atomic forward probes bounded the additive authority: 10%, 6%,
  and 5% still failed jerk; 4% passed with no fall, collision, saturation, or
  joint-jerk regression. Full Session `session-8c94a5136c8483a9` then kept 4%:
  score `101.42299 -> 101.73083`, violations `23 -> 22`, total severity
  `24.13696 -> 22.82338`, protected severity `1.05419 -> 0.73227`, and no gate
  reason. Revision `quadruped-r-1f5d25bc1c90` is the published lineage.
- 2026-07-28: The experiment exposed two Harness boundaries. Runtime now writes
  host-specific Controller timing to a non-Judge sidecar, and Research Review
  excludes that sidecar from immutable behavior identity. Research Lab V2 also
  supports locked reject-only screening cases: a screening regression stops
  the expensive suite, while a pass has zero promotion authority.
- 2026-07-28: Session `session-4a8a97d52ebba1dd` separated the authored-command
  inverse-dynamics torque from an otherwise identical measured-motion
  reference at 20% authority. Atomic forward improved progress `0.1901 ->
  0.2102`, efficiency `0.3570 -> 0.4142`, and jerk `5855.7 -> 5698.1`, but the
  no-reset tour lost forward, reverse, lateral, and yaw progress and REVERTED.
  The result proves atomic improvement is not transition-capability evidence.
- 2026-07-28: Session `session-ca41b886370b92a2` retained the accepted 4%
  support torque and added a -5% reaction-sign command delta. Aggregate score
  rose slightly, but protected progress severity regressed in nominal, delayed,
  and disturbed tours (`0.7323 -> 0.8285`), so it also REVERTED. Both signs of
  this local scalar decomposition are exhausted; the next behavior lane remains
  an explicit estimator/planner/multi-rate WBC or licensed upstream stack.
- 2026-07-28: Those failures also improved the Harness. The Controller Lab now
  screens `stand`, `forward`, then the current worst composite `tour`, and
  Research Lab executes screening cases in declared order with first-regression
  short-circuit. This preserves the cheap forward rejection for unsafe force
  blends while catching atomic-only improvements before the other five cases.
- 2026-07-29: Added the identity-bearing
  `deterministic-multi-rate-v1` Runtime contract. Runtime owns integer callback
  steps, calls due stages in manifest order over one read-only Observation
  snapshot, records deterministic cadence in trajectory telemetry, and keeps
  per-stage wall time in the non-Judge performance sidecar. The same wrapper is
  used by simulation, Training and frozen Program priors, reflex search, and
  Hardware Capture.
- 2026-07-29: Locked Session `session-7644cfd72503fa93` promoted the first real
  scheduled Solo12 stack: 1 kHz state refresh, 50 Hz command planner, 500 Hz
  contact/WBC solve, and a 1 kHz held-torque Action head. Score improved
  `101.73083 -> 101.77548`, total severity `22.82338 -> 22.62759`, and
  protected severity `0.73227 -> 0.68428` with no passing-gate regression.
  Revision `quadruped-r-e281dd11dd0f` is the published lineage.
- 2026-07-29: The lateral human-review witness measured Controller mean wall
  time `0.555 -> 0.290 ms`, p99 `0.694 -> 0.678 ms`, and development-host
  misses `1 -> 0`. The 500 Hz WBC itself still costs about `0.559 ms` mean;
  the gain comes from running it 2,000 rather than 4,000 times. This remains
  laptop diagnostic evidence, not target qualification.
- 2026-07-29: The current exact subject still fails with 22 violations and
  worst case `disturbed-tour`; command transition settling dominates and the
  multi-rate wrapper is not a capable-locomotion claim. Project Review
  `development-review-fc8847c3d464d2f8` records one of seven stages passing.
- 2026-07-29: Work Order inspection exposed under-protected Research
  definitions: the command Labs omitted applicable disturbance-standing and
  readable-locomotion suites. Both definitions now declare those regressions,
  and Work Orders fail closed with `REGRESSION_COVERAGE_REQUIRED` whenever an
  eligible lane omits another applicable Review Benchmark.
- 2026-07-29: Human inspection of a historical yaw-redirection replay exposed
  that visible leg activity did not explain the Task intent. The Run actually
  commanded positive yaw, negative yaw, then stop; it achieved only about 35%
  of the absolute commanded rotation while spending about 0.853 m of
  uncommanded planar root path. React Studio now states the phase contract
  above playback and separates target-directed response, root-path waste, and
  stop excursion. Historical Runs are reconstructed from frozen Task and
  trajectory only as labelled diagnostic evidence.
- 2026-07-29: The same inspection exposed local-state corruption: the full test
  suite published Studio snapshots into the real example cache and rewrote the
  human's stable `open.html` from the current multi-rate Research Review to an
  old Run. Studio and Workspace writers now honor isolated cache roots; Studio
  and CLI tests publish only into temporary directories and preserve the real
  current pointer bytes.
- 2026-07-29: Human review of Studio
  `studio-97f1b3acbb233e36` corrected the interpretation of the multi-rate
  KEEP. Against a 0.240 m lateral target, accepted Run
  `run-da012909d3748616` produced about 0.051 m of directed displacement over
  0.485 m of root path, while candidate Run `run-1ed263b5429c1c8f` produced
  about 0.053 m over 0.490 m. Their nearly overlapping fixed-world traces form
  repeated closed loops around one spot. The 2 mm delta is reproducible but
  immaterial: both subjects remain failed locomotion and the scheduled stack
  has not changed the underlying periodic oscillation.
- 2026-07-29: This correction is now a general Harness rule rather than a
  locomotion exception. Absolute Task outcome and engineering materiality
  precede relative delta, and an Agent must open and record a complete
  human-facing evidence witness before KEEP, promotion, or a success report.
  Executable materiality and inspection records remain open requirements in
  `HARNESS_REQUIREMENTS.md`.
- 2026-07-29: Training v2 gained deterministic `curriculum-suite` checkpoint
  selection. Step 0 is an executable zero-residual Program Policy; every
  learned checkpoint is evaluated on seven fixed curriculum/Scenario probes
  and ranked by absolute survival, worst/mean task progress, path efficiency,
  cross-track error, tilt, stop excursion, and motion quality. Selected model
  and normalizer state are restored together. Policy
  `solo12-command-residual-9aaeb4d3a6cf57de` selected step 0 after a shared
  actor increased mean progress but repeatedly regressed the worst command.
- 2026-07-29: A second bounded experiment isolated forward, reverse, lateral,
  and yaw residual actors with analytic continuous command routing and a shared
  critic. Session `session-cf715b139dd69ff8`, Experiment
  `001-fef465e13e39`, trained 393,216 steps and published immutable Policy
  `solo12-command-residual-d98743bffdc521a2` with seven complete checkpoint
  weight/normalizer/evaluation bundles. Unlike the shared actor, it remained
  stable: at step 327,680 minimum task progress rose from `0.1651` to `0.1927`
  and mean progress from `0.1900` to `0.2118`. It still regressed maximum
  cross-track and body tilt and never produced a Program-safe checkpoint, so
  Runtime restored step 0 and the locked Judge REVERTED.
- 2026-07-29: Complete 0.25x inspection of Studio
  `studio-7eb84d978bfd277f` found no browser errors and confirmed the absolute
  failure. In the selected lateral witness, accepted/current Policy produced
  `0.045 m` toward a `0.240 m` target over `0.494 m` of root path; the
  Program-equivalent candidate produced `0.053 m` over `0.490 m`. Both
  fixed-world traces are dense closed loops around one spot. The MoE result is
  evidence that skill isolation reduces destructive interference, not evidence
  of locomotion.
- 2026-07-29: Residual-PPO authority escalation is closed for this development
  slice. The next bounded lane is a contact-feasible footstep/body trajectory
  teacher—preferably trajectory optimization or short-horizon MPC—followed by
  imitation/residual learning and the same absolute Judge plus Studio gate.
- 2026-07-29: The contact-feasible teacher lane succeeded. A continuous
  diagonal-trot landing envelope first produced real translation, then a 25 ms
  local foot-contact response and deterministic 50 Hz low-pass estimator
  removed the impact and degraded-observation regressions. Session
  `session-b7be8cb26e5f4e3e`, Experiment `001-ff8f6f1501b9`, improved the
  locked score `101.7755 -> 120.4869`, reduced primary violations `22 -> 0`
  and protected violations `3 -> 0`, and promoted Revision
  `quadruped-r-7f65d9fd6240`.
- 2026-07-29: The promoted Controller achieved `0.4045 m` forward displacement
  with `0.8427` progress ratio and `0.9068` directed efficiency. Reverse,
  lateral, yaw, nominal/delayed/disturbed tours, degraded walking, lateral
  push walking, and all eight standing cases passed. Complete Studio
  `studio-9156d8f1439e56d4` inspection showed a stable four-foot start,
  readable diagonal exchange, material fixed-world travel, and no browser
  warnings or errors.
- 2026-07-29: A deliberately falsifiable hybrid residual lane then trained
  131,072 PPO steps over locomotion tours and seven standing-push conditions.
  Every learned checkpoint remained fall-free but failed the predeclared
  material improvement rule; the selected checkpoint was step zero. Research
  Session `session-1ee81a6a461f10a6`, Experiment `001-66c6ce37b7a3`,
  therefore REVERTED at `120.4869 -> 120.4869` with zero gate regressions.
  This closes generic low-authority whole-suite PPO for the current slice and
  routes future learning to state-triggered recovery, contact-timing
  correction, or design/control co-optimization.
- 2026-07-29: The first localized recovery lane activated a `0.60 Nm` residual
  only while Runtime reported the authored standing recovery target
  unsatisfied. It trained 131,072 steps over paired lateral impacts plus five
  generalization pushes. Step 98,304 materially lowered worst lateral tilt
  `0.0769 -> 0.0707 rad`, but increased mean velocity error, average tilt,
  non-commanded yaw, and motion-quality cost. Session
  `session-7f97b663589fc198` therefore restored step zero and REVERTED at
  `84.6703 -> 84.6703`.
- 2026-07-29: A second 131,072-step lane restricted direct authority to the
  four hip-abduction actuators and enforced an exact lateral-reflection
  consistency loss across state, contact, command, and Action. It did not
  preserve the earlier tilt gain and still produced yaw, proving that a simple
  joint subset does not encode the required net-force/net-moment constraints.
  Session `session-158fe32f95dd7749` also restored step zero and REVERTED.
- 2026-07-29: Direct torque-residual PPO is closed for this disturbance slice.
  The next learned interface must propose a low-dimensional contact-force or
  WBC target correction; the analytic allocator must enforce paired force,
  zero non-commanded yaw moment, torque limits, and immediate hand-back after
  recovery. Harness support added `bounded-skills` Training and task-semantic
  step-zero selection so the experiment no longer needs a fake Mission and a
  balance improvement is not judged by nonexistent locomotion progress.
- 2026-07-29: Three global WBC tilt-gain candidates and three nonlinear
  roll/pitch target candidates were all REVERTED. Their best peak-tilt change
  was below `0.0001 rad`; fixed `0.08` inverse-dynamics authority diluted the
  recovery target. A state-triggered authority scheduler then tested analytic
  WBC blends of `0.25`, `0.40`, and `0.60`. It reduced lateral recovery time
  from `0.260 s` to as little as `0.254 s` and excursion from `0.04134 m` to
  `0.04071 m`, but monotonically worsened peak tilt from `0.07687 rad` to
  `0.08629 rad`; all three were correctly REVERTED. The control surface is now
  physically consequential, but the remaining problem is phase/prediction,
  not more gain or authority. The next bounded lane should correct contact
  timing or desired centroidal momentum before peak roll, with the accepted
  controller retained as the zero-output policy.
- 2026-07-29: Force-path ablation showed the adverse peak came from increasing
  the accepted additive inverse-dynamics branch itself, not from the new
  reflex target. With zero added acceleration, scheduling the branch from
  `0.08 -> 0.25` worsened lateral peak tilt to `0.08005 rad`; scheduling it to
  zero reduced the peak to `0.07580 rad`. The standing Objective previously
  exposed peak tilt only as a loose `0.45 rad` gate, so Runtime/Core gained a
  continuous `peakTilt` score term and all three affected Benchmarks were
  explicitly re-locked.
- 2026-07-29: Governed Session `session-6970c0d2c17597bf` tested recovery-time
  inverse-dynamics blends `0`, `0.02`, and `0.04`. Full suppression KEPT at
  `81.01376 -> 81.04225`, generated Revision
  `quadruped-r-6ff4a6a03ee2`, lowered symmetric peak tilt about
  `0.07687 -> 0.07580 rad`, and reduced peak actuator demand
  `1.3327 -> 1.3227`; the `0.02` and `0.04` variants REVERTED. All primary and
  protected gate counts remained zero. Exact Studio
  `studio-192694559edaa8b9` inspection at push onset and peak showed supported,
  visually consistent recovery with no browser warnings or errors.
- 2026-07-29: Fixed-world time-series inspection localized the next causal
  window: lateral velocity crossed `0.01 m/s` at `0.802 s`, roll rate crossed
  `0.05 rad/s` at `0.809 s`, and peak tilt arrived near `0.994 s`. Added a
  zero-default, stand-only body-frame support-foot placement term with bounded
  plant-derived IK targets and exact velocity/activation/shift telemetry.
  Zero gain reproduced the accepted left-push metrics exactly.
- 2026-07-29: Governed Session `session-28528bc40a90a1e9` established the
  physical sign. A `+0.04 s` same-direction target shift KEPT, while `-0.04 s`
  failed the left-push screen on stable time, dwell, and score. Larger scalar
  gains exposed axis coupling: `+0.16 s` improved forward/backward recovery
  and aggregate score but raised lateral first-peak tilt. The result rejected
  one scalar as a complete capture policy.
- 2026-07-29: Axis-aware Session `session-cb35846c40f93206` held the accepted
  sagittal horizon at `0.16 s` and swept lateral scale. Scales `0`, `0.25`, and
  `0.50` successively KEPT; `0.75` REVERTED. The final `0.50` Controller
  improved aggregate disturbance score `81.1630 -> 81.4566` with no primary or
  protected violations. Symmetric lateral peak tilt improved from about
  `0.07580 -> 0.06933 rad`, stable recovery from `0.261 -> 0.197 s`, and
  maximum excursion from `0.04140 -> 0.03275 m`; front/back push recovery
  remained about `0.019 s`. Revision `quadruped-r-67d8e4ed8c5d` is the
  published lineage.
- 2026-07-29: Final immutable Runs `run-49b885a15b266716` and
  `run-1565777b6cb8dc22` were opened in synchronized Studio
  `studio-04276fdc1fbb84a2`. The complete 181-display-frame/3000-source-state
  replay reached 3.0 s; onset and peak poses rendered correctly, fixed-world
  evidence showed root path `0.099 -> 0.060 m`, and the browser console had no
  warnings or errors. The work exposed and repaired proposal-less CRASH
  repetition and incomplete Revision executable source closure; live Research
  progress and external-command cwd discovery remain explicit open needs.
- 2026-07-29: Added the typed
  `program-controller-parameter-residual` learning surface. The first Solo12
  contract exposes only
  `capture-sagittal-gain-delta-seconds` in `[-0.08, 0.04] s` and
  `capture-lateral-scale-delta` in `[-0.5, 0.5]`; zero actor output is exactly
  the accepted Program before capture placement, IK, WBC, and actuator
  clipping.
- 2026-07-29: Training `training-fcd574ea8e9d2dcb` spent 32,768 transitions
  and correctly selected step zero. It exposed that recovery reward had
  hard-coded Program mode `recovery` while this disturbance Controller
  intentionally remains in `stand`. Added typed
  `recoveryReward.allowedProgramModes` and explicitly authorized `stand`.
- 2026-07-29: Corrected run `training-579bda097e751e86` spent 65,536
  transitions and again selected step zero. A third run shortened only the
  Training Task horizon from 3.0 to 1.5 s, leaving the full locked Judge
  unchanged, so the same 131,072 transitions covered 87 complete push
  episodes rather than 21.
- 2026-07-29: Final Training `training-2e23953440ba729e` retained nine
  deterministic checkpoints. Its final 131,072-step weight reduced worst
  short-probe tilt from `0.069330` to `0.067993 rad` (about 1.9%) while
  preserving the probe gates, but the gain was below the predeclared
  `0.005 rad` material threshold and mean root path was slightly worse.
  Selection restored step zero; Policy
  `solo12-capture-parameter-f06bbc7e18e6fe8d` therefore records a useful
  learning signal, not a promoted control result.
- 2026-07-29: Frozen step-zero Run `run-efc4f1ebf4613dc6` reproduced the full
  3 s hand Program exactly: peak tilt `0.069330 rad`, recovery `0.197 s`,
  maximum displacement `0.032749 m`, zero actor mean, and zero applied
  residual. Its Policy wrapper now forwards the serialized Program prior's
  1 kHz estimator, 50 Hz planner, and 500 Hz WBC schedule timing.
- 2026-07-29: The locked hand Controller remains champion. Disturbance Judge
  passed all 8 cases at aggregate `81.456599`; command foundation passed all
  8 at `120.491488`; readable locomotion passed all 4 at `103.283609`.
  The RL lane is `REVERT`: preserve the low-dimensional interface, but spend
  the next learning budget only after defining a richer predictive state or a
  directly replayable checkpoint hypothesis.
- 2026-07-29: Three capture-parameter Trainings each ran for roughly
  154–176 seconds with no live outer output. Runtime and CLI now stream bounded
  machine-readable Training start/rollout/checkpoint/complete events, and
  locked evaluation streams subject plus per-case progress. A real 1,024-step
  Training showed all events live while keeping the final stdout protocol JSON
  intact.
- 2026-07-29: Checkpoint operability closed the remaining diagnostic gap.
  `--checkpoint-steps 131072` now verifies and executes the final model,
  normalizer, and evaluation without copying bytes or changing the published
  Policy head. Full 3 s left-push Run `run-e7805e9d0c617552` reduced peak tilt
  `0.069330 -> 0.067993 rad`, but recovery slowed `0.197 -> 0.201 s`, maximum
  excursion increased `0.032749 -> 0.033179 m`, and root path increased
  `0.059689 -> 0.060656 m`. The complete eight-case Judge improved only
  `81.456599 -> 81.490729`, with small regressions outside lateral pushes; the
  materiality decision remains REVERT.
- 2026-07-29: Synchronized Studio `studio-774dabb504b0d2f3` compared the exact
  step-zero and 131,072-step Runs over 181 display frames / 3000 source states.
  Push onset, recovery, and final stance were visually almost indistinguishable;
  fixed-world traces nearly overlapped and confirmed the learned subject spent
  slightly more uncommanded path. The browser console had no warnings or
  errors. Studio now labels diagnostic checkpoint Runs explicitly so a human
  can tell which Training iteration is being viewed.
