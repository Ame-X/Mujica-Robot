# Solo12 state-dependent flight-transition research

The subject is the governed `solo12-running-analytic` Program on the
source-grounded `solo12-informed` Assembly. The primary Judge is the complete
four-case support-phase impact suite, and every retained candidate must
preserve launch, acceleration, in-motion recovery, resumed motion,
deceleration, final stop, and all declared regressions.

The source-wiring experiment proved that the declared
`flightDutyFactor = 0.42` is physically reachable: honoring it produced both
required nominal flight intervals. It also exposed a causal transition bug.
During the authoritative `recover` Mission stage the candidate still applied
up to `0.93` continuous flight authority, so the `0.42` contact schedule
reopened a double-swing window while the robot was rejecting the impact. The
nominal Judge measured `3.0 s` planar settling and `0.1034 m/s` terminal error
and correctly reverted the candidate.

A first state-gating attempt forced the entire continuous flight authority
to zero during disturbance, recovery, rearm, braking, and any nonzero stability
override. That experiment was also reverted. It changed more than contact
timing: the same authority scales launch extension, touchdown synchronization,
and other continuous trajectory state. It also turned the already continuous
stability multiplier into an abrupt binary gate, causing authority and duty
oscillation before the impact.

A second experiment constrained only the applied contact duty-factor floor,
but changed it immediately when Runtime disturbance/recovery booleans changed.
The candidate exactly matched the direct `0.42` source-wiring trajectory until
the impact, then jumped from `0.472` to `0.500` duty inside the current gait
cycle. It timed out recovery, relapsed twice, reached `0.752 rad` pitch, and
regressed 15 passing gates. The candidate and baseline were both upright at the
deadline, but the candidate retained large periodic velocity and yaw
oscillation. This proves a boolean state gate after impact is not a contact
transition.

A planned phase-boundary latch then produced byte-identical metrics. Telemetry
proved why: the impact request arrived at phase fraction `0.5028`, already
inside the authored boundary window, so the latch committed grounding on the
same `6.253 s` sample. A planned phase boundary is therefore not evidence that
the physical foot transition has completed.

The measured-touchdown latch was the first material improvement. It waited
until `6.325 s`, when a new measured contact onset produced two support feet,
before committing the grounded schedule. The nominal mission then recovered in
`1.524 s` with no timeout or relapse and scored `93.624`, compared with
`34.507` for the immediate and planned-boundary gates. The Judge still reverted
it because the resumed high-speed transition never settled: at `9.103 s` the
controller committed flight mode and dropped the applied duty floor from
`0.500` to `0.440` in one sample. That discontinuity was followed by
`0.423 m/s` overshoot, `3.0 s` planar settling, and `0.292 rad/s` terminal yaw
error.

This experiment must preserve the **measured-touchdown-latched contact mode**
and make only grounded-to-flight entry continuous. Preserve the accepted continuous
flight-authority equation, rate limits, stability multiplier, launch
extension, touchdown synchronization, and WBC state exactly. At ordinary
stable high-speed locomotion, request the configured `0.42` flight floor.
During disturbance, recovery, braking, low speed, or the bounded post-recovery
hold, request the accepted `0.50` grounded floor.

Flight entry may still commit near an alternating diagonal phase boundary with
the authored measured support count. Grounding must not commit on the request
sample. Start a pending interval, wait the authored minimum delay, then commit
only on a newly measured foot-contact onset with at least the authored number
of support feet. This allows the in-progress flight/contact trajectory to land
before changing its next contact schedule. A nonzero stability override may
delay entry into flight mode, but must not abruptly eject an already active
flight mode; the existing continuous authority already owns that correction.
After a flight-entry commit, slew the applied duty floor from its grounded
value toward the configured flight value at an authored bounded rate. A
grounding commit may still restore `0.50` immediately because its measured
touchdown condition proves the feet have physically entered support.

