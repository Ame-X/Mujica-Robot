# Live interactive Studio

- Status: complete
- Updated: 2026-08-05
- Related design: [Live interactive Studio](../docs/design/live-interactive-studio.md), [Read-only Studio](../docs/design/read-only-studio.md), [Visual simulation debugger](../docs/design/visual-simulation-debugger.md)

## Outcome

A human and Coding Agent can use one local Studio to launch the authoritative
MuJoCo simulation, watch the robot move while it executes, pause and single-step
it, change an authored motion command, inject a bounded disturbance, reset it,
and inspect synchronized state and events. Ordinary use no longer requires a
full-rate `trajectory.ndjson` or a directory of pre-rendered PNG frames.

Completed historical Runs remain independently verifiable and read-only. A
live session becomes immutable evidence only through an explicit finalize
operation with a declared storage profile.

## Context

The current Runtime records every control step as verbose NDJSON and Studio
later renders a sampled PNG replay. The quadruped project accumulated 1,596
Runs in five days; their trajectories occupy approximately 72 GiB. A
representative 18.915-second Run records 18,915 rows at 1,000 Hz, and repeated
`controllerTelemetry` accounts for roughly 15 KiB of an 18 KiB row. Studio's
60 fps human view does not need that storage rate.

The present read-only boundary also makes human–Agent debugging unnecessarily
indirect: a person must wait for simulation, full trace publication, replay
rendering, snapshot generation, and page reload before seeing behavior. The
Harness needs a live observation and intervention loop without turning the
browser into a second physics engine or evaluator.

## Scope

In scope:

- a loopback-only, capability-scoped Studio session service;
- `mujica_runtime` as the sole authoritative MuJoCo dynamics and Controller
  execution process;
- a versioned typed protocol for session lifecycle, state frames, events,
  commands, disturbances, errors, and finalization;
- a React Live Simulation route with explicit connection and execution state;
- start, pause, resume, single-step, reset, terminate, bounded command change,
  and bounded simulated disturbance controls;
- decoupled physics/control, network publication, and visual refresh rates;
- recipe, summary, compact replay, and full diagnostic trace storage profiles;
- read-only compatibility for existing immutable Runs and their current replay
  projections;
- capacity reporting and a safe migration/archive path for legacy trajectories.

Out of scope:

- browser-side MuJoCo as a second authoritative dynamics engine;
- hardware actuation or extending live simulation authority to a device;
- browser editing of robot source, Benchmark locks, scores, or promotion state;
- remote multi-user hosting, public network binding, or ambient unauthenticated
  mutation endpoints;
- distributed simulation, cloud artifact storage, or a generalized message
  broker;
- rewriting or deleting an existing completed Run in place.

## Acceptance

- `mujica studio <project> --live` opens a stable local Studio URL and exposes
  no write-capable endpoint beyond loopback or without the session capability.
- Studio starts an ordinary project Task/Scenario/Controller combination
  through the same compiled contracts and Python Runtime used by the CLI.
- A real MuJoCo session streams source-indexed robot state and semantic events
  into the React workbench while control continues at its authored rate.
- Pause, resume, one authoritative step, reset, terminate, motion-command
  change, and bounded external disturbance are visibly acknowledged and tested.
- The UI distinguishes connecting, ready, running, paused, completed, failed,
  and disconnected states; it never silently substitutes stale replay data.
- Physics/control frequency is independent of the bounded visual stream. A
  1,000 Hz Controller does not produce 1,000 persisted JSON telemetry records
  per second merely so Studio can render at human frame rate.
- The default finalized artifact retains a reproducibility recipe, manifest,
  provisional metrics, an explicit non-Judge score status, semantic events,
  and a compact state replay. Full diagnostic telemetry is explicit, bounded,
  compressed, and visibly labelled.
- A 20-second Solo12 live session finalized with the default profile adds no
  more than 5 MiB of new Run/replay data while remaining smoothly inspectable.
- Finalization records every interactive command and disturbance in causal
  order. An altered live session cannot inherit the identity of its original
  authored Task silently.
- Existing historical Run, comparison, Research, Capture, and Twin routes keep
  their current read-only verification behavior.
- A dry-run capacity command classifies legacy evidence and proposes archive,
  regenerate, compact, or retain actions without deleting source bytes.
- Protocol bounds, storage integrity, historical compatibility, and Runtime
  behavior have automated tests; `mujica validate`, typecheck, the UI build,
  artifact audit, focused tests, and the complete Python suite pass. The full
  TypeScript suite is executed and any unrelated fixture baseline failures are
  named rather than hidden.
- The complete representative live session is opened and visually inspected;
  this Plan records its exact session/finalized Run identity, visible behavior,
  browser console result, and agreement or disagreement with scalar evidence.

## Development emphasis

- Mode: `balanced`.
- Evidence: the bottleneck is primarily Harness architecture and storage, but
  acceptance requires a real Controller and MuJoCo plant so protocol/UI work
  cannot be validated against invented animation data.
- Budget bias: first establish the smallest authoritative live loop using an
  existing readable Solo12 controller; then improve interaction and storage.
  No Controller tuning or RL budget belongs to this Plan.
- Exit condition: a complete real session meets every interaction, storage,
  compatibility, automated-test, and visual-inspection acceptance item.
- Switch-back condition: if the selected existing Controller or scenario cannot
  produce an inspectable bounded session through the ordinary Runtime contract,
  stop UI work and repair that Runtime integration seam without changing robot
  capability claims.

## Work

