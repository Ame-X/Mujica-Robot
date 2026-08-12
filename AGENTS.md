# Mujica contributor guide

Mujica is an AI-native robot development harness. Domain correctness, reproducible evidence, and a complete executable loop take priority over compatibility while the project is pre-alpha.

## Product invariants

- A robot is a folder. A workspace discovers projects but owns no robot assets.
- Assemblies are hardware programs; components are self-described packages.
- Robot development includes embodiment design, Controller development, and Policy learning. Mujica does not assume that the robot is already designed when optimization begins.
- Robot source compiles before it executes. Raw assembly JSON never runs directly.
- Controllers and trainers are programs. Tasks are tests. Objectives are benchmarks.
- Program Controllers declare their required Observation subset and complete produced Action contract; incompatible Assembly pairs fail before Runtime invocation.
- Plant-specific Program Controllers consume geometry and contract facts through
  an explicitly declared, versioned compiled-model Runtime context. Do not
  duplicate MJCF dimensions as unbound Controller tuning parameters.
- Training and evaluation are separate operations. Evaluation consumes a frozen Policy Artifact.
- Events are the debugging protocol. Completed runs and policies are immutable artifacts.
- Capability gates outrank aggregate score. Research preserves every passing
  gate. An Objective may additionally name still-failing protected capability
  gates: their normalized severity may not regress, and an improvement to them
  outranks aggregate feasibility severity and score.
- Judge the absolute Task outcome and the engineering materiality of a change
  before interpreting a relative delta. A positive delta is not evidence that
  the capability exists, and a deterministic but immaterial delta is not an
  optimization success. Research may preserve such an experiment under its
  predeclared selection rules, but reports must still call the Task failing and
  must not let aggregate score obscure that fact.
- A Coding Agent edits files and invokes the same CLI as a human; it does not manipulate a 3D scene as source state.
- A kept Development Candidate creates a new Robot Revision with explicit lineage.

## Project inception research

A real robot project starts with a Prior Art Study, before its first capability
Plan or substantial morphology iteration. Search primary repositories, project
documentation, and papers for existing robots that already address the mission.
Inspect promising repositories with shallow clones outside the workspace and
record the upstream URL and exact commit.

The study must say plainly what is actually open. Verify software, firmware,
electronics, CAD, meshes, simulation models, trained weights, and documentation
as separate asset layers; a public repository or licensed MJCF does not prove
that the hardware is open. Read model-directory and submodule licenses instead
of assuming the root license covers them. Do not fork, vendor, or copy an asset
until its source boundary, attribution, and redistribution obligations have
been recorded.

End the study with one explicit route: adapt a licensed upstream architecture,
fork a selected source while preserving its history, combine separately
licensed references behind clear boundaries, or design from scratch with a
reason the available work does not fit. A human reviews the candidate forms
before one becomes the design baseline. Generated previews and research images
remain local; third-party source assets enter Git only as an intentional,
licensed dependency with provenance.

An explicitly labelled `demo-fixture` may skip the full comparison when its
only purpose is exercising the Harness. It cannot become a robot's north-star
baseline or receive substantial Controller/RL optimization without completing
the study. If an existing project reaches repeated structural failures without
one, stop behavior spending and perform the study retroactively.

This boundary is executable. Every `mujica.json` declares either a
`prior-art-study` path or a `demo-fixture` purpose with the fixed
`prior-art-study-required` promotion gate. `mujica validate` parses and
cross-checks the study; `project inspect` exposes its status and content hash;
and `project work` refuses to generate autonomous development work for a demo
fixture. Do not bypass that refusal by invoking a Research Lab directly. A
valid study compares at least four primary references, records at least two
exact repository commits and inspected paths, separates seven asset layers,
selects one reuse route, keeps human form review mandatory, and requires
attribution records before it can authorize copying third-party assets. A count
of repositories is not search coverage: the study also owns at least three
question-led discovery tracks, links every track to declared primary evidence,
states why broad search may stop, preserves known unknowns, and declares the
events that make the decision stale.