The first continuous-entry experiment used `0.16 /s`. It preserved both
protected flight witnesses, increased the shortest measured flight from
`0.001 s` to `0.016 s`, reduced overshoot from `0.423` to `0.189 m/s`, and
reduced terminal yaw error from `0.292` to `0.138 rad/s`. Studio showed no
frontend console warnings or errors and no gross posture failure at `9.725 s`.
The Judge still reverted it because resume-fast remained unsettled. Telemetry
shows the floor reached the full `0.42` at `9.60 s`, after which late yaw and
speed oscillation accumulated. The next bounded candidate must halve only the
flight-entry floor rate to `0.08 /s`, keeping the touchdown latch and every
other mechanism fixed.

The `0.08 /s` candidate was decisively reverted. It scored `62.389`, regressed
forward progress, efficiency, recovery relapse, jerk, slew, settling, and all
four protected capability gates, for sixteen violations against four in the
accepted run. A scalar entry rate therefore has a narrow phase-dependent
operating region and must not be tuned further as an isolated number. The next
mechanism should keep the successful measured-touchdown latch and use
state-qualified entry—measured tracking error, yaw, body tilt, and positive
dwell—to decide when a bounded continuous floor transition may advance.

This experiment implements that mechanism rather than another floor-rate
sweep. Keep a latent flight request separate from applied contact-flight
authority. While grounded, applied authority must converge to zero even if
speed alone requests running. Flight entry requires planar tracking error no
greater than `0.10 m/s`, yaw-rate error no greater than `0.15 rad/s`, body tilt
no greater than `0.08 rad`, and `0.05 s` of continuous eligibility after the
post-recovery hold. Commit only at the existing measured-support phase
boundary. Once committed, applied contact-flight authority may enter at
`1.25 /s` and must govern duty factor, launch extension, touchdown
synchronization, and every other flight-specific mechanism coherently.

If planar error grows from `0.10` to `0.18 m/s` or yaw error grows from `0.15`
to `0.35 rad/s`, smoothly fade applied flight authority from full to zero.
Do not binary-eject an active flight contact mode on ordinary tracking noise.
The measured-touchdown latch still owns grounding requests, and the existing
`8 /s` exit rate owns continuous authority withdrawal after a committed
grounding transition.

The instantaneous state-qualified candidate scored `106.617` and passed every
motion, recovery, settling, braking, stop, jerk, slew, and safety gate. It
completed recovery in `1.019 s`, settled resume-fast in `0.943 s`, reduced mean
jerk to `5175.6`, and reduced action slew to `7.586`. The Judge still reverted
it because neither peak-speed phase contained measured flight. Telemetry shows
that planar or yaw error crossed an instantaneous threshold on nearly every
gait half-cycle, repeatedly resetting the `0.05 s` dwell. A periodic gait
cannot be qualified by requiring stand-like instantaneous velocity at every
1 kHz sample.

The next experiment must preserve the coherent latent/applied authority split
and measured-touchdown latch, but qualify periodic tracking through a causal
first-order readiness filter with `0.10 s` time constant. Reset the filter to
the current measured error whenever entry context is inactive and the contact
mode is grounded, so command changes and recovery holds cannot inherit stale
readiness. Require filtered planar error no greater than `0.12 m/s`, filtered
yaw error no greater than `0.18 rad/s`, instantaneous body tilt no greater than
`0.08 rad`, and the same `0.05 s` positive dwell. Fade authority over filtered
planar error `0.12 → 0.22 m/s` and yaw error `0.18 → 0.40 rad/s`.

The filtered candidate retained the same fully passing motion and quality
profile, reduced the Judge violation count from four to three, and produced one
`10 ms` peak-speed flight witness. It still failed both protected running gates:
the first phase was shorter than the required `15 ms`, and resume-fast never
committed flight. At `8.605 s` readiness completed its dwell, but a normal
filtered yaw crest at `8.651 s` canceled the pending request before the next
support-phase boundary.

The next experiment must add entry hysteresis, not relax thresholds. Once the
filtered readiness dwell completes, latch an armed entry request until it
commits at the existing measured-support phase boundary. Clear the latch only
when task context becomes ineligible, instantaneous body tilt crosses the hard
entry limit, filtered planar error exceeds `0.22 m/s`, or filtered yaw error
exceeds `0.40 rad/s`. Ordinary motion within the entry-to-full-error hysteresis
band must not cancel an already qualified pending transition. Publish the armed
state in Controller telemetry.

