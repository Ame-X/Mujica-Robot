# Unified locomotion control domain

Status: experimentally implemented for Solo12.

Related: [motion command contract](motion-command-contract.md),
[policy training research](policy-training-research.md), and
[physical running evidence](../../plans/solo12-physical-running-evidence.md).

## Decision

Walking, running, ordinary deceleration, braking, and stable stopping are one
locomotion capability. They are not independent skills selected by unrelated
controllers.

The stable interface is a continuous motion intent:

```text
desired planar velocity + desired yaw rate
                         |
                         v
               locomotion governor
                         |
      +------------------+------------------+
      |                  |                  |
 motion profile     contact schedule    stability override
      |                  |                  |
      +------------------+------------------+
                         |
                  foot / WBC targets
                         |
                         v
                 constrained allocator
```

The governor may report readable profiles such as `stand`, `accelerate`,
`cruise`, `decelerate`, and `brake`, but those labels are telemetry rather than
five disconnected control modes. Frequency, duty factor, stride, clearance,
launch, capture placement, and yaw correction must evolve through continuous
bounded activations. A profile transition must not reset gait phase, estimator
state, Controller state, or the Episode.

## Responsibilities

The handwritten Program owns:

- command acceleration and deceleration limits;
- phase continuity and walk/trot/run contact scheduling;
- explicit braking posture, higher-support hand-back, and zero-command stop;
- estimator, inverse kinematics, WBC, friction, torque, and slew constraints;
- fail-closed stability overrides after tilt, slip, unexpected yaw, or impact;
- typed telemetry for the active profile and every authority blend.

A learned Policy may own only a bounded residual surface after the readable
Program has been falsified. For the current Solo12 lane that surface is contact
timing and launch/capture scheduling, not raw joint torque. Zero residual must
be algebraically identical to the Program, and authority must be gated to the
high-speed cruise/resume region. Braking, stop, allocator, actuator limits, and
stability hand-back remain analytic.

## Evaluation contract

The capability is tested as one no-reset Mission:

1. stand and launch;
2. accelerate through the walk/trot transition;
3. sustain the highest commanded speed;
4. receive a physical disturbance;
5. recover and resume the same high-speed command;
6. decelerate;
7. brake to zero and remain stopped.

Nominal, loaded, and low-friction disturbance cases are evaluated together.
An improvement in one phase cannot compensate for a failure in another.
Physical contact evidence, world-frame progress, yaw settling, motion quality,
and final stop all remain authoritative.

Reject-only screening uses the cheapest representative cases first. A
candidate is rejected when it introduces any gate regression or when any
protected capability gate still fails; merely reducing violation severity is
not permission to spend the full regression budget or promote.

## Solo12 evidence

The first unified governor added:

- speed-conditioned running authority established during acceleration;
- contact-aware flight authority with bounded entry and exit rates;
- stability-conditioned hand-back to support;
- explicit deceleration and braking support schedules;
- sagittal braking foot placement and bounded yaw capture;
- one governed WBC target shared by all profiles.

Early variants showed the important trade-off. Abrupt authority could produce
physical flight but regressed yaw, joint jerk, and action slew. A
phase-anticipating variant built running authority before the judged
high-speed interval and preserved those protected gates. It produced two
nominal physical flight phases, with the shorter measuring `14 ms` against a
locked `15 ms` requirement. Increasing launch extension and widening the
scheduled double-swing window did not improve that measured interval.

Phase-attributed motion-quality evidence then identified the knee channels,
rather than the hips, as the dominant launch/resume jerk source. A readable
candidate with a slightly lower knee-only proportional gain, bounded launch
extension, and the same analytic braking domain passed the loaded-impact
physical-running, yaw, jerk, slew, recovery, and stop gates with two `19 ms`
flight intervals. It also passed lateral-impact flight and quality with
`18–27 ms` intervals, but its deceleration terminal planar error was
`0.0532 m/s` against the locked `0.05 m/s` bound. It was correctly kept as a
non-promoted reference.

Deadbanded lateral foot placement, rate-limited foot placement, velocity-layer
lateral capture, stronger sagittal capture, and faster braking engagement were
tested from that reference. Each crossed a loaded-case contact, jerk, slew, or
yaw boundary before clearing the lateral deceleration gate. This closes broad
handwritten scalar search more strongly than the earlier nominal near-miss:
the remaining deficit is a coupled, state-dependent transition problem, not an
isolated walk/run/brake knob.

The first learned residual kept only two physical parameters: running duty
factor and launch extension. Its `50 Hz` actor was gated to stable high-speed
cruise while the Program and allocator continued at `1 kHz`. The first
Training Run exposed a Harness error in model selection: ordinary task
progress could choose a checkpoint even when physical flight did not improve.
Mujica now projects authored `airborne-running-trot` phases into deterministic
checkpoint evidence and ranks worst-case flight phase count and duration before
ordinary progress.

After that repair, a focused high-speed curriculum plus the complete Mission
trained for `65,536` transitions. No learned checkpoint improved the
worst-case physical-running evidence, so the selector restored the exact
zero-residual Program at step `0`. Locked screening then reproduced the
nominal `14/15 ms` near-miss and reverted the Policy. This falsifies the
two-scalar residual, not learned control in general. Any next learned surface
must add a state-dependent phase or touchdown/capture-timing variable, train
against the complete transition vector, and retain the same analytic authority
boundary. The strongest readable candidate remains available as an immutable
research reference but is not the accepted Controller until all three
screening cases and regressions pass.

The resulting four-parameter state-dependent Policy acquired transferable
flight and deceleration at diagnostic checkpoint `65,536`, but exceeded
loaded and slippery path/quality boundaries. An exact-checkpoint child run
then fine-tuned inside a reverse-KL trust region with stronger joint-jerk and
action-slew penalties. Its safe selector restored the imported step-zero
checkpoint: none of the learned children preserved the acquired capability
while improving quality. This is evidence that the missing smoothness is not
owned by the four exposed parameters.

Two final-action projection experiments made that boundary causal. A global
per-step mean-slew cap caused early falls. A `14 / s` cap restricted to the
high-speed residual gate survived all three held-out Missions, but worsened
whole-episode mean action slew in the loaded case (`10.41` to `10.72 / s`),
reduced flight/path evidence, and lowered weighted score from `106.22` to
`105.48`. The gate boundary merely moved action change into catch-up
transients. The projection implementation was removed rather than retained as
an unused abstraction.

The next control surface therefore belongs before the final joint action:

- a continuous command/reference generator must own bounded velocity,
  acceleration, and jerk across launch, cruise, deceleration, and stop;
- gait phase and contact timing must remain continuous while those references
  change;
- the analytic whole-body/actuator layer must expose its own smooth target and
  torque-rate state;
- a Policy may modify a small reference/contact residual, never repair an
  already discontinuous final action;
- deterministic selection must keep the complete no-reset Mission vector,
  physical running evidence, and motion-quality gates together.

This is still one locomotion skill. The implementation unit is a hierarchical
controller with a shared continuous latent/reference trajectory, not separate
walk, run, brake, and stop Policies.