Every real-robot study covers the reusable physical architecture, mission-
critical capability precedent, and asset/license boundary even when those
tracks select different sources. A new capability, repeated structural
failure, changed mission, changed license, or stale upstream may trigger a
targeted refresh without erasing the original decision. Run that refresh before
spending another Controller or Training budget when the missing evidence could
change the embodiment route. Record a failed bounded clone or unavailable asset
honestly and continue from exact remote source bytes when possible; never turn
network success into an evidence requirement.

## Adaptive development emphasis

Robot development is an evidence-driven loop, not a design-then-RL waterfall and
not an RL-first optimization problem. Design, Controller, and Policy lanes may
all remain available, but the Agent must deliberately choose where the next
bounded development budget goes.

Every new or materially updated capability Plan declares a `Development
emphasis`:

- `design-heavy`: iterate morphology, geometry, joints, actuators, sensors,
  Assembly composition, and task feasibility; use cheap deterministic probes
  and simple Controllers before substantial Training.
- `balanced`: co-design the plant and behavior when both remain plausible
  bottlenecks; prefer experiments that distinguish them.
- `behavior-heavy`: keep the compiled plant fixed while Controller/RL work has
  a credible path and locked evidence shows behavior—not embodiment—is the
  limiting surface.
- `design-reassessment`: stop increasing Controller or Training budget and
  revisit embodiment assumptions after a behavior plateau or repeated
  physically equivalent failures.

At project start, default to `design-heavy`. Before allocating substantial RL
budget, inspect the compiled Design Preview, validate the design envelope, run
low-cost scenarios with a readable Program Controller, and establish that the
required contacts, reach, actuation, sensing, and state transitions are
physically available. These probes are feasibility evidence, not capability
claims.

When two or more embodiment candidates are plausible, encode the family as a
checked-in Design Study: name one baseline, give every candidate a falsifiable
physical hypothesis, hold the sampled probe budget and required poses constant,
and inspect both the machine-readable result and locally generated comparison
page. Do not commit the generated HTML or image assets. A passing static screen
only authorizes the next bounded dynamic probe; it does not authorize RL or
accept the design.

Static Design Analysis and dynamic Runtime execution must use the same
disallowed-self-contact predicate. A Design Study may pass a pose only from its
authoritative collision-free selection with a `CONTACT_OPPORTUNITY` outcome;
the raw highest-contact sample is diagnostic data and can never satisfy a gate.
A checked-in dynamic probe may run only after its exact candidate passes the
current static Study. Partial dynamic success remains scenario-level evidence,
not an aggregate capability claim. The Probe must preserve phase-level
mechanism witnesses: closest-to-upright state, maximum supporting feet, final
state, collision steps, exact collision pairs with their first/last phases,
and joint-limit margin. Contact-mechanism claims must use measured Runtime
contact forces, not pre-action Controller telemetry. A momentary contact is a
witness, not retained support: every dynamic Probe authors a positive dwell
and reports the longest continuous interval that satisfies it. Route a
candidate back to `design-reassessment` when a required Scenario never creates
the declared contact mechanism. Keep it in bounded
`design-reassessment` at the embodiment–Controller interface when every
Scenario creates contact but any one fails the declared dwell. Route to
`balanced` co-design only after every Scenario retains the mechanism and the
remaining failure lies in safe rise or stabilization. None of these routes
authorizes Training; only a passing declared dynamic gate may justify a
separately bounded Training decision.

Switch emphasis from design toward behavior only when no known design-envelope
failure or physical impossibility blocks the current capability and simple
execution demonstrates a viable mechanism. Switch back toward design when any
of the following is observed:

- multiple bounded Controller/RL attempts REVERT on the same locked blocker;
- more Training changes reward or smoothness without changing the failing
  physical outcome;
