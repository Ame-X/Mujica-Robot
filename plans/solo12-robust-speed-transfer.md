# Solo12 robust speed transfer

Status: in progress

## Question

Can the source-grounded Solo12 execute one continuous start, acceleration,
fast-trot, in-motion impact, physical stabilization, resumed fast-trot,
deceleration, and controlled-stop mission across held-out plant variation?

## Development emphasis

Balanced. The nominal speed envelope and upright push recovery are already
qualified independently. This slice combines them without a reset and uses
held-out friction, payload, delay, noise, and impact direction to distinguish a
bounded behavior gap from a plant or embodiment limitation.

Switch to behavior-heavy work when the robot creates the required support and
recovery mechanism but misses command resumption or speed-ordering gates.
Switch to design-reassessment when repeated bounded controllers expose missing
contact, torque, joint, sensing, thermal, or structural authority. A learned
residual is authorized only after a readable Program Controller localizes a
causal deficit that is not already solved by the analytic prior.

## Fixed test

- One causal Task owns launch, two acceleration steps, fast approach, impact,
  recovery, fast resumption, two deceleration steps, and final stop.
- Every case has exactly one Episode reset.
- The nominal case applies a 20 N lateral impact at fast trot.
- Held-out cases add payload, lower friction, delay, observation/reset noise,
  and distinct impact directions.
- Disturbance and recovery phases remain immutable diagnostic evidence but do
  not masquerade as ordinary command-tracking phases. Mission recovery gates
  own their verdict.
- Operate, resume, and final-stop phases retain the complete speed, path,
  transition, stability, collision, joint, actuator, slip, and impact gates.

## Acceptance

- All three locked cases survive and complete without a Mission timeout.
- Every case physically reaches the recovery target before fast resumption and
  has no recovery relapse.
- Every case retains at least two material acceleration and two material
  deceleration responses, reaches `0.22 m/s` terminal-window directed speed,
  and meets the authored post-disturbance command/path gates.
- Peak-speed phases contain measured physical flight rather than relying on a
  Controller gait label to call a fast walk "running."
- Final braking settles and the final stop remains within `0.08 m`.
- All previously accepted Solo12 standing, command, readable locomotion,
  locomotion-envelope, and walk-push-resume Benchmarks remain passing.
- A complete representative Run is opened in Studio and visually checked
  against the mission timeline, speed envelope, and fixed-world path.

## Progress

- 2026-07-30: Three cheap probes reused the existing speed-envelope Task under
  lateral, payload, and low-friction pushes. All survived and completed later
  acceleration/deceleration phases, but the old aggregate called the impacted
  command interval the worst ordinary phase. This localized a Harness evidence
  semantics defect before Controller or RL spending.
- 2026-07-30: Runtime phase evidence now retains disturbance/recovery segments
  while excluding them from ordinary command and speed-ordering gates. Causal
  phase boundaries are preserved even when adjacent phases intentionally hold
  the same command.
- 2026-07-30: The first final-candidate sweep passed lateral and loaded impact
  but left one low-friction deceleration unsettled. A bounded landing sweep
  showed a threshold effect: `0.012 m / 25%` stayed unsettled, `0.013 m /
  27.5%` settled only after `2.799 s`, and `0.014 m / 30%` settled in about
  `1.2 s`. The selected Controller therefore uses the last pair rather than
  weakening the `1.5 s` gate.
- 2026-07-30: Touchdown now makes load authority continuous as well as foot
  position continuous. Incoming-leg torque authority ramps from `60%` over
  the final `20%` of swing and returns smoothly during the first `30%` of
  stance. On the held-out low-friction case this reduced mean Action slew from
  `9.171` to `8.210 /s` and mean joint jerk from about `6753` to `5830
  rad/s³` while preserving the mission.
- 2026-07-30: Raw single-step touch-force derivative remained dominated by
  MuJoCo's rigid 1 ms contact establishment. It stays available as diagnostic
  evidence, but locked contact safety now gates the physical peak foot force:
  `20–25 N` for ordinary Solo12 gait suites and `40 N` for impact missions.
  The final lateral representative measured `35.246 N`.
- 2026-07-30: `solo12-robust-speed-mission` passed all three locked cases with
  zero violations. The representative lateral Run
  `run-c749f5791069a013` reached `0.265 m/s` phase-mean speed, recovered in
  `0.531 s`, retained two acceleration and two deceleration responses, and
  stopped within `0.015 m`.
