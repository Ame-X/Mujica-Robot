# Solo12 contact-feasible trajectory teacher

Create material locomotion on the fixed, source-qualified
`solo12-informed` plant. The locked atomic/tour command suite and the
disturbance-standing and readable-locomotion regressions retain authority.

Previous work established that the accepted legacy gait is active but not
locomotion-capable: a 0.240 m lateral command produces about 0.05 m of directed
motion while the root travels about 0.49 m in closed loops. Shared and
command-mixture residual PPO can improve small scalar outcomes but cannot
create a missing propulsive contact sequence. A contact-synchronized
quasi-static crawl also failed because every intended swing foot remained
loaded.

This Lab tests one new structural family before spending more RL budget:

1. Replace the four-beat crawl with a diagonal trot teacher. FL/RR share one
   phase and FR/RL the opposite phase.
2. During stance, both support feet sweep backward at the commanded body-twist
   velocity. During swing, both feet return with explicit vertical clearance.
3. Use the compiled Solo12 geometry, analytic IK, measured state, the existing
   bounded contact inverse-dynamics term, 2.5 Nm actuator limits, and the
   Runtime-owned 1 kHz estimator / 50 Hz planner / 500 Hz WBC schedule.
4. Explore only predeclared time/authority scales and one explicit foot-contact
   material hypothesis. Do not edit link geometry, mass, Tasks, Scenarios,
   Objectives, locks, evaluator, or actuator limits.
5. Judge absolute outcome before delta. The teacher is useful only if forward
   motion becomes materially visible and path-efficient without falling,
   colliding, saturating, or destroying push-standing behavior.

The first candidate established 0.370 m of signed motion with 94% path
efficiency but failed the touchdown-impact gate. A one-sided stance ramp then
preserved displacement while exposing a phase-boundary target discontinuity.
The remaining candidates keep the successful contact topology and use a C1
vertical envelope: the swing foot approaches a raised touchdown target with
zero endpoint slope, then smoothly loads during early stance. The second
candidate adds a longer load transfer, lower stiffness, and more damping.
Torque-rate limiting reduced control jerk without moving the impact peak,
localizing the remaining failure to the rigid foot/ground collision rather
than an actuator edge. The final co-design candidate gives the existing
spherical rubber foot an explicit 25 ms compliant-contact time constant while
leaving geometry, friction, mass, actuator authority, and the successful
controller unchanged. That candidate clears the primary suite but reveals that
the nominal 1 kHz "state estimator" is only a raw observation copy: injected
sensor noise raises action slew above the readable-locomotion gate. The last
candidate adds a deterministic 50 Hz low-pass estimate for continuous
kinematic channels while keeping commands and contact evidence exact. Failure
rejects this analytic CPG/contact family and routes the next experiment to a
physical sole redesign or an offline finite-horizon torque/footstep optimizer
rather than a faster gait or residual-authority escalation.

Return one JSON proposal containing kebab-case `strategy`, `hypothesis`, and
`expectedEffect`.