- failures persist across meaningfully different algorithms, seeds, or safe
  action budgets;
- required contacts, joint workspace, torque, sensing, clearance, stability,
  or recovery transitions are absent from the compiled plant;
- visual inspection and Runtime evidence agree on a structural hypothesis.

A sequence of bounded probes is one causal argument, not a pile of unrelated
latest results. When several interventions address the same transition, author
a checked-in Design Experiment Series. Name the one retained safe mechanism,
protect its exact Scenario-level dwell/collision/joint-margin witnesses, mark
reverted intervention classes as exhausted, and derive the next development
surface and exit condition. A later Work Order must consume that series instead
of resetting routing from the latest Probe. Do not call an exhausted scalar,
feedback, or Training representation "balanced co-design" again unless new
evidence changes the physical mechanism. New dynamic Probes freeze the exact
executed Controller package inside their ignored local artifact; a legacy
result without source closure may guide conservative routing but cannot claim
full reproducibility or authorize Training.

A screenshot alone never proves a design defect, and a Training curve never
proves a capable robot. Use the cheapest discriminating experiment, record the
switch reason and exit condition in the Plan, and let locked Judges retain
promotion authority. A Development Work Order lists eligible lanes; it does not
require the Agent to spend equal budget on them or to continue an exhausted RL
lane.

Before interpreting a learned-policy result, verify the execution contract
rather than inferring it from losses or changed model bytes. A Program-residual
run must record non-zero effective actor authority, non-zero applied residual
in frozen evaluation, and exposure to every declared step-share curriculum
entry. Zero-authority or zero-exposure runs are Harness failures, not evidence
that an algorithm plateaued. A finite training budget that cannot reach the
declared mixed curriculum must be increased or the curriculum redesigned
before spending it.

Treat a readable Program Controller as an executable prior, not merely a
baseline to discard when Training begins. Every residual-learning lane includes
an immutable zero-residual checkpoint and may select a learned checkpoint only
when fixed per-capability probes show a material improvement without a protected
regression. Restoring step zero is a valid scientific result. When a strong
Program already passes the broad suite, do not keep increasing generic
whole-episode residual budget after a bounded run produces only noise-scale
changes. Localize the remaining deficit and train a narrower correction with a
causal state trigger, finite authority, and an explicit hand-back to the
Program; otherwise route the next budget to Controller or design work.

Checkpoint selection executes the exact actor cadence that the resulting
Policy will deploy. Training authors the integer period, mandatory step-zero
phase, and zero-order hold; deterministic probes reset that tick per Episode
and Policy architecture freezes it. A Controller with a different cadence
fails closed. Do not make PPO appear cadence-aligned by repeating one sampled
Action and treating every held physics transition as an independent policy
decision. A slower rollout actor requires decision-boundary reward, discount,
log-probability, value-target, and advantage aggregation.

Training checkpoint evidence uses the same physical units, transient averaging
window, hold semantics, and valid-sample rules as the locked Judge for every
Objective-derived gate it claims to screen. An instantaneous gait sample is
not terminal transition evidence, and a channel peak is not an average-quality
gate. Deterministic Training probes use separate seeds from promotion cases,
so small held-out differences are expected; do not “fix” that boundary by
selecting weights on Judge seeds.

An immutable diagnostic checkpoint may seed a new bounded Training run even
though it has no promotion or hardware authority. Bind the exact checkpoint
model, normalizer, evaluation bytes, and parent identity. When a Program
residual architecture is bound to source that has since moved, explicitly
consume the parent Policy's hash-verified frozen Program prior instead of
silently substituting the current Controller or overwriting it. Include the
imported checkpoint as the child run's step-zero safety baseline, retain a
trust region around it, and require material improvement without a protected
regression before selecting later weights.

