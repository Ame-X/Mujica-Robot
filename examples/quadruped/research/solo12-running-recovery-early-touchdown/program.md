# Solo12 recovery incoming-foot early touchdown

Reconstruct immutable physical-running candidate `run-2feb604e7641c5de`
from the exact seed patch with SHA-256
`79d57f9c55cb466710ceb1284db6a54e53eec647d8000f1a668638114913b7b3`.
Preserve its two measured flight phases, state-qualified flight transition,
contact-nullspace yaw allocator, recovery WBC, gait phase, torque/slew bounds,
Tasks, Scenarios, Objective, and evaluator.

The preceding post-contact retention branches are exhausted. In the lateral
Case, FL appears as a third measured contact near `6.430 s`, is already loaded
above `11 N` when a causal `20 ms` selector can act, and then becomes the only
measured support from about `6.480–6.610 s`. RR is its planned diagonal partner
but does not make measured contact until about `6.620 s`. Holding or adding FL
to WBC after contact is therefore too late and changes force allocation around
an already overloaded foot.

Implement one Program-owned incoming-foot touchdown event. Only during
Runtime recovery, when exactly one foot is measured above `1 N`, that support
foot is planned, its diagonal partner is also planned, and the partner is not
yet measured, select the diagonal partner once. Lower only that partner's
Cartesian Z target by at most `15 mm`, entering and releasing at no more than
`0.20 m/s`. Never add it to the inverse-dynamics contact set before measured
load. After the selected foot remains above `1 N` for `10 ms`, release the
extension smoothly and mark the one-shot event complete. Fail-safe release
after `250 ms` if contact never arrives.

Publish selection reason, support foot, selected foot, requested/applied
extension, measured force, touchdown dwell, completion/release reason, active
duration, and maximum extension. A deterministic source probe must establish
the diagonal mapping `FL↔RR`, `FR↔HL`, bounded position/rate, positive measured
touchdown dwell, one-shot execution, and the absence of any pre-contact WBC
override.

The first locked lateral-impact screen requires recovery below `1.6 s` with no
timeout, both peak-speed flight phases at least `15 ms`, every enforced planar
settling time at most `1.5 s`, upright terminal stance, and no passing safety,
path, transition, motion-quality, or regression gate loss. Success proceeds to
the remaining three impact Cases and all regressions. Failure exhausts this
single early-touchdown geometry; do not tune extension, rate, dwell, or timeout
inside this Program.

Only a zero-violation complete Judge can KEEP. A passing readable touchdown
state machine may later expose a bounded continuous touchdown-time or clearance
residual to Policy/RL; the discrete selection and real-contact gate remain
Program-owned. A failed mechanism does not authorize Training.

## Result — 2026-07-31

Session `session-4465a20957cff6bc`, Experiment
`001-dc18ea84a21d`, and candidate Run `run-6f9b2e2a9737fcd0` were
reverted on the locked lateral-impact screen. The mechanism did exactly what
it claimed: RR was selected from single FL support, extension reached the
bounded `15 mm`, measured RR touchdown advanced by about `25 ms`, and the
event released after exactly `10 ms` measured-contact dwell without granting
pre-contact WBC authority. The result was nevertheless catastrophic: score
fell from `101.468` to `-106.191`, violations rose from `4` to `22`, protected
failures rose from `2` to `5`, survival fell to `0.464`, and the robot ended
inverted at `pi rad` tilt and `0.0419 m` base height.

The first large tilt followed the local event rather than the impact itself:
tilt exceeded `0.35 rad` at `7.402 s`, a front-right/rear-right self-collision
appeared at `7.687 s`, and tilt exceeded `1 rad` at `7.923 s`. At the
`8.394 s` recovery deadline the robot was already at `1.783 rad` tilt with no
measured foot load. Complete Studio `studio-1bbb4feb5e5d471d` reached frame
`1161/1161` at `2x`; the candidate was visibly side-up at the deadline and the
browser warning/error console was empty.

This falsifies independent position-only touchdown correction. Advancing one
foot without a shared load-transfer state detaches Cartesian target release,
contact-force authority, and the diagonal gait phase. Do not tune extension,
rate, dwell, or timeout and do not train a timing Policy. The next structural
Program must represent contact activation continuously and share it across
touchdown trajectory and force allocation while retaining the measured-contact
gate.
