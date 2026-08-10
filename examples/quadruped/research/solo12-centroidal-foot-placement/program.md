# Solo12 velocity-triggered support-foot placement

The accepted Controller survives every bounded standing disturbance, but the
20 N lateral cases still peak near 0.076 rad body tilt. Fixed-world evidence
shows that lateral base velocity becomes observable at 0.802 s, roll rate at
0.809 s, and the existing tilt/rate recovery reflex only becomes material
around 0.83--0.86 s. Peak tilt arrives near 0.994 s. There is therefore about
0.19 s of observable momentum before the first tilt peak.

The Controller now exposes a zero-default, body-frame support-foot placement
term. During a true zero-command stance it shifts all four Cartesian foot
targets in the direction of measured planar base velocity, maps the shifted
targets through the plant-derived inverse kinematics, and retains the ordinary
joint PD controller. The bounded shift is intended to make planted legs push
against lateral momentum before large roll develops. It is not active during
commanded locomotion. Exact body velocity, activation, and shift are published
in telemetry.

The first governed sweep established the physical sign and then swept bounded
authority:

1. Test a +0.04 s velocity gain.
2. Test -0.04 s as the sign-control experiment.
3. Increase the physically correct direction to +0.08 s.
4. Test +0.12 s if more authority remains useful.
5. Test +0.16 s only to identify the onset of over-correction.

The result was axis-dependent. +0.16 s improved forward/backward recovery,
planar excursion, mean tilt, and aggregate score, but raised the symmetric
lateral first peak from about 0.0758 to 0.0798 rad. A single scalar gain was
therefore hiding two different control problems. The Controller now exposes a
bounded lateral scale while keeping the accepted +0.16 s sagittal horizon.

The next four hypotheses isolate the lateral axis:

1. Set lateral scale to zero to retain sagittal capture but ablate lateral
   placement.
2. Test 0.25 lateral scale.
3. Test 0.50 lateral scale.
4. Test 0.75 lateral scale.

Keep the +0.16 s velocity gain, 0.01 m/s onset, 0.20 m/s full-activation point,
and 0.018 m maximum shift fixed. The left/right screens must agree. Only the
full disturbance Benchmark plus command-foundation and readable-locomotion
regressions may KEEP. Do not change the plant, task, scenario, objective,
gates, inverse dynamics, gait, actuator limit, or estimator.

Return one JSON proposal containing kebab-case `strategy`, `hypothesis`, and
`expectedEffect`.
