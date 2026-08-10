# Solo12 airborne contact-timing residual research

The readable unified locomotion governor is the frozen prior mechanism. It
owns start, acceleration, gait-phase continuity, disturbance hand-back,
deceleration, braking, stop, WBC, friction, torque, and slew constraints.

The best bounded Program candidate preserved nominal yaw, joint jerk, and
action slew and created two physical flight intervals. The shorter interval
remained `14 ms` against the locked `15 ms` requirement. More launch extension
and a wider scheduled double-swing interval did not improve it. Broad scalar
search is exhausted.

Learn only four named, state-dependent residuals:

- running launch stance-fraction delta in dimensionless contact-cycle units;
- running landing-clearance delta in metres;
- braking sagittal capture-gain delta in seconds;
- braking lateral capture gain in seconds.

The Runtime keeps the running residuals closed outside stable high-speed
cruise and gives the capture residuals a finite post-command deceleration
window. Acceleration, disturbance, recovery, analytic braking, stop, and a
stability override retain Program authority. Zero residual must exactly
reproduce the frozen Program. Actor cadence is `50 Hz`; the Program, safety
gate, WBC, and actuator control remain at `1 kHz`.

Training may reward measured all-feet-airborne samples only in
`fast-approach` and `resume-fast`, multiplied by upright and velocity-tracking
quality. It must not reward jumping during any other phase. Training reward is
diagnostic; promotion still requires both locked physical-flight gates in all
three no-reset Missions plus every launch, impact, recovery, resumption,
deceleration, stop, yaw, motion-quality, and regression gate.

Do not increase parameter bounds, add torque residual authority, or weaken the
Judge. Return one JSON proposal containing kebab-case `strategy`,
`hypothesis`, and `expectedEffect`.

The original two-parameter duty/launch family was falsified: after `65,536`
transitions no checkpoint improved worst-case physical-running evidence, so
the selector restored exact Program step `0`.

The four-parameter state-dependent family then trained for `131,072`
transitions against a focused Skill and all three complete Missions. Its most
informative checkpoint, step `65,536`, created two judged flight phases in
every deterministic Training case and materially improved deceleration and
minimum progress. It remained non-promoted because directed path efficiency,
loaded/slippery joint jerk, and action slew crossed protected boundaries.
Held-out Judge execution confirmed that the partial capability transferred,
but loaded/slippery flight duration and quality still failed.

That exact-checkpoint continuation was executed with its vendored Program
prior, frozen normalizer, reverse-KL trust region, and step-zero safety
baseline. No child checkpoint retained the acquired flight/path evidence while
improving joint jerk and action slew, so the selector correctly restored step
zero. Global and high-speed-only final-action slew projection were also
falsified: the former caused falls, while the latter moved action change to
gate-boundary catch-up transients and reduced held-out flight/path evidence.

Do not spend another PPO budget on these four parameters and do not add a
post-hoc final-action filter. The next research definition must move the
editable surface upstream: a jerk-bounded command/reference trajectory,
continuous gait/contact phase, and a small reference/contact residual above
the analytic WBC and actuator-rate constraints. It must still train and Judge
start, acceleration, fast travel, impact recovery, resumption, deceleration,
and stop as one no-reset locomotion capability.
