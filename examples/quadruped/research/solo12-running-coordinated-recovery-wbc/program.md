# Solo12 coordinated recovery gait with WBC hold

Reuse the exact Program-owned coordinated recovery gait from
`solo12-running-coordinated-recovery-gait`: measured-contact-qualified atomic
entry, the same four-beat `75%` duty schedule, the same `1.3 Hz` frequency and
stride scale, and the same measured three-support handoff. Change no gait
scalar and add no foot-position or force bias.

The previous candidate remained upright but the existing measured-contact WBC
latched off about `1.65 s` before the coordinated gait handed back. For this
single orthogonal test, suppress that stability latch only while both the
authored Runtime recovery phase and coordinated recovery gait are active. The
normal Runtime recovery boundary remains authoritative: WBC must still lose
all recovery authority as soon as `missionRecoveryActive` becomes false, even
if the gait waits briefly for its handoff boundary.

Publish whether this hold is active. The locked lateral-impact screen requires
no recovery timeout, recovery below `1.6 s`, both peak-speed flight phases at
least `15 ms`, planar settling at most `1.5 s`, upright terminal stance, and no
passing-gate or protected-regression loss. Failure exhausts this contact graph
plus existing-WBC composition; it does not authorize a gain sweep or Policy
Training. Success may authorize a bounded continuous Policy only after a full
Studio playback and console inspection confirm the physical behavior.

## Result

Session `session-002e92b343448e05` crashed before simulation because the agent
source probe counted an unrelated recovery-gait entry condition as a duplicate
WBC-hold edit. The immutable CRASH remains in history; narrowing the probe did
not alter the proposed Controller mechanism.

Session `session-f754f7dabf345004`, Experiment `001-ba1f95c41224`, produced
candidate Run `run-81d4557c3d2b7fb1` and was reverted. The hold behaved exactly
as authored: the coordinated gait ran from `6.417–8.446 s`, the explicit WBC
hold ran from `6.417–8.395 s`, measured-contact WBC was active from
`6.419–8.396 s`, and the latch never fired during Runtime recovery. No recovery
authority was extended past the Runtime boundary.

The mechanism made recovery worse. Score fell `101.468 -> 80.709`, passing
planar-settling, stable-stand, and timeout gates regressed, and protected
failures increased from two to three. Recovery/stable-stand time rose from
`2.579 s` in the contact-graph-only candidate to `3.292 s`, maximum planar
settling rose from `1.711 s` to `2.055 s`, signed progress fell from `0.970` to
`0.909`, and lateral drift rose from `0.0339 m` to `0.0526 m`. The robot still
completed the Mission upright on four feet at `0.235 m`.

Telemetry also disproved the assumption that merely keeping this WBC alive
would restore the missing yaw path. During the hold, the separate nullspace
yaw request and applied moment remained zero; its only non-zero request was at
gait entry before measured-contact WBC became active, and the feasible
allocation scale was zero. At the `8.395 s` deadline the candidate remained
upright but still carried `-0.643 rad/s` yaw rate. Complete Studio
`studio-c18f3205741bc7c2` reached frame `1166/1166` at `2x`, visibly confirmed
the prolonged oscillatory recovery and upright final stance, and had a clean
browser console.

Do not keep this WBC alive, sweep its lifetime, or train a residual against
the failed composition. Any next Controller experiment must first make the
contact allocator's recovery task priorities and achieved six-axis wrench
observable, then test an explicitly recovery-aware allocator rather than
silently relying on the ordinary equal-weight solve.
