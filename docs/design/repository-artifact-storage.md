# Repository artifact storage

Mujica separates reproducible robot source from the evidence produced by
executing that source. This boundary keeps an AI-driven development loop from
turning the Git repository into an unbounded experiment database.

## Storage classes

- **Repository source** includes robot and component models, Assemblies,
  Controllers, Tasks, Scenarios, Objectives, Trainers, Training definitions,
  Benchmark locks, schemas, code, plans, and compact reviewed conclusions.
- **Local immutable evidence** includes Runs and raw trajectories, Research and
  Training Runs, generated Policies and Revisions, Hardware Bundles and
  Captures, verification outputs, Reviews, Work Orders, calibration results,
  and counterfactual or twin-audit products. Completion makes these bytes
  immutable; it does not make Git their storage backend.
- **Derived local projections** include Studio sites, replays, previews,
  screenshots, caches, and rendered comparisons. They are rebuildable and may
  be garbage-collected under their documented retention policy.
- **Repository fixtures** are a deliberately small exception used by tests and
  offline demonstrations. `examples/artifact-fixtures.json` is their complete
  allowlist and owns their aggregate and per-file budgets.

## Publication boundary

Git records the inputs and compact conclusions required to reproduce or locate
an experiment. Raw immutable evidence stays in the local robot project until a
separate artifact publication command exports it to durable object storage or
a release. That future publication mechanism must preserve content hashes and
identity; Git LFS is not assumed by the core project.

`.gitignore` prevents ordinary additions under generated roots. The repository
artifact audit additionally rejects tracked generated paths outside the fixture
catalog, any tracked file over 5 MiB, or a fixture catalog over 64 MiB. The
audit runs as part of `bun run test` so an Agent cannot silently grow history by
adding one more experiment directory.

History rewriting is reserved for repository maintenance before publication or
an explicitly coordinated migration. It never mutates the local evidence
directories themselves, and a complete recovery bundle is created first.
