# Motion command contract

## Capability-domain boundary

Controlled start, low-speed walking, fast locomotion, ordinary deceleration,
and a commanded stop are one `command-conditioned-locomotion` domain. They are
not separate Controllers selected by a phase switch. A single Controller
consumes the current planar/yaw command, measured plant state, contact state,
and its own continuous gait state; speed-dependent gait, stance duration,
clearance, landing, and braking behaviour emerge from that shared state.
Phase-specific capability labels such as `acceleration` and `controlled-stop`
remain diagnostic witnesses inside the domain, not permission to reset the
Controller or replace its hidden state.

The first readable implementation is intentionally hybrid:

1. an identity-bearing command planner bounds acceleration/deceleration and
   produces a filtered velocity target;
2. an analytic gait/foot-placement and whole-body prior creates a physical
   motion that can be inspected without learning;
3. an optional slower learned residual corrects bounded targets or torques
   while the prior and all safety gates remain active.

The same Policy, if present, is conditioned on target velocity and phase/contact
state across the whole envelope. Training may use atomic curricula for sample
efficiency, but promotion requires a no-reset Mission containing launch,
speed changes, disturbance, resumption, braking, and stable hold. This prevents
separately successful skills from hiding a broken transition.

A zero velocity command is an ordinary controlled stop inside this domain.
Emergency stop is deliberately outside it: the safety supervisor may revoke
locomotion authority and command a conservative safe posture regardless of
trajectory quality. Fallen-pose self-righting is likewise a separate recovery
domain, but successful recovery must hand the same pending locomotion command
and Controller state machine back without resetting the Episode.

## Constant command decision

Task version 2 replaces the ambiguous `targetVelocity: [x, y, z]` tuple with an explicit constant episode command:

```json
{
  "motionCommand": {
    "frame": "world",
    "linearVelocityMps": [0.25, 0],
    "yawRateRadPerSec": 0
  }
}
```

