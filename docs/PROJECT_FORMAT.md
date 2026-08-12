# Mujica project format

Every project contains `mujica.json` and owns all robot assets it references.

```text
project/
  mujica.json
  mujica-artifacts.json
  prior-art-study.json
  development-charter.json
  morphology.json
  development-reviews/<immutable-id>/manifest.json + review.json + report.md
  robots/<id>/robot.json + model.xml
  components/<id>/component.json + model.xml
  assemblies/<id>.robot.json
  controllers/<id>/controller.json + controller.py
  trainers/<id>/trainer.json + trainer.py + model.py
  training/<id>.training.json
  domain-profiles/<id>.domain.json
  calibrations/<id>.calibration.json
  training-research/<id>.training-research.json
  tasks/<id>.task.json
  scenarios/<id>.scenario.json
  objectives/<id>.objective.json
  benchmarks/<id>.benchmark.json + <id>.lock.json
  candidates/<id>/candidate.json
  research/<legacy-id>.research.json
  research/<lab-id>/research.json + program.md
  AUTORESEARCH.md
  research-runs/<legacy-research-id>/results.tsv + <immutable-experiment>/...
  research-runs/<lab-id>/sessions/<immutable-session>/...
  policies/<immutable-id>/...
  policy-revisions/<immutable-id>/manifest.json
  revisions/<immutable-id>/manifest.json
  hardware-targets/<id>.hardware.json
  hardware-drivers/<id>/driver.json + executable + package files
  hardware-bundles/<immutable-id>/...
  capture-plans/<id>.capture.json
  hardware-captures/<immutable-id>/...
  hardware-verifications/<immutable-id>/...
  human-observations/<immutable-id>/manifest.json + draft.json + context.json
  research-briefs/<immutable-id>/manifest.json + brief.json
  runs/<immutable-id>/...
  calibration-runs/<immutable-id>/...
  training-runs/<immutable-id>/...
  training-research-runs/<research-id>/results.tsv + <immutable-experiment>/...
```

IDs use lowercase letters, digits, and hyphens and must match their directory or filename. Relative paths are confined beneath the project or package that owns them. Unknown JSON keys fail validation so typos cannot silently change a robot.

`mujica.json` names one `artifactLock`, normally `mujica-artifacts.json`. The
lock is the portable execution boundary for immutable generated authority: all
Policy IDs referenced by Controllers and Authority Profiles plus the Review and
Work Order selected by their `current.json` pointers. Repository entries must
already exist; archive entries declare one HTTPS archive, exact byte length,
expanded byte length, SHA-256, canonical project-relative directory, and exact
directory hash.
Default validation accepts verified local entries or recoverable archive
entries. Runtime-ready validation accepts only verified local entries.
Hydration never restores Runs, full trajectories, Studio projections, or
training history; those remain evidence or rebuildable local state rather than
clone bootstrap.

`mujica.json` also declares the Stage 0 boundary. A real robot-development
project points `inception.kind = prior-art-study` at a typed study. A Harness
smoke project declares `inception.kind = demo-fixture`, a narrow purpose, and
the fixed `prior-art-study-required` promotion gate. Validation checks the
research source ledger, exact inspected commits and paths, per-layer openness,
question-led discovery tracks, supplemental primary evidence, broad-search stop
condition, known unknowns, refresh triggers, reuse decision, attribution
boundary, and human-review requirement. Demo fixtures may compile and simulate
but cannot receive autonomous Development Work Orders.

`development-charter.json` freezes the project's proposition, operational
domain, exclusions, capability stages, north-star stage/Benchmark, human-review
requirement, compiled design resource envelope, and the exact Benchmark cases
that witness each stage. `morphology.json` names the base body and contact sites
for Runtime diagnosis independently of any four-leg naming convention.
Morphology is carried in compiled output but excluded from executable Assembly
identity, so an observability-only metadata improvement does not invalidate
compatible Policies.

A content-addressed Development Review binds that Charter to one compiled
Assembly/Controller subject, evaluates every named locked Benchmark whose
`compatibleAssemblies` contract includes that subject (an omitted contract
means the baseline Assembly only),
and records resource margins, stage PASS/FAIL, gate findings, hypotheses, and
exact reproduction commands. Passing numerical gates remains
`HUMAN_REVIEW_REQUIRED` when the Charter says visual review is part of
acceptance.

