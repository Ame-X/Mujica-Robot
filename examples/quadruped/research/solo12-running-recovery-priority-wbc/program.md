# Solo12 observable recovery-priority contact WBC

Start from the exact coordinated recovery gait plus Runtime-bounded
measured-contact WBC hold. Do not alter contact scheduling, gait frequency,
duty factor, stride scale, handoff, contact qualification, actuator bounds, or
recovery duration.

The ordinary contact solve minimizes all six base-wrench axes with implicit
equal numerical weight and exposes only contact forces. That makes it
impossible to distinguish an unreachable wrench from a poor task priority.
Refactor the running Controller's package-local Program solver to publish, for
every step, the desired and achieved six-axis base wrench, residual, task
weights, weighted residual norm, and active contact count. Preserve exact
all-ones behavior outside this Lab's explicit recovery route.

Only while both `missionRecoveryActive` and the coordinated recovery gait are
active, solve with fixed dimensionless task weights
`[0.35, 0.35, 1.0, 1.5, 1.5, 2.0]` for body-frame
`[Fx, Fy, Fz, Mx, My, Mz]`. This intentionally permits transient planar
tracking error to prioritize height, tilt, and yaw stabilization. The contact
force projection, friction cone, force ceiling, regularization, and iteration
budget remain unchanged. Program owns this discrete task-profile selection;
there is no Policy authority.

The locked lateral-impact screen requires no recovery timeout, recovery below
`1.6 s`, both peak-speed flight phases at least `15 ms`, planar settling at
most `1.5 s`, an upright terminal stance, and no passing-gate or protected
regression loss. Failure rejects these fixed recovery priorities and routes
the next investigation through the newly observable wrench residuals; it does
not authorize a scalar sweep or RL.

An initial immutable Session `session-4dff25f54cbd4944` was reverted without
testing this mechanism: it edited the similarly named sibling
`solo12-command-crawl/controller.py`, while the running Controller imports its
own package-local `controller.py`. The candidate exposed
`locomotionRecoveryWrenchPriorityActive` for 1979 frames but every new wrench
field was absent and behavior was byte-for-byte equivalent to the prior WBC
hold. That result is a source-reachability/Harness finding, not evidence about
the proposed task weights. This Lab now names the executable package-local
source explicitly.

Session `session-234a611c5d0c974c`, Experiment `001-e9529a46239e`, produced
real candidate Run `run-5257d4fa6cfa18a0` and was reverted, but materially
improved the mechanism over the WBC-hold composition. Violations fell from six
to three; both peak-speed phases retained physical flight (`23 ms` minimum),
stable recovery improved `3.292 -> 2.445 s`, signed progress improved
`0.909 -> 0.951`, and drift fell `0.0526 -> 0.0348 m`. It still timed out and
planar settling remained `1.880 s`, so protected recovery gates did not improve
enough for promotion.

The new telemetry was causal: recovery weights were present for 1,980 samples.
At the `8.395 s` deadline, four measured contacts achieved `0.700 Nm` of the
requested `0.703 Nm` yaw wrench with `0.387` weighted residual norm, while the
body still carried `-0.643 rad/s` yaw. Complete Studio
`studio-dd163b7d5e83931e` reached frame `1166/1166` at 2x, showed an upright but
still rotating recovery followed by an upright stop, and had a clean browser
console. The next causal question is actuator composition, not another contact
or task-weight change.
