# Solo12 recovery continuous measured-contact load transfer

Reconstruct immutable physical-running candidate `run-2feb604e7641c5de`
from the exact seed patch with SHA-256
`79d57f9c55cb466710ceb1284db6a54e53eec647d8000f1a668638114913b7b3`.
Preserve its measured flight phases, state-qualified flight transition,
contact-nullspace yaw allocator, gait phase, torque/slew bounds, Tasks,
Scenarios, Objective, and evaluator.

The previous mechanisms established both sides of a missing interface. Adding
an already loaded third contact as a boolean WBC contact was too late, while
advancing one incoming foot by `25 ms` without coordinating its load transfer
caused a catastrophic later fall. The Controller currently represents
measured contact as a boolean set even though it already computes a smooth,
force-derived contact activation for trajectory logic.

Implement one Program-owned continuous measured-contact load state. During
Runtime recovery, derive a C2 target activation from measured normal force
between the existing `1 N` onset and `8 N` full-load thresholds. Rate-limit
activation entry to `10 /s` and release to `20 /s`; initialize already-loaded
supports from their measured target when recovery begins. An unmeasured foot
must remain exactly zero. The measured/debounced discrete contact set remains
Program-owned.

Share that activation with both sides of touchdown. In the contact-force solve,
each active foot's normal-force ceiling is its activation times the existing
hard `30 N` ceiling; friction bounds scale from the resulting normal force. In
the landing tracker, a newly measured foot ramps from the existing `0.6`
minimum landing torque scale to full authority with the same activation. Do
not change gait phase, foot target geometry, desired base wrench, global WBC
blend, actuator torque limit, or torque slew limit.

Publish target/applied activation, per-foot force ceilings, whether the shared
load-transfer route is active, and the torque scales it governs. A deterministic
source probe must establish C2 force activation, bounded entry/release rates,
zero pre-contact authority, force-ceiling scaling, shared landing torque use,
and absence of changes to gait phase and global WBC blend.

The first locked lateral-impact screen requires recovery below `1.6 s` with no
timeout, both peak-speed flight phases at least `15 ms`, every enforced planar
settling time at most `1.5 s`, upright terminal stance, and no passing safety,
path, transition, motion-quality, or regression gate loss. Only a complete
zero-violation Judge can KEEP. Failure exhausts this continuous activation
interface as authored; do not sweep rates or thresholds and do not authorize
Policy/RL.

## Result — 2026-07-31

After three immutable assembly CRASH records corrected source anchors and the
proposal schema without evaluating behavior, Session
`session-8dee4b23d8cb8560`, Experiment `001-3285df6ce719` executed the declared
mechanism and was reverted on the second locked screen.

The lateral Case was the strongest positive recovery result in this branch.
Candidate Run `run-0c06266d7a8786f8` improved score `101.468 -> 111.350`,
recovery `1.402 -> 0.848 s`, maximum tilt `0.353 -> 0.212 rad`, and signed
progress `0.997 -> 1.027`, while preserving two peak-speed flight phases with
`22 ms` minimum and `41 ms` maximum duration. It had no timeout and kept
ordinary maximum planar settling at `0.844 s`.

The loaded backward Case falsified the force-derived feedback form. Candidate
Run `run-641eac1b2a5d03a0` remained upright and collision-free but score fell
`94.389 -> 44.357`, stable recovery regressed `1.931 -> 5.835 s`, signed
progress fell `0.986 -> 0.497`, drift rose `0.058 -> 0.172 m`, and maximum
planar settling reached `3.0 s`. At `6.550 s`, one measured support carrying
`3.15 N` had activation `0.193`, which capped its requested force to `5.80 N`;
losing measured force then reduced the next allowed force again. That is a
positive unloading loop, especially damaging under payload, not evidence that
continuous load transfer itself is wrong.

Complete Studio `studio-1e45cb4dcad0d8c6` reached frame `1159/1159` at `2x`
with an empty browser warning/error console. At the `8.415 s` candidate
deadline both robots were upright, but the candidate remained visibly
crouched/twisted and its later resumption was slow. Do not tune force thresholds
or rates. The next structural discriminator replaces measured-force feedback
with a monotonic, measured-contact-event activation: current load may open the
gate, but may not reduce the same contact's authority while it remains latched.