The latched candidate produced both required peak-speed flight phases and
passed every non-flight gate. Resume-fast settled in `0.75 s`, recovery
completed without timeout or relapse, overshoot fell to `0.129 m/s`, and mean
jerk/slew remained below the accepted run. Its only remaining violation was
flight duration: the shortest phase reached `10 ms` against the locked `15 ms`
minimum. Violation severity fell from `1.804` to `0.448`, and protected
failures fell from two to one.

The next experiment must keep the entire state-qualified transition mechanism
fixed and reduce only the bounded configured `flightDutyFactor` from `0.42` to
its validated `0.40` lower bound. This is a contact-window change after
qualified entry, not a relaxation of the measured-flight gate. Reject it if
the additional diagonal swing overlap regresses any passing recovery, motion,
quality, or safety gate.

That candidate passed the nominal screen with both measured flight phases, then
collapsed in the loaded screen. The failure exposed a Benchmark defect rather
than a transferable Controller conclusion: every “support-phase” Scenario
applied its force at fixed `6.25 s`. The accepted `0.42` gait had measured
support at that instant, while the `0.40` candidate had zero supporting feet
and was physically airborne. Changing duty factor therefore changed the
disturbance phase even though the Case name claimed it was fixed.

Scenario v3 now begins observing at `6.24 s` and applies the force only after
at least two feet exceed `1 N`, summed positive support exceeds `10 N`, and
that conjunction remains true for `10 ms`. It fails closed after the bounded
window and records the exact force witness. The accepted Controller still
triggers at exactly `6.25 s` in all four Cases, so the corrected contract
preserves its original disturbance clock while requiring flight-producing
candidates to land before impact. The Benchmark has been relocked around those
inputs.

Repeat the unchanged `0.40` state-qualified candidate under this corrected
lock. This is not a retry of an evaluated physical hypothesis: the prior
loaded comparison applied a different contact-phase disturbance and is
invalid for the support-phase transfer claim. Do not change thresholds,
authority, WBC, or any other Controller mechanism while rerunning this
discriminator.

The corrected-lock rerun is now conclusive and was reverted. Session
`session-417caa2f0e7a7d78`, experiment `001-d29bbf72da12`, screened the
unchanged `0.40` candidate against the nominal lateral Case. Runtime delayed
the impact from the accepted `6.250 s` clock to `6.312 s`, when two feet had
held `28.129 N` of measured support for `10 ms`. The candidate nevertheless
scored only `40.311`, accumulated eighteen violations against four for the
accepted Controller, timed out recovery, and regressed progress, path
efficiency, cross-track, deceleration, pitch, settling, jerk, and Action slew.

The exact Run shows two separate causal defects. First, periodic yaw was
already unstable before the push, reaching roughly `0.22–0.27 rad/s`; the
disturbance did not create that error. Second, at the support-qualified trigger
the Controller requested grounding while two feet were already loaded, but
the measured-touchdown latch accepted only a *new* contact onset. Applied mode
therefore remained `flight` through most of the push and committed grounded
mode only at `6.425 s`, after a third-foot onset. Do not continue the duty
factor sweep. The next bounded mechanisms are flight-specific yaw
stabilization and a measured-support-qualified disturbance grounding takeover;
they must be isolated and screened separately.

Test the grounding takeover first because it is an unambiguous state-machine
defect at the authored disturbance boundary. Keep the complete `0.40`
state-qualified flight candidate, all yaw/heading gains, and every gait/WBC
parameter byte-identical. Maintain a causal dwell for the existing minimum
measured support count. When and only when Runtime says the disturbance is
active, a pending grounding request may commit after both the existing
`20 ms` request delay and `20 ms` of uninterrupted measured support, even if
no new contact onset occurs after the request. Outside disturbance, retain the
new-contact-onset touchdown latch exactly.