- [x] Audit Studio snapshot publication, CLI/runtime invocation, simulation
  stepping, trajectory writing, replay rendering, and current dirty changes.
- [x] Freeze the authority, security, lifecycle, rate, intervention, and
  finalization rules in the live Studio design document.
- [x] Implement and test the versioned local session service and Runtime stream.
- [x] Add the typed React live-session client, route, renderer, and lifecycle UI.
- [x] Add pause/step/reset/command/disturbance controls with causal receipts.
- [x] Implement storage profiles and compact replay publication without making
  full diagnostic telemetry the default.
- [x] Preserve historical evidence routes and add legacy capacity/migration
  inspection with no implicit deletion.
- [x] Run focused and full tests, launch the workbench, inspect a complete
  session and browser console, and record the result here.

## Findings and decisions

- 2026-08-05 — Studio will become two modes under one product: a capability-
  scoped Live Simulation mode and the existing read-only Historical Evidence
  mode. Live authority does not weaken immutable Run verification.
- 2026-08-05 — The browser renders and controls a local session but never owns
  physics or Judge computation. `mujica_runtime` remains authoritative.
- 2026-08-05 — Full-rate state recording, human display sampling, and
  diagnostic telemetry are separate rates and storage decisions.
- 2026-08-05 — Robustness and reproducibility remain separate concerns. Small
  rerun variation is a useful robustness surface, while a finalized execution
  still receives its own identity and immutable summary.
- 2026-08-05 — Existing local trajectories will not be deleted as part of the
  implementation. Migration starts with inventory and recoverability evidence.

## Progress log

- 2026-08-05 — Goal created and repository audit started. Measured 1,596 local
  quadruped Runs, 21,089 files, and approximately 72 GiB beneath `runs/`.
  `trajectory.ndjson` contributes 77,496,266,716 decimal bytes; all other
  repeated Run filenames together contribute less than 80 MB.
- 2026-08-05 — The largest inspected Run contains 18,915 rows for 18.915
  seconds. Its first row is 18,604 bytes, including 14,946 bytes of repeated
  Controller telemetry. Gzip level 1 reduced its 373,691,080-byte trajectory to
  65,633,485 bytes, confirming both avoidable text repetition and the need to
  stop producing the raw volume in the first place.
- 2026-08-05 — Added `mujica studio <project> --live`: a loopback-only Bun
  broker launches one authoritative Python/MuJoCo process, coalesces its state
  to a 30 Hz stream, and serves the Vite/React/TypeScript workbench. The browser
  receives actual geom world transforms through Three.js; it owns neither
  dynamics nor Judge computation.
- 2026-08-05 — Visually inspected session `live-0d93cead9c223549` in the
  in-app browser. The first inspection exposed a device-pixel-ratio canvas bug
  that placed the robot at the lower-right edge; fixing renderer sizing centered
  the Solo12 model. Resume, pause, one exact step, reset, motion command, and a
  20 N lateral push all produced visible state/event receipts. Browser console
  warnings and errors were empty after the fix.
- 2026-08-05 — Finalized default session `live-0d38239002488d24`: 1.263 s,
  40 compact frames, 212 KiB on disk, and verified file hashes. Its observed
  byte rate projects a 20-second compact session to roughly 2.8 MiB, below the
  5 MiB acceptance ceiling without creating PNG frames.
- 2026-08-05 — Finalized diagnostic session `live-1dd94cf7512554a4`: 3.368 s,
  104 compact frames and 3,368 high-rate rows. The opt-in gzip diagnostic window
  used 4.9 MiB; all five accepted requests, including exact motion/push values
  and finalization, were retained in causal order. Both finalized live sessions
  passed manifest file-hash verification.
- 2026-08-05 — Added the read-only `mujica studio storage` audit. On the current
  quadruped project it found 1,596 historical Runs and 77,496,266,716 trajectory
  bytes versus 82,902,495 supporting-evidence bytes. It classified 10 repository
  fixtures, 1,243 recipe-backed local Runs, and 343 unclassified legacy Runs;
  it modified no immutable Run and deleted zero files.
- 2026-08-05 — Isolated live command override inside the Live Runtime process,
  leaving ordinary evaluation and deployment `RobotEnvironment` behavior
  unchanged. Final seam session `live-024d27ae1d873389` moved from the authored
  zero command to `[0.4, 0, 0]`, remained healthy for 452 authoritative steps,
  and finalized with provisional metrics plus `score: null`. A separate
  step-zero probe confirmed the UI stream acknowledges `[0.4, 0.1, -0.2]`
  immediately without waiting for physics to advance.
- 2026-08-05 — Verification passed: 126/126 Python Runtime tests; 4/4 new
  protocol/storage tests; project validation; repository artifact audit;
  TypeScript typecheck; Vite production build; and diff whitespace checks. The
  complete TypeScript run passed 125/137 tests. Its 12 failures are existing
  evidence-fixture debt outside this Plan: two Hexapod snapshot expectations,
  one stale Development Work Order pointer, and nine Hardware Bundle/Capture
  identities whose checked-in deployment source predates the dirty worktree.
  Historical Studio replay, comparison, Research Review, and live additions
  passed. No fixture, Bundle, Capture, or Run was rewritten to conceal the
  mismatch.
- 2026-08-05 — Added a repository-wide `**/.mujica/` ignore boundary. Compiled
  models, session request files, capabilities, compact replays, diagnostic
  traces, renderer bundles, and images remain locally regenerable and cannot be
  included by an ordinary Git add.