- 2026-07-30: Protected requalification passed command foundation,
  disturbance standing, readable locomotion, the nominal/degraded speed
  envelope, and four-direction walk-push-resume with zero violations. Studio
  `studio-a37d64ae3b2e29a8` was played through the complete representative
  Run; the impact and final standing poses agreed with the Mission events,
  the 640×480 replay loaded, and the browser console contained no warnings or
  errors.
- 2026-07-30: No learned residual was promoted. The readable analytic
  Controller plus a low-dimensional, causally interpretable landing search
  satisfied the locked capability. RL remains authorized for a later
  localized residual only when a protected deficit survives this prior.
- 2026-07-30: The capability boundary is now explicit:
  `command-conditioned-locomotion` owns ordinary start, walking, running,
  deceleration, and commanded stop under one continuous Controller state.
  Phase labels remain diagnostic subskills rather than Controller selectors.
  A zero command is normal braking; emergency stop remains an authority-revoking
  safety action, and fallen-pose recovery remains a separate domain with an
  explicit no-reset hand-back. The existing Task v8 Mission is the executable
  acceptance witness for this architecture.
- 2026-07-30: Studio `studio-359852c18c5f3c6f` now exposes the continuous
  Controller proof directly: raw Task speed, acceleration-limited filtered
  target, causal measured velocity, current Mission stage, gait regime, two
  acceleration and two deceleration witnesses, braking settle, stop drift, and
  stable hold. The representative lateral Run was inspected at launch, impact,
  and completion; final `stop` reported raw/filtered/measured speed
  `0.000 / 0.000 / 0.000 m/s`, the chart showed the impact transient and
  continuous resumption, and the browser console contained no warnings or
  errors.
- 2026-07-30: Command intent and the governed Controller reference are now
  separate evidence. A replayable minimum-jerk velocity profile owns ordinary
  launch, acceleration, deceleration, and braking; Environment reward,
  Training, and Judge tracking consume that governed reference without hiding
  the raw Task command.
- 2026-07-30: Emergency braking is supervised throughout an active stop rather
  than classified only on the command-change sample. The loaded backward-impact
  case exposed the bug: the body crossed the disturbance threshold just after
  the stop request. Mid-profile promotion to the disturbance constraint reduced
  its recovery from about `1.54 s` to `0.74 s`.
- 2026-07-30: Speed-ordering gates now compare the terminal steady window of
  each phase. Whole-phase means remain diagnostic evidence, but no longer make
  a smooth post-impact relaunch look like failed deceleration. Across the three
  locked cases, the corrected weakest deceleration response is
  `0.056–0.067 m/s`, not the earlier false `0.018–0.021 m/s`.
- 2026-07-30: Raising normal fore-aft acceleration/deceleration authority from
  `0.30` to `0.40 m/s²` reduced worst post-impact fast-resume settling from
  `1.72` to `1.45 s` and raised aggregate score from `105.17` to `106.94`.
  Recovery remains `0.63–0.78 s`, every Mission completes with zero timeout or
  relapse, and jerk/slew remain below their locked quality gates.
- 2026-07-30: Robustness is now qualified but physical running is not. All
  remaining locked violations are honest contact evidence: zero peak-speed
  flight phases versus two required, and zero airborne duration versus
  `0.015 s`. The next behavior slice is a contact-coupled analytic/learned
  residual; weakening the running definition is not authorized.
- 2026-07-30: Representative disturbance Studio
  `studio-4333558501e17f48` compares lateral impact Run
  `run-e5297588ff292fdd` with loaded backward-impact Run
  `run-047b265f38a1a742`. The low-friction right-impact witness is
  `run-bc9e60655f059be5`.
- 2026-07-30: The disturbance suite is now the default continuous-gait
  acceptance shape, not an isolated standing-push probe. The accepted grounded
  Controller survives every `100 ms` impact, completes the same no-reset
  Mission, recovers in `0.63–0.78 s`, has zero timeout or relapse, and keeps
  worst post-impact settling at `1.45 s`. Studio
  `studio-c10e3960d673b414` is the current played and console-checked visual
  witness for lateral versus loaded impact.