Prefer the lowest-dimensional typed learning surface that preserves the
analytic Controller's physical constraints. Named parameter, contact,
centroidal, and WBC-target residuals precede per-actuator torque residuals.
Every learned parameter declares its unit, scale, bounds, and exact zero
semantics, and the zero actor must reproduce the Program before Training is
allowed to interpret a delta. Step-zero equivalence includes every
Runtime-owned supervisor fact delivered to the Program—not only the residual
authority gate. Training rollouts, deterministic checkpoint probes, frozen
Policy execution, and ordinary Program Runs must forward the same causal
Runtime state before each Program action; any mismatch invalidates the Training
run rather than constituting evidence against the Controller.

Program-derived Policy features are a separate causal ABI from the Robot
Observation contract. Declare each feature's telemetry source, size, bounds,
default, units, sample age, and normalization; freeze that exact contract in
the Policy Artifact and use it unchanged in rollout, deterministic probes,
evaluation, and deployment. Do not expose future Task state, post-event labels,
Judge results, or hidden supervisor decisions. When the Program owns a discrete
hybrid decision such as support-foot selection, the Policy may refine the
selected target through a bounded continuous correction; it does not silently
relearn the discrete route through an under-specified scalar.

When a phase-gated residual receives too few useful transitions, a Skill
curriculum may begin charging Training steps at a later causal Mission phase
only after the exact zero-residual Program has advanced the full plant, sensor
history, Task state machine, disturbance clock, and Controller state from
reset. Do not load a synthetic state snapshot or reset the Program at the
event. Record warmup cost separately, keep ordinary Mission curriculum entries
unshortened, and select checkpoints on full from-reset Mission evidence as
well as the bounded Skill prefix. A zero rollout weight may make that Mission
entry checkpoint-only when actor authority exists exclusively inside the
bounded Skill; it remains mandatory deterministic evidence and at least one
Skill entry must retain positive rollout weight.

A transition budget alone is not evidence of adequate Training coverage.
Before selecting a checkpoint, require and record independent minimum counts
for completed Episodes, actor-active Episodes, relevant Mission events, and
the support/contact-phase bins on which the learned authority is expected to
generalize. Program warmup steps remain a separate cost. If 12,000 transitions
come from only a handful of long Episodes or omit an adversarial support phase,
the run is coverage-incomplete rather than a reason to increase PPO epochs.

Capability acceptance is Assembly-qualified, never project-global. Every
`accepted` Charter stage names the Assembly, Controller, Benchmark, and optional
Revision that earned the claim. A newly compiled or materially changed Assembly
starts unqualified even if its interface is compatible and another project
variant has passing evidence.

When a Controller is intentionally introduced with a plant-specific first
probe, declare its `smokeTest`. Agent discovery and Studio actions use that
route instead of combining the Controller with unrelated project defaults.
When its kinematics or dynamics depend on the plant, declare
`runtimeContext: compiled-mujoco-v1` and derive those facts from the exact
compiled model. Treat model access as plumbing, not as capability evidence:
an analytic IK trajectory still needs contact, force, state-estimation, and
locked task evidence appropriate to its claim.
Absolute Task thresholds such as base height are plant assumptions; do not
reuse them across materially different geometries without an applicability
check or a derived design fact.

Compact joint packages often contain intentional geometry overlap. Represent
legal mounting overlap with explicit MJCF contact exclusions and keep the
visual/collision hypothesis in design provenance. Never tune a Controller or
start Training against a large initial constraint impulse before inspecting the
named contact pair and deciding whether it is a real physical collision.
When a primitive or hypothesized collision envelope becomes the limiting
constraint, compare its critical bounds with the project's pinned,
license-compatible CAD/mesh source or a physical measurement before spending
more Controller or Training budget. If the envelope is wrong, repair the
Assembly, invalidate and rerun the affected locked evidence, and treat earlier
behavior conclusions as model-contaminated rather than training targets.

