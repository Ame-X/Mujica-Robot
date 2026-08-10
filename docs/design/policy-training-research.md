# Policy training research

Status: V1 implemented.

Related: [Research Lab V2](research-lab-v2.md), [robot research loop](robot-research-loop.md), [architecture](../ARCHITECTURE.md), and [CLI](../CLI.md).

## Purpose

Mujica Training Research applies the same bounded autoresearch discipline to native Python/PyTorch training: one human program, one declared Training JSON surface, fixed Trainer and evaluator code, immutable attempts, compact memory, and KEEP/REVERT/CRASH decisions owned by Core.

This V1 protocol remains executable for historical ledgers. New source-level ML research uses Research Lab V2, which applies the same frozen-policy judgement to a declared Trainer/model/Training source closure in an isolated workspace.

Training reward is diagnostic. A candidate is judged only after the resulting Policy is frozen and evaluated deterministically across every case in a locked Benchmark. Every candidate Policy and Training Run remains immutable, including REVERT.

When a Task phase declares `airborne-running-trot`, deterministic curriculum
checkpoint evidence also records measured foot-support availability, airborne
phase count, and the maximum contiguous flight duration in every authored
running phase. Worst-case physical-running evidence ranks before ordinary task
progress. Program-safe selection requires it not to regress and accepts a
material flight improvement as one valid reason to select a learned
checkpoint. This prevents a Policy that walks farther but loses the required
flight phase from winning before the locked Judge.

An optional `missionReward.airborneRunning` names both a weight and a minimum
command speed. Runtime pays it only on measured all-feet-airborne steps above
that authored speed, multiplied by upright and velocity-tracking quality.
Focused Skills may make that sparse event easier to encounter, but reward and
checkpoint ranking remain diagnostic; the complete locked Mission retains
promotion authority.

A Program-residual Training Run is not valid merely because PPO produced
losses and changed model bytes. At least one collected transition must give the
actor non-zero effective authority. If every residual gate remains closed for
the complete budget, Runtime aborts before publishing a Policy and reports the
gate contract that withheld authority. This prevents a telemetry mismatch from
masquerading as a successfully trained Program-equivalent Policy.

`rampSeconds` and `entryRampSeconds` are intentionally different. The former
consumes a prior-supplied `modeDwellSeconds` safety fact and therefore fails
closed when that telemetry is absent. The latter is a Runtime-owned smooth
entry ramp after a route matches. A Controller that declares only `mode` uses
`entryRampSeconds`. Frozen Run evidence reports gate exposure, deterministic
actor-mean magnitude, and actually applied residual magnitude separately: an
open gate does not prove the learned action was non-zero.

## Residual policy contract

The first learned quadruped policy does not start from zero torque. `force-residual-ppo` stores a `force-aware-pd-residual` action transform in `architecture.json`. Both PPO collection and frozen inference call the same Runtime function:

```text
raw neural action
  -> force-aware PD prior from joint, foot-force, and IMU observations
  -> add scaled residual torque
  -> clip to the compiled Action contract
```

The actor head is initialized to zero, so its deterministic initial behavior is exactly the stable sensor-aware prior. PPO learns only residual torque. Older identity-transform Policy Artifacts remain loadable.

The forward-locomotion lane adds `force-aware-gait-residual`. The serialized transform includes gait frequency, left/right and front/rear phase, hip and knee trajectories, contact feedback, PD gains, and residual scale. Both collection and inference receive simulation time, so the neural residual wraps the exact same periodic prior instead of an approximation hidden in Trainer code.

For command-conditioned robots, a Trainer may use the Runtime
`command-mixture-actor-critic` network instead of one shared actor. The
compiled `motion-command` Observation slice is frozen into
`architecture.json`. Positive longitudinal, negative longitudinal, lateral
magnitude, and yaw magnitude route to four independent actor experts; combined
commands use normalized continuous weights, while the critic remains shared.
The command slice is identity-normalized so a Running Normalizer cannot erase
the zero/sign/magnitude semantics used by routing. Zero command produces
exactly zero actor output. This is an optimization architecture, not evidence
that a gait exists.

For a strong analytic Program, `program-controller-parameter-residual` provides
a lower-dimensional alternative to actuator torque residuals:

```text
raw named actor vector
  -> per-parameter scale and clip in declared physical units
  -> Program set_policy_parameter_residual(...)
  -> analytic capture target / IK / WBC / torque allocation
  -> clip to the compiled plant Action contract
```

