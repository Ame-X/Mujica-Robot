# Solo12 recovery landing compliance with full gated contact force

Compose the exact `solo12-running-continuous-contact-load-transfer` mechanism
and its frozen physical-running seed. Preserve gait, flight transition,
measured/debounced WBC contact gate, C2 force-derived landing activation,
landing torque endpoints, hard actuator and slew limits, Tasks, Scenarios,
Objective, and evaluator.

The combined mechanism improved lateral recovery dramatically but regressed the
loaded Case because current measured force reduced the same foot's next
requested-force ceiling. The monotonic event alternative removed that loop but
still lost lateral momentum. Perform one structural ablation, not a parameter
sweep.

Retain the continuous activation only on the landing joint tracker. Once a foot
belongs to the existing Program-owned measured and debounced WBC contact set,
give its constrained-force solve the full existing `30 N` ceiling immediately.
An unconfirmed contact remains outside the force solve. Do not change contact
thresholds, debounce, landing torque scale, gait phase, desired wrench, WBC
blend, joint targets, torque limit, or slew limit.

Publish that the force-authority mode is `full-after-measured-debounce`, plus
the independent landing activation and resulting torque scale. A source probe
must show boolean full force activation behind `force_contacts`, continued C2
landing torque use, and no pre-contact force authority.

The lateral Case must recover below `1.6 s` without timeout, retain two flight
phases of at least `15 ms`, and avoid ordinary transition regression. The
loaded Case must preserve previously passing path, tilt, transition,
deceleration, and stable-stand gates. Only a complete zero-violation Judge can
KEEP. Failure exhausts this separation as authored; do not tune it and do not
authorize Policy/RL.

## Result — 2026-07-31

Session `session-d84695a6707d8644`, Experiment `001-283faaa23bda`, and
candidate Run `run-63e9bcb3affb7505` were reverted by exactly one lateral
screen gate: post-recovery planar settling. All protected failures were
removed and total violations fell `4 -> 1`.

The mechanism materially improved the requested capability. Score rose
`101.468 -> 107.530`, stable recovery improved `1.402 -> 0.825 s`, maximum
tilt fell `0.353 -> 0.212 rad`, signed progress rose `0.997 -> 1.066`, the
Mission had no timeout, and both peak-speed phases contained measured flight
of `22–41 ms`. Terminal stance, stop, safety, path, tracking, and braking hold
remained valid.

The sole failure was the first fast-to-medium deceleration transition, whose
planar settling time reached `2.689 s` despite a good `0.016 m/s` terminal
error. Telemetry explains the new bottleneck: the candidate now truly runs and
entered deceleration with flight authority `0.788`; it required roughly
`0.68 s` to commit the grounded braking mode, while the accepted Run never had
comparable physical flight. This is no longer an impact-recovery or contact
load failure. It is a flight-to-ground braking-handoff deficiency in the
unified locomotion domain.

Complete Studio `studio-434726a01e8e49d5` reached frame `1160/1160` at `2x`
with an empty browser warning/error console. At `7.319 s` the candidate was
visibly upright and stable-latched after the impact. Preserve this immutable
REVERT as the current strongest mechanism, but do not weaken the settling gate
or tune landing activation. The next Program should make the flight-to-ground
braking transition phase- and momentum-coherent. Policy/RL remains
unauthorized until that readable handoff passes.
