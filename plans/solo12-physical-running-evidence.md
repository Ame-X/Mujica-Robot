# Solo12 physical running evidence

Status: active

## Outcome

Mujica distinguishes a grounded fast trot from an airborne running trot using
measured foot-contact evidence, displays that distinction in Studio, and only
allows the Solo12 capability to claim running after the complete no-reset speed
Mission passes an opt-in physical-flight gate.

## Context

The accepted robust-speed Run reaches about `0.24–0.27 m/s`, responds to a
physical shove, resumes, decelerates, and stops. Direct trajectory inspection
found zero all-feet-airborne samples across `4,251` high-speed states. The
dominant contact patterns are alternating diagonal pairs, so the honest current
classification is a grounded fast trot. Controller telemetry currently calls
the regime `fast-trot`, but no Runtime or Judge evidence prevents that label
from being mistaken for physical running.

## Development emphasis

`behavior-heavy` at the 50 Hz contact/landing-planner boundary. Bounded
`design-reassessment` found ample friction- and torque-constrained authority,
while boolean contact selection, post-reflex torque differencing, weighted
low-rank allocation, a coherent instantaneous solve, and a teacher-anchored
500 Hz torque residual all failed under locked evidence. The last route also
showed why: the accepted teacher already consumes the complete per-step slew
budget during recovery, so reserving even `20%` of that fastest Action path
starves the teacher before a small residual can help.

Keep morphology, actuator limits, the exact zero-residual teacher, and Runtime
phase authority fixed. The next Controller intervention belongs above torque:
a finite-horizon, measured-contact landing/reference planner should coordinate
impact recovery, continued running, and the later flight-to-ground braking
handoff without a fixed foot offset or another 1 kHz correction. Exit this lane
only if the lateral Case keeps two `>=15 ms` flight intervals, recovers below
`1.6 s`, settles every enforced planar transition within `1.5 s`, and the
loaded/slippery Cases preserve their protected gates. Switch back to
`design-reassessment` if no bounded contact/reference plan can realize those
outcomes without height/tilt loss. Do not spend RL budget before the readable
Program passes the full Mission.

## Scope

- Derive per-command-phase physical support, diagonal support, and airborne
  evidence from measured foot forces.
- Add opt-in Objective/Judge gates for high-speed airborne phases.
- Show support count and flight state alongside command/response evidence in
  Studio.
- Re-baseline the three robust-speed Mission cases under the new evidence.
- Attempt one bounded fast-trot-to-airborne-running Controller intervention.
- Preserve start, disturbance recovery/resumption, deceleration, final stop,
  and all declared regressions.

## Acceptance

- A current grounded fast-trot Run reports zero airborne high-speed phases and
  cannot satisfy an enabled physical-running gate.
- Studio makes the current support count and flight state visible on the same
  causal clock as command and measured speed.
- The gate is bound by Evaluator source identity and covered by Runtime, Judge,
  and Studio tests.
- A running claim requires repeatable nontrivial flight in the high-speed
  phases of every required robust-speed case, not a Controller regime string.
- Any accepted Controller/Policy still passes the complete no-reset Mission,
  including shove recovery, resumption, braking, and stable stopping.

## Work

1. Add per-phase support/airborne witnesses and aggregate peak-speed evidence.
2. Add optional physical-running Objective gates and Judge diagnostics.
3. Project the evidence into Studio and add tests.
4. Relock and baseline the three robust-speed cases.
5. Run one bounded gait-schedule intervention and route the result honestly.

## Findings and decisions

- A diagonal two-foot contact pattern is evidence of trot organization, not
  evidence of physical running.
- For this capability slice, `airborne running trot` means at least one
  nontrivial contiguous all-feet-airborne interval during a highest-commanded
  speed phase. This is a project claim contract, not a universal taxonomy of
  every possible animal or robot gait.
- Controller telemetry is diagnostic. Promotion authority comes from measured
  contact forces and the locked Objective.
- The accepted Controller remains the grounded fast-trot baseline. Its three
  robust-speed cases pass launch, shove recovery, resumption, braking, stop,
  and legacy regressions, but fail exactly the two new physical-running gates
  in every case.
- Shortening duty factor alone did not produce flight and regressed slippery
  yaw and motion quality. A second smooth late-stance launch experiment did
  produce flight in both high-speed phases of all three cases, proving the
  current embodiment can leave the ground, but only for `4–8 ms` minimum
  (`10–13 ms` maximum) rather than the required `15 ms`.
- The flight-producing candidate retained about `0.267–0.272 m/s`, bounded
  contact force, recovery, braking, and stop drift, but regressed yaw settling,
  jerk, and action slew. The locked Judge correctly returned `REVERT`.
- The next behavior route is a longer double-swing window with a smoother
  C2-continuous launch profile. That experiment was also reverted: nominal
  lateral-impact flight reached `12–15 ms`, but the loaded case fell to
  `4–7 ms`, the slippery case lost one of its two required flight phases, and
  yaw settling regressed to `2.725–3.0 s`. A lower duty factor therefore does
  not by itself produce a transferable running capability.
- The next behavior slice is a unified locomotion governor rather than another
  isolated launch scalar. Acceleration, cruise, ordinary deceleration, braking,
  impact stabilization, and the walk/run contact transition must share one
  continuous target and one bounded contact-aware correction surface.
- The unified-governor series validated that structure. An abrupt transition
  could create nominal flight but regressed yaw/jerk/slew; a rate-limited
  transition was smooth but entered too late. Establishing flight authority
  continuously from `0.18` to `0.23 m/s` preserved nominal yaw, jerk, and
  action-slew gates and produced flight in both peak-speed phases.
- The best readable candidate missed only the duration gate: its two nominal
  phases measured `14 ms` and `15–16 ms` against the `15 ms` minimum.
  Increasing launch extension by `0.25 mm` and widening the scheduled
  double-swing window by about `2.5 ms` did not change the shorter measured
  interval. Broad handwritten scalar search is now falsified; the next
  behavior step is one typed low-dimensional contact-timing residual.
- Research Lab screening now supports
  `reject-on-gate-regression-or-protected-failure`. It stops a candidate that
  merely reduces a protected violation without passing it, preventing
  near-misses from consuming every transfer and regression case.
- Training reward may now carry an authored high-speed threshold and use
  measured all-feet-airborne state, multiplied by upright and
  velocity-tracking quality. A focused Skill can provide denser exposure while
  the complete Mission remains the promotion authority.
- Deterministic curriculum checkpoints now project physical-running evidence
  from Task phases that declare `airborne-running-trot`. Worst-case airborne
  phase count and duration rank before ordinary task progress, and Program-safe
  selection rejects a model that walks farther while flying less.
- A bounded `50 Hz` Policy over duty factor and launch extension was tested
  with the Program/WBC/safety loop retained at `1 kHz`. After `65,536`
  transitions, no checkpoint improved worst-case physical-running evidence;
  the selector restored zero residual and strict screening reverted the
  nominal `14/15 ms` near-miss. This two-scalar learned surface is falsified.
- Runtime motion quality is now attributed to authored Mission phases and to
  exact DoF/Action/foot channels. Launch, fast approach, impact, resume, and
  deceleration can be diagnosed independently without weakening the
  whole-episode release gates.
- Knee channels dominated launch/resume jerk. The strongest readable
  knee-selective candidate passed loaded-impact flight (`19/19 ms`), quality,
  yaw, recovery, braking, and stop, and passed lateral-impact flight
  (`18–27 ms`) and quality. Lateral deceleration remained just outside the
  terminal planar bound (`0.0532` versus `0.05 m/s`), so strict screening kept
  it non-promoted.
- Follow-up mechanisms bracketed that boundary. Lateral foot capture, rate
  limiting, velocity-layer capture, sagittal gain, and braking engagement all
  regressed a loaded protected gate before closing lateral deceleration. The
  next slice is structural state-dependent phase/touchdown/capture control,
  not another scalar sweep.
- A four-parameter residual over launch stance fraction, landing clearance,
  sagittal capture, and lateral capture established a useful but non-promoted
  intermediate capability. Its `65,536` checkpoint passed both physical-flight
  phases in all three deterministic Training Mission cases with worst duration
  `16 ms`, reduced worst transition terminal planar error to `0.0279 m/s`, and
  raised worst task progress to `0.8827`. The selector still rejected it for
  directed-path regression plus worst-case joint jerk `7,744.6 rad/s³` and
  mean Action slew `10.870/s`.