This experiment asks one question: does honoring already-established physical
support during a disturbance prevent the delayed flight-mode takeover? Publish
the measured support dwell in Controller telemetry. Reject the mechanism if it
loses either running witness or regresses any previously passing gate. If
pre-impact yaw still dominates after the earlier grounding commit, preserve
the REVERT and isolate flight-authority-scaled yaw damping in the next
experiment; do not combine it here.

The answer is no. Session `session-a37e23eabc954ca8`, experiment
`001-6cccbbed0ce5`, committed grounded mode at `6.335 s` instead of
`6.425 s`, with two supporting feet and `34 ms` of measured-support dwell.
That earlier switch made the nominal Case catastrophically worse: score
`-88.715`, twenty-six violations, `π rad` maximum tilt, `13.587 s` to a
nominal stable stand, only one short peak-speed flight witness, and a final
inverted pose. Studio `studio-e4ce2c9aa3d3c781` showed the candidate pitching
upright into an uncontrolled tumble near `14.3 s` and lying upside-down at
`18.913 s`; the browser console was clean.

Sustained support is therefore necessary evidence of load but not sufficient
evidence for a discrete contact-schedule change. The new-contact onset was
also an implicit phase synchronizer. Preserve this REVERT and restore the
new-onset-only touchdown latch. Do not replace it with a support-only bypass or
another arbitrary-time duty-floor switch.

Now isolate the pre-impact yaw defect. Keep the complete `0.40`
state-qualified candidate and restored measured-touchdown latch byte-identical.
Add only `0.30 s` of yaw-rate damping scaled by applied contact-flight
authority. The added term must be zero in grounded mode and must not alter
heading reference, duty factor, contact transitions, WBC, impact routes, or
actuator authority. Publish its authored gain in Controller telemetry and
bound it to `(0, 0.60] s`.

The direct flight-authority yaw gain was also reverted. Session
`session-bfb553b3593e914f`, experiment `001-c507537a43c2`, improved the
nominal candidate score from `40.311` to `69.454` and retained `0.770` signed
progress, but produced no qualifying running flight, timed out recovery, and
regressed fifteen gates. It did not actually reduce the fast-approach yaw
envelope: mean absolute yaw rose from `0.141` to `0.148 rad/s`, the maximum
rose from `0.407` to `0.470 rad/s`, and changed tangential foot placement
moved the measured-support trigger from `6.312 s` to `6.282 s`. Studio
`studio-1246cbb9f603cc1a` showed an upright terminal stand and no console
errors, but the locked Judge correctly rejected the missing flight and
transition quality.

The failure is architectural: `locomotion_yaw_rate_correction` feeds both
tangential stride geometry and the inverse-dynamics yaw target. A gain change
there cannot isolate yaw stabilization from the contact schedule. Preserve the
REVERT. The next experiment must keep foot targets and the existing yaw
trajectory correction byte-identical, and add the same bounded correction only
to the inverse-dynamics yaw command. Scale it by applied contact-flight
authority so ordinary grounded behavior is unchanged. This asks whether the
stance contact-force solve can supply a yaw moment without erasing the
airborne window.

The WBC-only route was materially better but still reverted. Session
`session-f02414bab9fe8652`, experiment `001-d51d3eab4673`, kept the robot
upright, preserved two measured flight phases with `32–36 ms` minimum/maximum
windows, reduced maximum fast-approach yaw from `0.407` to `0.390 rad/s`, and
kept the support trigger near the original clock at `6.301 s`. It also raised
signed progress from `0.353` to `0.649`. However `0.30 s` of WBC damping
overcorrected: lateral drift doubled to `0.334 m`, cross-track reached
`0.243 m`, stable recovery took `5.588 s`, and eighteen gates failed. Studio
`studio-4516419e1753769a` showed an upright terminal pose and no console
errors.

One bounded bracket is justified by the physical witness rather than by a
blind scalar sweep: the shortest flight window is `32 ms`, more than twice the
locked `15 ms` minimum. Halve only the isolated WBC gain from `0.30 s` to
`0.15 s`. Keep every other byte fixed. The hypothesis is that the flight window
will move toward `16 ms` while excess lateral moment and recovery cost fall.
If this bracket does not retain both flight phases without recovering the
passing motion gates, stop gain tuning and redesign the yaw-moment allocation
or train a bounded phase-aware residual.