The Trainer declares between one and sixteen unique kebab-case parameters.
Each carries a unit, scale, minimum, maximum, and zero-containing interval.
The Controller owns the meaning of those parameters and must expose the typed
setter. Actor Action size is the parameter count, not the actuator count.
Collection and frozen inference call the same transform before the Program
computes its Action. The zero vector must be algebraically identical to the
unmodified Program, preserving analytic contact, torque, and hand-back
constraints.

Recovery reward applicability is also explicit. `allowedProgramModes` names
the Program telemetry modes in which recovery terms may contribute; omitted
configuration conservatively means only `recovery`. A standing disturbance
lane that intentionally remains in `stand` must say so. An in-motion recovery
lane that keeps the ordinary gait active must name `locomotion`; forcing it
through a recovery-only mode would reward a different stop-and-restart
capability. Telemetry labels may gate a reward, but they must never silently
erase the Task's authored target. When that target is conjunctive, shaped
reward and checkpoint diagnosis consume the same persisted component progress
used by Runtime and Studio rather than reconstructing a favorable scalar.

Named local residuals are not automatically a sufficient learning
representation. The analytic Program may safely project an output onto planned
stance, measured contact, collision, or kinematic constraints, but the actor
also needs causal observations that distinguish the choices it is expected to
make. A per-leg output whose decisive planned-support fact exists only inside
the Program can preserve safety while remaining poorly identifiable to PPO.
Checkpoint zero remains the correct selection when learned weights merely
produce more aggressive local motion. Before adding transitions, either expose
the missing semantic state through a typed identity-bearing policy input or
move the decision back into the readable Program and train only the remaining
observable correction.

### Policy Observation ABI

Program-derived learning features do not become part of the physical Robot
Observation contract merely because a Trainer can read them. Mujica freezes a
separate `policy-observation-contract.json` beside the Policy architecture.
Each feature names its causal telemetry source, size, bounds, default, units,
sample age, and normalization. Rollout, deterministic checkpoint probes,
frozen evaluation, and deployment must consume the same file and exact
identity. Future Task state, post-event labels, Judge outcomes, and hidden
supervisor choices are forbidden.

New Policy Artifacts use `policyArtifactHashKind: file-bytes-v1`: the manifest
hashes the exact architecture and Policy Observation contract bytes. Runtime
also checks their semantic compatibility before loading. This avoids
cross-language JSON-number canonicalization disagreements while still failing
closed if either persisted contract changes.

## Deterministic curriculum checkpoints

Training v2 may declare a `deterministicCheckpoint` with
`scope: curriculum-suite`, a positive `everySteps`, optional `minimumSteps`,
`includeInitialProgramPolicy`, and `probesPerScenario`. Runtime evaluates every
declared curriculum entry and Scenario on deterministic seeds without charging
the Training transition budget. It ranks checkpoints by absolute physical
outcomes: falls and survival first, then worst/mean task progress, directed
path efficiency, cross-track error, velocity error, body tilt, stop excursion,
and bounded motion quality.

Training v2 distinguishes `mixed-skill-mission` from `bounded-skills`.
Mixed-skill curricula retain at least one integrated Mission entry and require
a Mission Suite promotion Benchmark. A bounded-skills curriculum may contain
only Skill entries and may promote against an ordinary capability Benchmark.
This supports a deliberately narrow learning question—such as a finite
disturbance reflex—without adding an unrelated long Mission merely to satisfy
the schema.

When the initial Program Policy is included, checkpoint eligibility follows
the authored Task semantics. Commanded-motion curricula require a material
worst/mean progress improvement without regressing survival, path efficiency,
cross-track error, tilt, or bounded motion quality. A balance-only curriculum
instead requires a predeclared material reduction in worst tilt or stop-path
excursion while preserving survival, mean tilt, velocity error, stop path,
yaw drift, and the quality envelope. Runtime restores the selected model and
normalizer rather than assuming the final optimizer step is best.

Transition count is only one coverage dimension. A complete Harness must let a
Training definition author independent minimums for completed Episodes,
actor-active Episodes, relevant Mission events, and any support/contact-phase
bins the residual claims to generalize across. Program warmup is counted
separately. Until those minima are executable gates, the recorded counters are
a mandatory manual eligibility check. A long 12,288-transition rollout that
completes only seven Episodes is not equivalent to broad event or
support-phase coverage; missing coverage is a Training-design failure, not
evidence that PPO has converged.

For contact-rich recovery, a learned or searched module should first target a
bounded control surface—contact timing, centroidal momentum, WBC targets, or
authority scheduling—while an analytic allocator retains force, moment,
friction, torque, and hand-back constraints. Direct joint-torque residuals are
appropriate only after the lower-dimensional surface has been falsified.
Faster recovery or lower excursion does not compensate for a worse peak tilt;
the authored Task semantics decide which trade is admissible.