- Held-out Judge execution confirmed partial transfer rather than a Training
  measurement bug. Lateral impact passed flight at `18 ms`, but loaded and
  slippery minimum durations were `14 ms` and `10 ms`. Loaded/slippery mean
  joint jerk was `8,096/7,823 rad/s³`, mean Action slew was
  `10.415/10.951 s⁻¹`, and loaded planar settling reached `2.119 s`.
  Terminal transition errors remained bounded at `0.026/0.048/0.033 m/s`.
  A channel peak is not the authored mean-slew gate; separate Training and
  Judge seeds explain the smaller held-out differences.
- Mujica can now continue from an exact immutable diagnostic checkpoint without
  granting it promotion authority. The child Training binds the checkpoint
  model, normalizer, evaluation bytes, and parent identity; may explicitly use
  the parent Policy's vendored Program prior when project source has moved; and
  includes the imported checkpoint as a gate-aware step-zero baseline under a
  frozen-normalizer reverse-KL trust region. Warm-start anchor sampling and
  step-zero selection reuse one deterministic probe.
- Source audit found that the current Controller accepts and declares
  `flightDutyFactor = 0.42` but later hard-clips the applied trajectory duty
  factor to at least `0.50`. The configured physical-running schedule is
  therefore unreachable. Removing only that hidden floor passed the nominal
  physical-flight gates but regressed transition and settling gates, so the
  candidate was correctly reverted. The next control mechanism needs a
  state-dependent contact transition, not another inert duty-factor search.
- Bounded visual replay must preserve short semantic witnesses. The first
  600-frame projection skipped an entire measured `18 ms` flight interval;
  semantic display sampling now retains its exact source rows without
  increasing the frame ceiling or changing Judge authority.

## Progress log

- `2026-07-30`: audited Run `run-c749f5791069a013`. Across `4,251`
  high-speed samples, all-feet-airborne count was zero; alternating diagonal
  pairs dominated contact. Reclassified the evidence as grounded fast trot.
- `2026-07-30`: Runtime, Objective, Judge, and Studio now share measured
  per-phase support/flight evidence. Re-baselining produced six explicit
  running violations: two gates in each of three robust-speed cases.
- `2026-07-30`: duty-factor experiment
  `session-65b896ea0c3d5e6d/001-b8e9bbd049ba` was reverted after producing
  occasional single support but no all-feet-airborne interval.
- `2026-07-30`: the first launch-profile attempt
  `session-f6d4b5b2b1e0d108/001-adbd3c2e673a` crashed on an undefined local and
  failed closed without producing behavior evidence.
- `2026-07-30`: smooth `6 mm` late-stance launch experiment
  `session-b71b1546948591e3/001-a43938f23c12` produced physical flight in all
  six high-speed phase witnesses and reduced protected violations from six to
  three, but missed the `15 ms` duration threshold and regressed yaw/jerk/slew,
  so it was reverted. Candidate Run `run-3dbfe69d995a5370` remains inspectable
  beside accepted Run `run-b59806f0fb47ee6a`.
- `2026-07-30`: C2-continuous `5 mm`, duty-factor `0.42` experiment
  `session-970b7cac39dbcd0a/001-7f468915ecb2` was reverted. It produced two
  flight phases in the nominal and loaded cases but only one on slippery
  ground; minimum phase flight was `12 ms`, `4 ms`, and `0 ms` respectively.
  Protected running severity improved, but yaw settling and three
  locomotion-envelope contact-force gates regressed, so the accepted grounded
  fast-trot Controller remained unchanged.
- `2026-07-30`: unified governor
  `session-5589e66dcb749a7c/001-e778317714d1` improved transfer but retained
  three protected running failures and regressed yaw/jerk/slew.
- `2026-07-30`: force-balanced governor
  `session-069b5328df6479a3/001-44030630200f` passed both nominal flight gates
  with `19–33 ms` intervals and passed yaw, but failed joint-jerk and
  action-slew gates. The smoothed successor
  `session-bc29f2f727dfaaf0/001-28cf309e7f54` recovered nominal quality but
  produced flight in only one phase.
- `2026-07-30`: phase-anticipating governor
  `session-7abc026762ed86c5/001-0f1bf51162a1` passed nominal yaw, jerk, and
  action-slew gates and reduced the protected deficit to one `1 ms` flight
  duration miss. Launch-margin and scheduled-window confirmations
  `session-d4e1d3ede98c3790/001-fcf168276030` and
  `session-54b646c55048986e/001-4b18f9ed683f` left that `14 ms` minimum
  unchanged and were honestly reverted by strict screening.
- `2026-07-30`: the first contact-parameter Policy
  `session-a1c7515e44a890da/001-e9d26359e123` froze a learned checkpoint but
  crashed before Judge because the candidate Controller omitted the frozen
  `50 Hz` actor cadence. Runtime failed closed instead of silently evaluating
  another deployment contract.
- `2026-07-30`: Training Run `training-70a310d84e9aae70` evaluated step `0`
  and four learned checkpoints with physical-running-aware ranking. All
  learned checkpoints retained only one of two required phases in the worst
  Mission case, with worst duration `0 ms`; step `0` remained best. Research
  experiment `session-0698f41264342ff4/001-13b7678bcdc7` restored zero
  residual and was reverted by strict nominal screening at `14/15 ms`.
- `2026-07-30`: current Review `development-review-0a2445befc1a1413`
  reports the six accepted-baseline running violations. Work Order
  `development-work-order-d2834f6bfe2b589a` is `READY` and routes them into
  `solo12-airborne-running` while protecting command foundation, disturbance
  standing, locomotion envelope, readable locomotion, and walk-push-resume.
- `2026-07-30`: typecheck, `130/130` TypeScript tests, `112/112` Python
  Runtime tests, project validation, Studio browser acceptance, and
  `git diff --check` pass.
- `2026-07-30`: Runtime phase attribution isolated knee-dominant jerk. Research
  experiment `session-3b58b488ec47daf1/001-b1f570d99aad` established the
  strongest readable non-promoted reference: loaded flight `19/19 ms`,
  lateral flight `18–27 ms`, with only lateral deceleration terminal tracking
  remaining outside its protected gate.
- `2026-07-30`: eleven strict-screened follow-up sessions falsified direct
  lateral-foot, rate-limited, velocity-layer, sagittal-gain, and
  braking-engagement variants without changing the accepted Controller.
- `2026-07-30`: state-dependent residual session
  `session-71cb2ceba6c62f9b`, Training Run
  `training-532c8fcf07db8444`, preserved immutable Policy
  `solo12-airborne-contact-parameter-7bb372ac621ff347` and restored step `0`.
  Diagnostic checkpoint `65,536` acquired transferable flight and
  deceleration but failed protected path/quality boundaries.
- `2026-07-30`: exact held-out diagnostic Runs
  `run-eec509587dfd5590`, `run-bf61b843fe49214c`, and
  `run-d5523ee40e9ec366` scored a weighted `106.2234`. They preserved bounded
  terminal transition tracking but failed loaded/slippery running quality and
  duration, so no promotion was attempted.
- `2026-07-30`: added diagnostic-checkpoint continuation, frozen-parent Program
  reuse, step-zero warm-start safety selection, and shared anchor/probe
  execution. Quality-focused child Training
  `solo12-airborne-contact-quality-finetune` started from exact checkpoint
  `65,536` with no change to the accepted project Controller.
- `2026-07-30`: quality child Training Run
  `training-0733c6a7ca10222c` stayed within its reverse-KL bound but restored
  the imported step-zero checkpoint; its four parameters did not own the
  missing joint/action smoothness. A global final-action slew cap caused
  falls. A high-speed-only `14 / s` projection survived all three held-out
  Missions (`run-b3a5c36cb8c9e37b`, `run-f51fcdc4fdee771a`,
  `run-00ef7c571894b2c4`) but lowered weighted score to `105.4833`, worsened
  loaded whole-episode slew from `10.41` to `10.72 / s`, and reduced
  flight/path evidence. The failed projection surface was removed. Next work
  moves upstream to a continuous jerk-bounded reference/contact generator
  above analytic WBC/actuator constraints, with one complete Mission vector.