The half-gain bracket failed decisively, so scalar gain tuning is exhausted.
Session `session-5d026b7eb28341ab`, experiment `001-ae3314fae8af`, candidate
Run `run-b09b87392ca542ab`, retained two fast-approach airborne intervals
(`50 ms` total, `34 ms` maximum) and triggered on the same FR/RL diagonal pair
as the `0.30 s` candidate. It nevertheless scored `-92.881`, regressed
twenty-four gates, reached `π rad` body tilt, retained only `0.248 m` of
cross-track authority, and ended inverted with just `7 ms` of stable-standing
dwell. The measured-support trigger moved only `3 ms`, from `6.301 s` to
`6.298 s`, while the contact pair remained unchanged. Full Studio
`studio-588a96719f61e7cd` showed comparable upright poses at impact, a
near-sideways candidate at the `8.399 s` recovery deadline, and an inverted
terminal pose; the browser console was empty.

Do not try another yaw gain. The current contact-force solve minimizes a single
unweighted residual containing linear force in newtons and angular moment in
newton-metres. Injecting a yaw target therefore lets the projected solve trade
planar force, roll/pitch moment, and yaw moment in a dimensionally ambiguous
way; the non-monotonic `0.30 s` versus `0.15 s` response is expected evidence
of that coupling, not evidence for an intermediate scalar.

The next structural experiment must keep the nominal WBC result and foot
trajectory byte-identical, then allocate an incremental yaw moment only in the
contact-force null space of net XYZ force and roll/pitch moment. Scale the
entire incremental force vector uniformly to satisfy the existing friction and
contact-force bounds, so projection cannot reintroduce forbidden wrench
components. Publish requested/applied yaw moment, allocation scale, active
contact set, net-force residual, and roll/pitch-moment residual. A candidate is
invalid if those protected residuals exceed numerical tolerance. Only after
this analytic allocator produces a stable, interpretable prior may a bounded
phase-aware residual tune its yaw-moment request or authority scale.

The first allocator implementation is an invalid mechanism probe, not evidence
against the null-space hypothesis. Session `session-68b0c38a8f0664c2`,
experiment `001-1e73a00948dc`, candidate Run `run-3969b035b0dcc7f8`, left up
to `5.46e-3 N` of protected net-force residual and `2.20e-3 Nm` of protected
roll/pitch residual because a normal-equation pseudoinverse was ill-conditioned
under the rank-deficient two-contact geometry. It moved the push trigger to
`6.279 s`, scored `-104.999`, and ended inverted. Preserve the REVERT, but do
not visually review or tune from this invalid allocator.

Construct the null-space basis directly from the full SVD of the protected
wrench map, using a scale-aware machine-epsilon rank threshold. Project the yaw
row through that explicit basis, and fail the Controller if the final protected
infinity-norm residual exceeds `1e-9`. This is a numerical contract repair; all
physical parameters and the `0.30 s`, `2 N/contact` bounds stay fixed.

The repaired SVD allocator is a valid and promising REVERT. Session
`session-b2326e7d6d6246eb`, experiment `001-6f6fa8a51167`, candidate Run
`run-7f749b5a34d79ace`, held protected residuals to `2.60e-18 N` and
`8.67e-19 Nm`, survived upright, reached `0.854` signed progress, retained
`41 ms` peak-speed flight, and finished at `0.018 rad` tilt and `0.238 m`
height. It reduced the earlier WBC-only drift from `0.334 m` to `0.194 m`.
It still reverted with eleven violations: recovery took `2.909 s`, the Mission
recovery phase timed out, maximum command-phase cross-track reached `0.114 m`,
and no second peak-speed Mission phase regained measured flight. Full Studio
`studio-2091d64ce5244d9a` showed a level, upright robot at the `8.395 s`
recovery deadline and at the terminal frame; the browser console was empty.