- 2026-07-30: Recombining the strongest frozen airborne prior with the current
  jerk-bounded command stack exposed a coordinate defect after impact:
  anisotropic body-axis maxima made a rotated world-forward command look
  faster than it was. The experimental `solo12-running-analytic` Controller
  now uses rotation-invariant planar speed and an explicit heading reference.
  On the three disturbance cases, recovery remains `0.68–0.85 s` and
  cross-track remains below `0.056 m`; the candidate is still not promoted
  because loaded/slippery physical-flight, yaw settling, and quality gates do
  not all pass together.
- 2026-07-31: The recovery contract was corrected from “stop, stabilize, then
  resume” to true in-motion rejection. Impact and recovery now keep the
  `0.28 m/s` fast command, and recovery additionally requires planar tracking
  error below `0.08 m/s` plus yaw-rate error below `0.15 rad/s` for `0.25 s`.
  This made all three current cases time out honestly instead of granting
  credit for abandoning the gait.
- 2026-07-31: A bounded five-parameter Policy lane was added around the
  readable Program prior: sagittal/lateral capture shift, yaw capture gain,
  duty-factor delta, and frequency delta. The first run revealed that a broad
  stability gate could perturb ordinary gait and lose protected flight
  evidence. Runtime-owned disturbance/recovery facts now restrict residual
  authority to the exceptional Mission phases and are frozen in source
  identity.
- 2026-07-31: The phase-scoped `32768`-transition quality search retained
  checkpoint zero. Diagnostic checkpoint `24576` raised the current locked
  aggregate from `27.9243` to `29.2609`, with small gains on lateral impact
  (`32.2203 -> 33.2176`) and slippery right impact
  (`25.6909 -> 28.5152`), but regressed loaded backward impact
  (`26.6063 -> 26.2986`). Every case still timed out its two-second moving
  recovery; the loaded case also increased peak body tilt from `0.3355` to
  `0.4469 rad`. The checkpoint remains diagnostic-only.
- 2026-07-31: Studio `studio-1b601ff0c47ecf4f` compares current analytic Run
  `run-d924189554b187b9` with diagnostic checkpoint `24576` Run
  `run-8ff7d98917172936` on the loaded backward impact. The synchronized
  600-frame replay was inspected at push start and through the recovery
  deadline; both trajectories continued moving, the learned subject showed
  the larger upset predicted by Metrics, and the browser console contained no
  warnings or errors. Studio now labels both missed moving-recovery deadlines
  as failures instead of calling their later stopped posture “Recovered.”
- 2026-07-31: The preceding timeout conclusion exposed a second Judge defect:
  moving recovery reused instantaneous stand-like speed limits for a periodic
  gait. Task v8 now separates a causal `0.5 s` gait-cycle measurement window
  from a `0.1 s` success dwell. Height and tilt retain window extrema; linear
  speed, angular speed, planar tracking, and yaw tracking use causal means.
  Under the corrected locked contract, the current analytic Controller
  recovers in every held-out case (`1.745 s` lateral, `1.817 s` loaded,
  `1.496 s` slippery) with aggregate `96.6897` and no timeout.
- 2026-07-31: The frozen airborne diagnostic Policy checkpoint `65536`
  recovers in all three cases and raises aggregate score to `98.5972`.
  Its loaded case improves recovery from `1.817 s` to `1.177 s`, introduces a
  measured `14 ms` flight interval, and reduces named self-collisions from
  `100` to `65`, but remains diagnostic-only: it misses the `15 ms` flight
  gate, retains unsettled planar/yaw evidence, and has excessive jerk and
  actuator slew. `diagnose --checkpoint-steps` now addresses that immutable
  checkpoint directly instead of requiring artifact surgery.
- 2026-07-31: Trajectory inspection localized the remaining recovery defect to
  lower-leg/torso self-contact during aggressive post-impact tuck. Two cheap
  whole-trajectory swing-clearance reductions (`0.35×` and `0.75×`) made the
  loaded case substantially worse, caused recovery timeout, and were reverted.
  The existing five-parameter residual also selected checkpoint zero under the
  corrected Judge, so additional budget on the same parameter surface is not
  justified. The next bounded lane must expose a phase-local geometric
  self-collision margin or avoidance authority, plus post-impact handoff and
  per-joint slew shaping, rather than globally weakening foot clearance.
