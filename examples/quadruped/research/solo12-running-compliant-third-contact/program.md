# Solo12 recovery compliant third-contact load handoff

Reconstruct the exact physical-running source prior and the audited
Program-owned third-contact selection/release state from
`solo12-running-contact-anchor-event-dwell`. Change the continuous interface,
not the discrete contact decision.

The retained-support experiment proved that a measured unplanned FL contact can
be selected causally, remain physically loaded, and hand off on planned
three-foot support. It nevertheless reached `1.533 rad` tilt because a fixed
`15 mm` foot extension stores position error and releases it as an abrupt
whole-body impulse. Fixed extension and fixed-duration variants are exhausted.

Keep the `20 ms` measured-contact selection dwell, lowest-foot rule, `150 ms`
minimum hold, `350 ms` fail-safe, planned-selected-foot release requirement,
`10 ms` retained three-contact release dwell, current-contact WBC AND gate,
flight transition, gait, torque/slew bounds, and exact zero authority outside
Runtime recovery.

Replace the fixed extension with one bounded admittance loop. The selected foot
tracks a `4 N` normal-load target with a `0.5 N` deadband. Its downward target
moves at `0.01 m/(N s)` outside the deadband, remains inside `[0, 15] mm`, and
is still subject to the existing `0.12 m/s` entry/release rate bounds. Release
requires the existing planned three-foot retained-support event and selected
normal load of at least `3.5 N`. The Program still chooses the contact and owns
the release; no Policy chooses a discrete mode.

Publish target, measured load, signed load error, commanded compliance rate,
extension, release load qualification, and maximum observed load/extension.
A deterministic source probe must prove the loop can extend when under-loaded,
hold in the deadband, retract when over-loaded, and cannot exceed its position
or rate bounds.

The first locked lateral-impact Case requires recovery below `1.6 s` without
timeout, both peak-speed flight phases at least `15 ms`, deceleration planar
settling at most `1.5 s`, upright terminal stance, and no passing safety,
transition, path, motion-quality, or regression gate loss. Success then runs
all remaining locked impact Cases and regressions. Failure exhausts this fixed
admittance prior; do not tune its force target, deadband, compliance, or bounds
inside this Program.

Only a zero-violation complete Judge result can KEEP. A successful readable
mechanism may later authorize a bounded continuous Policy over the force target
or compliance rate. A failed mechanism does not authorize RL.

## Result — 2026-07-31

Session `session-02665bee00716f02`, experiment `001-eedd621e8b44`, candidate
Run `run-93184d896ebab1c8`: **REVERT** on the first locked lateral-impact
screen. The candidate stayed upright, completed the Mission, finished standing
at `0.236 m`, preserved two peak-speed flight phases with a `24 ms` minimum,
and kept planar settling at `1.018 s`. It nevertheless timed out recovery,
needed `2.756 s` to reach the complete recovery target, and regressed maximum
commanded cross-track from `0.0147 m` to `0.0868 m`. The Judge reduced total
violations from four to three, but retained two protected failures and increased
their normalized severity from `1.500` to `2.156`.

Telemetry falsified the intended load-building mechanism. FL was selected at
`6.443 s` after the required real-contact dwell, but it already carried
`11.41 N`; it later reached `21.42 N`, far above the `4 N` target. The
admittance therefore requested only retraction and observed exactly `0 m`
extension for every sample. The mechanism released by the authored planned,
load-qualified, `10 ms` three-contact handoff at `6.689 s`. Its only material
authority was boolean inclusion of an already overloaded measured contact in
the WBC contact set.

Complete Studio `studio-889b5adcebad28b3` reached frame `1166/1166` at `2x`.
At the `8.395 s` deadline both robots were visibly upright, but the candidate
was still moving and had accumulated the measured lateral excursion; both
finished standing. Browser console inspection returned no warnings or errors.

Do not tune this force target or compliance rate. A contact selected only after
it is already heavily loaded is too late for load acquisition, and a boolean
WBC contact switch cannot represent a compliant load share. The next readable
Program must schedule an incoming swing-foot touchdown before the one-contact
gap, while continuing to forbid WBC contact authority until Runtime measures
real load. Policy/RL remains unauthorized.
