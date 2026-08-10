# Solo12 phase-coherent braking landing capture

Compose the exact
`solo12-running-landing-compliance-full-contact-force` candidate and its frozen
physical-running seed. Preserve its flight transition, recovery contact gate,
landing compliance, full force authority after measured debounce, hard torque
and slew limits, Tasks, Scenarios, Objective, and locked Judge.

That candidate removed every impact-recovery and protected failure, produced
two measured airborne phases, and reduced stable recovery from `1.402 s` to
`0.825 s`. It was reverted only because the first fast-to-medium deceleration
took `2.689 s` to settle. During that transition, the Program requested ground
while still in flight and then oscillated laterally near `±0.20 m/s`. Its
ordinary braking foot-placement path controls only the sagittal axis; the
lateral Program authority is zero unless supplied by a Policy residual.

Perform one structural intervention, not a scalar sweep. When a braking request
arrives while the applied contact mode is still `flight`, select the complete
incoming diagonal pair from the authored gait phase. Track the current
body-frame planar and yaw-rate error until physical ground commit, convert that
momentum into a bounded capture-point shift using the compiled nominal support
height, then freeze the target. Apply the shift only to both feet of that pair.
Release it after both selected feet have measured contact dwell and flight
authority has drained, with a finite safety timeout. Do not reset gait phase,
override one leg, expose the discrete pair choice to a Policy, or change the
motion profile, contact schedule, landing compliance, WBC, force ceilings,
torque limits, or slew limits.

Publish the selected pair, state, trigger and release reasons, body-frame
planar/yaw error, derived capture time, requested/applied per-foot shift,
measured pair contacts, dwell, and elapsed time. A source probe must establish
that selection always names one complete diagonal pair, that non-selected feet
receive zero capture shift, and that release requires measured contact rather
than planned phase.

The lateral screen must retain two airborne phases of at least `15 ms`, recover
below `1.6 s` without timeout, and settle every enforced planar transition
within `1.5 s`. The remaining loaded and slippery Cases must preserve their
protected gates. Only a complete zero-violation Judge may KEEP. A failure
exhausts this authored capture-step mechanism; do not weaken the settling gate
and do not begin Policy/RL.

## Result

`2026-07-31` — `REVERT`.

The first source-anchoring attempt, Session `session-62e22badced2ff7e`, crashed
before behavior execution because the generated Controller initialized the
derived support height before `home_feet` existed. The corrected, otherwise
unchanged mechanism ran as Session `session-9f7890a41d566121`, Experiment
`001-92840b288747`, comparing accepted Run `run-7c04a2ec966ba0c5` with
candidate Run `run-98f600fb22240e25`.

The authored state machine executed as intended. It triggered at `10.359 s`,
selected the complete incoming `fl`/`rr` diagonal, tracked the measured planar
error until ground commit, applied the bounded lateral shift to only that pair,
and released at about `10.62 s` after measured pair-contact dwell and drained
flight authority. It preserved two `22–41 ms` airborne phases, removed both
previously protected failures, stayed upright, avoided timeout, limited maximum
tilt to `0.2175 rad`, and recovered stable standing in `0.825 s`.

It nevertheless converted the landing error into a larger underdamped
post-contact oscillation. Violations remained at four while normalized severity
regressed `1.804 -> 3.017`; new failures were commanded-planar efficiency,
planar settling time, planar overshoot, and unsettled planar motion. The first
deceleration overshot by `0.1870 m/s`, remained unsettled for the full `3.0 s`
window, and ended with `0.0530 m/s` error. Minimum path efficiency fell to
`0.3881`, and the following crawl phase overshot by `0.4482 m/s`.

Studio `studio-63ae26448f2e764f` was replayed completely through frame
`1156/1156` at `2x`; both subjects finished upright and stable-latched, while
the candidate visibly remained less settled through braking. Browser warning
and error logs were empty. This exhausts a frozen one-step capture-placement
offset. The next discriminator must dissipate measured centroidal momentum
after physical contact through coherent constrained force allocation; do not
tune the capture gain or begin Policy/RL.