- `2026-07-30`: the frozen analytic prior was recombined with the current
  continuous minimum-jerk reference as the separate
  `solo12-running-analytic` candidate. Telemetry exposed an axis/frame bug:
  world-forward speed was estimated with anisotropic body-axis maxima after
  impact-induced yaw. Replacing that estimate with a rotation-invariant planar
  norm and adding an explicit heading hold improved the loaded case from an
  unsettled `3 s` response to `1.329 s` planar settling, reduced cross-track
  from `0.133 m` to `0.025 m`, and retained `0.68–0.85 s` physical recovery
  across all three cases.
- `2026-07-30`: the corrected candidate still failed strict promotion:
  lateral produced both flight phases but its shortest interval was `13 ms`;
  loaded and slippery produced one of two required phases with `8 ms` and
  `5 ms` maxima. A stronger `9.5 mm` launch created flight in all six phase
  witnesses (`9–21 ms`) but regressed loaded yaw/settling and lateral tilt. A
  measured-contact release assist improved some stability scores but reduced
  transferable flight and was removed. The accepted grounded Controller
  remains unchanged; the next residual must own pair-symmetric release and
  post-impact heading/contact state rather than another global launch scalar.
- `2026-07-31`: governed source-wiring Session
  `session-f580ae883531a87f/001-9ff77e4c2706` changed only the hidden duty-factor
  floor. Screening Run `run-a2a8bcb837919635` eliminated the two protected
  physical-running failures but regressed transition-terminal planar,
  planar-settling-time, and unsettled-planar gates, so the accepted
  `run-34dde5aa1f850098` remained current. Research Review
  `731d65dda193c3befc95f7a43e714b4d8628fb16462518d2951d35c54911aa33`
  preserves the exact non-promoting A/B witness.
- `2026-07-31`: Studio `studio-83c54b7b0d23612f` regenerated that witness with
  semantic display sampling. Both replays contain 600 frames; accepted replay
  `replay-f7943aeb94d90634` preserved 95 semantic frames and candidate replay
  `replay-96082541997effba` preserved 110, with zero drops. Browser inspection
  selected the exact `5.508 s` candidate flight row, matched the measured
  `[0.0, 0.950, 0.0, 0.0] N` foot-force vector, and found no warnings or
  errors.
- `2026-07-31`: Scenario v3 replaced the misleading fixed-clock
  “support-phase” push with a bounded measured-support trigger. The relocked
  accepted suite preserves the original `6.250 s` impact in all four Cases
  with two or three measured support feet and `16.36–22.79 N` total positive
  force. Timeout is fail-closed and the exact force/dwell witness is immutable
  Run evidence.
- `2026-07-31`: corrected-lock research Session
  `session-417caa2f0e7a7d78/001-d29bbf72da12` decisively reverted the unchanged
  `0.40` candidate. Candidate Run `run-66f8a7106a0c8959` received its push at
  `6.312 s` after two feet held `28.129 N` for `10 ms`, yet scored `40.311`,
  timed out recovery, and accumulated eighteen violations. Telemetry isolated
  pre-impact yaw oscillation plus a new-onset-only touchdown latch that kept
  flight mode applied until `6.425 s` despite already measured support.
- `2026-07-31`: Studio `studio-af712e447924e316` compared accepted Run
  `run-7c04a2ec966ba0c5` with that exact screened candidate. A complete 2×
  playback, the `6.31 s` trigger, the `8.41 s` recovery deadline, and the
  `18.91 s` terminal frame were inspected. Both robots remained upright and
  eventually stood; the candidate visibly spent its motion on lateral/yaw
  wandering rather than directed progress (`48.1%` directed path and
  `5.8×` path/net). The browser console contained no warnings or errors.
- `2026-07-31`: Scenario v3 identity migration relocked all 28 checked-in
  Benchmarks, regenerated current quadruped/hexapod Reviews and the Solo12 Work
  Order, exported deployment-current dry-run Bundles
  `hardware-afebf03e7eb8fa3f` and `hardware-34fecb30b5c0c1ba`, and rebound
  Capture Plans plus protocol evidence. Full regression passed: `134/134`
  TypeScript tests, `126/126` Python tests, typecheck, and protocol
  verification.
- `2026-07-31`: measured-support grounding takeover Session
  `session-a37e23eabc954ca8/001-6cccbbed0ce5` was decisively reverted. It moved
  the applied grounded transition from `6.425 s` to `6.335 s`, but candidate
  Run `run-0f2457047808c6d4` scored `-88.715`, reached `π rad` tilt, and ended
  inverted. Studio `studio-e4ce2c9aa3d3c781` confirmed the full tumble with a
  clean console. Existing support is load evidence, not sufficient
  contact-schedule transition evidence; the new-contact edge also synchronized
  phase. The next isolated mechanism is flight-authority-scaled yaw damping.
- `2026-07-31`: direct flight-authority yaw-damping Session
  `session-bfb553b3593e914f/001-c507537a43c2` was reverted. Candidate Run
  `run-9c9b7fcda726e247` improved to score `69.454` and `0.770` signed
  progress, but erased qualifying flight, timed out recovery, and regressed
  fifteen gates. The existing yaw command changes both foot trajectory and WBC
  force target; its support trigger moved from `6.312 s` to `6.282 s`.
  Studio `studio-1246cbb9f603cc1a` showed an upright terminal pose and clean
  console. Next work routes damping only to the WBC yaw target.
- `2026-07-31`: WBC-only yaw Session
  `session-f02414bab9fe8652/001-d51d3eab4673` preserved `32–36 ms` flight
  windows, kept the trigger near the original phase at `6.301 s`, and improved
  signed progress to `0.649`. The `0.30 s` gain nevertheless doubled lateral
  drift, extended stable recovery to `5.588 s`, and failed eighteen gates, so
  it was reverted. Studio `studio-4516419e1753769a` showed an upright terminal
  pose and clean console. One evidence-based half-gain bracket follows.
- `2026-07-31`: the isolated WBC half-gain bracket
  `session-5d026b7eb28341ab/001-ae3314fae8af` was also reverted. Candidate Run
  `run-b09b87392ca542ab` preserved two fast-approach airborne intervals and
  triggered on the same FR/RL diagonal pair only `3 ms` earlier than the
  `0.30 s` candidate, but scored `-92.881`, failed twenty-four gates, and ended
  inverted. Full Studio `studio-588a96719f61e7cd` showed a comparable upright
  impact pose, a near-sideways pose at the `8.399 s` recovery deadline, and an
  inverted terminal pose; the console was clean. Scalar yaw-gain tuning is
  exhausted. The next experiment must allocate incremental yaw moment in the
  contact-force null space of net force and roll/pitch moment, with uniform
  feasibility scaling and explicit protected-residual telemetry.
- `2026-07-31`: the first contact-nullspace allocator
  `session-68b0c38a8f0664c2/001-1e73a00948dc` was reverted and classified as
  an invalid mechanism probe. Candidate Run `run-3969b035b0dcc7f8` leaked
  `5.46e-3 N` net-force and `2.20e-3 Nm` roll/pitch residual through an
  ill-conditioned normal-equation pseudoinverse, shifted the push trigger to
  `6.279 s`, scored `-104.999`, and ended inverted. The allocator is being
  repaired with an explicit full-SVD null-space basis and a hard `1e-9`
  protected-wrench assertion; physical gains and force bounds remain fixed.
- `2026-07-31`: repaired SVD null-space Session
  `session-b2326e7d6d6246eb/001-6f6fa8a51167` was a promising REVERT.
  Candidate Run `run-7f749b5a34d79ace` preserved protected residuals below
  `3e-18`, survived upright, reached `0.854` signed progress, retained `41 ms`
  flight, and reduced drift to `0.194 m`. It still needed `2.909 s` to recover,
  reached `0.114 m` cross-track, timed out the recovery phase, and never
  regained a second peak-speed airborne Mission phase. Full Studio
  `studio-2091d64ce5244d9a` showed an upright, level robot both at the recovery
  deadline and terminal frame with a clean console. Telemetry shows the
  lateral recovery continued to use planned contacts while three measured
  contacts carried substantial lateral/yaw velocity. Next work enables the
  existing debounced measured-contact WBC for any explicit Mission recovery,
  without changing its gains or bounds.