Standing, disturbance recovery, and self-righting are different evidence
semantics even when they share one stability target. Runtime and Studio must
name which one is being evaluated. A robot that never left the stable envelope
earns standing dwell without claiming self-righting; a push recovery must not be
presented as a fallen-pose recovery.

For a disturbance capability, final drift is not a substitute for transient
containment. Preserve maximum displacement from the Episode's pre-disturbance
base pose alongside final displacement, tilt, recovery time, contact, and
actuator evidence. A Controller that returns to the origin after an excessive
excursion has not passed a bounded-excursion gate.

When the claimed capability is disturbance rejection during locomotion,
recovery must retain the authored non-zero motion command. The recovery target
must constrain both physical stability and command-tracking error for a
positive dwell; stopping first and walking again later is a different
capability. Evaluate it in the same no-reset causal Mission as approach,
impact, resumption, deceleration, and stop. A learned residual may use
Runtime-owned disturbance/recovery state as a bounded authority gate, but that
gate is identity-bearing executable behavior and zero residual must reproduce
the Program Controller exactly.
An analytic prior distilled from a gated residual inherits the same causal
phase authority, ramp, and ordinary-gait zero behavior. Matching only the
residual's numeric output while applying it earlier or for longer is a different
Controller and requires independent evidence.

Impact direction and support decisions must be causal and event-relative.
Freeze the pre-event velocity-error baseline when the Runtime enters the
disturbance, then classify the new delta; ordinary gait tracking error is not
impact evidence. Compare planned support with measured foot force on the same
clock. A nominal gait phase does not prove that the intended stance foot
actually loaded, and a support-aware reflex must publish which measured gap
triggered it, its bounded foot shift, and its release. Lock at least one
previously failing contact-phase seed alongside ordinary direction, load, and
friction cases; a favorable nominal phase cannot stand in for support-phase
robustness.

Moving recovery is a periodic-motion contract, not a standing-still contract.
When a Task declares a causal measurement window, evaluate hard pose and safety
limits from the worst authoritative sample in that window, while evaluating
periodic tracking and stability signals from their causal window mean. Keep the
subsequent positive dwell separate from that measurement window. Do not require
every instantaneous gait sample to satisfy stand-like linear or angular speed
limits, and do not average away a transient tilt, height, contact, or safety
violation.

A conjunctive recovery or mission target must publish its component progress
into immutable trajectory evidence and the human workbench. A single false
`satisfied` bit or aggregate score is insufficient for diagnosis: the Agent and
human reviewer must be able to identify the weakest authored gate on the exact
evaluation clock before changing a Controller, Task threshold, or learning
objective.

Recovery reward modes must match the capability being trained. A moving
recovery that deliberately keeps the Program in `locomotion` must authorize
that mode explicitly; routing reward through `recovery` or `stand` would train
a stop-and-restart task instead. A local learned output also needs policy-visible
causal state for the choice it owns. Program-side projection onto planned
support or measured contact can keep an Action bounded, but hidden Program
semantics do not become learnable merely because the actor has one output per
leg. When bounded checkpoints select zero and learned weights only amplify
tilt, treat that as representation evidence before increasing PPO budget.

Joint activity, root path length, and visual motion are not locomotion
progress. A composite command Task must preserve signed world-frame
displacement or yaw for every non-zero phase, path efficiency and cross-track
motion for planar phases, and drift for stop phases. Forward and reverse phases
must not cancel into one favorable endpoint. A command-tracking tolerance must
be strictly smaller than the smallest non-zero command it covers; otherwise
standing still can satisfy the metric.

Studio may use a tracking camera for close inspection, but command evidence
also needs a fixed-world trajectory and target path. A tracking camera can hide
that a robot is oscillating around one spot. Visual evidence helps humans form
hypotheses and never grants promotion authority.

