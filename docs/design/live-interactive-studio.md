# Live interactive Studio

Status: active design; implementation tracked by
[Live interactive Studio](../../plans/live-interactive-studio.md).

## Product boundary

Mujica Studio owns two explicit modes:

1. **Live Simulation** starts and controls a capability-scoped local simulation
   session. It is an interactive development surface, not acceptance authority.
2. **Historical Evidence** verifies and projects completed immutable Runs,
   comparisons, Research records, Captures, and Twin evidence. It remains
   read-only.

Both modes may share React renderers, telemetry panels, cameras, and Agent
context affordances. They do not share authority. A live frame is provisional;
a completed Run is immutable evidence with a verified identity.

The browser never integrates robot dynamics, executes a Controller, computes a
Judge verdict, or writes robot source. The local `mujica_runtime` process owns
MuJoCo state and Controller execution. Studio issues typed session requests and
renders state reported by that process.

## Local authority and security

The live service binds only to an explicitly selected loopback address on an
ephemeral or user-selected port. Starting it is an explicit CLI side effect.
Every mutation request requires an unguessable capability created for that
Studio launch; a static historical page has no capability and therefore cannot
control a session.

The capability authorizes only simulation operations for one resolved project
root. It does not authorize arbitrary command execution, arbitrary filesystem
paths, project-source writes, Benchmark mutation, Policy promotion, or hardware
access. Requests use project-relative ids already validated by the Harness.
The service validates origins and payload bounds in addition to the capability.

Closing a browser does not silently publish evidence. Runtime loss, client
disconnect, termination, completion, and finalization are distinct states with
explicit receipts and failure reasons.

## Session lifecycle

A versioned session protocol exposes these state transitions:

```text
created -> ready -> running <-> paused -> completed
                    |    |          |
                    |    +-> reset -+
                    +------> failed
created/ready/running/paused -> terminated
completed/failed/terminated -> finalized (optional)
```

Single-step advances one authoritative control interval while remaining
paused. Reset reconstructs the initial MuJoCo and Controller state from the
same resolved recipe and increments an attempt number; it does not splice two
attempts into one trajectory. A changed command or injected disturbance becomes
a causal session event with requested and applied simulation times.

The first protocol slice covers bounded authored motion commands and simulated
external pushes. New intervention kinds require typed schemas and Runtime
support; the service never forwards arbitrary Python expressions.

## Rates and transport

Physics, Controller callbacks, streamed state, visual rendering, summary
aggregation, and diagnostic capture are separate clocks:

- Runtime preserves the compiled physics and Controller rates.
- Runtime publishes a bounded latest-state stream suitable for human display,
  initially targeting 30–60 Hz.
- Semantic events bypass ordinary frame coalescing and are delivered in causal
  order.
- A slow browser may lose redundant visual frames, never commands, receipts, or
  semantic events. The protocol reports dropped/coalesced frame counts.
- React renders from source-indexed Runtime state. It does not interpolate a
  new authoritative state or present UI interpolation as evidence.

The implementation may use a small local broker between the TypeScript CLI and
Python child process, but the external protocol remains versioned and tested so
transport choice does not leak into artifact identity.

The first implementation uses a long-lived Python process over JSON Lines and
a Bun loopback broker with one WebSocket latest-state stream. MuJoCo control
runs at the authored Task rate (1,000 Hz for the representative Solo12 task),
while compact/render frames are sampled at 30 Hz. The React renderer consumes
MuJoCo world-space geom transforms directly through Three.js; it does not need
PNG frame generation or browser-side dynamics.

## Storage profiles

Live execution separates four products that the legacy Run format conflated:

1. **Recipe** — resolved model, Controller, Task, Scenario, Objective, seed,
   Runtime/MuJoCo/source closure, and interactive input log. Always retained on
   finalization.
2. **Summary** — metrics, score, semantic events, timing, and completion status.
   Always retained on finalization.
3. **Compact replay** — source-indexed pose, contact, command, and selected
   display telemetry at a bounded rate plus every semantic witness. Default.
4. **Diagnostic trace** — high-rate state and Controller internals for a
   declared time window or explicitly promoted investigation. Opt-in,
   compressed, and capacity-bounded.

The default profile must not write full repeated Controller telemetry at the
physics rate. Stable or repeated structured values use dictionaries, change
events, or columnar/chunked representation instead of verbose per-row JSON.

A compact replay is sufficient for Studio display but does not pretend to be a
full diagnostic trace. A recipe may regenerate another execution, never
silently replace the identity of the original execution. A finalized summary
can remain auditable even when its explicitly declared replay cache is later
regenerated or removed.

The implemented default artifact contains `recipe.json`, `summary.json`,
`compact-replay.ndjson`, `events.ndjson`, `commands.ndjson`, and a hashing
`manifest.json`. Command receipts retain the validated request payload, so
motion vectors and disturbance magnitude/direction/duration remain causally
inspectable. The optional `diagnostic-trace.ndjson.gz` is a gzip level-1 rolling
window capped at five authored control seconds. Summary metrics are explicitly
provisional; live finalization records `score: null` and
`scoreStatus: not-evaluated-live-session` rather than impersonating the locked
Judge.

## Historical compatibility and migration

Existing completed Runs continue through the Historical Evidence routes. Live
mode never reinterprets them. A live shell does not package Overview, Designs,
Runs, Compare, or Evidence data; those URLs fail closed with a link to `#/live`
instead of spinning on an empty fetch. The 404 home is the live session, not
the historical charter. The separate legacy compactor preserves the
original manifest bytes, Run id, and result hash while adding a hash-bound
`compaction.json` and compact replay before removing the full trajectory.

Legacy migration begins with a dry-run inventory. It classifies each artifact
as checked-in fixture, referenced evidence, human-preserved evidence,
regenerable cache, compressible cold archive, or currently unrecoverable local
evidence. A later explicit command may create and verify an archive or compact
derived replay before offering source deletion. Cache cleanup never implies
evidence deletion.

`mujica studio storage <project>` implements that safe boundary. Inventory mode
walks file metadata without loading full trajectories, verifies finalized live
session hashes, and reports checked-in fixture, recipe-backed, and unclassified
Run counts. `--run ID` previews an exact candidate; `--apply` performs the
verified migration. Repository fixtures and Runs without frozen model/input
closure are skipped. The original full bytes are deleted only on apply and are
not bit-exactly recoverable without an external backup; the frozen recipe and
recorded source hash support a new, separately identified execution.

## Human–Agent loop

The Live route keeps the robot view and primary controls adjacent. It exposes
connection/session state, attempt, simulation time, Controller phase, current
command, recent semantic events, dropped display-frame count, and whether a
diagnostic trace is armed. A human can pause at suspicious motion, step through
contact, inject a bounded perturbation, and copy exact session context to an
Agent.

The Agent follows the same surface and protocol. Before reporting behavioral
success it still inspects a complete representative execution and the browser
console, records the exact session or finalized Run, and compares visible
behavior with machine-readable gates. Live convenience does not weaken the
inspection or Judge boundaries.
