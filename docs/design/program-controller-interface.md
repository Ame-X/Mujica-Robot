# Program Controller interface contract

## Decision

Every Program Controller manifest declares an executable `interface`:

- `requiredObservations` is the named subset of the Assembly Observation Contract that the Controller may read. Each requirement fixes the flat channel size.
- `actionChannels` is the complete ordered Action Contract that the Controller produces. Names, sizes, and numeric bounds must match the compiled Assembly exactly.
- `runtimeContext`, when present, opts into one versioned set of compiled plant
  facts. V1 accepts only `compiled-mujoco-v1`.

The interface is authored beside `entry` and `config`, participates in Controller identity, Benchmark locks, experiment identity, and Revision source closure, and is visible through `mujica controller list|inspect`.

Program Controller identity covers the complete owning directory, not only
`controller.json` and the entry file. Package-local Python modules may be
imported relatively from the entry module; every helper participates in the
same content address. This is required for composed Controllers such as the
locomotion/recovery behavior supervisor and prevents an untracked helper edit
from changing executable behavior under an unchanged identity.

## Compatibility

Core checks compatibility before invoking the Python Runtime. A required Observation must exist exactly once with the declared size. Produced Action channels must have the same count, order, names, sizes, and bounds as the Assembly Action Contract. Extra Assembly Observations are allowed because Program Controllers commonly consume only a stable subset.

This is intentionally declarative rather than inferred from Python. Static source analysis cannot reliably see dynamic indexing, helper functions, or policy transforms, while an explicit interface is reviewable and hashable. Runtime access to an undeclared channel remains a Controller defect, but the checked-in controllers have tests tying their declared interface to executable use.

Frozen Policy Controllers continue to use exact Observation and Action contract hashes from the immutable Policy Artifact. Their compatibility boundary is stronger and unchanged.

## Configuration reachability

Controller configuration is an executable contract, not descriptive metadata.
A value accepted by the manifest schema and Controller validation must reach
the behavior that claims to consume it. A constant downstream clamp may narrow
the declared range only when the same bound is enforced at validation; it
cannot silently make an accepted value unreachable.

State-dependent safety, contact, or transition governors may legitimately
change an applied value. In that case trajectory telemetry must keep the
requested value, applied value, and causal constraint distinct. An Agent must
be able to tell whether an experiment changed behavior before spending a
locked evaluation budget. A declared `flightDutyFactor` of `0.42` that is
always replaced by a hidden `0.50` floor is a Controller contract defect, not
a negative experimental result.

Mujica does not yet statically prove reachability through arbitrary Python.
Until a typed config-to-telemetry binding exists, each plant-specific
Controller owns a focused test over declared boundary values and exposes every
runtime governor it applies. Research should treat a discovered mismatch as a
source-wiring problem before tuning the inert parameter or training a Policy
around it.

Program-derived features supplied to a residual Policy use a separate Policy
Observation ABI. They are not silently appended to the Robot Observation
contract. Each feature binds one causal Program telemetry field with explicit
size, bounds, units, default, sample age, and normalization; Training and
frozen execution load the same Policy-owned contract.

Hybrid decisions remain with the layer that has enough state to own them. If a
Program selects the current support foot from planned phase and measured
contact, a learned residual may apply a small continuous correction to that
selected foothold. A scalar Policy output does not acquire authority to infer
the discrete support route unless the route is explicitly represented in its
causal ABI and governed as a different Controller architecture. This keeps
bounded learning from bypassing contact, friction, torque, and hand-back
constraints hidden inside the analytic allocator.

## Compiled MuJoCo context

A Controller that declares `"runtimeContext": "compiled-mujoco-v1"` receives
`create_controller(config, context)` instead of the one-argument factory. The
context contains the exact resolved `modelPath`; Assembly, execution, model,
plant, base, Observation, and Action identities; morphology; component
inventory; and design provenance. Runtime makes a JSON copy before crossing
the package boundary.