- `2026-07-31`: mission-wide measured-contact recovery Session
  `session-c6b50bf9131378db/001-978663da2e5d` reduced the candidate to only
  three failures. Run `run-2feb604e7641c5de` reached `0.947` signed progress,
  `0.0366 m` drift, `0.0315 m` cross-track, and qualifying `41 ms` flight in
  both peak-speed phases, with an upright terminal stand and clean Studio
  `studio-147acd6e93e60b74`. It still recovered in `2.490 s`, timed out the
  `2 s` recovery phase, and settled one planar transition in `1.903 s`.
  Telemetry proves measured-contact WBC latched off at `7.0 s` while the full
  Runtime recovery target was false and lateral/yaw velocity remained
  `-0.286 m/s` / `0.616 rad/s`. Next work requires the complete Runtime target
  before latch-off; gains, authority, and all evidence contracts stay fixed.
- `2026-07-31`: complete-target contact latch Session
  `session-b0e3f580aa33c203/001-febf2b94e00d` was reverted. Candidate Run
  `run-3b54c98c121c5f79` retained low drift and two flight phases, but keeping
  measured contacts active until the full target raised recovery to `3.285 s`,
  tilt to `0.466 rad`, and mean joint jerk to `7534 rad/s³`; seven gates
  failed. Studio `studio-3182da77139801f8` finished upright with a clean
  console. The failure separates two concerns currently sharing one latch:
  contact-source selection and recovery WBC blend. Next work restores the
  proven local measured-contact exit while keeping the unchanged `0.02`
  model-based blend active on planned contacts until the recovery Mission ends.
- `2026-07-31`: decoupled recovery-blend Session
  `session-d80c430ebbb36dd6/001-5fda0d6109a3` was reverted. Candidate Run
  `run-f9ab2ee67f4402d8` stayed upright with `0.934` signed progress, but
  recovery remained `2.417 s`, the second peak-speed flight phase disappeared,
  and planar/yaw settling reached `3 s`; eleven gates failed. Studio
  `studio-f6e8460cab2c76d6` completed with an upright terminal pose and clean
  console. Next work returns to the three-failure mission-wide route and
  shortens only its `250 ms` entry ramp to the measured `100 ms` disturbance
  duration, preserving the `0.02` maximum blend and every other bound.
- `2026-07-31`: matched-duration recovery-ramp Session
  `session-8d0cf93f2be835c6/001-2dccacbbac3b` was catastrophically reverted.
  Candidate Run `run-5288149491764c63` scored `-98.152`, failed twenty-seven
  gates, reached `π rad` tilt, and ended inverted; complete Studio
  `studio-55fe9b04e491a404` confirmed the terminal pose with a clean console.
  Scalar recovery/ramp/latch/yaw tuning is now exhausted. Current research
  best remains `run-2feb604e7641c5de`: `0.947` signed progress, `0.0366 m`
  drift, `0.0315 m` cross-track, two `41 ms` peak-speed flight phases, and only
  three failures (`2.490 s` recovery, one timeout, `1.903 s` planar settling).
  The next Program must implement an explicit phase-aware recovery-wrench
  allocator with planar/yaw task axes separated from protected vertical,
  roll, and pitch axes before any bounded residual learning.
- `2026-07-31`: opened independent Lab
  `solo12-running-recovery-wrench` from the exact immutable three-failure
  candidate rather than promoting it into accepted source. The one bounded
  mechanism allocates `Fx/Fy/Mz` through the SVD null space of `Fz/Mx/My`,
  uses only contacts that are both planned and measured during Runtime
  recovery, applies torque inside the existing actuator/slew envelope, and
  publishes requested/applied wrench plus protected residual. A deterministic
  symmetric four-contact algebra probe reproduced the requested task wrench
  to `3.33e-16` with maximum protected residual `1.11e-16`; locked physical
  evaluation is next.
- `2026-07-31`: phase-aware recovery-wrench Session
  `session-fa697278d70e7f74/001-3fd20cf01bd8` produced a highly informative
  REVERT. Candidate Run `run-6cbb57e9145463e4` cleared both protected running
  gates, reduced four violations to one, recovered in `1.434 s` with no
  timeout, retained two `38–39 ms` flight phases, advanced `0.991 m`, and held
  lateral drift to `0.00643 m`. Judge still rejected a newly failing `1.737 s`
  planar-settling gate during deceleration.
- `2026-07-31`: telemetry diagnosed the regression as task-space crosstalk,
  not protected-axis leakage. `Fz/Mx/My` residual stayed below `3.34e-16`, but
  a two-contact solve requested at most `0.00208 Nm` yaw and produced up to
  `0.268 Nm` while fitting planar force. The three task axes are not
  independently controllable for every support set. Full Studio
  `studio-e34d0909a37ec305` played through `18.425 s`: the candidate was
  upright at the `7.925 s` recovery latch and terminal frame, and the browser
  console was clean. Next work must preserve the proven yaw allocator and add
  a rank-checked planar layer that also protects yaw moment.
- `2026-07-31`: yaw-protected planar Session
  `session-c69a5484c496dfc0/001-a8e5afebcb4f` was reverted. Candidate Run
  `run-1804d312adf3bcc0` kept `Fz/Mx/My/Mz` leakage below `2.76e-16`, but the
  measured/planned support intersection offered rank one for `1,180` active
  samples and rank two for only `170`. Projection error reached `1.002 N`;
  recovery took `1.910 s`, timed out, and maximum planar settling reached
  `3.0 s`. It remained upright, advanced `1.038 m`, and retained two flight
  phases with `25 ms` minimum duration, but four gates failed.
- `2026-07-31`: complete Studio `studio-a6aba4755c99cae3` showed an upright,
  still-moving robot at the `8.395 s` recovery deadline and an upright terminal
  pose; the console was clean. Pure yaw-protected force cannot recover both
  planar axes through a diagonal two-contact set. Next work must change the
  contact opportunity or confine the empirically useful planar/yaw coupling
  strictly to the Runtime recovery phase with ordinary-gait zero equivalence.
- `2026-07-31`: recovery-local additive coupling Session
  `session-fad7bed61248afac/001-d30603de109a` was reverted on the first locked
  Case. Candidate Run `run-fef02bd93c488ff8` protected `Fz/Mx/My` below
  `3.13e-16`, retained two `41–42 ms` flight phases, reached `1.005` signed
  progress, and later settled braking in `0.750 s`, but timed out the `2 s`
  recovery phase. At the deadline it still carried `0.330 m/s` lateral speed,
  `0.168 rad/s` yaw rate, and `0.113 rad` tilt; induced yaw reached `0.328 Nm`
  through a task-rank-two solve. Full Studio `studio-974130c1fa3d1ada` showed
  the upright but visibly splayed candidate at the accepted Run's `7.852 s`
  latch and an upright terminal stand; browser console was clean. The additive
  old-yaw-plus-coupled-force composition is exhausted. One final analytic
  discriminator will switch to a single joint `Fx/Fy/Mz` allocation only
  during Runtime recovery while preserving the proven yaw allocator
  byte-for-byte everywhere else; failure routes to measured contact-choice
  Policy work.
- `2026-07-31`: recovery-local joint-wrench Session
  `session-7064242def56a687/001-bde08e76ee21` was reverted. Candidate Run
  `run-584b7d32545ba17e` correctly zeroed the ordinary yaw increment during
  recovery and restored it outside, but task rank was two for 730 of 804
  active wrench samples. A yaw request below `3.22e-5 Nm` became up to
  `0.328 Nm` applied yaw while protected `Fz/Mx/My` leakage remained below
  `3.22e-16`. At the deadline the upright robot still carried `0.304 m/s`
  lateral and `-0.419 rad/s` yaw motion; recovery timed out, stable stand rose
  to `2.825 s`, and score fell to `87.503`. Full Studio
  `studio-8617a52fc8427835` reached the terminal frame at 2× and showed an
  upright final stand; browser console was clean. The analytic recovery-wrench
  family is exhausted. Next work moves one layer up to a bounded recovery-only
  contact-choice/third-touchdown Policy on top of the unchanged analytic WBC.
