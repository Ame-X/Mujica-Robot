# Historical Evidence mode

Status: implemented vertical slice.

## Boundary

Studio's Historical Evidence mode is a debugger for evidence already produced
by the file-native Harness. It is not a robot editor, simulator, evaluator, or
mutable database. The authoritative inputs remain `mujica.json`, Robot
Assemblies and Components, compiled contracts, immutable Runs and Policies,
locked Benchmarks, Candidates, and Revision manifests.

This boundary applies to historical evidence, not to the separately
capability-scoped [Live Simulation mode](live-interactive-studio.md). Live mode
may start and control a local `mujica_runtime` session, but it cannot mutate or
impersonate a completed Run and has no Judge or promotion authority.

`mujica studio <project> [--run ID] [--compare-run ID]` reads those inputs,
creates or reuses one independently content-addressed MuJoCo scene projection
per selected Run beneath `.mujica/replays/<replay-id>/`, and writes an offline
projection beneath `.mujica/studio/<snapshot-id>/`. MuJoCo derives verified
geometry transforms from the frozen model and selected qpos states once;
Studio's Three.js renderer draws those states locally in WebGL at playback
time. No PNG sequence or video is produced. The snapshot contains
`snapshot.json`, a TypeScript-authored Vite + React renderer, route-owned static
data under `data/`, a transitional complete Evidence view, and verified hard
links to the compact scene cache on a shared filesystem. It has no external
network assets and uses a restrictive Content Security Policy. Repeating the
command over identical evidence and renderer source yields the same ids.

Studio snapshots are rebuildable projections, not evidence authorities.
Deleting one does not delete the independently content-addressed replay or its
Run. The local project cache retains the newest 16 snapshots plus the current
view; `mujica studio gc` can preview and apply a tighter policy while preserving
named views. Workspace projections retain 8 and replay roots retain 32; each
cache also has a 512 MiB logical-byte budget. Workspace projections link their
nested project files by the same rule. A copy fallback preserves portability across
filesystems that do not support hard links.

The exact snapshot retains its content-addressed `indexPath`. `.mujica/studio/open.html`
is a stable launcher rewritten to the current exact snapshot and is the default
human/Agent open target. This separates reproducible artifact identity from
host-browser output history.

Studio publication is an explicit local side effect. Tests and CI must set
`MUJICA_STUDIO_ROOT` and `MUJICA_WORKSPACE_STUDIO_ROOT` to isolated temporary
cache roots; the same content-addressed writer then publishes `current.json`
and the stable launcher only inside that root. A test may inspect real project
evidence, but it must not change the human's current Studio selection or leave
generated projections in the robot project.

The renderer is a replaceable projection over the typed Snapshot contract. Its
source and build contract participate in `renderer.sourceHash`; generated
JavaScript and CSS are local derived assets and do not become robot source.
React state may choose a frame, tab, filter, or copied selector, but it cannot
write project files, execute MuJoCo, train a Policy, or produce a Judge verdict.
During incremental migration, `index.html` is the primary React workbench and
embeds only a route manifest. `data/project.json`, `data/designs.json`, and
`data/runs.json` own the project, embodiment, and immutable ledger projections.
Only Runs explicitly selected by the Studio command receive full
`data/runs/<id>.json` trajectory/replay projections; `data/compare.json` names
the packaged pair without duplicating either Run. Each JSON projection has a
deterministic external-script mirror used only when the directory is opened
through `file://`, where browsers do not permit ordinary JSON fetches.
`legacy.html` preserves every not-yet-migrated debugger surface inside the same
content-addressed directory.

Studio uses hash routes intentionally. `#/overview`, `#/designs`, `#/runs`,
`#/runs/:runId`, `#/compare?left=…&right=…`, and `#/evidence` can be copied,
refreshed, and opened without requiring an HTTP history-fallback rule. A route
changes only which immutable projection is loaded and displayed; it does not
change evidence or create a new source of authority.

## Debugging surfaces

The V1 projection shows:

- a project overview with the Charter, active capability stages, current
  development emphasis, and evidence counts;
- a dedicated embodiment workspace for Design Study hypotheses, compiled
  Assembly variants, and kept Robot Revision lineage;
- an immutable Run ledger that distinguishes packaged replay evidence from
  historical summary-only entries;
- every compiled Assembly, component membership, mass/cost proxy, and ordered Observation/Action contract;
- a selected completed Simulation Run, its metrics, score identity, semantic Event timeline, and top-down trajectory playback;
- local WebGL 3D poses derived from MuJoCo forward kinematics and synchronized
  with play/pause, stepping, speed, scrubbing, Event seeking, health, attitude,
  motion, contact, and Action telemetry;
