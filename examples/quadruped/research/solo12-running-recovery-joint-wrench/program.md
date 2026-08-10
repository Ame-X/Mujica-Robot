# Solo12 recovery-local joint-wrench research

Reconstruct immutable candidate `run-2feb604e7641c5de` as the exact source
prior. Preserve its gait, contact transition state, torque/slew limits, and
ordinary contact-nullspace yaw allocator byte-for-byte outside Runtime
recovery.

The preceding Programs isolated a rank and composition problem. A global
`Fx/Fy/Mz` solve recovered in `1.434 s` but changed ordinary yaw allocation and
later missed deceleration settling. A yaw-protected planar solve lacked both
planar axes through diagonal support. Adding coupled planar force beside the
old yaw solve induced up to `0.328 Nm` yaw and still timed out. Two independent
allocators must not compete for the same contact null space.

This final analytic discriminator uses one allocator during explicit Runtime
recovery. Set the ordinary yaw increment to exact zero only while
`missionRecoveryActive`; feed that same requested yaw moment together with
bounded planar velocity correction into one `[Fx, Fy, Mz]` least-squares solve
in the exact SVD null space of `Fz/Mx/My`. Outside recovery, the new joint
wrench is identically zero and the old yaw implementation runs unchanged.

Reuse the proven `0.55 s` planar time constant, `0.20 m/s` error bound,
`0.75 N` per-contact increment, `0.25 s` entry ramp, measured-and-planned
contact intersection, uniform friction/force scaling, and direct torque
composition. Publish the complete requested/applied task wrench, projection
error, task rank, active contacts, allocation scale, induced yaw, and protected
residual. Static probes require four-contact rank three, diagonal two-contact
rank two, and protected residual below `1e-9`.

KEEP requires zero primary violations, both physical-flight phases, recovery
below `1.6 s`, no Mission timeout, every enforced planar transition at or
below `1.5 s`, and all declared regressions. Do not tune a scalar in this Lab.
If the joint switch fails, the analytic wrench family is exhausted and the
next Program must give a bounded phase-local Policy authority over measured
contact choice/third-contact acquisition.

## Result — 2026-07-31

Session `session-7064242def56a687`, experiment
`001-bde08e76ee21`, candidate Run `run-584b7d32545ba17e`: **REVERT**.
The first locked Case regressed score to `87.503`, timed out the recovery
phase, and produced five violations including stable stand at `2.825 s` and
`2.750 s` maximum yaw-rate settling.

The ownership switch worked as specified but did not solve the physics. The
ordinary yaw allocator had zero non-zero samples during visible recovery and
190 outside it. The joint wrench had 804 non-zero samples from
`6.399–8.396 s`, with all later ordinary stages at exact zero except the
single Runtime/recorder boundary sample. Protected `Fz/Mx/My` residual stayed
below `3.22e-16`.

The decisive evidence is task rank. The requested yaw moment never exceeded
`3.22e-5 Nm`, yet rank-two contact geometry produced up to `0.328 Nm` applied
yaw while trying to fit planar force. Rank was two for 730 active samples and
three for only 74. At the deadline the robot still carried `0.304 m/s`
lateral velocity and `-0.419 rad/s` yaw rate with `0.089 rad` tilt. It remained
upright and later stopped within `0.029 m`, but the recovery target never
latched in its `2 s` window.

Studio `studio-8617a52fc8427835` was played end-to-end at 2×. At the accepted
Run's `7.852 s` latch and the candidate's `8.395 s` deadline the candidate was
upright, but its leg configuration remained visibly different and the motion
telemetry had not converged. It finished upright and standing. The browser
console contained no warnings or errors.

This closes the analytic wrench branch. A two-contact set cannot independently
own both planar force axes and yaw while protecting vertical/roll/pitch, and
the useful global coupling depended on changing the pre-impact contact phase.
Next work must learn or plan the contact opportunity itself: bounded,
recovery-only selection of a measured third contact or touchdown timing, with
the existing analytic WBC as the safety/base controller.