The recovery failure is now velocity/contact-estimation limited rather than a
gross posture failure. At `7.0 s` the candidate was upright at `0.056 rad`,
but still carried `-0.282 m/s` lateral velocity and `0.649 rad/s` yaw while
three feet measured support. The existing recovery WBC nevertheless used the
planned diagonal pair because its measured-contact route is restricted to the
backward-impact prior; the lateral Scenario never satisfies that route.

Keep the SVD allocator and all of its physical bounds fixed. Enable the
existing debounced measured-contact WBC route for every explicit
`missionRecoveryActive` interval, not only backward impacts. Do not change its
`0.02` blend, `1.5 N` onset, two-foot minimum, `20 ms` debounce, `250 ms`
minimum-active interval, `0.08 rad` exit tilt, `2 rad/s` exit rate, or
`250 ms` entry ramp. Publish the route as `any-mission-recovery-v1`. This is a
route correction for an already bounded mechanism, not a gain experiment.

Mission-wide routing is the strongest candidate so far but remains a REVERT.
Session `session-c6b50bf9131378db`, experiment `001-978663da2e5d`, candidate
Run `run-2feb604e7641c5de`, reduced the Judge failure set from eleven to three,
raised signed progress to `0.947`, cut lateral drift to `0.0366 m` and
cross-track to `0.0315 m`, and restored qualifying `41 ms` flight in both
peak-speed Mission phases. It finished at `0.0089 rad` tilt with passing
tracking, overshoot, jerk, Action slew, braking, and stop evidence. It still
took `2.490 s` to enter the complete recovery target, timed out the `2 s`
recovery phase, and reached `1.903 s` maximum planar settling. Full Studio
`studio-147acd6e93e60b74` showed an upright terminal stand and no console
errors.

The remaining recovery delay is caused by a second route defect. At `7.0 s`
the measured-contact WBC latched off because local tilt was `0.046 rad` and
angular rate was below its loose `2 rad/s` exit bound. The Runtime's complete
`recoveryTargetSatisfied` fact was still false: measured lateral velocity was
`-0.286 m/s` and yaw rate was `0.616 rad/s`. Planned-contact WBC then resumed,
and the complete target was not re-entered until `8.885 s`.

Keep every physical parameter fixed. Require
`runtime_state["recoveryTargetSatisfied"] >= 0.5` in addition to the existing
minimum-active, tilt, and angular-rate conditions before latching the
measured-contact WBC off. The Runtime fact is already outside the Policy ABI
and is the exact Task-authored recovery contract, so this closes the
Controller/Task semantic gap without weakening the Judge. Publish the route as
`any-recovery-until-target-v1`.

That combined latch was reverted. Session `session-b0e3f580aa33c203`,
experiment `001-febf2b94e00d`, candidate Run `run-3b54c98c121c5f79`, kept
drift to `0.009 m` and retained both flight phases, but increased recovery to
`3.285 s`, maximum tilt to `0.466 rad`, and mean joint jerk to `7534 rad/s³`.
Seven gates failed. Studio `studio-3182da77139801f8` completed with an upright
terminal pose and an empty console, but the locked Judge correctly rejected
the increased transient severity.

The negative result isolates another architectural coupling: one
`capture_active` latch simultaneously chooses measured versus planned contacts
and enables the `0.02` recovery inverse-dynamics blend. Extending measured
contacts until the complete target causes contact-set churn; accepting the
original local exit disables model-based recovery entirely because the nominal
recovery blend is zero.

Restore the proven local measured-contact exit exactly. Decouple only the
blend route: during an explicit recovery Mission, retain the existing `0.02`
inverse-dynamics blend after measured contacts latch off, while the force solve
returns to planned contacts. Outside recovery, restore the nominal zero blend.
Keep the `250 ms` ramp, every threshold, and all authority fixed. Publish this
route as `measured-contact-then-planned-recovery-v1`.

