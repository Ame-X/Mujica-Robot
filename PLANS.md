# Mujica work plans

Plans coordinate one capability slice across schema, Runtime, Controller, evidence, and tests. They are execution records, not the durable specification; stable invariants move into `docs/design/`.

Each active Plan uses the same contract:

- `Outcome` states the observable robot capability, not an implementation activity.
- `Context` names the measured bottleneck that makes this slice next.
- `Scope` fixes what may and may not change so an Agent cannot broaden the task silently.
- `Acceptance` is the release contract. A Plan completes only when every item has evidence.
- `Development emphasis` names the current `design-heavy`, `balanced`,
  `behavior-heavy`, or `design-reassessment` mode, its evidence, budget bias,
  exit condition, and switch-back condition.
- `Work` is the short ordered checklist and may evolve as evidence changes the route.
- `Findings and decisions` records why important choices changed; durable rules are copied into design docs.
- `Progress log` cites immutable Runs, Experiments, Revisions, verification records, scores, and tests.

There is normally one primary active capability Plan, although orthogonal
infrastructure and safety slices may overlap it. Follow-on work gets a new Plan
instead of extending a completed acceptance contract. Every file in `plans/`
must appear exactly once in this index; `bun run check:docs` enforces that
coverage.

## Active plans

| Plan | Outcome | Updated |
| --- | --- | --- |
| [Integrated Mission development](plans/integrated-mission-development.md) | Use one no-reset Mission as the shared north star for embodiment, Controller, and ML work while preserving local Skill tests for diagnosis. | 2026-07-28 |
| [Solo12 robust speed transfer](plans/solo12-robust-speed-transfer.md) | Close support-phase, payload, friction, settling, and motion-quality gaps in the continuous start–run–impact–resume–stop mission without regressing accepted capabilities. | 2026-07-31 |
| [Solo12 impact touchdown reflex](plans/solo12-impact-touchdown-reflex.md) | Give the current running Controller a subject-matched autonomous research lane, safely reject continuous touchdown synchronization, and route the next attempt to a contact-event or constrained-target mechanism. | 2026-07-31 |
| [Solo12 physical running evidence](plans/solo12-physical-running-evidence.md) | Distinguish grounded fast trot from an airborne running trot using measured contact evidence, then attempt a bounded gait intervention without losing the complete speed Mission. | 2026-07-30 |
| [Solo12 contact-coupled command control](plans/solo12-contact-coupled-command-control.md) | Make declared base-velocity and foot-contact observations causally govern propulsion and swing, then use the locked phase Judge to select Controller, bounded RL, or design reassessment. | 2026-07-28 |
| [Solo12 self-righting inception](plans/solo12-self-righting-inception.md) | Decide from comparative static and bounded dynamic evidence whether the rigid source-grounded robot or a minimal passive recovery cage has a credible four-pose self-righting mechanism before Controller search or RL. | 2026-07-28 |
| [Articulated delay-resilience loop](plans/articulated-delay-resilience-loop.md) | Remove delayed-observation left/right recovery regressions using complete no-reset Mission evidence and bounded Controller/RL authority. | 2026-07-25 |
| [Self-righting capability and morphology study](plans/self-righting-capability.md) | Prove recovery from front, back, and side resting poses, comparing the current rigid body with an articulated torso before adding a waist to the robot design. | 2026-07-24 |

## Candidate plans

| Plan | Outcome | Updated |
| --- | --- | --- |
| — | — | — |

## Completed plans