- 2026-07-31: Studio `studio-ca5dd528cfff3922` compares corrected analytic
  loaded-impact Run `run-2894eaee2d04ee8d` with airborne checkpoint `65536`
  Run `run-78ad191445012aa0`. The same-seed replay was opened, sought to the
  `6.25 s` impact, played through both stable latches, and checked with an empty
  browser warning/error console. Both retain forward locomotion and recover;
  the comparison remains a diagnostic witness rather than a promotion.
- 2026-07-31: Self-collision proximity is now an explicit robot Observation,
  not a private Controller guess. The `self-collision-proximity` Component
  publishes exact signed torso-to-lower-leg distances for FL/FR/RL/RR;
  Runtime records them per trajectory and aggregates the per-leg and global
  minima. The current three-case analytic baseline remains behavior-identical
  (`1.745/1.817/1.496 s` recovery, aggregate `96.6897`) while exposing
  `-4.65/-5.29/-5.36 mm` worst penetration and `115/100/67` named collision
  steps. The Judge now has a zero-penetration gate, and Training receives an
  8 mm proximity cost with a stronger penetration term.
- 2026-07-31: Two attempted collision remedies were rejected. A phase-local
  home blend reduced loaded collision count but timed out recovery; a
  stateless numerical signed-distance-gradient correction chattered, spread
  contact to all four lower legs, and timed out. Both were removed from the
  active Controller. Runtime-to-Program supervisor state forwarding and
  distance telemetry remain because they are behavior-neutral infrastructure.
- 2026-07-31: A full `65536`-step rerun of the existing five-parameter impact
  surface selected checkpoint zero. Learned checkpoints could reduce maximum
  tilt and raise worst-case progress, but none simultaneously preserved
  tracking, path, stop, jerk, slew, and other protected evidence; checkpoint
  `49152` inverted the robot. The immutable result is
  `training-ae5d75b53f207a20`.
- 2026-07-31: A second `32768`-step experiment narrowed RL authority to four
  state-dependent per-leg foot-extension residuals (`-8..+12 mm`) during only
  disturbance/recovery. It also selected checkpoint zero. The best validation
  clearance improvement was only `0.46 mm` at checkpoint `16384`, accompanied
  by cross-track, tracking, stop, and slip regressions. Formal held-out
  evaluation fell from aggregate `96.6897` to `79.9513`: lateral and loaded
  cases timed out, loaded contact rose to `681` steps with `-11.40 mm`
  penetration, and only the slippery case stayed near baseline. The immutable
  result is `training-6ec5623377ba3559`; the checkpoint is diagnostic-only.
  More budget on scalar gait parameters or foot-height-only residuals is not
  justified. The next lane is a continuous constraint-aware foot/joint target
  optimizer or a richer local residual with explicit clearance projection,
  not another post-hoc correction.
  the learned subject visibly retucks more aggressively and locks earlier,
  consistent with its faster metric and named lower-leg/torso contacts.
  Inspection also reproduced a Studio layout defect: the sticky playback bar
  sat beneath the sticky route header, so an automated Play click landed on
  Overview. The playback offset now clears both responsive header heights and
  the exact Compare route remains stable during playback.
- 2026-07-31: The apparent torso/lower-leg constraint was a plant-model defect,
  not a control limit. The pinned ODRI Solo12 base mesh spans approximately
  `±109.5 mm` laterally, while the primitive torso collision box used
  `±150 mm`. Correcting the envelope to the source bounds removed every named
  collision and left `12.4–15.4 mm` positive clearance, but also removed the
  false roll cage that had hidden a right-impact failure. The corrected
  analytic baseline aggregate fell to `-0.7407`; lateral still recovered in
  `1.402 s`, loaded backward timed out at `6.372 s`, and slippery right rolled
  over with `π rad` maximum tilt.
- 2026-07-31: A corrected-plant `65536`-step rerun of the existing five
  parameter, phase-gated residual selected checkpoint zero under strict
  non-regression. Diagnostic checkpoint `24576` stopped the slippery rollover
  but regressed lateral/loaded tracking and recovery, confirming that one
  global parameter vector is the wrong authority surface. The immutable result
  is `training-d8830fe05646a762`; no learned checkpoint was promoted.
