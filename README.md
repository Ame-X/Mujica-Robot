# Mujica

**An AI-native robot development harness, with MuJoCo as its first physics
Runtime.**

Mujica gives humans and Coding Agents a file-native robot project and one CLI
for researching, designing, compiling, simulating, testing, diagnosing, and
improving robots. Embodiment, readable control, machine learning, and visual
inspection stay inside one reversible development loop.

Mujica is the development harness—not a single robot model, training recipe, or
policy.

> A robot is a folder. An Assembly is a hardware program. A Controller or
> Trainer is executable source. A Task is a test. A locked Benchmark is a
> release boundary. A Run is immutable evidence.

Mujica is a pre-alpha research project. Passing simulation evidence is not a
claim of hardware readiness.

## Start here

| I want to… | Read or run |
| --- | --- |
| Smoke the harness quickly | [Run hexapod smoke](#run-hexapod-smoke) |
| Follow active Solo12 research | [Run Solo12 research locally](#run-solo12-research-locally) |
| See what exists and what still fails | [Current state](#current-state) |
| Understand the development loop | [How the loop works](#how-the-loop-works) |
| Start or inspect a robot project | [Project format](docs/PROJECT_FORMAT.md) |
| Understand evidence and disk usage | [Local artifacts and storage](#local-artifacts-and-storage) |
| Find a CLI command | [CLI reference](docs/CLI.md) |
| Understand the codebase | [Architecture](docs/ARCHITECTURE.md) |
| Browse design decisions | [Documentation map](docs/README.md) |
| Follow current Solo12 research plans | [Active plans](PLANS.md) |

## Current state

Mujica is pre-alpha, but its end-to-end development loop runs today:

| Surface | Current state |
| --- | --- |
| Harness | Robot source compiles into explicit contracts; MuJoCo emits deterministic immutable Runs; locked Benchmarks judge promotion. |
| Studio | The React + TypeScript workbench runs a loopback-only authoritative MuJoCo session with live controls, and renders compact historical evidence locally in WebGL. |
| Example project | The clean-room, Solo12-informed 12-DoF quadruped can stand and execute a representative continuous start–run–impact–resume–stop mission. The complete locked capability set does not pass. |
| Current review | `DEVELOPMENT_REQUIRED`: the north star is unsatisfied. Design feasibility passes, while robust transfer and several regression surfaces still fail or remain unevaluated. |
| Hardware claim | None. Simulation success is not hardware qualification. |

This summary is orientation, not release authority. The exact current verdict,
worst locked cases, and routed interventions change more often than this README
should. Read them from:

- [Current Development Review pointer](examples/quadruped/development-reviews/current.json)
- [Current Development Work Order pointer](examples/quadruped/development-work-orders/current.json)
- [Active and completed plans](PLANS.md)
- [Solo12 Harness requirements and known gaps](examples/quadruped/HARNESS_REQUIREMENTS.md)

The two `current.json` files name content-addressed, immutable Review and Work
Order directories beside them. They are small pointers so tools and readers do
not confuse “latest” with mutable evidence.

## Run hexapod smoke

Newcomers should start with the hexapod fixture. It is the default smoke path:
small enough to validate an install, exercise design render, and run a short
simulation without Solo12 research dependencies.

You need [Bun](https://bun.sh/), [uv](https://docs.astral.sh/uv/), and Python
3.11 or newer.

```bash
git clone https://github.com/Ame-X/Mujica-Robot.git
cd Mujica-Robot
bun install
uv sync --project runtime
bun run mujica validate examples/hexapod --runtime-ready
```

`validate` checks the authored project before MuJoCo starts. It does not run a
Benchmark or create a success claim.

Render the compiled embodiment:

```bash
bun run mujica design render examples/hexapod \
  --assembly hexapod
```

Run a short walk:

```bash
bun run mujica simulate examples/hexapod \
  --assembly hexapod \
  --controller tripod-gait \
  --task forward-walk \
  --scenario nominal \
  --seed 1
```

The `simulate` command prints an immutable Run id. Open that exact
historical motion in the separate read-only evidence mode:

```bash
bun run mujica studio examples/hexapod --run <run-id>
```

Optionally open the live workbench as a new session. This is not a replay of
the Run just written:

```bash
bun run mujica studio examples/hexapod --live
```

## Run Solo12 research locally

Solo12 is the active research project, not the first knife. Use it after the
hexapod smoke proves the install, when you are following the locked quadruped
capability work.

```bash
bun run mujica validate examples/quadruped
bun run mujica artifacts inspect examples/quadruped
bun run mujica artifacts hydrate examples/quadruped
bun run mujica validate examples/quadruped --runtime-ready
```

The first validation proves the authored robot source and reports execution
closure readiness. Hydration downloads only the content-addressed bootstrap
authority package locked by the project; it does not fetch Runs or experiment
history. `--runtime-ready` then requires every frozen Policy and current
governance artifact before any authority-backed workflow begins.

First render the compiled embodiment:

```bash
bun run mujica design render examples/quadruped \
  --assembly solo12-informed
```

Then run one continuous mission: stand, accelerate, use the fast gait, receive
an impact, recover, decelerate, and stop.

```bash
bun run mujica simulate examples/quadruped \
  --assembly solo12-informed \
  --controller solo12-running-analytic \
  --task solo12-robust-speed-mission \
  --scenario solo12-envelope-lateral-impact \
  --seed 4201
```

For the shortest human–Agent loop on this research project, start the local
live workbench directly:

```bash
bun run mujica studio examples/quadruped --live
```

It opens one loopback-only session where MuJoCo remains authoritative while the
browser can run, pause, single-step, reset, change a bounded motion command,
inject a bounded push, and explicitly save a compact session. Add
`--diagnostic-trace` only when a bounded high-rate investigation window is
needed.

The earlier `simulate` command prints an immutable Run id. Open that exact
historical motion in the separate read-only evidence mode:

```bash
bun run mujica studio examples/quadruped --run <run-id>
```

To judge the Controller against the locked support-phase impact suite:

```bash
bun run mujica evaluate examples/quadruped \
  --assembly solo12-informed \
  --controller solo12-running-analytic \
  --benchmark solo12-support-phase-impact-robustness
```

## Local artifacts and storage

Generated renders, replays, caches, and Studio builds live under ignored
`.mujica/` directories. They are regenerated locally instead of storing image
and replay assets in Git.

Ordinary Simulation Runs also avoid physics-rate history: they retain frozen
executable inputs, metrics/events, a full-stream digest, and compact MuJoCo
states which Studio renders locally. `simulate --full-trajectory` is an explicit
diagnostic/calibration exception.

To inspect local storage without changing or deleting evidence:

```bash
bun run mujica studio storage examples/quadruped
```

The report distinguishes checked-in fixtures, rerunnable recipes, compact
replays, full trajectories, and unclassified legacy Runs. Preview one legacy
conversion with `--run <run-id>` and apply it by adding `--apply`; bulk work
requires the deliberately explicit `--all`. “Rerunnable” does not mean deleted
original bytes can be recovered bit-for-bit.

The durable storage contracts are [Repository artifact
storage](docs/design/repository-artifact-storage.md) and [Reproducible Run
storage](docs/design/reproducible-run-storage.md). Studio snapshots and replay
scenes are bounded derived caches; completed Run and Policy identities remain
evidence even when redundant full-rate trajectory bytes are compacted.

## How the loop works

```text
research → design → compile → simulate → inspect → evaluate
              ↑                                  ↓
              └──────── diagnose ← control / learn
```

The loop is deliberately reversible:

1. Research existing robots and choose an explicit reuse or original-design
   route.
2. Compile the proposed embodiment and screen whether the required contacts,
   reach, actuation, sensing, and state transitions are physically available.
3. Establish a readable Program Controller before spending heavily on
   reinforcement learning.
4. Add a bounded learned Policy only where it has a credible, observable job.
5. Inspect complete motion in Studio and judge it against immutable,
   capability-gated evidence.
6. Return to control or embodiment design when the evidence points there.

Neither the researcher nor a training reward decides promotion. Locked
Benchmarks and regression gates do.

For the full model, read [Robot Development
Harness](docs/design/robot-development-harness.md), [Robot Research
Loop](docs/design/robot-research-loop.md), and [Adaptive Development
Emphasis](docs/design/adaptive-development-emphasis.md).

## Core concepts

| Robot-development concept | Mujica representation |
| --- | --- |
| Project proposition and operating domain | Development Charter |
| Prior art and reuse decision | Prior Art Study |
| Robot body and hardware variants | Robot Base, Components, Assemblies |
| Sensor and actuator interface | Ordered Observation and Action contracts |
| Desired behavior and environment | Task and Scenario |
| Deterministic experiment | Immutable Simulation Run |
| Acceptance criteria and regressions | Objective and locked Benchmark |
| Readable control | Program Controller |
| Learned behavior | Trainer and immutable Policy |
| Human and Agent inspection | Studio and Human Observation |
| Accepted change | Robot Revision or Policy Revision |

The source model compiles before execution. Training and evaluation are
separate operations. Completed Runs, Policies, Reviews, and Revisions are
content-bound evidence rather than mutable “latest result” folders.

## Why this is not another MuJoCo or RL wrapper

- **Research is part of project inception.** Mujica records prior art,
  provenance, licensing, and the reason to adapt, fork, combine, or design from
  scratch. See [Project Inception
  Research](docs/design/project-inception-research.md).
- **The robot itself remains editable.** Assemblies can be rendered, analyzed,
  and compared before expensive Controller or Policy search. See [Embodiment
  Feasibility Studies](docs/design/embodiment-feasibility-studies.md).
- **Program control and ML can cooperate.** A readable Controller can own
  structure and safety while a learned residual receives typed, bounded
  authority. See [Policy Training
  Research](docs/design/policy-training-research.md).
- **Complete missions are first-class tests.** Acceleration, gait transitions,
  disturbances, recovery, braking, and stopping can be evaluated without
  resetting the simulation. See [Integrated Mission
  Evaluation](docs/design/integrated-mission-evaluation.md).
- **Evidence outranks reward.** Capability gates protect absolute behavior and
  passing regressions even when an aggregate score improves. See [Motion-quality
  Judge](docs/design/motion-quality-judge.md).
- **Humans and Agents share both a live loop and exact evidence.** Live Studio
  streams authoritative MuJoCo state and bounded interventions; Historical
  Evidence synchronizes immutable replay, world motion, Events, telemetry, and
  comparisons. See [Live interactive
  Studio](docs/design/live-interactive-studio.md) and [Read-only
  Studio](docs/design/read-only-studio.md).

## Repository map

```text
packages/
  mujica-core/         schemas, compilation, locks, hashes, governance
  mujica-cli/          the `mujica` command and JSON/human interfaces
  mujica-studio/       live + historical React/TypeScript workbench
runtime/
  src/mujica_runtime/  MuJoCo execution, metrics, training, rendering
examples/
  quadruped/           active Solo12-informed development project
  hexapod/             small project/workspace fixture
docs/
  design/              durable design and authority decisions
plans/                 active and historical evidence ledgers
```

See [Project Format](docs/PROJECT_FORMAT.md) for the complete authored and
generated layout, and [Architecture](docs/ARCHITECTURE.md) for the compile and
execution pipeline.

## Documentation

The [documentation map](docs/README.md) provides short reading paths for
project inception, embodiment design, control and evaluation, learned Policies,
Studio inspection, evidence storage, and the simulation-to-hardware boundary.
The three primary references are:

- [Project Format](docs/PROJECT_FORMAT.md) — what is authored, generated, and
  immutable in a robot project.
- [CLI Reference](docs/CLI.md) — how humans and Agents operate those artifacts.
- [Architecture](docs/ARCHITECTURE.md) — which package owns each compile,
  execution, evidence, and inspection boundary.

Stable contracts and design decisions live in `docs/`. Active measurements,
rejected experiments, and next hypotheses live in [`plans/`](PLANS.md).

If you are only browsing, start with the [documentation map](docs/README.md)
instead of reading `docs/design/` alphabetically.

## Development

Run the full local verification suite:

```bash
bun run test
```

Or run one layer:

```bash
bun run check:docs
bun run typecheck
bun run test:ts
bun run test:py
```

When behavior changes, do not stop at a scalar score. Preserve the exact Run,
inspect at least one complete representative motion in Studio, check the
browser console, and record whether visible behavior agrees with locked
metrics. Repository working rules are in [AGENTS.md](AGENTS.md).

Run `bun run mujica --help` or use the [CLI reference](docs/CLI.md) for the full
command and JSON-output contract.

## Project identity

- Repository: `mujica-robot`
- CLI: `mujica`
- TypeScript packages: `@mujica/*`
- Python Runtime: `mujica_runtime`
- Project manifest: `mujica.json`
- Workspace manifest: `mujica-workspace.json`

Mujica began as a sister project of [Integrated Industry
Maker](https://github.com/luokerenx4/integrated-industry-maker). It retains the
file-native and compile-before-run ideas while replacing the industrial domain
model with an explicit robot-development loop.