| Plan | Outcome | Updated |
| --- | --- | --- |
| [Portable project closure](plans/portable-project-closure.md) | Made fresh clones distinguish source validity from execution readiness, recover locked authority artifacts by content hash, and prove the boundary with a fresh simulation and Studio in clean-checkout CI. | 2026-08-12 |
| [Reproducible Run storage](plans/reproducible-run-storage.md) | Made compact, locally rendered Run evidence the default, moved historical Studio playback to WebGL, and reclaimed 76.15 GB from 1,259 verified legacy Runs. | 2026-08-10 |
| [Live interactive Studio](plans/live-interactive-studio.md) | Let a human and Coding Agent launch, observe, command, perturb, diagnose, and compactly preserve an authoritative local MuJoCo session without a pre-baked full-rate trajectory. | 2026-08-05 |
| [Repository artifact hygiene](plans/repository-artifact-hygiene.md) | Separated local immutable evidence from Git, retained a 55 MB fixture catalog, reduced the complete push bundle from 188 MB to 13 MB, and installed executable growth limits. | 2026-08-05 |
| [Studio research timeline](plans/studio-research-timeline.md) | Made research Sessions, Experiments, Reviews, training lineage, and synchronized accepted/candidate replay legible in one human–Agent cockpit. | 2026-07-28 |
| [Authority-scoped source identity](plans/authority-scoped-source-identity.md) | Split Evaluator, Training, and Hardware evidence into fail-closed executable source closures, so unrelated governance or presentation work no longer invalidates robot authority. | 2026-07-30 |
| [Solo12 continuous locomotion envelope](plans/solo12-locomotion-envelope.md) | Executed and honestly verified one no-reset start, acceleration, fast-trot, deceleration, braking, and stable-stop capability; the readable teacher passed 27 protected regression cases, so localized residual learning was not warranted. | 2026-07-30 |
| [Solo12 Policy actor cadence](plans/solo12-policy-actor-cadence.md) | Froze a 50 Hz zero-order-hold actor contract from deterministic Training checkpoints through Policy, Controller, Judge, and Studio; the deployment-bound selector rejected all non-material PPO checkpoints and retained the Program baseline. | 2026-07-29 |
| [Phase-honest command evidence](plans/phase-honest-command-evidence.md) | Required every commanded phase to prove signed world-frame motion, rejected thrashing/no-motion false positives, corrected Research promotion semantics, and reclassified the Solo12 command foundation as failing. | 2026-07-28 |
| [Bounded Studio derived cache](plans/bounded-studio-derived-cache.md) | Let humans and Agents repeatedly generate and open exact Studio views without duplicating replay bytes or growing local projection history without bound. | 2026-07-28 |
| [Solo12 command foundation](plans/solo12-command-foundation.md) | Extended the readable four-beat mechanism into stop, forward, reverse, lateral, yaw, delayed, disturbed, and 20-second no-reset command-tour evidence while retaining standing and forward locomotion. | 2026-07-28 |
| [Solo12 readable locomotion foundation](plans/solo12-readable-locomotion.md) | Established a four-beat source-grounded crawl under locked composite evidence, rejected a sliding false positive through Studio/contact inspection, retained standing, and fixed dense replay timing. | 2026-07-28 |
| [Solo12 disturbance-standing capability](plans/solo12-disturbance-standing.md) | Established an Assembly-qualified modern quadruped standing capability across nominal, four-direction disturbance, plant variation, and latency cases, then improved its readable Controller through Mujica's autonomous research loop. | 2026-07-28 |
| [Solo12-informed quadruped baseline](plans/solo12-informed-baseline.md) | Exercised a traceable modern 12-DoF robot through Mujica, established its first honest standing evidence, and repaired the blocking Harness gaps found in use. | 2026-07-28 |
| [Embodiment-first quadruped design cycle](plans/embodiment-first-quadruped-design-cycle.md) | Compared the demo-family embodiments, added static/dynamic mechanism evidence, and retired that family as the design north star after prior-art research selected a source-grounded successor. | 2026-07-28 |
| [Project inception prior-art study](plans/project-inception-prior-art.md) | Required source- and license-verified architecture research before committing a new robot to iterative development, and selected a Solo12-informed quadruped adaptation. | 2026-07-28 |
| [Routed Studio workspace](plans/routed-studio-workspace.md) | Turned one generated Studio into a deep-linkable project workspace with route-owned static evidence projections. | 2026-07-28 |
| [TypeScript React Studio foundation](plans/typescript-react-studio-foundation.md) | Made the primary Studio surface a typed, locally generated React application while preserving immutable evidence and the complete legacy debugger during incremental migration. | 2026-07-28 |
| [Lateral-reach recovery co-design](plans/lateral-reach-recovery-co-design.md) | Bounded a four-foot reach/contact hypothesis, froze its viable non-promoted mechanism, and preserved the failed complete-Mission evidence that now motivates design reassessment. | 2026-07-27 |
| [Causal continuous Mission graph](plans/causal-continuous-mission-graph.md) | Made every Training and Judge episode advance from observed robot/environment events instead of a memorized wall-clock script. | 2026-07-25 |
| [Local design preview foundation](plans/local-design-preview-foundation.md) | Generated inspectable compiled-robot views and structural facts locally without checking derived images into Git. | 2026-07-27 |
| [Review-guided Development Work Orders](plans/review-guided-development-work-orders.md) | Turned the current executable Development Review into exact controller-code and RL-policy work that an Agent ran and the locked Judge rejected without changing authority. | 2026-07-24 |
| [Executable Development Review](plans/executable-development-review.md) | Joined each robot requirement to compiled design constraints, locked capability evidence, north-star status, and the next governed intervention. | 2026-07-24 |
| [Project-first Workspace](plans/project-first-workspace.md) | Made an independently chartered six-legged robot a first-class Workspace project that can be created, selected, simulated, and opened from Studio. | 2026-07-24 |
| [Frozen Hardware State ABI](plans/frozen-hardware-state-abi.md) | Froze named state coordinates from MuJoCo through Driver, Capture, Audit, CLI, and Studio. | 2026-07-24 |
| [Digital Twin Residual Audit](plans/digital-twin-residual-audit.md) | Quantified exact one-step disagreement between device telemetry and its frozen MuJoCo twin for shared human/Agent diagnosis. | 2026-07-24 |
| [Device Telemetry Replay](plans/device-telemetry-replay.md) | Projected integrity-checked Hardware Capture episodes through their frozen digital twin for shared human/Agent inspection. | 2026-07-24 |
| [Human-reviewed Research Outcomes](plans/human-reviewed-research-outcomes.md) | Preserve exact accepted/candidate MuJoCo review pairs across KEEP and REVERT for the human half of the research loop. | 2026-07-24 |
| [Human-guided Research Briefs](plans/human-guided-research-briefs.md) | Bound human visual hypotheses into governed Agent/ML experiments without widening Judge authority. | 2026-07-24 |
| [Human–AI debugging workspace](plans/human-ai-debugging-workspace.md) | Gave humans and Coding Agents one provenance-bound visual and headless debugging context. | 2026-07-23 |
| [Driver command-lease watchdog](plans/driver-command-lease-watchdog.md) | Make the frozen Driver autonomously stop and latch when host commands disappear. | 2026-07-23 |
| [Fail-closed decision deadlines](plans/fail-closed-decision-deadlines.md) | Reject late Controller or Policy decisions before dispatch and independently reject expired transport at the Driver watchdog. | 2026-07-23 |
| [Fail-closed device health](plans/fail-closed-device-health.md) | Make negotiated device health a typed pre-Controller and pre-dispatch safety gate with immutable negative evidence. | 2026-07-23 |
| [Frozen Driver Package deployment](plans/frozen-driver-package-deployment.md) | Bound the exact device-I/O package, executable, Harness source, and dependency locks to Bundle authorization, Capture, and Verification identities. | 2026-07-23 |
| [Latched-stop fault isolation](plans/latched-stop-fault-isolation.md) | Isolated unsafe actuator channels, proved health while the Driver remained stop-latched, and required a new authorized session before any recovery actuation. | 2026-07-23 |
| [Policy Revision shadow deployment](plans/policy-revision-shadow-deployment.md) | Ran a Judge-kept experimental neural Policy against device telemetry without promoting it or granting actuation authority, and removed its first-frame inference miss. | 2026-07-23 |
| [Shadow hardware commissioning](plans/shadow-hardware-commissioning.md) | Connected a frozen Controller observe-only, proved applied Actions and state freshness, and required audited stop acknowledgements before ordinary actuation. | 2026-07-23 |
| [Plant-compatible history-aware Policy](plans/plant-compatible-history-policy.md) | Transferred capture-derived physical calibration to a bounded-history Assembly and enforced program-reference gates on delay-aware learned residuals. | 2026-07-23 |
| [Capture-calibrated robust Policy research](plans/capture-calibrated-robust-policy-research.md) | Let an Agent run governed PPO experiments against capture-derived dynamics while gate-first robot Benchmarks prevent average-score regressions. | 2026-07-23 |
| [Safe hardware capture sessions](plans/safe-hardware-capture-sessions.md) | Execute a frozen Controller against a driver through a safety-supervised protocol and publish calibration-ready, provenance-bound device captures. | 2026-07-23 |
| [Evidence-bound system identification](plans/evidence-bound-system-identification.md) | Fit simulator plant parameters from immutable time-series captures and promote an auditable Domain Profile for the next Training cycle. | 2026-07-23 |
| [Sim-to-real domain profiles](plans/sim-to-real-domain-randomization.md) | Trained frozen Policies across provenance-bound physical uncertainty and judged them on fixed held-out plant combinations. | 2026-07-23 |
| [ML motion-quality autoresearch](plans/ml-motion-quality-autoresearch.md) | Trained and governed a quality-aware residual Policy through an AI-authored experiment, frozen-policy Judge evaluation, regression protection, and visual comparison. | 2026-07-23 |
| [Motion-quality judgement and comparison](plans/motion-quality-comparison.md) | Made visible gait defects measurable and let humans compare two authoritative MuJoCo Runs on one synchronized Studio clock. | 2026-07-23 |
| [Visual simulation debugger](plans/visual-simulation-debugger.md) | Rendered authoritative MuJoCo motion in Studio with synchronized frame, Event, telemetry, and copyable Agent context for human-Agent debugging. | 2026-07-23 |
| [Research Lab V2](plans/research-lab-v2.md) | Unified controller, ML, and complete-robot autoresearch behind one isolated source-editing protocol, immutable experiments, frozen-policy evaluation, and locked robot judgement. | 2026-07-23 |
| [Upright locomotion quality](plans/upright-locomotion-quality.md) | Added yaw-invariant torso tilt evidence and published a zero-violation upright Controller across twelve hard cases while retaining four completed capability suites. | 2026-07-23 |
| [Extreme traction and pitch stability](plans/extreme-traction-pitch-stability.md) | Added signed pitch evidence and multi-seed severity-aware recovery, making `friction = 0.1` a hard capability without regressing four completed suites. | 2026-07-23 |
| [Low-friction traction recovery](plans/low-friction-traction-recovery.md) | Added signed slip/contact evidence and published deployable recovery through hard `friction = 0.2` while retaining completed command and spatial gates. | 2026-07-23 |
| [Command transitions and braking](plans/command-transitions-and-braking.md) | Made scheduled commands executable and gated stopping, reversal, settling, overshoot, and delayed braking without regressing prior locomotion. | 2026-07-23 |
| [Command-conditioned locomotion](plans/command-conditioned-locomotion.md) | Made Task motion intent executable and published a zero-violation controller across stop, forward, reverse, lateral, yaw, delay, and disturbance without regressing spatial robustness. | 2026-07-23 |
| [Evidence-guided compound recovery](plans/evidence-guided-compound-recovery.md) | Added evidence-ranked diagnosis, fixed gate-first research governance, and published an all-gate-passing delay/disturbance recovery Robot Revision. | 2026-07-23 |
| [Executable Controller interfaces](plans/executable-controller-interfaces.md) | Added explicit Program Controller I/O contracts, pre-Runtime compatibility enforcement, and human/Agent discovery of legal Assembly combinations. | 2026-07-23 |
| [Complete harness audit](plans/completion-audit.md) | Closed the audited Candidate, Revision, Component inventory, Policy compatibility, Studio, typed configuration, structural mounting, and hardware-boundary gaps. | 2026-07-23 |
| [Forward locomotion milestone](plans/forward-locomotion-milestone.md) | Added honest net-motion scoring, seeded robustness cases, a promoted walking Robot Revision, and periodic residual-policy research. | 2026-07-22 |
| [Quadruped policy autoresearch](plans/quadruped-policy-autoresearch.md) | Added force-aware residual PPO, complete evaluator identity, immutable training experiments, and a budget-aware Policy Revision. | 2026-07-22 |
| [Quadruped autoresearch loop](plans/quadruped-autoresearch-loop.md) | Delivered a bounded autonomous loop with immutable experiments, compact memory, gates, and child revisions; 43 real experiments improved the controller and exhausted its neighborhood. | 2026-07-22 |
| [Mujica foundation](plans/mujica-foundation.md) | Delivered the first complete robot assembly, execution, training, evaluation, and revision loop. | 2026-07-22 |