- `2026-07-31`: before Training, measured-contact evidence corrected that
  route. Best prior `run-2feb604e7641c5de` already contained six continuous
  three-or-more-foot intervals of `72–145 ms`; the gap was retaining an
  unplanned measured foot, not creating contact from nothing. Program-owned
  one-shot retention Session
  `session-9bae21214357faa1/001-46c5c1185a96` selected FL only after `20 ms`
  real load and retained that physical foot for the complete `250 ms` hold.
  Candidate Run `run-808ae92d822c708d` recovered in `1.584 s`, eliminated the
  timeout, kept both `41–42 ms` flight phases, and reduced drift/cross-track to
  `0.0159 / 0.0200 m`. It was reverted because deceleration settled in
  `1.505 s`, five milliseconds over the gate, and simultaneous >=3-foot dwell
  peaked at `117 ms`, below the Program's `145 ms` mechanism gate. Full Studio
  `studio-2f0afd859bce3c6b` showed an upright recovery, continuous running and
  deceleration, and an upright terminal stand with a clean console. A final
  shorter/lower contact-anchor bracket will test whether the useful recovery
  mechanism can hand back without the phase-dependent deceleration regression;
  no Policy budget is authorized yet.
- `2026-07-31`: shorter/lower contact-anchor bracket Session
  `session-061a8b32ec7f1439` exhausted that scalar family. The `200 ms / 15 mm`
  candidate `run-49621ac43e17cd87` inverted after recovery handoff and failed
  27 gates. The `150 ms / 12.5 mm` candidate `run-974980983c706507` remained
  upright, kept two `41–42 ms` flight phases, recovered without timeout in
  `1.742 s`, advanced with `0.978` signed progress, and finished on four feet,
  but pitch, recovery/settling, and stable-stand gates still regressed;
  maximum planar settling was `1.729 s`. Both candidates selected FL only
  after `20 ms` real load, retained measured contact for every active sample,
  and had zero added authority outside recovery. Complete Studio
  `studio-8e0e2bb88be0d1ac` reached frame `1125/1125`: the first candidate
  visibly reversed and ended inverted, while the second oscillated yet
  continued forward and ended upright; the browser console was clean. Release
  evidence was non-monotonic: one, two, and three physical contacts existed at
  the `150`, `200`, and useful `250 ms` handoffs respectively. Next work must
  release on a measured multi-contact/phase event after a minimum dwell, not
  sweep another duration or train an under-specified Policy.
- `2026-07-31`: first measured-support event handoff Session
  `session-22a8b34bc6e70af7/001-58ab8d0176f0` was reverted. Candidate
  `run-5840a45071f28da6` selected FL after `20 ms` real load, held it for 246
  continuously measured samples, and released at `6.689 s` when FL was planned
  and support first reached three measured feet. It did not hit its maximum
  hold and had zero recovery authority outside the authored phase, yet timed
  out, reversed progress, reached `π rad` tilt, and ended inverted with 21
  failing gates. Complete Studio `studio-a6dc77fa267d7cff` reached frame
  `1129/1129`; it visibly separated the legs-up event candidate from the
  upright `250 ms / 20 mm` prior, with a clean console. The release used only
  the first three-contact sample, violating the retained-support principle.
  The final event discriminator must require `10 ms` continuous three-contact
  dwell; failure then exhausts positional anchoring and routes to compliant
  force/load control rather than Policy Training.
- `2026-07-31`: retained-support handoff Session
  `session-cc33c030f7586099/001-7d260f9638d8` exhausted positional contact
  anchoring. Candidate `run-a0d7f026b35a8ecc` selected FL after `20 ms` real
  load, held it for 254 measured samples, and released at `6.697 s` after
  exactly `10 ms` continuous three-foot support with FL planned. It had zero
  added authority outside recovery and retained both `41 ms` flight phases,
  but recovery timed out, maximum/final tilt reached `1.533 / 1.327 rad`,
  signed progress reversed to `-0.134`, and 24 gates failed. Complete Studio
  `studio-f576c33acd00e7c7` reached frame `1131/1131`; the candidate visibly
  stopped progressing and finished propped on its side/end with two contacts,
  while the `20 mm` comparator stood upright. The console was clean. Do not
  train against this discontinuous millimetre-level interface. Next work moves
  to a bounded compliant load/normal-force support target with Program-owned
  contact selection and release.
- `2026-07-31`: froze the next mechanism before implementation. The Program
  will keep the causal `20 ms` measured-load selector and positive-dwell
  measured-support release, but remove every foot-position override. During
  Runtime recovery only, it will add a smooth, bounded normal-load prior for
  the selected, currently measured contact inside the existing WBC force
  solve. The prior must conserve the total requested vertical load by removing
  the same bounded amount from the other active contacts, preserve the
  existing friction cone and per-contact force ceiling, ramp continuously on
  entry and exit, and publish requested/applied load bias plus saturation.
  Discrete foot choice and release remain readable Program state; a future
  Policy may refine only the continuous load magnitude after this mechanism
  passes. The cheapest discriminator is the same locked lateral-impact screen:
  zero force bias before confirmed contact and outside recovery, no timeout,
  recovery below `1.6 s`, both peak-speed flight phases at least `15 ms`,
  planar deceleration settling at most `1.5 s`, and no regression of any
  previously passing gate. No Training budget is authorized yet.
- `2026-07-31`: compliant support-load Session
  `session-9cbf85473cea3526` exhausted the bounded `1 N / 2 N` bracket. The
  `1 N` candidate `run-efefbe746a606104` catastrophically regressed 26 gates.
  The `2 N` candidate `run-d4508ae33e070362` stayed upright, completed the
  Mission, retained two `41 ms` flight phases, reached `0.950` signed progress,
  and ended on four feet, but recovery took `3.178 s` and timed out,
  cross-track reached `0.178 m`, and planar settling reached `1.640 s`; six
  gates failed. The Program selected FL and applied `0–1.88 N` only from
  `6.479–6.704 s`, with zero recovery authority outside the authored phase,
  120 saturated samples, and maximum six-axis base-wrench residual
  `5.33e-15`. Measured three-contact dwell still peaked at only `26 ms`.
- `2026-07-31`: complete Studio `studio-a51fae8f0e40c2ab` reached frame
  `1163/1163` at 2× with a clean browser console. At the `8.395 s` deadline the
  candidate was upright and crouched like the accepted comparator but still
  carried visible cross-axis motion; it later resumed and finished standing.
  Exact internal load redistribution cannot remove planar/yaw momentum and
  does not retain the fleeting third contact. The load-magnitude Policy route
  is therefore unauthorized. Next work changes the Program-owned discrete
  contact schedule: delay lift-off of a causally measured third foot through a
  phase-safe handoff without adding downward foot extension, then expose only
  a bounded continuous timing refinement if that mechanism passes.
- `2026-07-31`: phase-safe single-leg handoff Session
  `session-9d8a507e82a6e138/001-9359e1ee2dda` was catastrophically reverted.
  Candidate `run-688072c5d32966b2` kept two `41 ms` peak-speed flight phases,
  but score fell `101.468 -> -104.968`, violations rose `4 -> 23`, signed
  progress reversed to `-0.237`, cross-track reached `0.205 m`, recovery timed
  out, and the final pose was inverted at `pi rad` tilt and `0.0419 m` base
  height. Complete Studio `studio-0c76963591ca1bab` reached the terminal frame
  at 2x with a clean browser console. At the `8.395 s` deadline the candidate
  was already retreating at `-0.306 m/s` on one measured support foot; at
  `17.35 s` it was visibly upside down. The mechanism failed because one local
  leg phase was detached from the diagonal gait graph, not because its scalar
  rate was slightly wrong. Do not tune this interface or train a timing Policy.
  Next work moves one level up to an atomic, Program-owned recovery gait that
  coordinates all four contact phases and hands the complete schedule back at
  an event-qualified boundary.
- `2026-07-31`: coordinated recovery-gait Session
  `session-21de6fa33347abaf/001-0c910ee1076b` was reverted, but it established
  that the complete contact graph is structurally healthier than a local-leg
  phase edit. Candidate `run-cb35770cc397f287` remained upright, completed the
  Mission, reached `0.970` signed progress, and ended on four feet at
  `0.236 m`. It entered at `6.417 s` after `20 ms` stable measured contact,
  preserved the loaded front-right/rear-left feet, and handed the whole gait
  back at `8.447 s` on a measured three-support boundary. Recovery still took
  `2.579 s` and timed out, planar settling reached `1.711 s`, stable-stand time
  regressed, and only one peak-speed flight interval exceeded `15 ms`.
