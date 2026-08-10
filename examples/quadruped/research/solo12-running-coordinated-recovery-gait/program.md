# Solo12 coordinated recovery gait

Start from the exact `run-2feb604e7641c5de` source prior that preserves two
physical running flight phases and fails only recovery time, its timeout, and
one planar-settling gate. Do not reuse any single-leg contact-position or local
phase override.

During an authored Runtime recovery only, wait for at least two measured feet
to remain contact-stable for `20 ms`, then atomically switch the complete
four-leg schedule from diagonal trot to a four-beat `75%` duty recovery crawl.
Choose one of four global phase rotations so every currently measured support
foot remains in stance and exactly one unloaded foot is scheduled to swing.
Run the coordinated mode at `1.3 Hz`, reduced stride authority, and no flight
authority. The existing measured-contact WBC remains responsible for actual
force support.

When Runtime recovery ends, retain the complete recovery schedule until a
three-foot support boundary, then hand the whole gait back to the better-loaded
diagonal pair in one Program-owned transition. Publish entry dwell, selected
rotation, measured/planned contact sets, active time, boundary error, and
release reason. Ordinary locomotion outside the transition must use the exact
diagonal phase offsets and all existing authority.

The cheapest locked lateral-impact screen requires no recovery timeout,
recovery below `1.6 s`, both peak-speed flight phases at least `15 ms`, planar
deceleration settling at most `1.5 s`, upright terminal stance, and no passing
gate or protected regression loss. Failure rejects this contact graph rather
than sweeping a local-leg phase. Success may authorize a bounded Policy to
refine only continuous recovery frequency, stride scale, or handoff window;
Program keeps mode selection, contact qualification, and discrete scheduling.

## Result

The first Session, `session-80a341bdfee2934c`, crashed before producing a Run
because its agent referenced a mutable outer `research-runs` path that is not
available inside an isolated Research workspace. The agent now consumes the
frozen, hash-checked seed patch shipped with the Lab, so the experiment is
self-contained and reproducible.

Session `session-21de6fa33347abaf`, Experiment `001-0c910ee1076b`, produced
candidate Run `run-cb35770cc397f287` and was reverted against accepted Run
`run-7c04a2ec966ba0c5`. The candidate stayed upright, completed the Mission,
reached `0.970` signed progress, finished at `0.236 m` on four feet, and kept a
maximum body tilt of `0.333 rad`. It entered the coordinated schedule at
`6.417 s` after the required `20 ms` stable measured-contact dwell, selected
rotation `1`, preserved the loaded front-right/rear-left feet, and handed back
at `8.447 s` on a measured three-support boundary with `0.0289` phase error.

The contact graph therefore avoided the catastrophic inversion of the prior
single-leg phase experiment, but it did not pass: recovery took `2.579 s` and
timed out, maximum planar settling was `1.711 s`, stable-stand time regressed,
and only one of the two peak-speed flight phases exceeded `15 ms`. Telemetry
showed the existing measured-contact WBC latched off near `6.8 s` while the
coordinated gait remained active until `8.446 s`; requested/applied nullspace
yaw moment then stayed at zero while yaw velocity oscillated beyond
`+/-1 rad/s`. Complete Studio `studio-c2569c7f33894632` reached frame
`1163/1163` at `2x`, showed an upright but visibly twisting recovery, and had a
clean browser console.

Do not sweep recovery-gait frequency, duty factor, stride scale, or handoff
window and do not authorize Policy Training. The next orthogonal Program test
keeps this exact coordinated contact graph and prevents the existing
measured-contact WBC from latching off while Runtime recovery and the recovery
gait are both active. It must not extend WBC authority outside the authored
Runtime recovery phase.