Every probed checkpoint is copied into the immutable Policy under
`checkpoints/<eight-digit-step>/` with `model.pt`, `normalizer.json`, and
`evaluation.json`. The evaluation names the exact worst-progress,
worst-efficiency, maximum-cross-track, and maximum-tilt cases and preserves
per-case seeds and outcomes. REVERT therefore does not erase a useful learning
curve or make an unselected intermediate weight impossible to audit.

An immutable checkpoint is directly executable for diagnosis:

```text
mujica simulate ... --controller POLICY_CONTROLLER --checkpoint-steps N
mujica evaluate ... --controller POLICY_CONTROLLER --checkpoint-steps N
```

The selector is not a mutable Controller definition and does not republish the
Policy head. Core verifies the Policy directory plus the selected model,
normalizer, and evaluation bytes; Runtime independently derives the same
checkpoint path, verifies its hashes and step record, and refuses any authority
boundary other than `diagnostic-checkpoint`. The checkpoint hash participates
in Controller, evaluation-cache, and Run identity. Persisted Run evidence
includes `inputs/policy-checkpoint.json`, and Studio labels both the ledger and
replay card with the exact step. The selector is deliberately absent from
Hardware export: a checkpoint must pass the ordinary Judge and Policy Revision
transaction before it can acquire promotion or device authority.

### Diagnostic checkpoint continuation

A rejected Training run may still contain an intermediate checkpoint with a
useful partial capability. Requiring the next experiment to restart from the
published Policy head would throw that information away and encourage larger,
less causal Training budgets. `warmStart.checkpointSteps` therefore allows a
new Training definition to consume one exact immutable diagnostic checkpoint.

Core keeps this authority asymmetric:

- the parent Policy directory, checkpoint model, normalizer, and evaluation
  bytes are all hash-verified;
- the checkpoint remains training-only and has no promotion or hardware
  authority;
- `priorController: frozen-policy` uses the parent Policy's vendored Program
  prior after verifying its definition, package hash, Assembly interface, and
  residual architecture binding;
- the mutable project Controller is neither substituted for the frozen prior
  nor overwritten by it;
- `includeWarmStartPolicyBaseline` evaluates the imported checkpoint as step
  zero and permits a child checkpoint only through the same absolute,
  gate-aware non-regression and material-improvement rules;
- the child is a new immutable Policy with explicit parent/checkpoint lineage
  and must pass the ordinary locked Judge before any capability claim.

The reverse-KL trust region and frozen normalizer apply to the imported
checkpoint, not merely to the parent Policy head. This makes “learn the missing
quality correction without forgetting the newly acquired behavior” an
executable experiment rather than an informal hope.

## Deterministic Policy actor cadence

A Policy Controller may decouple neural inference from the actuator callback:

```json
{
  "kind": "policy",
  "policy": "frozen-policy-id",
  "deterministic": true,
  "execution": {
    "kind": "deterministic-actor-hold-v1",
    "periodSteps": 20,
    "phaseSteps": 0,
    "hold": "zero-order-hold"
  }
}
```

Runtime owns the integer actor tick. Step zero always performs inference and
later inference occurs exactly when `step % periodSteps == 0`. Between those
ticks Runtime holds the raw actor output. It does not hold the final actuator
Action: residual safety gates, entry ramps, Action transforms, the serialized
Program prior, and its estimator/planner/WBC schedule continue on every
actuator callback. Wall time never changes behavior.

Training authors the deployment cadence on deterministic checkpoint selection:

```json
{
  "deterministicCheckpoint": {
    "scope": "curriculum-suite",
    "everySteps": 16384,
    "actorExecution": {
      "kind": "deterministic-actor-hold-v1",
      "periodSteps": 20,
      "phaseSteps": 0,
      "hold": "zero-order-hold"
    }
  }
}
```

Every checkpoint probe resets the actor tick with its Episode, infers on step
zero and exact integer decision boundaries, and holds only the raw actor output
between boundaries. Probe evidence records inference and held-step counts.
The selected contract is frozen into `architecture.json`; a Policy Controller
whose authored cadence differs from that architecture fails before execution.
This prevents a mutable Controller from silently changing the semantics under
which checkpoint weights won.

The cadence is therefore part of both immutable Policy architecture and Policy
Controller package identity, and participates in Run, evaluation-cache,
Revision, and Hardware Bundle identity. Trajectory telemetry records whether
the selected frame performed inference or used the held output, together with
the exact inference count. `performance.json` separately reports actor sample
count, requested rate, host latency distribution, and callback deadline
misses. Those host measurements remain outside `resultHash` and Judge
authority; a Hardware Capture still provides the target-specific whole-
decision deadline gate.

