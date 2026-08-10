# Solo12 retained-support contact-anchor handoff

Reconstruct the exact source prior and Program-owned event handoff from
`solo12-running-contact-anchor-event-handoff`. Change only one semantic defect:
the previous Program released on the first three-contact sample even though a
momentary contact is only a witness, not retained support.

Keep the `20 ms` causal foot-selection dwell, FL selection rule, `15 mm`
maximum extension, `150 ms` minimum hold, `350 ms` fail-safe, current-contact
AND gate, planned-selected-foot requirement, all WBC/gait/torque/slew bounds,
and exact zero authority outside Runtime recovery. Require the release support
condition—selected foot planned and at least three feet physically loaded—to
hold continuously for `10 ms`. Reset its dwell immediately on any contact or
plan gap. Publish current/maximum release-support dwell and the required dwell.

The gate requires release by `measured-support-handoff`, an observed continuous
release dwell of at least `10 ms`, recovery below `1.6 s` without timeout, both
peak-speed flight phases at least `15 ms`, planar deceleration settling at most
`1.5 s`, and no passing gate or regression loss. Failure exhausts positional
contact anchoring and routes to a compliant force/load target. Success may
authorize a bounded continuous Policy only after Program-owned selection and
release remain frozen.

## Result — 2026-07-31

Session `session-cc33c030f7586099`, experiment `001-7d260f9638d8`, candidate
Run `run-a0d7f026b35a8ecc`: **REVERT** on the first locked lateral-impact
screen.

The Program selected FL at `6.443 s` after `20 ms` real load, retained it for
254 continuously measured samples, and released at `6.697 s` by
`measured-support-handoff` after exactly `10 ms` uninterrupted three-foot
support with FL planned. It did not use the fail-safe. Maximum extension was
`15 mm`, and all added authority was zero outside Runtime recovery.

Positive dwell improved the failure shape but not the capability. The robot
did not finish fully inverted, yet recovery still timed out, maximum tilt was
`1.533 rad`, final tilt remained `1.327 rad`, signed progress was `-0.134`, and
24 gates failed. Both physical-flight phases remained at `41 ms`, proving that
the running schedule itself was retained while impact recovery collapsed.

Complete Studio `studio-f576c33acd00e7c7` played to `18.895 s` / frame
`1131/1131` at 2× with a clean console. The candidate visibly stopped useful
forward motion and finished balanced awkwardly on its side/end with only two
physical contacts; the `250 ms / 20 mm` comparator remained upright on four
feet.

Positional contact anchoring is exhausted: fixed-time release, causal
three-contact release, and positive-dwell three-contact release all fail, and
small extension changes cause discontinuous whole-Mission outcomes. Do not
train a Policy on this interface. The next Program must express a bounded
compliant load/normal-force target or another physically conditioned support
quantity while keeping discrete contact selection and release in readable
code.
