# Solo12 measured third-contact retention research

Reconstruct immutable candidate `run-2feb604e7641c5de` as the exact source
prior. Preserve its gait, flight transition, measured-contact recovery WBC,
yaw allocator, torque/slew limits, and ordinary behavior.

The analytic wrench series proved that diagonal two-contact geometry cannot
independently control `Fx/Fy/Mz` while protecting `Fz/Mx/My`. The prior is not
missing physical contact opportunity: during its two-second recovery window it
records 710 samples with at least three measured contacts and six continuous
three-contact intervals of `72–145 ms`. The mismatch is between measured
contact and the periodic plan. Several real third-foot contacts remain marked
as swing and disappear before they can provide a stable rank-three support
set.

This one-shot Program probe may retain exactly one such contact. During
explicit Runtime recovery, observe a foot that is physically loaded above the
existing `1 N` onset while the gait marks it unplanned. Require `20 ms`
continuous measured dwell before selecting it. The Program—not a Policy—owns
that discrete selection, choosing the lowest eligible foot deterministically.
Only after that witness may it:

- add the already measured foot to the WBC contact set;
- hold a bounded `20 mm` downward target with a `0.12 m/s` entry rate;
- retain it for at most `250 ms`, then release at `0.20 m/s`;
- execute at most once per recovery phase.

There is no pre-contact authority and no contact fabrication: if measured load
disappears, WBC override disappears on the same action step even while the
bounded foot target attempts to regain contact. Outside Runtime recovery every
new value is zero. Publish candidate dwell by foot, selected one-hot, measured
and overridden contact masks, target extension, current/maximum retained
three-contact dwell, and completion state.

The mechanism gate requires a retained measured three-contact interval longer
than the prior's `145 ms` maximum without a fall, self-collision, joint-limit,
flight, or ordinary-transition regression. Promotion still requires the full
locked primary suite and declared regressions. Failure to extend physical dwell
routes away from Policy learning; success only authorizes a later Policy to
refine continuous hold extension/duration around this Program-selected foot.

## Result — 2026-07-31

Session `session-9bae21214357faa1`, experiment
`001-46c5c1185a96`, candidate Run `run-808ae92d822c708d`: **REVERT**, but a
material mechanism witness.

The Program selected FL at `6.443 s`, only after `20 ms` of unplanned measured
load. FL then remained physically above the `1 N` threshold for the complete
`250 ms` hold while the WBC override disappeared immediately whenever measured
contact would have disappeared. The extension ramp reached its bounded
`20 mm`; all added authority was exactly zero outside recovery.

The declared simultaneous-rank mechanism did not pass: longest physical
three-or-more-foot contact was `117 ms`, below the prior's `145 ms`. The result
therefore does not authorize Policy Training under this Program. It did reveal
a different useful mechanism: retaining one causally measured stance anchor
changed the recovery trajectory even without creating a longer continuous
rank-three set.

Recovery improved from the immutable source prior's `2.490 s` to `1.584 s`,
the Mission timeout disappeared, maximum tilt was `0.259 rad`, signed progress
was `0.978`, lateral drift was `0.0159 m`, and cross-track was `0.0200 m`.
Both required `41–42 ms` peak-speed flight phases remained. The only newly
failing screen gate was deceleration planar settling at `1.505 s`, five
milliseconds beyond the `1.5 s` limit; candidate violation count fell from four
to three and protected failures from two to one.

The failed transition begins at `11.078 s`, long after the contact intervention
ended at `6.693 s`. Its timing moved because successful recovery advanced the
causal Mission by `317 ms` relative to the prior timeout path. This is a
contact-anchor/phase-handoff interaction, not continuing hidden authority.

Studio `studio-2f0afd859bce3c6b` was played end-to-end at 2×. The candidate
stayed upright through impact, visibly regained a stable but somewhat wider
stance at its `8.078 s` recovery latch, continued running, entered deceleration
without a visible discontinuity, and finished upright and standing. Browser
console inspection returned no warnings or errors.

Do not train the under-specified contact chooser. One bounded analytic bracket
follows with a shorter/lower measured-foot anchor, preserving Program-owned
selection and the exact zero-authority boundary. Its exit condition is zero
screen violations; otherwise this contact-anchor scalar family is exhausted.
