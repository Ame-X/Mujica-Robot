# Reproducible Run storage

Mujica separates executable robot identity, Judge evidence, human replay, and
diagnostic traces. They have different sampling requirements and must not be
collapsed into one permanently retained control-rate trajectory.

## Run storage profiles

An ordinary completed Simulation Run uses `compact-replay-v1`. The Runtime may
calculate metrics and gates from every control step in memory, but publishes:

- frozen compiled Assembly and model;
- frozen Controller, Task, Scenario, Objective, and initial state;
- complete discrete Events;
- authoritative aggregate metrics and score;
- a digest of the canonical full control-rate stream;
- a bounded, deterministic compact replay for Studio.

The compact replay retains exact selected MuJoCo states; it is not a video and
does not become Controller input. Studio asks MuJoCo to derive a compact scene
cache from those qpos states and the frozen model, then renders that geometry
locally with WebGL. The cache contains no PNG frames and remains independently
rebuildable. The Run manifest records source step count, selected source
indices, sampling policy, compact hash, and full-stream digest.

`diagnostic-full-v1` is an explicit exception. It additionally retains
`trajectory.ndjson` when a consumer needs every commanded/applied Action or a
short-lived diagnosis genuinely requires control-rate inspection. Calibration
from a Simulation Run currently requires this profile. Full-rate storage is
never implied by promotion, a high score, or a Run being referenced.

## Identity and reproducibility

The result hash continues to bind the complete transient control-rate result
used by the Judge. The Run manifest binds every persisted file and says which
storage profile was used. Re-execution is valid only with the frozen inputs and
matching Runtime, evaluator source, dependency lock, MuJoCo version, model, and
Controller closure. A new execution may verify the old digest; it does not gain
permission to silently replace an immutable historical result.

References preserve `runId` plus `resultHash`. They require a verifiable Run
capsule, not a particular filename. Readers resolve the replay source declared
by the Run: legacy v3 uses `trajectory.ndjson`; v4 normally uses
`compact-replay.ndjson`.

## Learned model storage

Training provenance and deployable weights are deliberately separate from
Simulation Runs. `training-runs/<training-id>/` retains the resolved request,
result, and manifest; `policies/<policy-id>/model.pt` is the frozen learned
model beside its manifest, normalizer, architecture, and optional deterministic
checkpoints. A Studio replay references one execution of a Policy or Controller
but never substitutes for those executable artifacts.

## Legacy compaction

Legacy compaction is an explicit local migration, dry-run by default. It reads
and hashes the original trajectory, deterministically selects compact states,
writes and verifies the compact replay plus migration proof before removing the
exact selected `trajectory.ndjson`. Repository fixtures and incomplete or
unverifiable Runs are never eligible. Application requires explicit `--run`
selection or `--all`; an audit never deletes data.

The migration records the legacy manifest hash, trajectory hash, result hash,
sampling policy, and source/selected row counts. This is an evidence-format
migration, not a new behavioral result. Derived Studio WebGL scene caches
remain deletable and regenerable from the compact states.
