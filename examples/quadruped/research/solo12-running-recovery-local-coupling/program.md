# Solo12 recovery-only coupled-wrench research

Reconstruct immutable candidate `run-2feb604e7641c5de` as the exact source
prior. Preserve its contact-nullspace yaw allocator, gait, transition state,
and ordinary WBC composition byte-for-byte.

Two preceding Programs establish the boundary:

- `run-6cbb57e9145463e4` used a coupled `Fx/Fy/Mz` recovery wrench and cleared
  the recovery timeout, stable-stand, and physical-flight gates, but it also
  replaced the yaw allocation outside recovery and later deceleration settled
  in `1.737 s`;
- `run-1804d312adf3bcc0` protected yaw exactly, but diagonal two-contact
  support exposed only rank-one planar authority for most active samples. It
  recovered in `1.910 s`, timed out, and reached `3.0 s` planar settling.

This experiment isolates the missing causal distinction. Leave the prior yaw
allocator untouched. Add a second incremental contact-wrench layer only while
Runtime publishes `missionRecoveryActive`. The new layer requests
`[Fx, Fy, 0 Mz]` from bounded world-frame planar velocity error and solves it
in the SVD null space of `Fz/Mx/My`. Two-contact geometry may project part of
that request into yaw moment; publish the exact induced `Mz` rather than hiding
it. Uniformly scale the full increment against the existing contact solution,
friction cone, `30 N` force bound, and `0.75 N` per-contact incremental bound.
Apply its joint torque after the unchanged prior action composition and before
the existing torque/slew limits.

The layer must be identically zero before recovery, after Runtime exits
recovery, and in every regression Task without that state. Telemetry publishes
requested/applied planar force, planar projection error, induced yaw moment,
task rank, active contacts, allocation scale, and protected `Fz/Mx/My`
residual. Deterministic probes require four-contact rank three, diagonal
two-contact rank two, and protected residual below `1e-9`.

KEEP requires zero primary violations, both physical-flight phases, recovery
below `1.6 s`, no Mission timeout, and every enforced planar transition at or
below `1.5 s`, followed by all declared regressions. If this recovery-local
coupling still fails, the analytic force-allocation family is exhausted: route
next work to measured third-contact acquisition or a bounded phase-local
Policy that explicitly owns contact choice. Do not tune the force ceiling or
time constant in this Program.

## Result — 2026-07-31

Session `session-fad7bed61248afac`, experiment
`001-d30603de109a`, candidate Run `run-fef02bd93c488ff8`: **REVERT**.
The first locked screening Case stopped the Session with two protected
failures: the `2 s` recovery phase timed out and stable-stand time was
`2.541 s`. This is not a `41 ms` recovery near-miss. At the recovery deadline
the robot still carried `0.330 m/s` lateral velocity, `0.168 rad/s` yaw rate,
and `0.113 rad` body tilt; recovery target dwell had not started.

The allocator itself remained numerically honest. Across 608 non-zero
samples, protected `Fz/Mx/My` residual stayed below `3.13e-16`; task rank was
two for 532 samples and three for 76. Applied planar force reached `0.859 N`,
projection error reached `1.044 N`, and the rank-deficient solve induced up to
`0.328 Nm` yaw. Added authority was confined to `6.399–8.396 s`; the sole
sample reported after the visible `recover` stage boundary is the one-step
Runtime/recorder transition edge, with all later ordinary stages exactly zero.

The candidate nevertheless preserved two `41–42 ms` peak-speed airborne
phases, remained upright, reached `1.005` signed progress, settled planar
braking in `0.750 s`, and stopped within `0.022 m`. This sharp separation
confirms that the failure is the recovery contact/yaw allocation itself, not
ordinary locomotion or stop behavior.

Studio `studio-974130c1fa3d1ada` was played end-to-end at 2×. At the accepted
Run's `7.852 s` stability latch the candidate was visibly more splayed and
asymmetric; at its `8.395 s` deadline both robots were upright, but the
candidate still carried the motion reported above. Both finished upright and
standing. Browser console inspection returned no warnings or errors.

Do not tune this additive local layer. The next analytic discriminator is a
single recovery-local joint `Fx/Fy/Mz` allocation: suspend the ordinary yaw
increment only inside Runtime recovery and feed its requested yaw moment into
the same coupled solve. This directly combines the recovery success of
`run-6cbb57e9145463e4` with byte-identical ordinary-gait yaw allocation; if it
fails, route to measured contact-choice policy work rather than another force
scalar.