A Human Observation is a separate immutable hypothesis, never part of a Run,
Capture, or Judge result. Its draft selects one Run time (and optional comparison
Run), one verified Hardware Capture transcript event, or one completed Capture
episode time by exact Capture, Bundle, and episode hashes.
Recording reconstructs and freezes the complete evidence context, then binds
observer, timestamp, category, triage severity, confidence, summary, optional
detail/next action, draft hash, and context hash. See [Human–AI debugging
workspace](design/human-ai-debugging-workspace.md).

Every Component manifest explicitly declares center of mass, diagonal inertia, geometry/collision inventory, joints, actuators, sensors, Observation/Action channels, dependencies, configuration schema, mass/cost proxies, license, and attribution. Empty inventories are explicit—for example a Runtime-only telemetry component has no geometry or MJCF joint. Core validates instance configuration, inventory uniqueness, Sensor-to-Observation coverage, and that MJCF-backed inventory names exist in the fragment.

V1 Component configuration uses a closed primitive JSON schema and explicit `{{config.<key>}}` bindings in the MJCF fragment. Defaults are resolved into the compiled Component. Unknown, missing, non-finite, out-of-range, unresolved, or unused values fail compilation, and strings are XML-escaped. This keeps an Assembly parameter edit both agent-readable and executable; see [Typed Component configuration](design/component-configuration.md).

A Component may use top-level `fragment`, structural `mountFragment`, or both. Robot Base MJCF exposes an intentional structural slot with `<!-- MUJICA_MOUNT:<mount-id> -->`; the compiler inserts a selected Component's mount fragment there and rejects missing, duplicate, unknown, incompatible, or multiply occupied exclusive slots. See [Structural Mount slots](design/structural-mount-slots.md).

Every Program Controller declares an `interface.requiredObservations` named subset and a complete ordered `interface.actionChannels` output contract. Each entry fixes its flat size; Action entries also fix numeric bounds. Core checks the interface against a compiled Assembly before Runtime invocation and across project defaults, Benchmark baselines, Candidates, Research definitions, and Hardware Targets. A plant-aware Program Controller may additionally declare a `deterministic-multi-rate-v1` execution schedule. Runtime calls due estimator/planner/WBC stages from its exact integer callback counter and the Controller returns one Action on every actuator tick; the same schedule applies in simulation, Training priors, frozen residual Policies, reflex search, and Hardware Capture. Policy Controllers retain the stronger exact contract hashes stored in their immutable Policy Artifact. They may declare `deterministic-actor-hold-v1` with a positive integer period, mandatory step-zero phase, and explicit zero-order hold; only the raw neural output is held while safety gates, transforms, Program priors, and actuator callbacks remain live. See [Program Controller interface contract](design/program-controller-interface.md).

Task v2 carries one explicit constant episode `motionCommand`: world-frame planar linear velocity in metres per second and body-frame yaw rate in radians per second. Task v3 carries 1–16 control-grid-aligned command segments and exposes only the active segment through the same Observation channel. Task v4 is a zero-command recovery contract with a stable-standing height, yaw-invariant tilt, root-speed, and uninterrupted-dwell target. Task v5 combines scheduled mission intent and recovery, with a fixed control-grid-aligned mobility measurement boundary. A Controller receives motion intent only when its Assembly includes the zero-mass `motion-command-input` Runtime Component. Trajectory evidence records command beside measured motion, and the evaluator compares yaw against free-joint angular velocity rather than the unrelated vertical linear velocity. See [Motion command contract](design/motion-command-contract.md), [Self-righting capability](design/self-righting-capability.md), and [Behavior supervision](design/behavior-supervision.md).

Task v8 binds a no-reset causal Mission to scheduled vector disturbances and a
moving recovery target. `measurementWindowSeconds` is optional and independent
from `holdSeconds`: the former defines the causal evidence window and the
latter defines the subsequent uninterrupted success dwell. Runtime keeps
height and tilt limits hard over the complete measurement window, while
periodic linear/angular speed and planar/yaw command-tracking limits use causal
window means. This lets an authored gait-cycle window reject genuine pose
failures without misclassifying ordinary alternating gait samples as failed
standing.

