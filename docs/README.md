# Mujica documentation

This index routes readers to the durable contract or design record that owns a
question. The root [README](../README.md) stays focused on orientation and a
working Solo12 example; active experiment-by-experiment evidence belongs in
[`plans/`](../plans/).

## Suggested reading paths

You do not need to read these documents in repository order.

| Goal | Suggested path |
| --- | --- |
| Understand Mujica's authority model | [Robot development harness](design/robot-development-harness.md) → [Architecture](ARCHITECTURE.md) → [Robot research loop](design/robot-research-loop.md) |
| Begin a real robot project | [Project inception research](design/project-inception-research.md) → [Project-first workspace](design/project-first-workspace.md) → [Project format](PROJECT_FORMAT.md) |
| Decide between embodiment, control, and ML work | [Adaptive development emphasis](design/adaptive-development-emphasis.md) → [Embodiment feasibility studies](design/embodiment-feasibility-studies.md) → [Review-guided work orders](design/review-guided-development-work-orders.md) |
| Build and judge a behavior | [Program Controller interface](design/program-controller-interface.md) → [Motion command contract](design/motion-command-contract.md) → [Integrated mission evaluation](design/integrated-mission-evaluation.md) → [Motion quality Judge](design/motion-quality-judge.md) |
| Add learning safely | [Policy training research](design/policy-training-research.md) → [Research Lab V2](design/research-lab-v2.md) |
| Inspect or intervene with a human | [Live interactive Studio](design/live-interactive-studio.md) → [Read-only Studio](design/read-only-studio.md) → [Human–AI debugging workspace](design/human-ai-debugging-workspace.md) |
| Keep evidence reproducible without filling disk | [Repository artifact storage](design/repository-artifact-storage.md) → [Reproducible Run storage](design/reproducible-run-storage.md) → [Authority-scoped source identity](design/authority-scoped-source-identity.md) |
| Approach a physical robot | [Hardware verification boundary](design/hardware-verification-boundary.md) → [Hardware State ABI](design/hardware-state-abi.md) → [Hardware capture protocol](design/hardware-capture-protocol.md) |

## Information architecture

| Surface | Owns | Must not become |
| --- | --- | --- |
| [Root README](../README.md) | Product orientation and one runnable path | A volatile experiment diary or exhaustive reference |
| `docs/` | Stable user-facing contracts and navigation | A duplicate of generated project evidence |
| `docs/design/` | Durable design decisions and authority boundaries | A chronological progress log |
| [`PLANS.md`](../PLANS.md) and `plans/` | Active work, measurements, rejected hypotheses, and completion ledgers | The permanent definition of a schema or invariant |
| Project JSON and locked artifacts | Executable intent, exact acceptance criteria, and current evidence authority | Hand-maintained prose summaries |
| `.mujica/` | Rebuildable local previews, Studio projections, and caches | Checked-in source or irreplaceable evidence |

Every file under `docs/design/` is indexed below. Every Plan is listed exactly
once in [`PLANS.md`](../PLANS.md). `bun run check:docs` checks both coverage
rules and validates local Markdown link targets.

## Project status and active work

Durable documentation explains what Mujica means and which boundary owns a
decision. It is not the source of truth for whether the current robot passes a
capability today.

- [`PLANS.md`](../PLANS.md) separates active, candidate, and completed capability
  work and links the evidence ledger for each slice.
- The quadruped [Development Review pointer](../examples/quadruped/development-reviews/current.json)
  names the latest immutable north-star evaluation.
- The quadruped [Development Work Order pointer](../examples/quadruped/development-work-orders/current.json)
  names the latest immutable, evidence-routed intervention options.
- The [Solo12 Harness requirements ledger](../examples/quadruped/HARNESS_REQUIREMENTS.md)
  records framework gaps discovered while developing the robot.

The `current.json` files are intentionally tiny content-addressed pointers. The
full reports live in the sibling directory named by each pointer's `id`.

## Foundations

- [Architecture](ARCHITECTURE.md) — package boundaries and the compile,
  execute, persist, inspect, and judge pipeline.
- [CLI reference](CLI.md) — command surface, JSON behavior, and artifact
  semantics.
- [Project format](PROJECT_FORMAT.md) — checked-in project source, immutable
  evidence, and ignored local projections.
- [Robot development harness](design/robot-development-harness.md) — product
  scope and the authority model across design, control, learning, and review.
- [Robot research loop](design/robot-research-loop.md) — how executable
  hypotheses become retained or rejected evidence.

The three root references answer different kinds of question:

- [Project format](PROJECT_FORMAT.md) defines authored files, immutable
  evidence, and ignored local projections.
- [CLI reference](CLI.md) defines how humans and Agents operate those files.
- [Architecture](ARCHITECTURE.md) defines which package owns each boundary.

## Project inception and embodiment

- [Project-first workspace](design/project-first-workspace.md)
- [Project inception research](design/project-inception-research.md)
- [Review-guided development work orders](design/review-guided-development-work-orders.md)
- [Adaptive development emphasis](design/adaptive-development-emphasis.md)
- [Component configuration](design/component-configuration.md)
- [Component hardware inventory](design/component-hardware-inventory.md)
- [Structural mount slots](design/structural-mount-slots.md)
- [Local design previews](design/local-design-previews.md)
- [Embodiment feasibility studies](design/embodiment-feasibility-studies.md)
- [Executable development review](design/executable-development-review.md)

## Behavior, control, and evaluation

- [Program Controller interface](design/program-controller-interface.md)
- [Motion command contract](design/motion-command-contract.md)
- [Behavior supervision](design/behavior-supervision.md)
- [Unified locomotion control domain](design/unified-locomotion-control-domain.md)
- [Integrated mission evaluation](design/integrated-mission-evaluation.md)
- [Continuous resilience mission](design/continuous-resilience-mission.md)
- [Motion quality Judge](design/motion-quality-judge.md)
- [Forward locomotion benchmark](design/forward-locomotion-benchmark.md)
- [Upright locomotion](design/upright-locomotion.md)
- [Traction recovery](design/traction-recovery.md)
- [Self-righting capability](design/self-righting-capability.md)
- [State-gated hybrid recovery](design/state-gated-hybrid-recovery.md)
- [Solo12 disturbance standing](design/solo12-disturbance-standing.md)

## Learning and governed research

- [Policy training research](design/policy-training-research.md)
- [Research Lab V2](design/research-lab-v2.md)
- [ML motion-quality research](design/ml-motion-quality-research.md)
- [Human-guided research briefs](design/human-guided-research-briefs.md)
- [Human-reviewed research outcomes](design/human-reviewed-research-outcomes.md)
- [Capture-calibrated policy research](design/capture-calibrated-policy-research.md)
- [Spatial quadruped development](design/spatial-quadruped-development.md)
- [Spatial generalization audit](design/spatial-generalization-audit.md)

## Evidence, identity, and storage

- [Portable project closure](design/portable-project-closure.md)
- [Authority-scoped source identity](design/authority-scoped-source-identity.md)
- [Repository artifact storage](design/repository-artifact-storage.md)
- [Reproducible Run storage](design/reproducible-run-storage.md)

## Studio and human–AI inspection

- [Live interactive Studio](design/live-interactive-studio.md)
- [Read-only Studio](design/read-only-studio.md)
- [Studio research timeline](design/studio-research-timeline.md)
- [Visual simulation debugger](design/visual-simulation-debugger.md)
- [Human–AI debugging workspace](design/human-ai-debugging-workspace.md)

## Simulation-to-hardware boundary

- [Sim-to-real Domain Profiles](design/sim-to-real-domain-profiles.md)
- [System-identification captures](design/system-identification-captures.md)
- [Plant-compatible calibration](design/plant-compatible-calibration.md)
- [Hardware verification boundary](design/hardware-verification-boundary.md)
- [Hardware capture protocol](design/hardware-capture-protocol.md)
- [Hardware State ABI](design/hardware-state-abi.md)
- [Device telemetry replay](design/device-telemetry-replay.md)
- [Digital-twin residual audit](design/digital-twin-residual-audit.md)

## Maintenance rules

- Put stable schemas, boundaries, and decisions in `docs/`.
- Put an active implementation question, measurements, failed experiments, and
  next hypotheses in `plans/`.
- Put robot-project intent and executable acceptance criteria in the project's
  Development Charter, Tasks, Scenarios, Objectives, and Benchmarks.
- Put locally regenerated visual projections under `.mujica/`; do not commit
  generated screenshots or Studio builds.
- Treat immutable Runs, Policies, Reviews, Revisions, and hardware evidence as
  evidence artifacts rather than prose documentation.

For the active Solo12-informed project, start with the
[Development Charter](../examples/quadruped/development-charter.json), then read
the [current Development Review](../examples/quadruped/development-reviews/current.json)
and [current Work Order](../examples/quadruped/development-work-orders/current.json).
The [Harness requirements ledger](../examples/quadruped/HARNESS_REQUIREMENTS.md)
records framework gaps found while developing the robot.
