# Solo12 phase-aware recovery-wrench research

This Lab begins from immutable candidate Run `run-2feb604e7641c5de`
(`session-c6b50bf9131378db`, experiment `001-978663da2e5d`). That candidate
is not promoted source: the Researcher reconstructs its exact source patch in
the isolated workspace before making this experiment's one declared change.

The prior is the strongest known physical-running candidate. It remains
upright, advances `0.947 m`, limits lateral drift to `0.0366 m`, contains
cross-track motion to `0.0315 m`, and produces two peak-speed flight phases
with at least `41 ms` all-feet-airborne duration. It still REVERTs on three
locked failures: `1.903 s` planar settling, `2.490 s` to stable stand, and one
Mission phase timeout.

Trajectory evidence localizes the remaining deficit. Near `7.0 s` the body is
already close to upright (`0.046 rad` tilt), but lateral velocity is about
`-0.286 m/s` and yaw rate about `0.616 rad/s`. The local measured-contact WBC
latch therefore hands control back based on attitude before planar and yaw
momentum have settled. Requiring the whole recovery target before handoff,
keeping the recovery WBC active after that latch, or shortening its ramp all
made the result worse; those scalar/latch routes are exhausted.

Implement one independent, phase-aware recovery-wrench allocator. Preserve the
prior's gait, duty factor, measured-touchdown transition, nominal contact WBC,
and recovery-contact latch exactly. During the causal Runtime recovery phase,
use only contacts that are both planned and measured. Request bounded planar
force from the commanded-minus-measured world velocity and retain the prior's
flight-specific yaw correction. Allocate `Fx`, `Fy`, and `Mz` only in the SVD
null space of `Fz`, `Mx`, and `My`, then uniformly scale the whole incremental
contact-force vector against the existing friction cone, per-contact force
limit, and a new `0.75 N` incremental-force ceiling. Apply its joint torque
outside the nominal WBC blend but inside the existing actuator torque and slew
limits.

The Controller must publish requested/applied `Fx/Fy/Mz`, allocation scale,
active contacts, and protected `Fz/Mx/My` residual. A deterministic algebraic
probe must show the protected residual below `1e-9` before evaluation. The
candidate is invalid if Runtime telemetry exceeds that tolerance.

The locked Judge remains authoritative. KEEP requires fewer protected failure
severities without losing either flight phase, launch/progress, disturbance
survival, deceleration, final stop, or any passing regression gate. A smoother
or higher score cannot buy a lost capability. After this one candidate, return
`null`; scalar tuning of its time constant, force ceiling, or ramp needs a new
Program and a new causal argument.

## Result

Session `session-fa697278d70e7f74`, experiment `001-3fd20cf01bd8`, candidate
Run `run-6cbb57e9145463e4` was reverted. It removed both protected physical-
running failures, reduced four accepted-source violations to one, reduced
normalized severity from `1.804` to `0.158`, completed recovery in `1.434 s`
without timeout or relapse, retained two `38–39 ms` flight phases, advanced
`0.991 m`, and limited lateral drift/cross-track to `0.00643/0.0285 m`.

The one remaining failure was a regression of the accepted deceleration
transition: planar settling took `1.737 s` against the `1.5 s` gate. The SVD
allocator kept `Fz/Mx/My` residual below `3.34e-16`, but telemetry exposed a
missing task-rank contract. With a two-foot contact set, jointly requested
`Fx/Fy/Mz` was not independently achievable: maximum requested yaw moment was
only `0.00208 Nm`, while the least-squares projection produced up to
`0.268 Nm`. The implementation also moved the prior yaw increment outside its
original WBC blend, so it did not preserve post-recovery yaw behavior exactly.

Full Studio `studio-e34d0909a37ec305` was played to `18.425 s` at `2×`.
The candidate was upright when Runtime latched recovery at `7.925 s` and at the
terminal frame; the browser console had no warnings or errors. The visible
motion and immutable transition table agree that the failure is late
deceleration settling, not a fall or failed impact recovery.

This Program is exhausted. The next structural Program must preserve the prior
yaw allocator byte-for-byte and add a separate planar recovery allocation in
the null space of `Fz/Mx/My/Mz`, with explicit task-rank, requested-versus-
applied planar error, and zero-yaw-crosstalk assertions. It must not tune this
Program's scalar bounds.
