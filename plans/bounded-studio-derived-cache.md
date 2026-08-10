# Bounded Studio derived cache

Status: completed
Updated: 2026-07-28

## Outcome

Humans and Coding Agents can repeatedly generate and open exact project and
Workspace Studio views without multiplying replay PNG bytes or letting
rebuildable local projection history grow without bound.

## Context

The local workspace accumulated 387 quadruped Studio directories. A dry run
found 370 removable views representing 10,422,711,621 logical bytes. The
Workspace Studio added another 44 recursively copied projections and about
2.7 GB. The Codex output list mostly records historical URLs rather than live
tabs, but those URLs exposed a real unbounded disk-cache defect.

## Scope

- Keep immutable Runs and content-addressed replay caches unchanged.
- Reuse replay and nested project-Studio bytes with filesystem hard links,
  falling back to copies only when links are unsupported.
- Bound project and Workspace projection histories.
- Add a stable human/Agent open path and a dry-runnable project cache GC.
- Do not delete Runs, Policies, replay caches, checked-in assets, or browser
  history owned by the host application.

## Development emphasis

- Mode: `balanced`.
- Evidence: this is Harness infrastructure and changes no Assembly, Controller,
  Policy, Benchmark, or robot capability claim.
- Budget bias: preserve exact evidence identity while reducing derived storage
  and browser-output churn.
- Exit condition: linked files share source inodes on a supported filesystem,
  retention preserves current/pinned views, and the CLI reports compact cleanup
  results.
- Switch-back condition: if portability or cache removal can invalidate an
  immutable replay, stop cleanup work and restore the replay/projection
  authority boundary before changing retention.

## Acceptance

- A newly generated Studio replay frame shares its inode with the verified
  `.mujica/replays/` frame on the same filesystem.
- Project generation retains at most 64 ordinary snapshots plus explicit/current
  preservation; Workspace generation retains the newest 16 plus its current
  view.
- `mujica studio gc <workspace-or-project> --dry-run` reports counts and logical
  bytes without mutation; applying it never targets anything outside exact
  Studio snapshot directories.
- CLI output exposes one stable `openPath` while retaining the exact
  content-addressed artifact path.
- Tests cover hard-link packaging, retention, current/preserve behavior, command
  discovery, and TypeScript contracts.

## Work

1. Replace recursive replay and Workspace copying with safe hard-link trees.
2. Add stable launchers and automatic retention.
3. Add explicit compact GC, tests, and documentation.
4. Preview then apply cleanup to the existing cache while preserving the
   currently visible comparison.

## Findings and decisions

- Host output records and live browser processes are different things; the
  Harness cannot retroactively clear the host's history.
- Replays are immutable derived evidence caches; Studio sites are rebuildable
  projections over them. Hard links preserve a self-contained static directory
  without allocating a second copy of the bytes.
- Exact snapshot paths remain useful for provenance. A separate stable launcher
  reduces the need for an Agent to publish a new URL for each view.
- Automatic retention is intentionally conservative at 64 project views and 16
  Workspace views. Explicit GC supports a tighter local cleanup after preview.

## Progress log

- 2026-07-28: Measured 387 quadruped Studio snapshots and 44 Workspace snapshots;
  identified recursive replay and nested-Studio copies as the storage cause.
- 2026-07-28: Added link-based projection packaging, stable launchers, bounded
  retention, and `studio gc`; the first dry run identified 370 removable
  quadruped views while preserving the current and visible comparison.
- 2026-07-28: Verified linked real comparison frames share their replay inode,
  TypeScript type checks and all 12 Studio tests pass, and the CLI GC contract
  passes. Regenerated the requested 20,000-frame A/B view at the stable
  `open.html` launcher.
- 2026-07-28: Reduced generated project/Workspace Studio directories from about
  15 GB to about 3.1 GB while preserving the user's open legacy comparison; the
  remaining new A/B projection shares replay storage rather than allocating
  another copy.
- 2026-07-28: The repository-wide run reached 83 passing and 19 failing tests.
  The failures are pre-execution fixture drift from the broader uncommitted
  robot work (Benchmark/Hardware Harness hashes), one expected Assembly-count
  update, and downstream tests blocked by those identities; Studio/Core cache
  tests did not regress.