Scenarios may define seeded initial joint-position and joint-velocity noise in addition to observation noise, friction, payload, external push, and actuator delay. Scenario v3 external pushes own either a fixed-time trigger or a fail-closed `measured-support` trigger. The latter binds an earliest time, bounded trigger window, per-foot force threshold, supporting-foot count, total positive support force, and continuous dwell to compiled contact-sensor evidence. Runtime records the exact trigger witness and never substitutes a wall-clock push after trigger timeout. An optional exact `initialBasePose` freezes world position and a normalized MuJoCo `wxyz` quaternion for resting-pose and recovery cases. Scenario sliding friction is applied to every MuJoCo contact geometry so a low-friction case cannot become inert through geom-pair combination. Objectives may score clipped forward progress while independently gating signed target-direction progress, maximum backward displacement, signed backward pitch, absolute pitch, and absolute pitch rate; a surviving robot that slides or tumbles backward therefore cannot pass as stationary. They may also gate final drift, maximum Episode-relative planar displacement, planar/yaw tracking, transition terminal error, settling, braking-only settling, overshoot, unsettled-transition counts, stability recovery/time/dwell/final pose, joint-limit margin, peak actuator command, and disallowed self-contact. Trajectory rows retain commanded/measured motion, signed pitch/pitch rate, stability-target occupancy, disturbance-trigger evidence, joint-limit margin, self-contact state, and an optional per-foot contact-force vector for deployable diagnosis. Runtime distinguishes standing, disturbance recovery, and fallen-pose self-righting even when they share one stability envelope. Benchmark cases default to `gating: true`; `gating: false` keeps a known challenge in aggregate scoring without claiming it as a release gate. A Benchmark may list `compatibleAssemblies`; the baseline must be included. When omitted, only the baseline Assembly is eligible for Development Review. See [Integrated Mission evaluation](design/integrated-mission-evaluation.md), [Traction recovery](design/traction-recovery.md), and [Solo12 disturbance standing](design/solo12-disturbance-standing.md).

A Domain Profile bounds body-mass, joint-damping, actuator-strength, contact
friction, added observation-noise, and actuator-delay uncertainty for Training.
It declares `synthetic`, `hil`, or `real` provenance; physical profiles require
a confined evidence path, and the evidence bytes participate in identity.
Samples use a dedicated deterministic episode seed and are frozen into Training
and Policy artifacts. Benchmark evaluation remains fixed-Scenario and never
receives a random profile. See [Sim-to-real Domain
Profiles](design/sim-to-real-domain-profiles.md).

A Calibration definition binds an Assembly and neutral base Scenario to at least
two content-hashed Simulation Run v3, external NDJSON, or governed Hardware
Capture episode sources. It
declares synthetic, HIL, or real provenance, bounded plant parameters, a
whole-source validation count, deterministic search budget, and maximum
validation loss. HIL/real definitions require serialized device identity, cannot
consume simulated Runs or loose external paths, and accept only an eligible
Hardware Capture with matching environment and device. The immutable Calibration
Run records the search and proposes a Domain Profile; `calibration promote`
separately revalidates all identities and copies the proposal into source. See
[System-identification captures](design/system-identification-captures.md).

A Research definition names one locked Benchmark, one Assembly, one program Controller, one Markdown instruction program, and one exact controller JSON file. V1 editable parameters are finite numeric `/config/<key>` values with explicit bounds, step size, and search order. Benchmark, task, scenario, objective, assembly, controller source, and runtime files are never delegated to the proposer.

A Training Research definition similarly names one Training JSON file and promoted policy Controller. Candidate Training Runs and Policies are immutable even on REVERT. KEEP advances both mutable pointers and publishes an immutable Policy Revision. Policy identity includes Runtime and Harness source, dependency locks, Trainer, contracts, seed, budget, model content, and the actor execution contract frozen in `architecture.json`. Deterministic checkpoint selection may author `deterministic-actor-hold-v1`; every probe evaluates that exact decision cadence and records inference/held counts. The promoted Policy Controller must repeat the frozen contract exactly. A Policy may retain deterministic `checkpoints/<eight-digit-step>/` model/normalizer/evaluation triples. CLI checkpoint selection is a hash-bound diagnostic execution overlay, not a Controller or Policy mutation; its Run identity is distinct and its authority boundary forbids promotion and hardware execution.

