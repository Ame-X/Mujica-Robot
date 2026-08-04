# Repository artifact hygiene

## Outcome

Mujica can be cloned and tested without downloading the project's accumulated
robot experiments, while a bounded set of real offline fixtures still exercises
Run, Policy, Studio, and hardware-evidence paths.

## Context

The first push to the official remote revealed 1.1 GiB of tracked quadruped
files. `runs/` alone contained 6,442 files and 920 MiB of raw trajectory data;
the transport pack was about 188 MiB and repeatedly failed on a slow uplink.

## Scope

Rewrite the unpublished local `main` history to remove generated artifact
roots. Preserve the working directory's uncommitted development, all source
definitions, and only the explicit fixture catalog. Do not change robot
behavior, evidence authority, or completed local artifact bytes.

## Acceptance

- A verified local bundle restores the original `e892d71` history.
- No tracked generated path exists outside `examples/artifact-fixtures.json`.
- No tracked file exceeds 5 MiB and cataloged fixtures total at most 64 MiB.
- A clean clone passes the artifact audit and the repository test suite.
- The official remote receives the rewritten `main` and the dirty local
  workspace is realigned without losing source changes or local evidence.

## Development emphasis

`balanced`: this is Harness and repository infrastructure, not a robot
capability intervention. Exit when clean-clone tests and remote verification
pass. Switch back if a required offline fixture cannot be separated from the
experiment archive without changing test semantics.

## Work

1. Audit generated roots and fixture dependencies.
2. Create and verify a complete recovery bundle.
3. Rewrite history in an isolated clone and restore only cataloged fixtures.
4. Run clean-clone validation, push, and verify the remote.
5. Realign the local dirty workspace and record final sizes.

## Findings and decisions

- Git compression hid a 920 MiB checked-out Run catalog behind a roughly
  188 MiB push pack; transport size was a symptom, not the storage contract.
- A completed artifact remains immutable locally. Git stores reproducible
  definitions and compact conclusions, not every immutable byte.
- Real evidence may remain in Git only as a named, size-bounded fixture.

## Progress log

- 2026-08-05: audited `HEAD`, stopped the failed push, and verified recovery
  bundle `mujica-before-artifact-cleanup-e892d71.bundle` outside the repository.
- 2026-08-05: rewritten-history fixture audit passed;
  `mujica validate examples/quadruped`, all 9 Studio snapshot tests, and all 81
  Python Runtime tests passed in the isolated clone. The final catalog contains
  4,588 files and 55,327,189 bytes. The final clean-clone suite passed with
  100 TypeScript tests and 81 Python Runtime tests.
- 2026-08-05: the rewritten 104-commit `main` plus maintenance commit produced
  a 13 MiB bundle and pushed successfully to `Ame-X/Mujica-Robot`; remote
  `main` was created without publishing the removed experiment archive.