The decoupled-blend route also reverted. Session
`session-d80c430ebbb36dd6`, experiment `001-5fda0d6109a3`, candidate Run
`run-f9ab2ee67f4402d8`, survived upright with `0.934` signed progress and low
drift, but recovery remained `2.417 s`, only one peak-speed phase retained
flight, maximum planar/yaw settling reached `3 s`, and eleven gates failed.
Studio `studio-f6e8460cab2c76d6` completed with an upright terminal pose and an
empty console. Preserve the REVERT. Keeping planned-contact WBC alive after the
local latch does not settle the remaining lateral/yaw transient.

Return to the three-failure mission-wide measured-contact candidate exactly.
Its `250 ms` smootherstep entry ramp is longer than the `100 ms` external push:
at `6.500 s`, `102 ms` into recovery, less than half of the unchanged `0.02`
maximum recovery blend is available. Shorten only the entry ramp to `100 ms`,
matching the disturbance duration. Keep the maximum blend, contact thresholds,
debounce, local exit latch, SVD allocator, Tasks, Scenarios, Objective, and
actuator authority fixed. This is one timing-scale correction, not a sweep.

The matched-duration ramp was catastrophically reverted. Session
`session-8d0cf93f2be835c6`, experiment `001-2dccacbbac3b`, candidate Run
`run-5288149491764c63`, retained the pre-impact flight witnesses but scored
`-98.152`, regressed twenty-seven gates, reached `π rad` tilt, and ended
inverted. Full Studio `studio-55fe9b04e491a404` confirmed the inverted terminal
pose; the browser console was empty.

Stop all recovery blend, ramp, latch-duration, and yaw-gain scalar tuning. The
three-failure Run `run-2feb604e7641c5de` remains the current research best:
survival and terminal stand pass, signed progress is `0.947`, drift is
`0.0366 m`, cross-track is `0.0315 m`, and both peak-speed Mission phases
contain `41 ms` flight. Its only locked failures are `2.490 s` recovery,
one recovery timeout, and `1.903 s` planar settling.

The next research program must treat recovery as its own contact-wrench
allocation problem. Reuse the explicit SVD/null-space machinery, but author a
bounded recovery residual over measured contact state that separately controls
planar impulse rejection, yaw moment, and roll/pitch protection. It must expose
requested/applied recovery wrench and protected residuals, and should be
trained or searched only after the analytic projection passes deterministic
unit probes. Do not continue this Program with another scalar.

Publish requested and applied duty floors, requested/applied mode, pending
transition and elapsed time, contact-onset count, phase-boundary distance,
measured support count, switch count, and remaining rearm time in Controller
telemetry, together with the authored entry slew rate. Studio and Agents must
be able to distinguish “grounding requested”
from “grounding physically committed.” The only new parameters are
post-recovery hold, phase-boundary window, minimum measured support count, and
ground-commit delay, flight-entry duty-floor rate, and flight-specific yaw
damping. Bound them to `[0, 2] s`, `(0, 0.10]` cycle, `[1, 4]` feet,
`[0, 0.25] s`, `(0, 1.0] /s`, and `(0, 0.60] s`.

Keep the launch shape, touchdown synchronization, WBC, impact routes,
estimator, gains, actuator limits, Tasks, Scenarios, Objective, Benchmark, and
evaluator unchanged. The only new authored parameter is the post-recovery
flight rearm interval; it must remain within `[0, 2] s`.

The nominal lateral case is the first reject-only screen. It must produce both
authored high-speed flight witnesses at the required duration without
regressing any previously passing gate or any protected failing capability.
Loaded, slippery, and diagonal-gap cases then test transfer. Screening has no
promotion authority; only the complete primary and regression Judge may KEEP.

If the measured touchdown latch preserves recovery but still loses flight or
transition quality, preserve the immutable REVERT and use its exact telemetry
to design state-qualified flight-entry hysteresis rather than sweeping another
fixed rate. Do not compensate by weakening gates, increasing actuator
authority, or changing the physical running definition.

Return one JSON proposal containing kebab-case `strategy`, `hypothesis`, and
`expectedEffect`, or `null` after
Return `null`. This Program is exhausted by non-CRASH evidence; start a new
Program for phase-aware recovery-wrench allocation.