Scalar evidence and human-facing evidence are complementary. Before accepting,
retaining, or reporting a behavioral result, the Agent must open Studio—or the
project's equivalent replay, render, dashboard, or inspection surface—and
inspect at least one complete representative run. Record the exact artifact
and the observed behavior in the active Plan. If no such surface exists,
record that blind spot; if the surface is ambiguous or conflicts with the
machine-readable result, do not resolve the ambiguity from aggregate metrics
alone and ask a human to inspect it. This is a general development obligation,
not a locomotion-specific promotion rule, and the visual surface does not
replace locked Judge authority.

Human-facing summaries must preserve scope. A local speed, phase, or smoothness
panel may say its own measurements pass only when it also makes any failing
Mission, recovery, or locked outcome visible; it must not present a green
unqualified “gates pass” label for a Run that timed out or failed its primary
capability.

Research selection must not let smoother secondary behavior buy a regression
in an explicitly protected failing capability. Reduce protected-gate severity
first, then use ordinary violation count, aggregate severity, and score to
choose among candidates that respect that boundary. Deterministic coordinate
search does not retry an identical path/value under the same Research program
and Benchmark lock after a KEEP; an external Researcher may revisit it only
with an explicit interaction hypothesis.

Use the cheapest locked discriminator before an expensive Research suite when
one case can falsify a candidate. A Research Lab screening case must already be
a gating case in its locked primary Benchmark and uses the same passing-gate
and protected-severity regression semantics as the full Judge. Screening is
reject-only and ordered from cheap/broad safety toward the current composite
blocker: after every case, a regression may emit `screened-revert` and skip
later screen cases plus the remaining suite. A pass never authorizes KEEP,
Revision publication, or a capability claim. Only the complete primary suite
and declared regressions have promotion authority. Update the ordered screen
when immutable experiments show that an atomic case admits candidates which
fail only in a composite mission. Do not use an ad hoc easier Task or post-hoc
threshold as a screen.

Controller callback duration is host evidence, not behavior identity. Preserve
mean/tail duration and deadline misses in a derived Run sidecar, keep that
sidecar out of result hashes and Judge selection, and never infer target
real-time fitness from a development laptop. Qualify deadlines through the
declared Hardware Capture path on the target. If estimator, WBC, and MPC
naturally run at different rates, declare `deterministic-multi-rate-v1` in the
Program Controller. Runtime owns the exact integer callback step and invokes
due stages in manifest order before the actuator Action head. Keep behavior
scheduling in manifest/trajectory identity and host stage duration in the
non-authoritative performance sidecar. Do not recompute every expensive layer
at actuator rate or call occasional laptop deadline success deployable.

## Change loop

1. Read `PLANS.md` and the active plan for non-trivial work.
2. Confirm or update the Plan's `Development emphasis`, evidence, exit
   condition, and switch-back condition before choosing a lane.
3. Update the relevant design document with any changed invariant.
4. Implement source, project fixtures, and public CLI changes together.
5. Exercise `mujica validate`, `mujica assembly compile`, the local Design
   Preview when embodiment changes, and the affected Runtime loop.
6. Compare the absolute result with the declared Task and capability gates
   before interpreting any score or delta.
7. Open Studio or the equivalent human-facing evidence surface, inspect one
   complete representative result, and record the artifact plus observation in
   the active Plan before KEEP, promotion, or a success report.
8. Run `bun run test`.
9. Never rewrite a completed run or Policy Artifact. Write into a temporary directory and publish atomically.

## Local artifact hygiene

A completed Run is an immutable evidence capsule, not necessarily a full-rate
trajectory. Ordinary Simulation and locked Evaluation persist frozen executable
inputs, complete Events, metrics, score, a digest of the control-rate stream,
and a deterministic compact MuJoCo state replay. Persist every control-rate row
only for an explicitly declared diagnostic or calibration consumer. A Run being
referenced requires its verifiable identity and usable evidence capsule to
remain available; it does not justify retaining redundant raw rollout bytes.
Studio renders compact states locally and may rerun the frozen recipe for a new
execution, but must never present a rerun as the original result.

