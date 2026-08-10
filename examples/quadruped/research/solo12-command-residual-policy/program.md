# Solo12 high-authority hybrid Policy research

Train a locomotion-authoritative torque residual around the frozen
`solo12-command-crawl` Program prior. The prior remains responsible for
standing and stop entry, but while it reports `locomotion` the Policy may
materially rewrite joint torque from measured base velocity, orientation,
joint state, contact force, and active command.

This is not another small-residual refinement. The 0.08–0.12 Nm historical
actors could perturb a broken oscillator but could not replace its mechanism.
The later contact-synchronized quasi-static candidate also failed: atomic
forward displacement stayed near 0.092 m against a 0.48 m target while root
path nearly doubled from 0.257 m to 0.486 m and the foot-impact gate regressed.
That result exhausts the local readable gait neighborhood.

Training uses step-share coverage of atomic forward, reverse, lateral, and yaw
skills plus the complete nominal, delayed, and disturbed command tour. The
actor-authorized dense reward consumes the same active planar/yaw/stop command
contract as Runtime. Training reward and curves are diagnostic only.

The two historical Program-equivalent REVERTs are invalid as learning
comparisons: a telemetry/ramp mismatch gave their actors zero authority for
every transition. A valid candidate must first record non-zero
`activePolicyFraction`, non-zero mean actor authority, and non-zero frozen
`policyAppliedResidualL2`. An all-zero authority run must fail rather than
publish another Policy.

The first authority-enabled 16,384-step candidate improved the frozen Judge
slightly but exposed a second contract defect: its first 20-second tour
consumed the entire budget, leaving every declared atomic entry at zero steps.
The immutable KEEP remains valid evaluation evidence but is not proof of the
advertised mixed curriculum. Subsequent candidates must expose every declared
entry; Runtime now fails a step-share Training Run when any entry has zero
transitions.

The first valid 128×128, 0.5 Nm, 262,144-transition candidate did intervene:
its frozen mean applied roughly 1.38 L2 residual torque in the selected forward
case. It nevertheless reduced directed progress from 0.088 m to 0.060 m,
reduced path efficiency from 35.2% to 22.6%, increased cross-track motion,
joint jerk, impact, and slip, and visibly produced a larger sideways loop. More
authority is therefore not justified.

The next candidate keeps that same bounded learning problem but evaluates
step 0 and every 32,768 transitions on deterministic, evaluation-only seeds
across the complete mixed Curriculum. Runtime must restore the earliest best
checkpoint only when it materially dominates the zero-residual Program in
absolute progress and path efficiency without a new fall, cross-track or tilt
regression, and with every motion-quality mean within 125% of the Program.
These probe transitions never update the actor or normalizer and do not consume
the declared Training budget. If no learned checkpoint is eligible, restore
step 0 and terminate this residual family rather than escalate to 1.0 Nm.

That checkpoint-selected run restored step 0. Its shared actor nevertheless
exposed a useful learning signal: mean task progress rose from 19.0% to 30.7%
at later checkpoints while the worst command repeatedly regressed below the
Program. This is evidence of multi-skill interference, not evidence that more
torque is needed.

The next bounded candidate therefore replaces the one shared actor body with
four analytically routed actor experts: forward, reverse, lateral, and yaw.
The exact raw `motion-command` Observation produces continuous non-negative
mixture weights; an atomic command updates one expert, and a combined command
blends experts. The critic remains shared. Stop and stand still receive zero
residual authority from the existing Program gate. This routing is part of the
frozen Policy architecture and must work identically during Training, Judge,
Studio replay, and later hardware execution.

Train the 96×96 experts for 393,216 transitions with 0.5 Nm maximum residual
authority. Evaluate step 0 and every 65,536 transitions on the same independent
mixed-Curriculum probe contract. Persist every checkpoint model, normalizer,
per-case outcome, and rank so a rejected intermediate behavior remains
inspectable rather than disappearing into a scalar minimum. Do not promote a
checkpoint unless its worst-case and mean material locomotion evidence dominate
the Program under the existing safety and quality rule.

The locked `solo12-command-foundation` Judge and the exact Program reference
remain authoritative. Protected commanded-planar and commanded-yaw progress
cannot regress. Preserve every passing survival, standing, direction,
collision, joint, torque, jerk, slew, saturation, slip, impact, transition,
and stop gate plus the disturbance-standing and readable-locomotion
regressions. A positive score delta or millimetre displacement change is not
success: the candidate must materially improve absolute directed progress and
fixed-world path efficiency. Every candidate Policy remains immutable evidence
even on REVERT.

Edit only the declared Trainer, Training, and Policy Controller closure, then
return `strategy`, `hypothesis`, and `expectedEffect`.