- a task-motion contract above playback that names the commanded phase
  sequence and separates target-directed displacement/rotation from root-path
  waste and stop excursion before a human or Agent interprets leg activity as
  progress;
- capability-specific evidence panels only when the Run carries the matching
  typed Runtime evidence. For a locomotion envelope this means commanded
  phase speed, measured whole-phase and terminal-window directed speed, adjacent acceleration and
  deceleration responses, and the exact opt-in Objective thresholds;
- optional baseline/subject replay on a shared simulation-time cursor with motion-quality deltas and copyable dual-Run context;
- bounded deterministic sampling for long NDJSON trajectories and event
  streams, with exact source-row mapping and short semantic
  Task/recovery/safety/contact witnesses preserved inside the same frame
  budget;
- Robot Revision lineage and Policy Revision identities;
- Training Run and frozen Policy inventory;
- fixed Benchmark definitions and declared Development Candidates.

Historical Evidence mode never calls MuJoCo to advance dynamics and never
computes KEEP/REVERT. Missing Run ids are rejected instead of being silently
substituted.

An explicit locked `mujica evaluate` therefore materializes every evaluated
case as an immutable compact Run before returning. The Runtime judges the full
control-rate execution transiently and binds its digest; Studio locally renders
the retained deterministic state sample. The CLI reports each Run id and its
exact Studio command. Internal Research Lab, Candidate, and reject-only
screening loops may keep using the bounded derived evaluation cache; a cached
scalar result is not advertised as Studio evidence until the corresponding Run
has actually been published.

Current Runs use Runtime-authored per-phase command evidence. For an immutable
historical Run that predates that contract, Studio may reconstruct the same
fixed-world quantities from its frozen Task and trajectory so that a human can
understand what the replay attempted. The surface labels this as a legacy
reconstruction; it cannot add gates, change the historical Judge, or grant
promotion authority retroactively.

Capability-specific panels are projections, not UI-owned analysis. They must
not infer a speed envelope from an unrelated phase schedule, invent zero-valued
thresholds for an older Objective, or promote diagnostic measurements into
Judge authority. When the typed evidence is present, its plot follows the same
simulation-time cursor as the replay so the human can relate a visible motion
change to its authored command phase. Replay controls remain immediately
adjacent to the robot view; detailed diagnostic panels follow the replay rather
than displacing its primary controls.

Panel verdicts remain explicitly scoped. A speed or command-phase metric can be
locally healthy while the causal Mission or recovery outcome fails. In that
case Studio marks the Run outcome as destructive and labels the local values as
local-only; it never presents an unqualified green “gates pass” badge for a
recovery timeout, incomplete Mission, or failed locked outcome.

Studio may display a content-addressed visual replay prepared by the Python
Runtime. MuJoCo reconstructs a deterministic, source-indexed display subset
from the completed Run's recorded `qpos`; the full trajectory remains
authoritative. Uniform display targets yield to short semantic witnesses rather
than hiding a state change between two rendered frames. The replay manifest
reports semantic candidate/selected/dropped counts, and any nonzero drop fails
generation. Studio remains a read-only projection and only selects a derived
frame. See [Visual simulation debugger](visual-simulation-debugger.md).

## Inspection obligation

Studio has no Judge authority, but it is part of the development loop whenever
observable evidence exists. Before an Agent accepts, retains, promotes, or
reports a behavioral result, it opens the exact Studio snapshot and inspects at
least one complete representative Run rather than relying only on aggregate
metrics or score deltas. The active Plan records the snapshot/Run identity,
what was visibly observed, and whether that observation agrees with the
machine-readable result.

This obligation is intentionally domain-general. The relevant surface may show
locomotion, manipulation, contact recovery, structural deformation, sensing, or
another project-defined behavior. If no adequate surface exists, that absence
is a development blind spot. If the surface is ambiguous or conflicts with
scalar evidence, the Agent preserves the disagreement and requests human
inspection instead of inferring success from a positive delta.

Relative change is interpreted only after the absolute Task outcome. A
repeatable numerical improvement can be real while remaining immaterial, and a
failing primary capability remains failing even when aggregate score rises.
Studio should make that distinction legible; it does not convert it into a new
source of promotion authority.

## North-star evidence

The checked-in `run-e8bd80892b0f0123` evaluates the promoted 3-DOF frozen residual Policy in the nominal forward-walk task. It completes 250 control steps, survives the full 5 seconds, moves forward `0.668120 m`, and stays within `0.005782 m` lateral drift. This gives Studio a real locomotion trajectory rather than a fabricated UI fixture.