A Policy that consumes Program-derived causal features also contains
`policy-observation-contract.json`. This ABI is distinct from the compiled
Robot Observation contract and freezes every telemetry source, size, bound,
default, unit, sample age, and normalization used by the actor. New artifacts
declare `policyArtifactHashKind: file-bytes-v1`; the architecture and Policy
Observation hashes cover their exact file bytes so TypeScript and Python verify
one cross-runtime identity without depending on JSON numeric formatting.

An Authority Profile lives at
`authority-profiles/<id>.authority.json`. It binds one immutable Policy and may
replace only that Policy's `program-controller-residual` gate. Gate inputs may
name Program telemetry, scalar Policy observations, or scalar
`requiredRuntimeState` supervisor facts. Runtime state is out-of-band: it can
constrain action authority without expanding or retraining the neural
Observation ABI. Missing, non-finite, mismatched, or disallowed inputs fail
closed. A Profile has no release authority; it is consumed only by the
frozen-weight `policy counterfactual` lane.

A V2 Research Lab lives at `research/<id>/research.json` beside its human-owned `program.md`. It selects one `controller`, `policy`, or `development` execution lane; one locked primary Benchmark; zero or more locked regression Benchmarks; exact editable files or trailing-`/**` directory closures; experiment, wall-clock, and optional training-transition budgets; minimum improvement; and an evidence, Policy Revision, or Robot Revision promotion rule. The Agent owns only the declared source closure. Runtime, Harness, Benchmarks, locks, objectives, tasks, scenarios, generated artifacts, and every undeclared project path remain fixed.

Each V2 invocation creates an immutable Session under `research-runs/<lab-id>/sessions/`. Its `results.tsv` is compact Agent memory; every Experiment directory contains proposal metadata, an authoritative source patch, before/after hashes, execution references, frozen evaluation evidence, verdict, manifest, and—when KEEP or REVERT completed successfully—a `review.json`. Candidate work occurs in a disposable project copy. REVERT and CRASH cannot modify source. KEEP uses stale-source checks and a rollback-capable source transaction before publishing the declared Revision. Large content-addressed Runs, Training Runs, Policies, Revisions, and the accepted/candidate Simulation Runs referenced by a Research Review stay in their normal top-level stores.

A Research Review selects one deterministic primary-Benchmark witness after the
Judge decision, while the isolated candidate still executes. It binds complete
Lab/Brief/Session/Experiment/Judge lineage to two integrity-checked immutable
Runs. The Experiment manifest records `AVAILABLE`, `UNAVAILABLE`, or
`NOT_APPLICABLE`; the Session counts successful and failed captures. Review
failure cannot change KEEP/REVERT, and one selected case cannot represent the
full Judge suite. See [Human-reviewed Research
Outcomes](design/human-reviewed-research-outcomes.md).

A Research Brief lives at `research-briefs/brief-<hash>/`. It deterministically
binds one Lab/program/primary-Benchmark-lock identity to 1–16 immutable Human
Observations and their complete evidence contexts. It is a derived,
`research-prioritization` handoff—not source, measured evidence, or a verdict.
Brief and Observation artifact roots are excluded from the Researcher's source
snapshot; the verified Brief travels in the Agent request and is copied into the
Session. `research run --brief` fails closed when the current Lab, program, lock,
Brief, or referenced Observation bytes differ.

Compiled Assemblies have two identities. `assemblyHash` covers the complete Base/Component package provenance; `executionHash` covers the composed MJCF bytes and ordered Observation/Action contracts. A metadata edit therefore changes provenance even when execution is identical. `policy requalify` may derive a new immutable Policy only when the old MJCF and both contracts exactly match the new Assembly. It prefers the ignored local content-addressed cache; a clean clone may use a checked-in requalification proof only when that proof binds the exact source Policy hash and proves equal old/new model hashes. The new proof records this transitive provenance. Otherwise retraining is mandatory.

A Candidate contains a strict `changes` declaration for components, Observation channels, Action channels, Controller files, optional Trainer/training files, and an optional frozen Policy transition. Mujica compiles both Assemblies and rejects the Candidate when this declaration differs from the semantic diff. Controller and Trainer files declared as changed must also appear in `allowedChanges`. `trainer: null` and `policy: null` are explicit evidence that a Candidate did not change those surfaces.