- `2026-07-31`: complete Studio `studio-c2569c7f33894632` reached frame
  `1163/1163` at 2x and showed an upright but visibly twisting candidate at the
  recovery deadline; the browser console was clean. Telemetry explains the
  residual motion: the measured-contact WBC latched off near `6.8 s`, roughly
  `1.65 s` before the coordinated schedule handed back, after which requested
  and applied nullspace yaw moment were zero while yaw velocity oscillated
  beyond `+/-1 rad/s`. An earlier Session
  `session-80a341bdfee2934c` also exposed a Harness portability defect by
  crashing on an outer `research-runs` path; the Lab now uses a frozen,
  hash-checked local seed patch. Next work keeps the exact contact graph and
  changes only WBC lifetime inside authored Runtime recovery. No continuous
  scalar sweep or Policy budget is authorized.
- `2026-07-31`: coordinated-gait WBC-hold Session
  `session-f754f7dabf345004/001-ba1f95c41224` cleanly falsified the idea that
  the existing measured-contact WBC only needed a longer lifetime. Candidate
  `run-81d4557c3d2b7fb1` held WBC from `6.419–8.396 s` with no latch and no
  post-Runtime authority, but score fell `101.468 -> 80.709`, violations rose
  `4 -> 6`, recovery/stable-stand time rose to `3.292 s`, planar settling rose
  to `2.055 s`, signed progress fell to `0.909`, and drift rose to `0.0526 m`.
  The robot remained upright and ended on four feet, so this is a control-task
  compatibility failure rather than catastrophic loss of support.
- `2026-07-31`: complete Studio `studio-c18f3205741bc7c2` reached frame
  `1166/1166` at 2x and visually confirmed a prolonged oscillatory recovery
  followed by an upright stop; browser console was clean. At the `8.395 s`
  deadline the candidate was upright but carried `-0.643 rad/s` yaw rate.
  Nullspace yaw request/applied moment stayed zero throughout the active hold;
  the only non-zero request occurred at gait entry before measured-contact WBC
  became active and had zero feasible allocation scale. A preceding immutable
  CRASH `session-002e92b343448e05` came from an over-broad agent source probe,
  which was narrowed without changing the mechanism. Do not tune lifetime or
  train a residual here. The next structural step is an observable,
  recovery-prioritized six-axis contact allocator, with Program retaining
  recovery-mode and contact-set authority.
- `2026-07-31`: observable recovery-priority WBC Session
  `session-234a611c5d0c974c/001-e9529a46239e` was reverted but established the
  strongest coordinated-contact mechanism in this branch. Candidate
  `run-5257d4fa6cfa18a0` reduced violations `6 -> 3` relative to the WBC-hold
  composition, restored two qualifying flight phases (`23 ms` minimum),
  improved stable recovery `3.292 -> 2.445 s`, improved signed progress
  `0.909 -> 0.951`, and cut drift `0.0526 -> 0.0348 m`. It remained upright but
  still timed out and settled in `1.880 s`. At the deadline its four-contact
  solve achieved `0.700 / 0.703 Nm` requested yaw wrench with only `0.387`
  weighted residual while body yaw rate remained `-0.643 rad/s`. Complete
  Studio `studio-dd163b7d5e83931e` reached `1166/1166` with a clean console.
- `2026-07-31`: a single causal authority test
  `session-722ecf6b18ec5f31/001-c1be3c9143c5` raised only recovery WBC blend
  `0.02 -> 0.06` and regressed: candidate `run-b0e128bcc2a690a6` scored
  `85.486`, returned to six violations and four protected failures, recovered
  in `2.860 s`, settled in `1.954 s`, drifted `0.0666 m`, and retained only one
  flight phase. Studio `studio-c4464134a826d2e4` reached `1162/1162`; the dog
  oscillated but ended upright and the console was clean. The blend family is
  exhausted. The evidence points to post-hoc torque mixing between conflicting
  joint-PD and task-space inverse-dynamics answers, not insufficient scalar
  authority.
- `2026-07-31`: Session `session-4dff25f54cbd4944` exposed a Harness failure:
  a Lab edited a similarly named sibling Controller outside the actual
  execution package, yet validation and evaluation proceeded. The resulting
  candidate had no six-axis telemetry and was behavior-identical to its prior.
  Research now rejects Controller-lane changes outside the selected Controller
  package plus compiled Assembly source closure before simulation. This turns
  declared editable scope into executable source authority and prevents AI
  researchers from spending budget on dead source paths.
- `2026-07-31`: full inverse-dynamics recovery replacement was catastrophically
  rejected by `session-23c117f0404d311b/001-5cf6e3b8b8ec`. Candidate
  `run-0c88bf51329d4429` reached unified authority `1.0` from
  `6.643–8.396 s`, but at the recovery deadline only two measured contacts were
  active, weighted base-wrench residual was `9.717`, and body tilt was already
  `2.994 rad`. It finished inverted at `pi rad` and `0.0419 m` base height,
  with zero stable-standing dwell; violations rose `4 -> 24`, protected
  failures `2 -> 5`, signed progress fell to `0.007`, and settling consumed
  the full `3.0 s` bound. Complete Studio `studio-2e4884173e42b936` reached
  `1162/1162` at `2x`, visibly showed the accepted robot upright and the
  candidate legs-up at `8.395 s` and terminal stop, and had a clean browser
  console. This exhausts PD-to-full-ID replacement. The next bounded Program
  hypothesis keeps PD as the only joint-space tracker and derives an additive
  contact-constrained base-task residual that omits desired joint acceleration;
  Policy/RL remains unauthorized until that zero-duplication mechanism passes.
- `2026-07-31`: the zero-duplication base-task residual was also rejected.
  After immutable implementation CRASH `session-7dd26987fe19d75c`, corrected
  Session `session-ed4d669c8079f211/001-b45e64289fe4` produced candidate
  `run-390790ad2ba88434`. It remained upright and finished standing, but
  violations rose `4 -> 10`, protected failures `2 -> 4`, recovery took
  `4.079 s` and timed out, settling reached `3.0 s`, cross-track reached
  `0.209 m`, signed progress fell to `0.769`, and only one peak-speed flight
  phase qualified. Residual authority was `1.0` from `6.643–8.396 s`; at the
  deadline three contacts remained active but weighted wrench residual was
  `1.634` and yaw rate was `-0.376 rad/s`. Complete Studio
  `studio-fb3c789189414df9` reached `1163/1163` at `2x`, showed an upright
  deadline and terminal pose while the fixed-world path exposed the large
  off-axis recovery excursion, and had a clean console. This exhausts both
  post-hoc torque compositions: adding full inverse dynamics to PD and adding
  a base-only inverse-dynamics residual to PD. The next Controller architecture
  must solve contact/base and joint tracking coherently in one hierarchy or QP;
  another blend/ramp sweep and Policy/RL remain unauthorized.
- `2026-07-31`: the single soft coherent contact-force QP was catastrophically
  rejected by `session-69e60f1555f40ffa/001-e36982c2abde`. Candidate
  `run-8f772b0656d7898d` regressed from `4 -> 22` violations and `2 -> 5`
  protected failures, timed out, recovered only after `13.605 s`, reached
  `pi rad` final tilt, settled in `3.0 s`, and retained only `0.014` signed
  progress. The QP was active from `6.419–8.396 s`; its normalized torque
  residual averaged `8.977`, maximum per-joint torque-reference error reached
  `25.683 Nm`, and weighted base-wrench residual averaged `6.975`. At the
  `8.394 s` deadline the robot was already at `2.955 rad` tilt with only two
  contacts, `23.395 Nm` maximum torque error, and `16.505` wrench residual.
  Complete Studio `studio-06ca2ef3ab893484` reached `1161/1161` at `2x`,
  visibly showed the candidate side-down/legs-up at the deadline and inverted
  at terminal stop, and had a clean console. Because the declared actuator
  limit is `2.5 Nm`, the downstream clip destroyed the QP's assumed dynamics.
  Weight tuning and RL are unauthorized. The next structural discriminator is
  a torque-feasible contact solve that enforces actuator limits inside the
  optimizer rather than treating joint torque as a soft objective.
