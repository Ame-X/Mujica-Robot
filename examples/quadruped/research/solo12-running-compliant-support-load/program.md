# Solo12 compliant selected-support load allocation

Reconstruct the exact retained-support event Program, but remove every
foot-position override. Preserve its causal `20 ms` measured-load selection,
Program-owned foot identity, `150 ms` minimum hold, `350 ms` fail-safe, and
`10 ms` positive-dwell measured-support release.

While the selected foot remains physically measured during Runtime recovery,
redistribute a bounded normal load toward it through the full six-axis base-
wrench null space of the active contact Jacobian. The allocation must preserve
net force and all body moments to `1e-9`, respect the existing friction cone,
per-contact force ceiling, torque limits, and slew limit, and scale uniformly
when constrained. Ramp the requested selected-foot load continuously. Publish
requested/applied load, per-contact force increment, allocation scale,
saturation, active contacts, and protected-wrench residual. Applied authority
must be exactly zero before causal contact selection and outside Runtime
recovery.

The bounded bracket tries `1 N` first and `2 N` only if the first candidate is
reverted. The cheapest locked lateral-impact screen requires recovery below
`1.6 s` without timeout, both peak-speed flight phases at least `15 ms`, planar
deceleration settling at most `1.5 s`, and no passing-gate or regression loss.
A passing mechanism may authorize a future Policy to refine only the continuous
load magnitude. Foot selection, physical-contact gating, release, and safety
projection remain Program authority.

## Result — 2026-07-31

Session `session-9cbf85473cea3526` exhausted the declared bracket on the first
locked lateral-impact screen. The `1 N` candidate
`run-efefbe746a606104` scored `-103.252`, regressed 26 gates, and was reverted
without spending the remaining suite. The `2 N` candidate
`run-d4508ae33e070362` stayed upright, completed the Mission, retained two
`41 ms` flight phases, reached `0.950` signed progress, and stopped with only
`0.0148 m` drift. It was still reverted with six violations: recovery took
`3.178 s` and timed out, cross-track reached `0.178 m`, and maximum planar
settling reached `1.640 s`.

The `2 N` mechanism was causal and bounded. It selected FL, applied load only
from `6.479–6.704 s` for 160 samples, requested at most `1.92 N`, applied at
most `1.88 N`, saturated for 120 samples, and applied zero samples outside
Runtime recovery. Maximum six-axis protected-wrench residual was
`5.33e-15`. The selected physical support produced only `26 ms` maximum
three-contact dwell.

Complete Studio `studio-a51fae8f0e40c2ab` played through frame `1163/1163` at
2× with no browser warnings or errors. At the `8.395 s` recovery deadline both
robots were upright and crouched, but the candidate still carried visible
cross-axis motion; it later resumed and ended on four feet. The scalar score
improvement over the `1 N` failure does not create the missing capability.

This representation is exhausted. Exact base-wrench-nullspace load
redistribution changes internal leg loading but cannot remove the impact's
planar/yaw momentum, and the measured third contact is too brief to provide a
retained support opportunity. Do not train a load-magnitude Policy on it. The
next Program must change the discrete contact schedule itself—retain a
measured third stance through a phase-safe lift-off handoff without extending
the foot into the ground—before any continuous residual learning.