Runs, Policies, Research records, and other completed evidence are immutable;
generated Studio sites are not. Treat `.mujica/studio/` as a bounded,
rebuildable local projection cache. Open the stable `openPath` reported by the
CLI instead of registering each content-addressed snapshot as a new browser
output. Project Studio retains the latest 64 projections plus its current view,
and Workspace Studio retains the latest 16 plus its current view; use
`mujica studio gc <workspace-or-project> --dry-run` before a tighter cleanup.

Immutability does not imply Git storage. Raw trajectories, Training Runs,
Research Sessions, generated Policies, Revisions, Hardware Bundles, Captures,
Reviews, and similar execution products remain local unless an explicit
artifact publication workflow exports them. Git owns the definitions needed
to reproduce them and compact, reviewed summaries. The only exception is the
bounded fixture catalog in `examples/artifact-fixtures.json`; it exists for
tests and small offline demonstrations, not as an experiment archive. Run
`bun run check:artifacts` before committing, and never widen its allowlist or
size budget merely to make a generated experiment pass.

Every checked-in project must nevertheless have an explicit portable closure.
`mujica.json` names `mujica-artifacts.json`; that lock must declare every frozen
Policy referenced by a Controller or Authority Profile and each current Review
and Work Order. An Artifact may be repository-resident or recoverable from one
HTTPS content-addressed archive with locked byte length, archive SHA-256, and
per-directory hash. A clean clone must pass source validation without local
history, `mujica artifacts hydrate` must publish only verified directories
atomically, and `validate --runtime-ready` must pass afterward. Never let an
ignored local Artifact silently satisfy CI or a release claim.

Do not materialize completed-Run playback as videos or raster frame sequences.
Historical Studio replay is a bounded qpos-derived WebGL scene cache: MuJoCo
derives geometry transforms from the frozen model, and the browser renders
them locally. A Studio snapshot must hard-link verified replay and renderer
files when the source and target share a filesystem, with an ordinary copy only
as a cross-filesystem or unsupported-filesystem fallback. Cache cleanup may
remove generated Studio directories and independently rebuildable replay scene
caches, but must never remove completed Runs or any checked-in asset. Keep
generated screenshots and previews ignored; regenerate them locally after
clone.

Studio tests may read real example evidence but must publish through temporary
`MUJICA_STUDIO_ROOT` and `MUJICA_WORKSPACE_STUDIO_ROOT` directories. Never let
a test rewrite the project's `current.json` or stable `open.html`; those files
express the human/Agent debugging selection, not test state.

Development Review and Work Order tests follow the same rule. Redirect their
derived artifacts through temporary `MUJICA_DEVELOPMENT_REVIEW_ROOT` and
`MUJICA_DEVELOPMENT_WORK_ORDER_ROOT` directories. A test may read the real
project definitions and immutable evidence, but it must not change either
project `current.json` pointer or publish test-only Reviews/Work Orders into the
robot folder.

Repeated fixed-case evaluation may use a bounded, content-addressed
`.mujica/evaluation-cache/`. It is derived data with no promotion authority:
the cache identity covers the exact Runtime, Harness, dependency, model,
Controller, Task, Scenario, Objective, and seed inputs; readers verify the
manifest, key material, exact result bytes, and Run/result identity and fail
closed on any mismatch. Pruning the cache may cost time but must never change a
Judge decision or remove immutable published evidence.

High-frequency Research, Candidate, and screening execution may remain in that
bounded cache. An explicit `mujica evaluate`, however, is an acceptance and
inspection boundary: every selected locked case must publish an immutable
Studio-ready Run and return its exact Run id and reproduction command. A
derived-cache id without a materialized trajectory is not visual evidence.

Do not add placeholder packages. A package boundary must own a concrete lifecycle: TypeScript Core owns schemas/compilation/governance, CLI owns the public protocol, and Python Runtime owns MuJoCo execution and training.
