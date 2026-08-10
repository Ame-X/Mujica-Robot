# Solo12 support-phase running research

The accepted `solo12-command-crawl` remains the governed source head. The
diagnostic `solo12-running-analytic` sibling proves one continuous launch,
acceleration, fast gait, physical impact recovery, resumption, deceleration,
braking, and stable-stop domain across the locked support-phase suite. That
suite includes the original three robust-speed cases plus a previously failing
planned-versus-measured diagonal support gap. This Lab evolves the accepted
Controller only through the same locked suite; the sibling is evidence, not an
implicit promotion. Physical-running flight remains an authored gate rather
than a Controller label.

Test readable mechanisms before authorizing learned residuals:

1. Keep the low- and medium-speed envelope, Controller state, compiled plant,
   estimator, command planner, WBC, landing model, actuator limit, Task,
   Scenarios, Objective, and Judge unchanged.
2. The first immutable experiment reduced diagonal-pair duty factor from
   `0.55` to `0.46`, authoring a nominal `20 ms` double-swing interval. It
   produced occasional single-foot support but zero measured flight in all six
   peak-speed phases, reduced speed, and regressed slippery-case yaw settling.
   Timing alone is therefore rejected.
3. The `0.46` duty-factor plus `6 mm` cubic late-stance launch proved the
   embodiment can leave the ground in all six high-speed phase witnesses. It
   reduced the running violations from six to three, but measured flight lasted
   only `4–13 ms` and the candidate regressed yaw settling, jerk, and action
   slew. The Judge reverted it.
4. The next experiment extended nominal double-swing from `20 ms` to `40 ms`
   with a `0.42` high-speed duty factor, reduces launch extension to `5 mm`,
   and blends it with a quintic C2-continuous curve over the final `25%` of
   stance and first `20%` of swing. This changes the already-proven mechanism's
   duration and smoothness without adding actuator authority.
   It was reverted: nominal flight reached `12–15 ms`, loaded flight only
   `4–7 ms`, slippery flight missed one phase, and yaw settling regressed to
   `2.725–3.0 s`. Longer scheduled double-swing is not sufficient when the
   gait schedule has no acceleration, braking, stability, or yaw context.
5. Preserve the existing landing clearance and torque slew so an intervention
   changes support timing rather than hiding contact with more actuator
   authority.
6. The locked primary Judge requires measured flight of at least `15 ms` in
   both the pre-impact and post-recovery peak-speed phases of every held-out
   case. Controller telemetry cannot satisfy this gate.
7. All launch, speed ordering, impact recovery, resumption, deceleration,
   braking, stop, posture, collision, load, slip, and regression gates remain
   authoritative.

The next slice must treat start, acceleration, cruise, impact stabilization,
resumption, deceleration, and stop as one locomotion-governor domain. It may
retain the proven bounded launch mechanism, but it must condition support
timing and foot placement on measured stability and motion-profile intent, and
must hand braking back to a high-support gait. If that readable governor still
cannot create repeatable flight while preserving the complete Mission, route
the residual deficit to one typed contact-timing/yaw Policy. Do not blindly
increase whole-episode PPO budget.

The bounded governor series is now complete:

- An abrupt flight-authority governor produced required nominal flight but
  regressed yaw, joint jerk, and action slew.
- Rate limiting recovered nominal motion quality but entered the running
  schedule too late and produced flight in only one peak-speed phase.
- Establishing the same smooth authority during acceleration preserved yaw,
  jerk, and slew and produced two nominal flight phases. The shorter interval
  remained `14 ms` against the locked `15 ms` gate.
- Increasing launch extension from `6.25` to `6.5 mm` and then widening the
  double-swing schedule by about `2.5 ms` did not increase the shorter
  measured interval.
- Phase-attributed motion quality showed that knee channels dominate launch
  and resume jerk. A `9.8` knee-only gain with bounded launch extension
  produced two `19 ms` loaded flight phases while passing yaw, jerk, slew,
  recovery, braking, and stop. It transferred physical flight and motion
  quality to the lateral-impact case (`18–27 ms`) but missed deceleration
  terminal planar tracking by `0.0032 m/s`.
- Direct lateral foot shifts, rate-limited shifts, velocity-layer capture,
  stronger sagittal capture, and faster braking engagement all regressed a
  protected loaded gate before clearing that lateral miss. The best candidate
  remains a non-promoted reference.

The first learned residual over global duty factor and launch extension also
failed to beat the zero-residual checkpoint. Do not propose another global
duty-factor, launch-extension, braking-gain, or transition-rate scalar. The
next proposal must be a typed state-dependent residual over phase,
touchdown/capture timing, or transition-conditioned foot targets, gated to the
minimum necessary authority window with analytic braking, allocator limits,
and stability hand-back left intact.

The first eight-output per-leg foothold residual also selected checkpoint zero.
Its actor could request bounded sagittal and extension shifts, while the
Program projected them only onto an unloaded planned-stance or late-swing leg.
Checkpoint `16384` reached `1.273 rad` maximum tilt and only `0.507` minimum
task progress. Do not answer this result with more transitions: planned support
is still internal Program state, so the next learned representation must expose
that causal semantic explicitly or leave support selection in the Program and
learn a smaller observable correction.

Return one JSON proposal containing kebab-case `strategy`, `hypothesis`, and
`expectedEffect`.