- 2026-07-31: Small diagnostic residuals were distilled into a readable,
  causal impact-capture prior. The prior is enabled only by Runtime-owned
  disturbance/recovery facts, ramps in over `40 ms`, latches impact direction
  from measured planar velocity error, leaves the already-stable left impact
  untouched, and uses separate right-lateral and backward capture gains. The
  corrected locked three-case aggregate is now `94.6609`: lateral
  `101.4677 / 1.402 s`, loaded backward `85.8607 / 2.163 s`, and slippery
  right `96.1560 / 1.317 s`, with zero collision steps in every case. This is
  a material recovery improvement, not a promotion: loaded cross-track,
  recovery deadline, settling, jerk/slew, slippery cross-track/deceleration,
  and physical running-flight gates still fail.
- 2026-07-31: Studio `studio-9acb5801b6d69d3f` compares the corrected
  right-impact baseline `run-8c4042e3fe534df0` with the direction-conditioned
  subject `run-5d6a44e70084db42`. The synchronized replay was inspected at
  `6.35 s`, `7.75 s`, and `8.34 s`: both receive the same impact; the subject
  regains four-leg support and resumes while the baseline continues rolling
  and lies on its side by the deadline. The browser warning/error console was
  empty.
- 2026-07-31: Training/runtime parity is now explicit for Program-prior
  policies. Before every prior action, Training forwards the same
  Runtime-owned supervisor state used by formal simulation. The earlier
  `training-f93ba5c96c646616` result is invalid learning evidence because it
  omitted that state. Replaying its deterministic seeds through the corrected
  path proved that the remaining low-friction rollover is real
  contact-phase sensitivity, not another parity defect.
- 2026-07-31: Impact training is now event-centered without breaking causality.
  A Skill episode may begin at the declared `impact` phase only after the
  Runtime has advanced the complete plant, observation histories, Task FSM,
  disturbance clock, and Program state from reset. Warmup consumes no learning
  steps and is accounted separately. The complete Mission remains an
  unshortened, checkpoint-only entry with zero rollout weight, so training
  spends its budget near the event while promotion still judges the full
  Mission.
- 2026-07-31: The corrected `16384`-step event-centered run completed eleven
  real disturbance episodes and published immutable negative result
  `training-a360699774b3613a`. Checkpoints `8192` and `16384` both lost to the
  Program prior; the latter reached `0.5423 rad` maximum tilt and regressed
  protected path/quality evidence. Checkpoint zero was restored and no learned
  policy was promoted. A longer diagnostic run had already diverged, including
  a full rollover, so additional budget on the same six scalar parameters is
  not justified.
- 2026-07-31: The final locked continuous-gait disturbance evaluation scores
  `96.5121` across the same no-reset accelerate/run/impact/recover/decelerate/
  stop Mission. Lateral impact recovers in `1.402 s` with `0.3531 rad` peak
  tilt; loaded backward impact recovers in `2.151 s` with `0.3482 rad`; and
  low-friction right impact recovers in `1.317 s` with `0.3386 rad`. All three
  survive with zero named self-collision steps. The next bounded optimization
  lane must act on contact phase and support selection—such as a support-aware
  capture/reflex or constrained foothold/whole-body target update—rather than
  applying another phase-agnostic scalar residual or increasing PPO steps.
- 2026-07-31: Studio `studio-547b94e1c673d4a7` compares the locked lateral
  impact Run `run-d0ac090d252469eb` with the low-friction right-impact Run
  `run-b4306ec1d7c18047`. The synchronized 600-frame replays were sought to the
  exact `6.25 s` push, played through recovery and later locomotion, and left
  paused at impact for human inspection. Both visibly remain upright and
  regain a regular gait; the low-friction subject spends more of its path
  laterally and has the weaker directed-path ratio (`83.3%` versus `87.5%`),
  matching fixed-world evidence. The browser warning/error console was empty.
- 2026-07-31: Contact-phase probing found a hidden robustness failure outside
  the original three fixed seeds. On slippery seed `30004333`, the nominal
  diagonal plan declared FR/RL support while measured load remained on FL/RR;
  the Program rolled to `π rad` and never met the recovery deadline. This was
  not another scalar-gain problem: the missing state was planned-versus-
  measured support on the impact clock.
