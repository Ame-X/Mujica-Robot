# Solo12 unified whole-body recovery torque

Reuse the exact coordinated recovery gait, measured-contact WBC hold, and
observable recovery-priority six-axis contact solve. Keep the successful
`0.02` recovery WBC configuration; do not use the rejected `0.06` blend. Change
no contact, gait, wrench weight, actuator, friction, or handoff parameter.

The current additive composition asks joint PD for one torque and the
whole-body solver for another full torque, then adds a scalar fraction of the
second answer. Raising that fraction made recovery worse because it magnified
both useful base-wrench control and duplicate joint-tracking disagreement.

During authored Runtime recovery only, after measured-contact WBC is valid,
transition over `250 ms` from joint PD to the single complete inverse-dynamics
answer. That answer already contains joint target acceleration, the
recovery-priority six-axis base wrench, gravity/bias compensation, measured
contact constraints, friction projection, and actuator clipping. At the end of
entry it is the only torque objective; this is not an additive WBC residual.
If measured contact validity is lost or Runtime recovery ends, fail closed to
the exact existing ordinary composition. Publish requested/active state and
transition authority.

The locked lateral-impact screen requires no recovery timeout, recovery below
`1.6 s`, two peak-speed flight phases of at least `15 ms`, planar settling at
most `1.5 s`, upright terminal stance, and no passing-gate or protected
regression loss. Failure rejects full inverse-dynamics replacement in this
contact graph; do not tune the transition or train a Policy. Success still
requires complete Studio playback and browser-console inspection.

## Result

- `2026-07-31`: Session `session-23c117f0404d311b`, Experiment
  `001-5cf6e3b8b8ec`, was rejected by the first locked lateral-impact screen.
  Candidate Run `run-0c88bf51329d4429` reached full unified-torque authority
  from `6.643–8.396 s`, but the contact solve had only two active contacts at
  the recovery deadline and a weighted base-wrench residual of `9.717`. The
  body was already inverted at `2.994 rad` tilt, later reached and finished at
  `pi rad`, and stable-standing dwell fell to zero. Violations rose `4 -> 24`,
  protected failures rose `2 -> 5`, signed progress fell to `0.007`, recovery
  timed out, and planar settling reached the full `3.0 s` bound. Two initial
  `41 ms` flight phases survived, so the failure is specifically the recovery
  torque/contact composition rather than failure to launch the running gait.
- Complete Studio `studio-2e4884173e42b936` reached `1162/1162` at `2x` with
  a clean browser console. At the `8.395 s` deadline the accepted Run remained
  upright while the candidate was visibly upside down with its legs above the
  chassis; it stayed inverted through the final stop. Full inverse-dynamics
  replacement is exhausted for this contact graph. Do not tune the transition
  ramp or train a Policy on this interface. The next analytic discriminator
  must retain joint PD as the sole joint-tracking objective and add only a
  contact-constrained base-task residual, excluding duplicate desired joint
  acceleration from the WBC contribution.