The opt-in is fail-closed. A declared context that is unavailable or has the
wrong `kind` aborts Controller loading; Runtime never retries the factory
without it. Simulation, residual-Policy priors during training and frozen
evaluation, reflex search, and hardware capture all propagate the same
contract. Existing Controllers that do not declare a context retain the
one-argument factory and receive no model path.

This contract prevents plant-specific kinematics from being duplicated as
unbound scalar Controller configuration. It does not claim that loading a
MuJoCo model creates a capable locomotion stack. IK, state estimation, contact
planning, force allocation, MPC, and whole-body control remain Controller
implementation choices judged by locked Tasks and Objectives.

## Deterministic multi-rate execution

A Program Controller may declare:

```json
{
  "execution": {
    "kind": "deterministic-multi-rate-v1",
    "stages": [
      { "id": "state-estimator", "periodSteps": 1, "phaseSteps": 0 },
      { "id": "gait-planner", "periodSteps": 20, "phaseSteps": 0 },
      { "id": "whole-body-control", "periodSteps": 2, "phaseSteps": 0 }
    ]
  }
}
```

The periods are exact divisors of the surrounding Task or Hardware Target
control grid. Runtime owns the callback counter. After every reset, step zero
is evaluated first; each due stage is called in manifest order through
`update_stage(stage_id, observation, time_seconds, tick)`, then
`act(observation, time_seconds)` returns one Action for the actuator grid.
`tick` names the exact integer step, period, phase, invocation count, and all
stages due on that step. Floating-point wall or simulation time never decides
whether a stage runs.

Scheduled Controllers receive one read-only Observation snapshot shared across
the due stage callbacks and Action head. They must cache stage outputs
explicitly. Missing `update_stage`, duplicate stage ids, invalid periods or
phases, unsupported schedule fields, and Controller attempts to overwrite the
Runtime-owned `runtimeSchedule` telemetry key fail closed. A reset clears the
step counter, invocation counts, and host timing samples before the Controller
can act again.

This contract is deliberately synchronous. It establishes deterministic
estimator/planner/WBC rates and identical behavior in simulation, Training
Program priors, frozen residual Policies, reflex search, and Hardware Capture.
It does not pretend that Python stages execute concurrently or that a laptop
meets a hardware deadline. A future asynchronous executor would be a different
execution kind with an explicit stale-result and deadline policy.

Every trajectory row may carry deterministic `runtimeSchedule` telemetry with
the completed step, due stage ids, and invocation counts. Studio exposes that
evidence at the selected frame so a human or Agent can tell whether it is
looking at a fresh planner/WBC result or a cached Action.

## Execution timing evidence

Persisted simulation Runs may include `performance.json`. It records host wall
time for Controller `act` calls: sample count, configured control period,
mean/p50/p95/p99/maximum duration, and deadline misses. Studio renders this as
diagnostic evidence beside the Run.

For a scheduled Controller the same sidecar also records each stage's resolved
rate, invocation count, and mean/p95/p99/maximum host duration. These samples
remain outside behavior identity. The deterministic due-stage sequence lives
in the manifest and trajectory; noisy wall time lives only in the derived
sidecar.

This sidecar is intentionally outside deterministic behavior authority.
Machine load, interpreter scheduling, and instrumentation noise may change it
without changing robot behavior, so it is excluded from `resultHash`, Judge
metrics, promotion decisions, and the immutable behavioral Run hash used by
Research Review. Metrics, trajectory, events, model, and Controller lineage
remain identity-bearing. A target-hardware deadline claim requires a Hardware
Capture on that target; a fast laptop simulation is not a real-time
qualification.

## Agent and human protocol

`mujica controller list` provides the available Controller kinds and concise interfaces. `mujica controller inspect --controller ID` exposes the complete manifest and identity. Invalid Assembly/Controller combinations fail with a stable message naming the Controller, Assembly, channel, expected shape, and actual or missing value; a Coding Agent should select a compatible Assembly or explicitly develop the missing Component/contract rather than retrying the same Runtime crash.