- 2026-07-31: The readable Controller now freezes planar velocity error at
  disturbance entry, classifies only the subsequent delta, and uses separate
  longitudinal, ordinary-lateral, and already-tilted lateral evidence
  thresholds. A bounded fast support route activates only for a dominant
  lateral delta while the torso is near level and the old diagonal still
  carries at least `14.5 N`; it selects one unloaded impacted-side foot, moves
  it at most `6 mm` laterally and `8 mm` down, then releases after measured
  contact. It consumes no Scenario identity or privileged force direction.
- 2026-07-31: New locked Benchmark
  `solo12-support-phase-impact-robustness` protects the three prior cases plus
  the formerly failing diagonal-gap phase. Aggregate score is `97.2941`.
  Lateral nominal, loaded backward, and slippery tilted cases retain their
  exact previous scores and physical metrics. Seed `30004333` now survives,
  recovers in `1.460 s`, peaks at `0.3374 rad` tilt, keeps cross-track to
  `0.0231 m`, and records zero disallowed collision steps. This makes measured
  support phase a release gate rather than a training-only observation.
- 2026-07-31: Studio `studio-83e688614da7aa1a` compares the exact formerly
  failing Run `run-94f3bfd2c464ff43` with final Controller Run
  `run-238ef57d443b72ff` on seed `30004333`. At the shared `6.24 s` frame the
  initial gait and pose are visually indistinguishable. At `7.90 s`, A is
  inverted with all feet above the torso and recovery timed out, while B is
  upright, still in a load-bearing gait, and marked target-holding. B remains
  upright through deceleration and final stop. Fixed-world evidence changes
  from `0.007 m` net displacement and `235.9×` path/net waste to `1.468 m` and
  `2.1×`; the browser warning/error console was empty.
- 2026-07-31: Exact gate decomposition explains the remaining loaded-backward
  timeout. At the `8.351 s` recovery deadline, height, hard tilt, mean linear
  speed, planar tracking, and yaw tracking all pass. The only failed component
  is the causal `0.5 s` mean angular speed: `0.2821 rad/s` against a
  `0.25 rad/s` limit, or `87.97%` component progress. It first passes at
  `8.502 s`, making the miss `151 ms`, not an ambiguous fall or tracking
  failure.
- 2026-07-31: Bounded controller probes did not justify another scalar
  promotion. Small changes to sagittal capture, yaw damping, heading hold,
  duty factor, and frequency were sharply phase-sensitive. A global angular
  damping reflex raised aggregate score from `97.2941` to `99.1447`, but made
  the previously passing slippery-tilted case miss its deadline; applying the
  same reflex only after causal backward-impact classification was worse. Both
  probes were reverted. This is further negative evidence against tuning a
  phase-agnostic scalar vector or exploiting one fixed impact clock.
- 2026-07-31: Runtime already computed per-gate recovery progress but discarded
  it before persistence. Trajectory rows now retain the full component map;
  Studio shows the weakest gate and includes it in copied Agent frame context.
  Fresh Runs `run-35490c269f32a2bf` (loaded backward) and
  `run-82f74d3aa2cc2c7f` (slippery diagonal gap) are compared in Studio
  `studio-e11ef406d089866a`. At the deadline A visibly remains upright with
  four-foot support but shows `angular speed · 91%` on the nearest rendered
  frame, while B is already stably resumed. The browser warning/error console
  was empty. The locked four-case aggregate and all physical metrics remain
  exactly `97.2941`.
- 2026-07-31: A final bounded ML lane exposed eight per-leg local foothold
  parameters: body-frame sagittal shift and extension for FL/FR/RL/RR. The
  readable Program projects them only onto an unloaded planned-stance or
  late-swing leg during Runtime-owned disturbance/recovery, with physical
  bounds of `-12..12 mm` sagittal and `-6..10 mm` extension. A zero actor
  reproduced the Program loaded-impact Run exactly, including score
  `31.5191656431`, `2.151 s` recovery, `0.348217 rad` peak tilt, and
  `0.025942 m/s` tracking error.
- 2026-07-31: Training recovery reward now explicitly permits the Program's
  real `locomotion` mode, so the event-centered Skill rewards in-motion target
  progress rather than an unreachable recovery-only label. The `16384`-step
  PPO run completed eleven real disturbance episodes and published immutable
  result `training-b83e57d5a4f00cdf` / Policy
  `solo12-local-foothold-impact-be8796bd2ffe4ad8`. Checkpoint `8192` was
  ineligible at `0.5278 rad` maximum tilt; checkpoint `16384` worsened to
  `1.2732 rad` and only `0.5070` minimum task progress. Selection restored
  checkpoint zero, and no learned Policy was promoted.