Candidate preview computes a content-derived proposed Robot Revision hash before apply. Selection is feasibility-first: a zero-violation Candidate may KEEP by eliminating locked baseline violations even when its aggregate score is lower, provided every per-case regression gate still passes; when both sides are feasible, aggregate score must improve. A KEEP Revision records component-package hashes, Observation/Action contract hashes, Controller identity, optional Policy identity, the verified semantic change set, exact changed files, fixed Benchmark identity, full evaluation evidence, and the selection reason. Policy-backed Revisions copy the referenced immutable Policy Artifact into their own snapshot so replay does not depend on a mutable pointer.

A Hardware Target binds a kept Robot Revision, or explicitly a Judge-kept Policy
Revision, to one `dry-run`, `hil`, or `real` environment, a driver protocol,
one project Driver Package, control rate, explicit device identity,
latency/deadline, a command lease with bounded expiration overrun, optional
state-age gates, and a contract-sized
emergency-stop Action. It may require typed device health and must then declare
motor-temperature/current ceilings and a valid bus-voltage interval. Device
health includes one `ready|derated|faulted|offline` state per Action channel.
Optional required post-stop checking binds a healthy sample count and minimum
duration; the resulting recovery candidate always requires a new session.
The Driver Package manifest fixes one confined regular executable, protocol,
supported environments, device vendor/model, and explicit capability set.
Project validation requires the Target and package to agree and checks that the
package supplies every capability implied by Target safety and Policy shadow
operation. Export hashes and copies the complete package and separately hashes
its entry; new exports cannot omit this binding.

Exported bundles and verification records are immutable. The Bundle identity
includes the Driver package, its whole-package hash, its executable hash, and
the Harness source/dependency hashes. Capture always launches the frozen copy,
rejects overrides, and fails if the currently executing Harness differs from
the authorized Bundle. External Evidence must carry exact bundle and contract
hashes, Driver package and executable hashes,
device serial, timestamps, sample count, timing measurements, emergency-stop
count and acknowledgements, and operator identity. A Target with a state-age
gate also requires maximum observed device state age; a Target requiring
decision deadlines also requires Evidence of a Driver-local rejection. Required
command leases require one expiration whose measured silence is no shorter than
the lease and no longer than lease plus overrun, plus a Driver-autonomous stop.
Required
device health adds health sample and exercised-trip evidence. Required
post-stop checking additionally requires an isolated-actuator trip, a complete
stop-latched health window, and at least one recovery candidate; none of those
protocol-only facts grant actuation authority.

`revisionKind` defaults to `robot`. A `policy` Target is exported with
`sourceKind=policy-revision` and a derived `maximumCaptureMode=shadow`. The
Bundle freezes the Policy Revision, neural Policy, Controller pointer, compiled
model, and locked Judge evidence. Authored files cannot raise that ceiling.

A Capture Plan binds one such Bundle to 1–32 finite episodes, explicitly in
`shadow` or `actuate` mode. Each episode has an ID, seed, and bounded step count;
Plan safety may only tighten authority with
Action scale/slew, an optional `maximumDecisionLatencyMs`, maximum joint
velocity, and optional free-base height/tilt gates. The Plan deadline cannot
exceed the Target's `maximumLatencyMs`. A Target may require the
`decision-deadline` capability, which makes both host pre-dispatch and
Driver-local pre-application rejection mandatory. Additional per-session driver
inputs are content-hashed and frozen but cannot replace or modify the Bundle
Driver Package.
A Plan may name one `hostLossTest` episode and state. That is an intentional
negative commissioning test: after the selected state the host withholds both
control and stop requests until the Driver independently expires its frozen
lease. The resulting artifact is necessarily aborted and calibration-ineligible.
HIL/real execution additionally requires a separate expiring authorization with
the exact Plan/Bundle/operator/device identity and episode ceiling. Shadow mode
transmits only non-authoritative Controller proposals and is never
calibration-eligible. Capture artifacts preserve the byte-exact transcript,
proposed/commanded/applied Actions, state age, typed stop acknowledgements,
per-episode capture data, timing, interventions, stops, executable identity, and
authorization. See
[Hardware capture protocol](design/hardware-capture-protocol.md).

