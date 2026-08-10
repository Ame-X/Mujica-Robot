# Solo12 Policy actor cadence

## Question

Can the two-parameter capture residual Policy run at the same 50 Hz cadence as
the command planner without changing the locked disturbance behavior, while
leaving the estimator, whole-body controller, residual gate, and actuator
callback on their existing grids?

## Predeclared comparison

- Assembly: `solo12-informed`
- Policy checkpoint: `solo12-capture-parameter-f06bbc7e18e6fe8d`, step
  `131072`, diagnostic-only
- Benchmark: `solo12-disturbance-standing`
- Reference Controller: `solo12-capture-parameter-policy-1khz`
- Subject Controller: `solo12-capture-parameter-policy`
- Only intended behavior difference: actor raw-output cadence, 1000 Hz versus
  50 Hz, both with step-zero inference and zero-order hold.
- Accept the 50 Hz execution architecture when every locked Case completes and
  aggregate score changes by less than `0.01`; host timing is supporting
  diagnostic evidence and cannot compensate for a behavior regression.

## Result

- Reference aggregate: `81.49072854882019`
- 50 Hz aggregate: `81.49067092944408`
- Delta: `-0.00005761937611`, materially equivalent.
- In the exact 3 s left-push witness, maximum body tilt changed from
  `0.0679933139` to `0.0679936428` rad; recovery time remained `0.201` s,
  maximum planar displacement remained `0.033179` m, and root path remained
  `0.060656` m.
- Actor inference calls fell from `3000` to `150`.
- On the inspected host process, total Controller callback time fell from
  `1.577664` to `1.431529` s (about `9.3%`). These wall-clock values are
  non-Judge evidence and may vary by host.

Decision: keep the 50 Hz subject cadence. The physical result is materially
equivalent under all eight locked Cases and the computation reduction is
structural, not inferred from one noisy latency percentile.

## Training/deployment checkpoint alignment

Training `solo12-capture-parameter` now authors the same 20-step
zero-order-hold contract in deterministic checkpoint selection. Runtime resets
the actor tick per Episode, calls the actor at steps `0, 20, 40, ...`, holds
only its raw output, and records invocation/held counts. The contract is frozen
in Policy architecture, and Runtime rejects a Policy Controller that does not
match it.

Same-seed full Training:

- seed: `20260731`
- Training Run: `training-4fb53811a3e92c1d`
- Policy: `solo12-capture-parameter-289cfc6d5cc395ee`
- latest trained checkpoint: `131072`
- selected checkpoint: `0`, Program-equivalent
- each seven-Scenario deterministic probe: `525` actor inferences and `9975`
  held actuator steps
- all eight learned checkpoints failed the predeclared material
  Program-dominance rule; the final checkpoint's maximum tilt was lower, but
  its displacement, path, and recovery tradeoffs were not a material
  capability improvement

The new frozen Policy head passed all eight locked disturbance-standing Cases
with aggregate `81.45659913850719`, exactly reproducing the Program champion.
The rejected step-131072 diagnostic Run remains executable.

Human-facing inspection:

- Studio: `studio-1a317203c75fa847`
- selected step-0 Run: `run-1bd30966e4390544`
- rejected step-131072 Run: `run-e611aaea401ee6d6`
- complete 181-frame synchronized playback inspected; both dogs visibly lean
  and move their lateral legs under the left push, then settle into the target
  stance. The learned checkpoint appears nearly identical, with slightly less
  peak tilt but slightly more excursion and a 4 ms longer recovery. Studio
  console was empty.

Decision: KEEP deployment-bound checkpoint selection and KEEP the step-0
Program Policy. Do not claim the two-parameter PPO as an improvement.

## Remaining ML gap

PPO rollout still samples the stochastic actor on every 1 kHz environment
transition. This is now recorded separately from the 50 Hz checkpoint/artifact
contract. A direct 50 Hz training lane requires a correct semi-Markov PPO
implementation that aggregates return and credit assignment at actor decision
boundaries; naïvely repeating one Action as twenty independent PPO samples is
not acceptable.

## Verification

- TypeScript typecheck passed.
- TypeScript suites: `122` passed, `0` failed.
- Python Runtime suites: `104` passed, `0` failed.
- Quadruped and hexapod project validation passed.
- Quadruped Development Review and Work Order were regenerated from the
  refreshed locks; the Work Order still routes self-righting to
  design-heavy capability inception and does not authorize Training.
- Both dry-run hardware bundles were regenerated and reverified as
  `PROTOCOL-VERIFIED` and `SHADOW-VERIFIED`.
- The full suite exposed a concurrent evaluation-cache pruning race. Cache
  discovery and eviction now treat an entry removed by another evaluator as
  an idempotent miss; the rerun completed without the race.
