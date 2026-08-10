# Solo12 Runtime-backed local contact MPC

Start from the accepted `solo12-running-analytic` Controller. Preserve every
Task, Scenario, contact schedule, gait transition, landing scale, actuator
limit, ordinary locomotion Action, and locked Judge. Weighted post-hoc contact
corrections are exhausted because they repeatedly consume the whole slew step
without placing the readable joint task inside the same decision.

Frozen-frame analysis of accepted Run `run-6c0bb327fc4e4cbe` and rejected Run
`run-0fd594855275e1a5` found a second mismatch: an explicit rigid point-contact
inverse-dynamics QP does not match the Runtime's compliant impact plant. It can
satisfy its own equations while predicting hundreds of `rad/s²` of unwanted
joint acceleration. Do not tune that approximation.

During the authored Runtime recovery window only, after at least one
measured foot exceeds the existing `1.5 N` onset and the existing `20 ms`
contact qualification has elapsed, use the exact frozen MuJoCo plant as a local
predictive model. At the current state and previous applied torque, finite-
difference all twelve actuator channels to identify the local
`torque -> generalized acceleration` map. Solve one bounded convex least-
squares problem over the twelve torques. The objective contains the existing
six-axis base acceleration request and all twelve readable joint-acceleration
requests together. Hard bounds retain the exact `2.5 Nm` actuator box and only
spend eighty percent of the existing per-update slew, reserving the remaining
twenty percent for the following causal step. Re-evaluate the selected Action
through MuJoCo so prediction error is observable. Outside this exact window,
the accepted Controller must remain byte-for-byte behaviorally identical.

Publish requested/active state, measured contact count, iterations and solve
time, previous and selected torque, reserved slew, base/joint/combined task
error before and after, and nonlinear linearization error. A source probe must
prove that the solver uses the compiled Runtime model, jointly selects all
twelve torques, reserves slew before the downstream limiter, and never edits a
Task, Scenario, Benchmark, or plant.

The lateral and loaded screens must both pass before spending the remaining
cases. KEEP still requires the complete zero-violation locked Judge and every
protected regression. If the mechanism executes materially but regresses, do
not sweep task weights or begin RL. Use the telemetry and Studio motion to
decide between a short-horizon contact planner, a contact-implicit learned
model/residual, or embodiment reassessment.

## Execution note

The first governed experiment was an exact behavioral no-op and was correctly
REVERTed. The lateral Run exposed `missionRecoveryActive` for 12,001 samples,
while the legacy backward-impact route stayed zero; consequently the MPC was
requested and active for zero samples. The corrected experiment removes only
that redundant route gate. It retains Runtime recovery authority, measured
contact onset, the existing debounce, actuator torque bounds, and reserved
slew.

The corrected second experiment activated for 641 distinct WBC updates in the
lateral screen and was immediately REVERTed: score fell from `101.467658` to
`-108.686386`, tilt crossed `0.5 rad` at `7.013 s`, and torque repeatedly moved
the full reserved `0.04 Nm` update until joints approached saturation. The
nonlinear combined acceleration objective improved on every active update, but
mean weighted base error did not improve while the twelve-joint term dominated.
Small stepwise deltas had accumulated into a replacement controller.

The third experiment therefore changes the decision problem, not just a weight.
The accepted analytic Controller remains the current-step teacher. The local
model may select only a bounded residual around the teacher Action, still inside
the reserved slew box, and a nonlinear check discards any correction that does
not materially improve base error without worsening the combined task. Wall-
clock solver duration is removed from deterministic trajectory telemetry;
iteration count remains deterministic and host timing belongs in the existing
non-authoritative performance sidecar.

Governed Session `session-0c1145695c0d1fbd/001-0266397c9333` REVERTed the
third experiment on the first lateral screen. Candidate
`run-ef744027ad3cb5b6` stayed healthy but scored `39.265083` versus accepted
`101.467658`; stable recovery regressed from `1.402 s` to `5.853 s`, maximum
tilt rose from `0.3531 rad` to `0.5415 rad`, and directed path fell from
`87.5%` to `61.3%`. The exact Review is AVAILABLE. Studio
`studio-ac77cdffe89dc990` showed both subjects nearly identical at impact, the
accepted robot upright and stable-latched at `7.852 s`, and the candidate still
rolled and recovering at the same clock. The complete `1143/1143` replay had no
browser warning or error. This exhausts the 500 Hz local torque-residual route:
the teacher consumes the slew authority it needs. The next mechanism belongs
at the slower contact/landing-reference planning layer.