Simulation Run v4 freezes the exact compiled `model.xml` and initial `qpos`/`qvel`
beside its compiled Assembly, Controller, Task, Scenario, and Objective inputs.
The default `compact-replay-v1` profile computes Judge evidence from every
control step transiently, records a digest of that full stream, and retains a
bounded deterministic `compact-replay.ndjson` for local MuJoCo rendering.
`diagnostic-full-v1`, selected with `simulate --full-trajectory`, additionally
retains every commanded and delayed/applied Action and is required for synthetic
calibration from a Simulation Run. Its manifest records persisted file hashes,
sampling indices, and both compact and control-rate evidence identity.
Derived WebGL scene caches live under ignored
`.mujica/replays/<content-id>/`; their identity covers the frozen model,
declared replay bytes, Runtime/MuJoCo projection code, and bounded semantic
sampling settings. They contain geometry and transforms, not PNG frames or a
video. Legacy Runs can be replayed only while their matching content-addressed
Assembly cache is still available.

Explicitly finalized Live Studio sessions live under ignored
`.mujica/live-sessions/<session-id>/`. The default profile contains a resolved
recipe, summary, semantic events, causal command receipts, manifest hashes, and
a bounded-rate `compact-replay.ndjson`; it does not emit a full-rate historical
trajectory. `--diagnostic-trace` adds a gzip-compressed five-second rolling
window. These artifacts are simulation-only development records with no Judge,
promotion, or hardware authority. They never replace or mutate a completed
Simulation Run. Use `mujica studio storage <project>` to verify their file
hashes and inventory legacy capacity. Add `--run ID` for a compaction dry run;
only an explicit `--apply` replaces a verified legacy full trajectory.

Pre-training Design Previews similarly live under ignored
`.mujica/design-previews/<content-id>/`. They are regenerated from the compiled
MJCF after clone and contain standard home/resting views plus machine-readable
model facts. They are visual design projections and never Design Review,
capability, promotion, or physical evidence. See
[Local Design Previews](design/local-design-previews.md).

Checked-in Design Study definitions live at:

```text
design-studies/<id>.design-study.json
```

They bind one baseline and at least one candidate Assembly to a shared sampled
probe budget, an explicit physical hypothesis and falsification condition, and
minimum authored-home/resting-pose contact counts. Generated per-Assembly
analyses and multi-Assembly comparison pages live under ignored
`.mujica/design-analyses/` and `.mujica/design-studies/`. They are reconstructed
after clone and make no dynamic-capability, design-acceptance, promotion, or
physical-evidence claim. See [Embodiment Feasibility
Studies](design/embodiment-feasibility-studies.md).

An optional candidate `dynamicProbe` binds its exact Assembly to one readable
Program Controller, Task, Objective, seed, Scenario set, and explicit
self-righting/collision/joint-margin thresholds. `mujica design probe` executes
it only after the current static Study supports that candidate. Its aggregate
JSON/Markdown/HTML lives under ignored `.mujica/design-probes/`; referenced
Simulation Runs remain immutable project evidence. The aggregate has no design,
capability, Training, physical-evidence, or promotion authority. Each Scenario
also records a derived diagnosis over the immutable trajectory: phase
summaries, closest-upright, maximum-support and final witnesses, additive
failure modes, and the next causal question. Aggregate routing distinguishes a
missing contact mechanism from a support mechanism that exists but is lost
during the plant-to-rise transition.

```text
design-series/<id>.design-series.json
```

A Design Experiment Series turns multiple Probes of one transition into typed
causal memory. It names one retained Probe, required Scenario-level
dwell/collision/joint-margin gates, reverted intervention classes, and one
derived next surface with an explicit exit condition. `mujica design series`
verifies the referenced local Probe manifests/results and any required frozen
Controller source closures, then emits its own ignored content-addressed
aggregate under `.mujica/design-series/`. A matching capability-inception Work
Order may consume that aggregate for prioritization. The Series never confers
capability, Training, physical-evidence, or promotion authority.

Completed Hardware Capture episodes use the same projection path only after
Capture and Bundle integrity verification. Their
`mujica-hardware-capture-replay` identity covers Capture, Bundle, episode,
frozen model, Runtime/MuJoCo projection, and settings. The WebGL states project
device-reported kinematics through Bundle geometry; they are not camera,
motion-capture, physical-contact, Calibration, or hardware-verification
evidence.

`mujica-workspace.json` contains only a name, one projects directory, and an
optional default project. Workspaces never provide shared components or
policies. `mujica project create` publishes a fully validated project atomically
inside that directory; `mujica studio <workspace>` packages a read-only project
switcher over the independently owned projects.
