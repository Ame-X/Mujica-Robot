# Visual simulation debugger

## Purpose

The visual simulation debugger lets a human inspect the same MuJoCo state that
Mujica evaluates. It is a derived WebGL view over immutable Simulation Run
evidence, not a second dynamics engine, editor, or acceptance authority.

## Authority boundary

A completed Run owns the exact compiled Assembly and inputs, its frozen
`model.xml` and model hash, declared compact or diagnostic replay evidence,
semantic Events, metrics, score, and result hash.

The Python Runtime loads that frozen model (or, for a legacy Run, its exact
content-addressed compiled cache). The immutable trajectory remains the
authoritative state record. The display sampler targets 60 fps with a 600-frame
ceiling, then reserves part of that same budget for semantic witnesses that
uniform time sampling could hide: Task/Controller mode changes, recovery and
safety state edges, and the start/middle/end of measured all-feet-airborne
intervals. It removes only redundant uniform samples, records every selected
authoritative source-row index and semantic count, and fails closed if semantic
witnesses alone exceed the budget. It then assigns only those exact `qpos`
states to `MjData` and calls `mj_forward` to derive geom positions and
orientations. Short low-rate captures retain every state. The browser draws
those transforms with Three.js/WebGL; Studio never integrates state, invokes a
Controller, repairs a trajectory, or presents display sampling as evidence
loss.

This separation prevents a visually plausible browser animation from disagreeing with the Run that passed or failed a Benchmark.

## Replay artifact

Derived replays live outside the immutable Run:

```text
.mujica/
  replays/
    <replay-id>/
      manifest.json
      scene.js
```

Replay identity covers the immutable model and trajectory byte hashes, source
provenance where applicable, Runtime projection identity, MuJoCo version,
source stride, contact threshold, and deterministic semantic display-sampling
settings. Simulation Runs with identical frozen model and declared replay bytes
intentionally reuse one scene cache regardless of which Objective referenced
them.

Publishing uses a temporary directory and atomic rename. The manifest records
the scene script's SHA-256; cache reuse and Studio projection recheck it before
publication. An existing identity must have the same manifest or the operation
fails closed. Projection never writes beneath `runs/<id>`.

The Studio snapshot hard-links the selected replay into its content-addressed
offline projection when both live on the same filesystem, falling back to a
copy only when linking is unsupported. This keeps `index.html` portable under a
simple static server without allocating the scene bytes once per view.
Removing a Studio link does not remove the independently retained replay file.
Generated project snapshots, Workspace snapshots, and replay roots have
independent count ceilings and 512 MiB logical-byte budgets. Current and
explicitly preserved artifacts remain available even when they alone exceed a
budget; all other cache entries are rebuildable and must fit both ceilings.

## Interaction model

The perspective replay, top-down trajectory, Event timeline, and telemetry share one selected frame index.

Controls include play/pause, previous and next frame, quarter/half/real/double speed, scrubbing, Event seeking, current health and motion telemetry, and copying a structured frame context with Run id, result hash, frame index, time, and telemetry.

Copying context does not edit the robot or Run. It gives the human an exact reference to paste into a Coding Agent conversation. The Agent can then inspect the same trajectory row, Events, and fixed inputs instead of working from an ambiguous visual description.

An optional comparison Run adds a second independently verified replay to the same snapshot. Both panels follow one simulation-time cursor and map that time to their own nearest recorded frame, so unequal episode lengths or render strides do not create false synchronization. Aggregate quality deltas and copied comparison context follow the [Motion-quality Judge](motion-quality-judge.md) contract.

Typed capability evidence may add a synchronized diagnostic surface beneath
the replay. The locomotion-envelope surface overlays the Task's commanded
speed staircase with Runtime-authored terminal-window directed speed, marks the
current replay time, and lists measured adjacent acceleration/deceleration
responses against explicitly authored Objective gates. It is absent for Runs
without that evidence. Studio does not recompute these metrics, fill missing
gates with defaults, or reinterpret the resulting cards as a new verdict.

## Camera and visual semantics

The first WebGL renderer uses a tracking perspective camera centered on the
robot torso. MuJoCo supplies actual primitive MJCF geom transforms; Three.js
draws the floor, body attitude, and articulated joints at the current browser
resolution. Mesh geoms require an explicit browser asset contract before they
may claim exact visual parity.

Health remains explicit in the surrounding UI rather than tinting rendered pixels, because changing model appearance could hide the original scene. Contact force is numeric per-foot telemetry synchronized to the frame.

## Failure behavior

Replay generation rejects missing or incomplete Run artifacts, a missing
frozen model (or legacy content-addressed Assembly cache), trajectory rows with
the wrong `qpos` size, a model hash differing from the Run input, a missing or
hash-invalid scene cache, or an existing replay identity with different
evidence.

Studio may still open a legacy Run without a replay and explain how to regenerate it, but it must not substitute a generic robot animation.

## Relationship to live debugging

Completed-Run replay remains deterministic and directly shareable. The
[Live interactive Studio](live-interactive-studio.md) additionally streams
source-indexed state and telemetry while `mujica_runtime` executes. Both modes
preserve the same authority rule: the browser observes MuJoCo state and never
becomes a second dynamics engine or evaluator. A provisional live frame is not
retroactively presented as completed immutable evidence.
