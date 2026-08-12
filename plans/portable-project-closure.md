# Portable project closure

## Outcome

A fresh Mujica clone can distinguish valid robot source from an incomplete
execution closure, recover every declared non-repository authority artifact by
content hash, and run the checked-in smoke path without depending on one
developer machine's ignored history.

## Context

External PR #2 repaired the Hexapod `current.json` Review pointer and proposed
the demo fixture as the first-run smoke path. Clean-worktree verification
showed that the fix is real, but also exposed a larger repository defect:
Quadruped points at untracked current Review and Work Order directories, and 10
of its 28 Policy Controllers reference about 10 MiB of policies that exist
locally but not in Git. The local tree therefore hid 12 additional TypeScript
failures compared with a fresh checkout.

## Scope

Add one project-owned portable Artifact lock, closure inspection and hydration,
explicit source-valid versus runtime-ready validation, current-pointer repair,
and fresh-checkout CI. Preserve Artifact immutability and existing Controller,
Task, Judge, and robot behavior. Do not publish Runs, images, videos, raw
trajectories, or the accumulated experiment archive, and do not turn Git into a
general model registry.

## Acceptance

- Every project manifest binds one checked-in portable Artifact lock.
- Closure inspection derives required Policy, current Review, and current Work
  Order artifacts from authored references and reports present, missing,
  recoverable, integrity-failed, and undeclared states without consulting Git
  ignored history.
- Hydration downloads only an explicitly locked HTTPS archive, verifies archive
  compressed/expanded size and SHA-256, rejects unsafe archive entries,
  verifies every extracted directory hash, and publishes each missing artifact
  atomically without overwriting divergent local evidence.
- `mujica validate <project>` proves source and compiled MuJoCo model validity
  while reporting closure readiness; `--runtime-ready` additionally requires
  the complete locked execution closure before Runtime work.
- Hexapod's smoke path and both projects' current pointers resolve in a fresh
  checkout. Quadruped missing artifacts are either bounded repository fixtures
  or recoverable through its lock; no pointer silently targets local-only data.
- CI starts from the checkout, audits repository artifacts and documentation,
  runs type and unit tests, validates both projects at the intended level, and
  executes a short Hexapod MuJoCo smoke episode.
- The representative smoke Run is inspected through Studio or equivalent
  human-facing evidence and recorded below.

## Development emphasis

`balanced`: this is Harness/repository infrastructure whose correctness must be
tested against real robot source and real frozen artifacts. Bias effort toward
the smallest explicit closure and a fresh-clone executable path; do not alter
the plant or optimize behavior. Exit when a clean checkout passes the declared
source and runtime-ready gates. Switch back if closure repair would require
changing Controller behavior, reinterpreting Judge evidence, or publishing an
artifact whose provenance or redistribution boundary is unclear.

## Work

1. Model and document the portable Artifact lock and closure classifications.
2. Implement `artifacts inspect`, `artifacts check`, and `artifacts hydrate`.
3. Split source validation from runtime-ready validation without weakening the
   latter.
4. Repair project locks and current pointers; absorb the valid PR #2 smoke
   documentation.
5. Add fresh-checkout CI and regression tests, then run the full local suite.
6. Inspect the representative Solo12 disturbance Run and publish the
   implementation.

## Findings and decisions

- Immutability answers whether artifact bytes may change; it does not answer
  where another machine obtains them. Portability therefore needs an explicit
  location and integrity contract in addition to local immutability.
- A Controller definition that names a Policy is valid authored source even
  when its frozen Policy bytes have not been hydrated. Executing or granting
  authority to that Controller still fails closed until the exact bytes exist.
- A `current.json` pointer is part of the human/Agent project experience. Its
  target must be in the portable closure; pointing at ignored local history is
  never an acceptable default.
- Repository fixtures remain a bounded bootstrap mechanism. Remote hydration
  is the scalable path for future Policies and other authority artifacts.
- A frozen Policy is sufficient for Runtime and Studio replay. Missing Training
  history must be shown as unavailable lineage, not make a clean-clone Studio
  fail after the Policy itself has passed its immutable integrity checks.

## Progress log

- 2026-08-12: reproduced PR #2 from a detached clean worktree. Install,
  Hexapod validation, eight-view design render, and short MuJoCo simulation all
  succeeded; the Run reported `survival=1`.
- 2026-08-12: fresh-worktree TypeScript tests exposed 34 failures versus 22 in
  the history-rich local tree. Missing Quadruped current Review/Work Order
  targets and Policy Artifacts accounted for the newly visible failures.
- 2026-08-12: added `mujica-artifacts.json`, source/runtime-ready validation,
  and `artifacts inspect|check|hydrate`. A clean isolated Quadruped copy reported
  `20 present + 12 recoverable`; hydration produced `32 present`, and exact
  Runtime validation passed.
- 2026-08-12: regenerated current governance against the new Harness identity.
  Hexapod now selects Review `development-review-81edb8f9e5430aca` and no
  longer advertises a stale demo Work Order. Quadruped selects Review
  `development-review-abae284e7735ffa6` and Work Order
  `development-work-order-857d57654b2b5d7d`.
- 2026-08-12: replaced Release asset `mujica-quadruped-closure-v1.tar.gz` with
  a 2,963,373-byte archive (`sha256:40d0901babd42dac0e4234f36891d01b2fe4ce51838e287cdc810b11b965ba95`),
  10,436,233 expanded bytes, no AppleDouble/Python cache entries, and 12/12
  verified directory hashes.
- 2026-08-12: in a clean isolated copy, hydrated and ran Solo12 mission
  `run-f026869fd164a986`: score `101.4676584822133`, survival `1`, mission
  completed. Studio `studio-17e52b1da1cc2041` loaded all 552 WebGL states
  without application-console errors. Full replay inspection showed honest
  forward motion, a visible widened/squat recovery response after the 6.25 s
  impact, stable recovery by 7.85 s, deceleration, and a final four-foot stop.
  The absolute result is not a release pass: the Studio correctly reports two
  running-evidence gate failures (only one peak-speed flight phase and zero
  shortest flight duration).
- 2026-08-12: core closure tests (36), focused CLI clean-clone protocol tests
  (3), and Python Runtime tests (126) passed. The full TypeScript suite recorded
  127 passing and 13 failing tests. Those 13 legacy tests consume ignored,
  source-bound Run, replay, or Hardware Bundle history from this development
  machine; changing the Harness source correctly invalidated that history.
  Clean-clone CI therefore verifies the new locked closure by hydrating and
  producing a fresh simulation and Studio instead of republishing obsolete
  generated evidence as test fixtures.