An omitted checkpoint execution contract means a one-step period and is frozen
explicitly into every newly trained Policy. Completed legacy Policies without
an architecture field retain their Controller-authored contract. The Harness
never infers a slow cadence from network size or residual type.

This checkpoint/deployment alignment does not pretend that the existing PPO
rollout is semi-Markov action-repeat training. `training-metrics.json` records
the distinction: stochastic PPO still makes one decision per environment
transition, while deterministic checkpoint ranking and the frozen artifact use
the authored deployment cadence. A future action-repeat PPO must aggregate
rewards, discounts, log probabilities, value targets, and advantages at actor
decision boundaries; treating held actuator transitions as independent policy
samples is invalid.

Training and Judge commands expose bounded machine progress without changing
artifact identity. Runtime writes `mujica.progress` JSONL to stderr at Training
start, approximately thirty-two rollout intervals, checkpoint start/complete,
and completion. The CLI streams stderr while reserving stdout for one final
protocol result. Locked evaluation emits subject and per-case start/complete
events, including cache status. Progress is operational evidence only; it
cannot alter selection, score, or immutable result bytes.

## Authored contract

`training-research/<id>.training-research.json` declares a locked Benchmark, one Training definition, one promoted policy Controller, one fixed seed, an `AUTOTRAIN.md` program, numeric parameter bounds, minimum improvement, and a per-invocation budget.

V1 can edit only declared numeric fields already present in `training/<id>.training.json`. Trainer source, Runtime source, dependency locks, Assembly, contracts, task, scenarios, objective, evaluation seeds, and Benchmark remain fixed.

## Identity and memory

Benchmark locks cover the Python Runtime source, production Core/CLI evaluator source, Python and Bun dependency locks, baseline robot/controller, objective, tasks, scenarios, weights, and seeds. Training Run and Policy identities include Runtime and Harness source hashes, dependency locks, Trainer hash, Training hash, contracts, seed, budget, and model hash.

Experiment de-duplication is scoped to the same Research definition, program, Benchmark lock, Trainer hash, and dependency lock. A Runtime, evaluator, Trainer, or dependency change therefore reopens configurations that must be retested.

## KEEP transaction

For each proposal, Core trains or reuses a content-addressed Training Run, freezes a Policy, evaluates it through a temporary in-memory Controller, applies gates, and compares it to the currently promoted Policy. KEEP rechecks both source files, atomically advances the Training definition and promoted Controller, and publishes a parent-linked Policy Revision containing the Policy, source closure, compiled robot, and before/after evaluation.

Policy Revisions are separate from whole-robot Revisions. This avoids pretending that an improvement inside the learned-policy lane supersedes a stronger program-controller Robot Revision. A future whole-robot Candidate may explicitly promote the learned lane when it wins the complete robot comparison.

A Judge-kept Policy Revision may also become the source of a shadow-only
Hardware Bundle before whole-robot promotion. Export freezes its compiled model,
Controller pointer, Policy bytes, contracts, and Judge evidence, then derives an
authority ceiling that no Target, Plan, or authorization can widen. Frozen
networks are preheated before driver connection so lazy framework startup is
measured and removed outside the device control deadline. This path gathers
device evidence; it does not change the Robot Revision head.

Warm-up does not waive the runtime deadline. Host-side inference is gated before
dispatch, and the Driver independently rejects a stale Policy proposal before
applying it. Thus ML experimentation can change model structure and latency, but
cannot silently convert a slow candidate into a late robot command.

## First result

The checked-in run contains 11 real frozen-policy experiments: one KEEP and ten REVERT. Reducing PPO from 4096 to 2048 steps improved the budget-aware score from `84.18884075657773` to `84.23980305153188` (`+0.050962294954146614`), then the bounded neighborhood exhausted. The learned policy remains slightly below the best program controller (`84.25444528948661`) after charging the Objective's training-step cost, so it is not promoted as the whole-robot head.

## Forward locomotion result

The forward lane trains on nominal, seeded reset, low-friction, payload, lateral-push, and actuator-delay scenarios, then evaluates seven locked cases. Its ledger contains 29 governed attempts across the initial and corrected research-program contexts. Four KEEP decisions selected 4096 steps, learning rate `0.0002`, two epochs, and clip ratio `0.15`, improving the frozen score from `67.07651040151221` to `71.23071451203992`. A final context-correct replay exhausted all eight one-step neighbors with no further KEEP.

The program gait remains stronger at `72.94594910737753`. The learned result is therefore a Policy Revision, not the whole-robot head.