- `2026-07-31`: torque-feasible contact projection
  `session-985e99f3dc1ac26c/001-bf7c8971a3f6` prevented the catastrophic flip
  but was still reverted. Candidate `run-0f8ee9f569faa55c` stayed upright,
  completed the Mission, ended standing at `0.235 m`, held cross-track to
  `0.026 m`, and kept `0.903` signed progress, but timed out, recovered in
  `2.863 s`, settled in `2.102 s`, and regressed `4 -> 6` violations and
  `2 -> 3` protected failures. Only `344 / 1978` requested samples were hard
  feasible, in three windows from `7.167–8.396 s`, all with three or four
  active contacts; no two-contact sample admitted both actuator and per-step
  slew limits. Active error stayed below `9.73e-6 Nm`. At the deadline the dog
  was upright at `0.112 rad` on three contacts but still moving. Complete
  Studio `studio-f54ee16a4f5fa867` reached `1163/1163` at `2x`, showed an
  upright delayed recovery and terminal stop, and had a clean console. WBC
  host timing averaged `1.292 ms` with `5.198 ms` p95. A preceding immutable
  source-anchor CRASH was corrected without changing the mechanism. The
  accepted Controller already recovers in `1.402 s`; next work must revisit
  post-impact contact opportunity/mode scheduling or remove the experimental
  recovery replacement, not relax hard constraints or begin RL.
- `2026-07-31`: compliant third-contact Session
  `session-02665bee00716f02/001-eedd621e8b44` was reverted on the first locked
  lateral screen. Candidate `run-93184d896ebab1c8` stayed upright, preserved
  two measured flight phases with a `24 ms` minimum, settled ordinary planar
  transitions in `1.018 s`, and finished standing, but recovery timed out at
  `2 s`, stable recovery took `2.756 s`, and cross-track regressed to
  `0.0868 m`. Telemetry showed the selected FL contact already carried
  `11.41 N` at selection and up to `21.42 N`; the `4 N` admittance requested
  only retraction and applied exactly zero extension. The only material change
  was boolean WBC inclusion of an already overloaded contact. Studio
  `studio-889b5adcebad28b3` reached `1166/1166` at `2x`; both robots were
  upright at the candidate deadline and terminal stop, and the console was
  clean. Post-contact load retention is therefore exhausted. The next Program
  must causally advance a real incoming swing-foot touchdown before the
  one-contact gap, with no WBC contact authority before measured load.
- `2026-07-31`: incoming-foot early-touchdown Session
  `session-4465a20957cff6bc/001-dc18ea84a21d` was catastrophically reverted.
  Candidate `run-6f9b2e2a9737fcd0` advanced the diagonal RR touchdown by about
  `25 ms`, reached the bounded `15 mm` extension, and released after exactly
  `10 ms` measured dwell with no pre-contact WBC authority. Despite correct
  execution, violations rose `4 -> 22`, protected failures rose `2 -> 5`,
  survival fell to `0.464`, and the robot ended inverted at `pi rad` tilt and
  `0.0419 m` base height. A front-right/rear-right self-collision appeared at
  `7.687 s`; by the `8.394 s` deadline the dog was at `1.783 rad` tilt with no
  measured foot load. Complete Studio `studio-1bbb4feb5e5d471d` reached
  `1161/1161` at `2x`, visibly confirmed the loss of support, and had a clean
  browser console. Independent position-only touchdown is exhausted. The next
  Program must make measured contact activation a continuous, shared state for
  touchdown trajectory and force allocation; scalar tuning and Policy/RL
  remain unauthorized.
- `2026-07-31`: shared continuous measured-load Session
  `session-8dee4b23d8cb8560/001-3285df6ce719` produced the first major lateral
  recovery improvement in this branch, then was correctly reverted on the
  loaded backward screen. Lateral candidate `run-0c06266d7a8786f8` improved
  score `101.468 -> 111.350`, recovery `1.402 -> 0.848 s`, maximum tilt
  `0.353 -> 0.212 rad`, and preserved two `22–41 ms` flight phases. Loaded
  candidate `run-641eac1b2a5d03a0` remained upright but regressed score
  `94.389 -> 44.357`, recovery `1.931 -> 5.835 s`, progress `0.986 -> 0.497`,
  drift `0.058 -> 0.172 m`, and settling to `3.0 s`. Telemetry exposed a
  positive unloading loop: at `6.550 s`, a foot carrying `3.15 N` received
  activation `0.193` and a `5.80 N` requested-force ceiling, so falling load
  reduced its own future authority. Studio `studio-1e45cb4dcad0d8c6` completed
  `1159/1159` at `2x`; both dogs stayed upright but the candidate remained
  crouched/twisted at the deadline, and the browser console was clean. The next
  structural discriminator is monotonic contact-event load activation, not a
  threshold/rate sweep or Policy/RL.
- `2026-07-31`: monotonic contact-event Session
  `session-71a989b6ae2e77b7/001-4770531d5826` was reverted on the first lateral
  screen. Candidate `run-19c9ec35141104d3` stayed upright and collision-free,
  improved maximum tilt `0.353 -> 0.228 rad`, and produced two strong
  `41–51 ms` flight phases, but stable recovery regressed
  `1.402 -> 3.416 s`, timed out, progress fell `0.997 -> 0.820`, drift rose
  `0.0005 -> 0.0923 m`, and settling reached `3.0 s`. Studio
  `studio-193741a553404519` reached `1158/1158` at `2x` with a clean console;
  at the deadline the candidate was upright but visibly asymmetric and still
  moving while the accepted Run was stable-latched. Event hysteresis and
  duration are exhausted. Next isolate landing-joint compliance from the
  destabilizing force-ceiling feedback by restoring full constrained-force
  authority behind the existing measured/debounced contact gate.
- `2026-07-31`: landing-compliance/full-force ablation
  `session-d84695a6707d8644/001-283faaa23bda` isolated the strongest mechanism
  in this branch, but the locked Judge correctly reverted it on one remaining
  gate. Candidate `run-63e9bcb3affb7505` improved score
  `101.468 -> 107.530`, recovery `1.402 -> 0.825 s`, maximum tilt
  `0.353 -> 0.212 rad`, signed progress `0.997 -> 1.066`, removed the Mission
  timeout and every protected failure, and produced two `22–41 ms` flight
  phases. Violations fell `4 -> 1`. The sole failure was `2.689 s` planar
  settling on fast-to-medium deceleration. The candidate entered that phase
  with real flight authority `0.788` and took about `0.68 s` to commit grounded
  braking; the accepted Run lacked comparable physical flight. Studio
  `studio-434726a01e8e49d5` completed `1160/1160` at `2x`, showed the candidate
  upright and stable-latched at `7.319 s`, and had a clean console. Contact
  recovery is no longer the active bottleneck. Next work moves to a readable,
  phase- and momentum-coherent flight-to-ground braking handoff; do not weaken
  the settling gate, sweep landing compliance, or begin RL.
- `2026-07-31`: phase-coherent landing-capture Session
  `session-9f7890a41d566121/001-92840b288747` was reverted after executing its
  declared mechanism correctly. Candidate `run-98f600fb22240e25` selected the
  complete incoming `fl`/`rr` diagonal at `10.359 s`, froze a support-height-
  derived planar capture shift at physical ground commit, and released only
  after measured pair-contact dwell and drained flight authority. It retained
  two `22–41 ms` flight phases, eliminated the two protected failures,
  recovered in `0.825 s`, stayed upright, and avoided timeout, but normalized
  severity regressed `1.804 -> 3.017`. The first braking transition overshot
  by `0.1870 m/s` and remained unsettled for the full `3.0 s`; minimum path
  efficiency fell to `0.3881`, and the following crawl phase overshot by
  `0.4482 m/s`. Complete Studio `studio-63ae26448f2e764f` reached `1156/1156`
  at `2x`, showed the candidate's less-settled braking and both terminal stable
  poses, and had an empty warning/error console. A preceding source-anchor
  CRASH `session-62e22badced2ff7e` was corrected before behavioral execution.
  A fixed landing-placement offset is exhausted: the next structural route is
  measured-contact centroidal momentum damping inside hard force, friction,
  torque, and slew constraints; capture-gain tuning and Policy/RL remain
  unauthorized.
