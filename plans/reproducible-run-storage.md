# Reproducible Run storage

Status: completed
Updated: 2026-08-10

## Outcome

Ordinary Simulation and locked Evaluation publish Studio-ready, reproducible
evidence without retaining every control-rate state. Policies and frozen source
inputs remain the durable executable result; full-rate trajectories become an
explicit diagnostic/calibration capture instead of the default Run format.

## Context

The quadruped project has accumulated about 77.5 GB of Run trajectories while
its learned Policy artifacts occupy roughly 63 MB. Research evaluation and
Live Studio already prove that the Harness can judge from transient control-rate
state and inspect from compact state streams. The remaining growth comes from
`simulate` and materialized `evaluate` unconditionally publishing
`trajectory.ndjson`.

## Scope

- Change newly published Simulation Runs to a compact, hash-verified replay by
  default while retaining frozen model, Controller, Task, Scenario, Objective,
  initial state, events, metrics, score, and full-trajectory digest.
- Keep an explicit full-rate profile for calibration or short diagnostic work.
- Make Studio and frame-context inspection consume either legacy full-rate Runs
  or new compact Runs.
- Add a dry-run-first legacy compaction command which never touches fixture Runs,
  incomplete Runs, or a Run whose compact evidence cannot be verified.
- Do not rewrite Policy artifacts or claim that rerunning is bit-exact across a
  different Runtime, MuJoCo, dependency lock, model, or source closure.

## Development emphasis

- Mode: `balanced`.
- Evidence: this changes Harness evidence storage, not robot morphology or
  behavior.
- Budget bias: preserve Judge outputs and executable source closure; spend disk
  on models and exceptional diagnostic evidence rather than routine rollouts.
- Exit condition: a new explicit Simulation Run opens in Studio without a
  full-rate trajectory, a full-rate opt-in remains available, and the storage
  audit reports the exact legacy recovery opportunity.
- Switch-back condition: if compact evidence cannot reproduce the visible
  motion or a locked consumer needs a control-rate channel, keep that specific
  capture full-rate and record the typed requirement instead of restoring the
  global default.

## Acceptance

- New default Runs contain `compact-replay.ndjson`, no `trajectory.ndjson`, and
  a manifest binding both the compact bytes and a digest of the transient
  control-rate trajectory used by the Judge.
- `mujica simulate --full-trajectory` publishes the exceptional full-rate form.
- `mujica studio`, `mujica evidence inspect`, locked `mujica evaluate`, and
  authority counterfactuals accept compact Runs without weakening result hashes.
- Legacy compaction is dry-run by default, fixture-safe, verifies source and
  output hashes, and reports reclaimed bytes.
- Tests cover compact publication, full-rate opt-in, Studio compatibility,
  evidence context, and migration safety.

## Work

1. Specify the Run v4 storage and recovery contract.
2. Publish compact Runs by default and retain a full-rate opt-in.
3. Route Studio/evidence readers through the declared replay source.
4. Implement and test legacy compaction plus project-level storage reporting.
5. Run a real quadruped smoke test, inspect the complete Studio replay, and
   record measured storage reduction here.

## Findings and decisions

- Studio becoming interactive removed the need for pre-rendered video, but did
  not by itself change the historical Run artifact schema.
- Judge calculations may use control-rate state transiently. Persisting every
  intermediate row is a storage policy, not a scientific requirement.
- A compact replay is human-facing evidence, while metrics, events, frozen
  inputs, source identity, and the full-stream digest preserve the machine
  evidence boundary. Calibration is the main current consumer that legitimately
  requires control-rate commanded/applied Actions.

## Progress log

- 2026-08-10: Audited the current paths. Research `evaluate-case` uses a bounded
  derived cache and Live Studio finalizes compact replay; only persistent
  Simulation Runs still force full-rate `trajectory.ndjson`.
- 2026-08-10: Published Run v4 compact evidence and verified
  `run-a9543b4a52ab5e34`: 18,352 control steps became 552 semantic display
  states in a 2.2 MiB replay instead of the 219–286 MiB full trajectories of
  comparable Runs.
- 2026-08-10: Replaced historical PNG replay generation with a 2.7 MiB
  content-addressed WebGL scene cache. The corresponding Studio snapshot
  contains zero PNG frames. Browser acceptance replayed all 552 states through
  the 18.352 s mission at 2x, sought the 6.25 s impact, inspected the final
  stable pose, and found no console warnings or errors.
- 2026-08-10: Migrated one non-fixture legacy Run as a real smoke test,
  preserving its manifest/result identity while reclaiming 493,514 bytes.
  Bulk migration now requires explicit `--all` and remains dry-run unless
  `--apply` is present.
- 2026-08-10: Final storage audit found 1,615 historical Runs using 77.61 GB
  logical bytes, of which 77.52 GB is legacy full-rate trajectory data. 1,262
  Runs have frozen rerunnable recipes; 10 fixture Runs are protected and 343
  remain unclassified. No bulk Run migration was applied without an explicit
  deletion decision.
- 2026-08-10: Pruned rebuildable Studio replay caches to 1.8 MiB while keeping
  the current WebGL snapshot usable through its hard-linked 2.7 MiB scene.
  TypeScript typecheck, 126 Python Runtime tests, focused compact-storage/WebGL
  tests, project validation, artifact audit, and diff whitespace checks pass.
- 2026-08-10: After explicit human authorization, bulk-compacted all 1,259
  eligible legacy Runs. The verified migration removed 77,414,190,735 bytes of
  full-rate source trajectories, wrote bounded compact replays, and reclaimed
  76,149,060,638 bytes net. The Run directory fell from 72 GiB to 1.4 GiB;
  fixture-protected and unclassified evidence was left untouched.