- 2026-07-31: This is representation evidence, not a request for more PPO
  steps. Program-side planned support safely limits where a residual is
  applied, but the actor does not receive that internal planned-support
  semantic as an explicit policy input. Per-leg outputs therefore do not by
  themselves make the contact-phase choice identifiable. The next ML attempt
  must either publish a typed planned-versus-measured support input or let the
  Program own support selection and learn a smaller observable correction.
- 2026-07-31: Full-mission diagnostic Runs compare the unchanged Program
  (`run-4bbf2374cb9a72a5`) with learned checkpoint `16384`
  (`run-32239b27b142afd6`) in Studio `studio-130fdabaa0aba78a`. The learned
  subject remains upright at the lateral impact but times out recovery at
  `5.357 s` versus `1.402 s`, advances only `2.500 m` toward the target versus
  `2.866 m`, and reaches `0.228 m` commanded cross-track error. Browser
  playback and the fixed-world plot show sustained lateral veering and
  post-impact speed oscillation rather than a fall; the warning/error console
  is empty. The failed checkpoint is therefore a real control/representation
  regression, not a renderer or replay failure.
- 2026-07-31: The follow-up moved discrete support selection back into the
  Program and exposed only two shared continuous residuals: selected-foot
  sagittal shift and extension. Exact zero-residual replay matched the Program
  over all `18,410` rows and every qpos/qvel/action/command field. The
  `12,288`-transition run `training-0d00b17889fccd07` nevertheless completed
  only seven Episodes. Checkpoints `4096`, `8192`, and `12288` all failed
  deterministic curriculum eligibility; selection restored checkpoint zero.
  The frozen diagnostic Policy is
  `solo12-support-selected-impact-de4bdacfd8e49e91`.
- 2026-07-31: Locked held-out checkpoint `12288` evaluation confirmed severe
  contact-phase overfitting: aggregate `22.9613` versus Program `97.2941`.
  Lateral nominal improved slightly (`102.2443` versus `101.4677`), while
  loaded, slippery, and diagonal-gap cases regressed; diagonal-gap scored
  `-46.6831`, timed out recovery, drifted `0.3407 m`, and made only about
  `0.0195` final task progress. The actor's physical mean output remained
  below `0.08 mm`, showing that discontinuous contact selection can amplify a
  numerically tiny target residual. More PPO steps on this surface are not
  justified.
- 2026-07-31: That evaluation exposed a Harness evidence gap: internal
  bounded evaluation-cache results carried deterministic Run ids without
  materialized trajectories, so Studio could not open them. Internal
  Research/Candidate screening still uses the bounded cache, but explicit
  `mujica evaluate` now executes every locked case as an immutable Run and
  returns exact Studio argv plus artifact entries. The current Program suite
  materialized `run-99b2260d8dd64d03`,
  `run-f89c42ff32f0f8c6`, `run-43d12f5f975199d1`, and
  `run-c2d5b552048381e8`; all four complete artifact closures were verified
  and aggregate remains exactly `97.29408564955115`.
- 2026-07-31: Studio `studio-1f07883d30e0889c` compares the newly
  materialized diagonal-gap Program Run `run-c2d5b552048381e8` with learned
  checkpoint Run `run-1a93058f02d5841d`. At the shared `8.34 s` deadline the
  Program is upright and `STABLE LATCHED`; the learned subject is hunched on
  the wrong support topology and `RECOVERY TIMED OUT`. Fixed-world evidence is
  `1.468 m / 2.1×` path-to-net for Program versus `0.342 m / 7.8×` for the
  learned subject. Studio now labels the latter
  `Recovery timed out · phase metrics local-only` instead of presenting a
  local phase pass as whole-Run success. The browser console was empty.
- 2026-07-31: The next learning lane should not increase generic PPO budget.
  First make Episode/event/support-phase coverage an executable Training gate.
  Then use a bounded offline reflex search or safe initializer over causal
  impact direction, planned-versus-measured support gap, body tilt, and angular
  velocity. Distill only a contact-consistent continuous target correction,
  with the Program retaining the discrete support route and the locked
  four-case Mission retaining promotion authority.