- `2026-07-31`: instantaneous rank-aware contact-force Session
  `session-7dac945ce4597bc4/001-ee590f114e13` retained the lateral screen at
  `111.315` but failed the loaded screen at `46.023`. Candidate
  `run-eedf3a1518095575` regressed violations `11 -> 19` and protected severity
  `4.331 -> 8.400`; using the exact one-to-four-foot measured mask removed
  phantom and zero-authority gaps but did not create a coherent contact swap.
  Complete Studio `studio-c313857721e8ee72` reached `1165/1165` at `2x`; at
  the `8.42 s` deadline the candidate was upright but visibly twisted and
  unsettled, with a clean warning/error console. Instantaneous contact masks,
  stale latches, immediate fail-closed release, and minimum-contact thresholds
  are exhausted. Next work requires a stateful force/kinematic contact estimator
  with typed transition confidence before any more WBC or Policy budget.
- `2026-07-31`: bounded design feasibility on the frozen loaded candidate
  `run-fc983c7f9f09a978` rejected a mechanical-impossibility hypothesis. The
  compiled mass is `2.5013 kg` and yaw inertia is about `0.053 kg·m²`. Across
  `6.55–6.64 s`, stopping measured yaw in `0.2 s` requires only
  `0.040–0.432 Nm`. Deterministic `400,000`-sample friction-cone probes at each
  clock found conservative current-torque-headroom yaw authority of `0.247 Nm`
  on the most constrained one-foot RR state, `1.437 Nm` later in that same
  one-foot interval, and `3.56–3.72 Nm` on the adjacent two-foot states. One
  contact has force-map rank `3` and two contacts rank `5`: authority exists,
  but the current equal-weight six-axis least-squares WBC spends the deficient
  rank without an authored safety/momentum hierarchy. Development emphasis
  returns to `balanced`; next work is a torque-feasible priority allocator, not
  morphology, contact thresholds, or RL.
- `2026-07-31`: measured-contact planar WBC work separated three previously
  conflated outcomes. Session `session-c2b97209ca7533b5/001-1204a6822644` was a
  telemetry-proven no-op because both constrained solves consumed the residual.
  Corrected but pre-reflex Session
  `session-ab772165890f74b6/001-f231c0f0e997` still delivered only about two
  percent of intended authority because tilt reflex reduced effective WBC blend
  to `0.00178`. Post-reflex Session
  `session-c2712245a1aaaa7b/001-d75cf0959a3f` delivered real authority and
  passed the lateral screen at `111.949`, thereby exposing the previously
  untested loaded-backward screen. Its loaded Run `run-fc983c7f9f09a978`
  recovered in `5.739 s`, retained one `8 ms` flight phase, and fell to `0.459`
  signed progress; the new braking residual never activated there. At
  `6.600 s`, only RR had measured load while recovery WBC retained stale FR/RR
  full-force authority and yaw rate crossed `-1.1 rad/s`. Post-reflex planar
  task decoupling is a viable lateral mechanism, but contact validity is the
  next blocker.
- `2026-07-31`: immediate measured-contact release Session
  `session-f44c7a2663c8b47b/001-0a5d6d2d2357` retained the lateral improvement
  (`111.431`) but did not repair the loaded Case. Candidate
  `run-b123ca60ebc11f6c` scored `45.382`, recovered in `6.017 s`, reached
  `0.3795 rad` tilt, and traveled only `1.804 / 3.136 m` toward the commanded
  path. Complete Studio `studio-ac97154fd435b474` reached `1158/1158` at `2x`;
  the deadline view showed both robots upright but the candidate asymmetric and
  still recovering, and the warning/error console was empty. Boolean retention
  of stale support and boolean zero-authority release are both exhausted. Next
  work needs a rank-aware measured-contact force path through one-contact and
  contact-swap intervals; another latch threshold, dwell, or Policy/RL budget is
  unauthorized.
- `2026-08-01`: torque-feasible weighted-rank priority Session
  `session-8278bfa328197579/001-daa890c767c7` retained the lateral screen at
  `111.374` but catastrophically failed the loaded-backward screen. Candidate
  `run-0fd594855275e1a5` scored `-47.897`, regressed violations `11 -> 29`,
  increased protected severity `4.331 -> 16.518`, reached `0.930 rad` maximum
  tilt, made only `0.048 m` forward progress, and never regained stable-standing
  dwell. The recovery mechanism was active from `6.417–8.416 s` across `400`
  rank-3 one-contact, `1010` rank-5 two-contact, and `590` rank-6 three-contact
  samples. Uniform interpolation proved exact per-step torque/slew feasibility:
  downstream slew changed the result by at most `6.94e-18 Nm`, but the mean
  allocation scale was only `0.00615` and the applied correction repeatedly
  occupied the full `0.100 Nm` step boundary. Complete Studio
  `studio-f5c8b9914b6c18dc` reached `1161/1161` at `2x`; the candidate was
  visibly crouched/twisted at the `8.415 s` deadline and remained asymmetric on
  three contacts at terminal stop. Retrospective browser warning/error access
  was unavailable in the current control surface, so console cleanliness is
  not claimed. This exhausts weighted priorities and post-reflex torque
  differencing: the next Controller must place joint tracking and centroidal
  tasks inside one constrained hierarchy, not spend more weight/blend/RL budget.
- `2026-08-01`: Runtime-local contact-MPC separated three failure classes.
  Session `session-724061d237b21a37/001-3ccec558b2be` was a telemetry-proven
  no-op because an extra legacy backward-route gate left requested and active
  authority at zero. Corrected Session
  `session-8e0bf722040e671d/001-7c2f88c2009b` activated for 641 distinct WBC
  updates and improved its nonlinear combined acceleration objective on every
  update, yet fell at `7.013 s` and scored `-108.686`: twelve joint tasks
  dominated base stabilization and successive `0.040 Nm` deltas accumulated
  to actuator saturation. Teacher-anchored Session
  `session-0c1145695c0d1fbd/001-0266397c9333` separated nominal and applied
  Action state, limited residual torque to `0.005 Nm`, and stayed healthy, but
  still regressed `101.468 -> 39.265`. The accepted teacher itself consumed the
  full `0.050 Nm` slew through recovery; reserving twenty percent limited it to
  `0.040 Nm`, stretched stable recovery `1.402 -> 5.853 s`, raised maximum tilt
  `0.353 -> 0.542 rad`, and reduced directed path `87.5% -> 61.3%`. Exact Review
  Run `run-ef744027ad3cb5b6` is AVAILABLE after host solve time was removed from
  behavior telemetry. Complete Studio `studio-ac77cdffe89dc990` reached
  `1143/1143` at `2x` with an empty warning/error console; at `7.852 s` the
  accepted robot was upright and latched while the candidate remained visibly
  rolled. The 500 Hz torque-residual route is exhausted. Next move authority to
  a slower contact/landing-reference planner with a finite horizon; do not
  weaken recovery deadlines, spend more torque weights, or start RL.
- `2026-08-01`: re-ran the accepted continuous Mission after explicitly adding
  the in-motion disturbance request to the active work. Run
  `run-7c04a2ec966ba0c5` reproduced exactly at score `101.468`: the measured
  support trigger applied `20 N` laterally for `0.1 s` at `6.251 s`, the robot
  stayed upright, retained the `0.28 m/s` command, recovered in `1.402 s`,
  resumed, decelerated, and stopped. The result remains a grounded fast trot:
  its longest measured flight was only `2 ms`, so two physical-running gates
  still fail. Fresh synchronized Studio `studio-52ebf7fa07aefb69` compared it
  with strongest non-promoted impact candidate `run-63e9bcb3affb7505` through
  frame `1160/1160` at `2x`; warnings and errors were empty. The candidate
  confirms the trade-off rather than a finished promotion: recovery improves
  to `0.825 s`, maximum tilt falls `0.353 -> 0.212 rad`, and two `22–41 ms`
  flight intervals appear, but fast-to-medium braking still takes `2.689 s`
  to settle. This is the frozen input for the 50 Hz finite-horizon landing and
  contact-reference planner.