The executable Controller input is the `motion-command` channel with ordered values `[world-vx-m/s, world-vy-m/s, body-yaw-rate-rad/s]`. The mixed frame is intentional: MuJoCo free-joint linear velocities are global while rotational velocities are local to the body. The Runtime compares this channel to `qvel[0]`, `qvel[1]`, and `qvel[5]` respectively. See the [MuJoCo free-joint semantics](https://mujoco.readthedocs.io/en/3.3.0/overview.html#floating-objects).

Authored commands are bounded to `[-1, 1] m/s` on each planar axis and `[-2, 2] rad/s` in yaw. A command is constant from reset through the episode in Task v2. Command channels are exact Runtime intent: Scenario observation noise neither alters them nor consumes the sensor-noise RNG stream, so adding command input cannot perturb otherwise identical sensor samples.

`motion-command-input` is a zero-mass Runtime Component. Assemblies opt into the channel explicitly, so existing learned Policy observation hashes and fixed-command Program Controllers remain valid. A command-consuming Controller must declare the channel in its Program Controller interface and is rejected before Runtime execution on an Assembly that does not provide it.

## Scheduled command decision

Task version 3 adds a bounded intra-episode `motionCommandSchedule` without changing Task v2:

```json
{
  "version": 3,
  "durationSeconds": 4,
  "controlHz": 50,
  "motionCommandSchedule": [
    { "atSeconds": 0, "command": { "frame": "world", "linearVelocityMps": [0.25, 0], "yawRateRadPerSec": 0 } },
    { "atSeconds": 2, "command": { "frame": "world", "linearVelocityMps": [0, 0], "yawRateRadPerSec": 0 } }
  ]
}
```

A schedule has 1–16 segments. Its first segment starts at exactly `0`, later `atSeconds` values are strictly increasing and earlier than `durationSeconds`, and every boundary plus the episode duration must align to the Task control grid (`seconds * controlHz` is an integer). These constraints turn an authored time into one unambiguous control-step boundary.

At control step `n`, the pre-action Observation exposes the command active for the half-open interval `[n / controlHz, (n + 1) / controlHz)`. The Action is computed from that Observation, and the resulting trajectory row records the same command beside the motion measured at the end of the interval. At a transition boundary the Controller therefore sees the new command before selecting the first Action governed by it. Only the active three-value command crosses the Observation ABI; later schedule entries are Runtime-owned Task intent and are never previewed by the Controller.

Task v2 remains the canonical constant-command form and is behaviorally unchanged. Runtime consumers resolve both versions through the same active-command operation; a one-segment v3 schedule is intentionally equivalent in control behavior but remains distinct authored source.

## Recovery-to-mission decision

Task version 5 combines the scheduled command contract with the Task v4
stable-recovery target. It also requires a control-grid-aligned
`mobilityMeasurementStartSeconds` before the episode end. The command may be
active while the robot is fallen: a behavior supervisor must withhold
locomotion authority, recover, and then resume the still-pending mission.

Target displacement and signed progress are measured from the authored
mobility boundary. They are not keyed to Controller mode telemetry, so a
Controller cannot improve its Judge result by claiming a later handoff. The
full episode still contributes recovery, survival, stability, energy, and
motion-quality evidence.

## Evidence

Every new trajectory row records both `motionCommand` and `measuredMotion` in the same order. Constant-command Run metrics record the command, mean measured motion, task-level planar/yaw error between those episode means, and mean instantaneous errors for gait diagnostics. Capability gates use the task-level errors: averaging instantaneous absolute error would incorrectly punish the deliberate within-stride velocity oscillation of a legged gait. Scheduled Tasks additionally record resolved segment boundaries and per-transition response metrics so stopping and settling cannot be hidden by an episode average.

Composite scheduled Tasks also preserve one world-frame witness per command
phase. A non-zero planar phase records signed displacement projected onto the
command direction, planar root-path length, path efficiency, cross-track
displacement, the target displacement implied by command duration, commanded
planar speed, and mean measured speed projected onto the command direction. A
non-zero yaw phase records signed accumulated yaw against the commanded
rotation. A stop phase records planar and yaw drift from its phase boundary.
These values are phase-local: forward and reverse cannot cancel, and a long
oscillatory path with a small endpoint is explicitly inefficient rather than
being counted as progress.

Objectives can gate minimum commanded planar progress, minimum planar path
efficiency, maximum cross-track displacement, minimum commanded yaw progress,
maximum stop drift, maximum measured phase speed, and material acceleration or
deceleration across comparable adjacent phases. Speed transitions compare only
non-zero planar commands with the same direction; a reversal is a different
control question and a stop retains its explicit braking contract. The
speed-envelope gates are opt-in: an Objective that does not declare their
thresholds receives the metrics as diagnostics but is not silently given a new
promotion requirement.

Physical gait classification is independent of Controller regime telemetry.
For every command phase, Runtime thresholds measured foot-contact forces and
records foot count, minimum and mean support count, single-support fraction,
quadruped diagonal-support fraction, airborne fraction, airborne interval
count, and the longest contiguous all-feet-airborne duration. Peak-speed
aggregates cover only judge-eligible phases with the highest commanded planar
speed. An Objective may opt into `running-airborne-phase-count` and
`running-airborne-duration`; enabling both requires repeatable, nontrivial
measured flight rather than a self-reported `fast-trot` label. Mujica calls this
specific capability an `airborne-running-trot`. It does not assert that flight
is a universal definition for every biological or robotic running gait.

The
Objective validator rejects a transient planar or yaw tolerance that is not
strictly below the smallest non-zero command covered by its Tasks. This keeps a
zero-motion response outside the acceptance band. Candidate evaluation,
Diagnose, and Research use the same typed gate ids.

Mission intent owns judging scope. `disturbance` and `recover` phases remain
immutable trajectory, transition, stability, load, and event evidence, but do
not compete with ordinary operate/resume phases for commanded-path or
speed-ordering gates. Their explicit impact and recovery contracts own the
verdict. A causal boundary is retained even when adjacent phases hold an
identical command, because the event and authority changed even if the command
vector did not. Final `stop` remains judge-eligible; an initial hold or an
intermediate recovery stop cannot masquerade as the requested braking result.

Task v3 authors stepwise target commands. A Controller may implement an
identity-bearing command planner that filters those targets with physical
acceleration/deceleration limits before producing gait or whole-body targets.
Such filtering is Controller behavior, not silently reconstructed Task intent:
its parameters and current filtered command belong in Controller source and
telemetry. A future continuous command-trajectory Task version may move typed
acceleration and jerk limits into Runtime intent, but Task v3 is not
retroactively reinterpreted.

Studio renders the actual root trajectory and integrated command target in one
fixed world coordinate system, with phase boundaries and response summaries.
This view complements the robot-following replay camera: the latter makes leg
motion readable but can visually erase small translation or cyclic thrashing.
Neither visualization changes Judge authority.

For a speed-envelope Run, Studio also renders the three distinct signals that
define the continuous control domain: stepwise Task intent, the exact
Controller-reported acceleration-limited target, and a causal measured velocity
trace. It carries the last non-zero command direction through braking so
overshoot and reversal remain signed, labels the current gait regime as
telemetry rather than a Controller selector, shades measured all-feet-airborne
states, shows physical support count on the replay clock, and presents braking
time, stop drift, and stable hold beside acceleration, peak-speed, and optional
flight gates. Phase means
remain the immutable promotion evidence; the continuous trace is a synchronized
diagnostic projection of frozen trajectory and Controller telemetry.

Program-residual Training consumes this same active-command contract. The
bounded `missionReward` command-progress, velocity-tracking, and stop-stability
terms apply to scheduled Task v3 commands even though those Tasks do not expose
a Mission phase id. Planar commands receive signed normalized progress and
tracking credit, yaw commands receive tracking credit, and zero commands
receive stop-stability credit. Actor authority remains mandatory. Mission-only
recovery, timeout, relapse, and completion terms still require their
corresponding Runtime events. This keeps dense Training guidance below the
phase-honest locked Judge without leaving scheduled command Policies blind to
the command currently being evaluated.

A Task v3 schedule with at least three command segments is an integrated
no-reset Task for curriculum purposes. It may occupy the required `mission`
role in Training v2 when its promotion Benchmark is a typed Mission Suite.
Integrated recovery Tasks v7/v8 remain the required form when recovery,
disturbance transitions, or event-driven phase exits are part of the mission;
they are not required merely to teach a Policy a forward/reverse/lateral/yaw/
stop command tour.

A Mission Suite may combine atomic Tasks with integrated no-reset Tasks. It
must contain at least one integrated Task, while each case may declare the
capabilities it witnesses. Atomic forward/reverse/lateral/yaw cases prevent
cancellation and dead-axis false positives; an integrated tour proves switching
and stop behavior. Requiring every case to be a full Mission would erase this
complementary evidence structure.

Transient measurement separates `averagingSeconds` from `holdSeconds`.
Terminal response averages the final configured averaging window; for a
periodic gait that window should cover a meaningful fraction or one full
cycle. Settling is the earliest completed averaging window whose tracking
error is within tolerance, leaves at least one complete hold duration, and for
which every later complete averaging window in that segment remains within
tolerance. A temporary threshold crossing followed by divergence is not
settlement, while ordinary within-stride velocity oscillation is not
misclassified as failure.

Planar braking is classified separately when a non-zero planar command transitions to zero. `maximumPlanarSettlingTimeSeconds` covers every planar transition, including establishment from rest; `maximumPlanarBrakingSettlingTimeSeconds` covers only those braking transitions. This prevents an honest cold-start allowance from silently weakening the stop requirement. Count gates use one failed transition as one severity unit even when their allowed count is zero. This makes command tracking directly inspectable without reconstructing intent from a Task file or confusing vertical velocity with yaw.

The locked transition suite treats nominal stop, reversal, lateral redirection, yaw redirection, three-step delayed braking, and payload redirection as release gates. A stronger 35 N push combined with delay remains a scored but explicitly non-gating stress case; its unresolved response is visible evidence, not a claim of solved robustness.

## Compatibility

Task version 1 is rejected rather than silently reinterpreted. Its third tuple element was previously compared to vertical free-joint velocity, so treating it as yaw after the fact would change evaluator meaning without changing source syntax. Checked-in authored Tasks migrate to version 2; immutable historical artifacts retain their original Task snapshots.
