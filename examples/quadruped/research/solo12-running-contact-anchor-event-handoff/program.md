# Solo12 measured-contact anchor event handoff

Reconstruct diagnostic candidate `run-2feb604e7641c5de` from the exact seed
patch with SHA-256
`79d57f9c55cb466710ceb1284db6a54e53eec647d8000f1a668638114913b7b3`.
Install the audited Program-owned measured third-contact anchor without changing
the gait, recovery WBC, yaw allocator, torque/slew bounds, contact threshold,
entry/release rates, or ordinary behavior.

Fixed hold time is falsified. FL release at `150 ms`, `200 ms`, and `250 ms`
occurred with one, two, and three physically loaded feet respectively. The
first two settings regressed recovery; the third completed recovery but later
missed deceleration settling by `5 ms`. This one-shot Program discriminator
changes only the release condition:

- select the lowest gait-unplanned foot only after `20 ms` measured force above
  `1 N`;
- use a `15 mm` maximum downward target;
- retain it for at least `150 ms`;
- after that minimum, release at the first causal sample where the selected
  foot is again planned support and at least three feet are physically loaded;
- fail-safe release after `350 ms` if that event never arrives;
- execute at most once per Runtime recovery phase.

The WBC override remains ANDed with current measured contact. There is no
pre-contact or fabricated-contact authority, and every new selection, target,
override, and release-ready value is zero outside recovery. Publish minimum
hold progress, measured support count, selected-planned state, release-ready
state, and release reason alongside the existing contact-anchor telemetry.

The mechanism gate requires a measured-support event release rather than the
maximum timeout, complete recovery below `1.6 s` with no Mission timeout, both
peak-speed flight phases at least `15 ms`, deceleration planar settling at most
`1.5 s`, and no passing safety, path, transition, motion-quality, or regression
gate loss. Failure exhausts fixed-extension contact anchoring and routes away
from Policy Training. Success may authorize a later bounded continuous Policy
only around extension/rate; Program retains contact selection and release.

## Result — 2026-07-31

Session `session-22a8b34bc6e70af7`, experiment `001-58ab8d0176f0`, candidate
Run `run-5840a45071f28da6`: **REVERT** on the first lateral-impact screen.

The mechanism executed exactly as authored. FL was selected at `6.443 s`
after `20 ms` real load, remained physically loaded for all 246 active samples,
and released at `6.689 s` because FL was planned and measured support first
reached three feet. It did not hit the `350 ms` fail-safe. Maximum extension
was `15 mm`; all added authority was zero outside recovery.

The one-sample event was not safe support. The candidate timed out recovery,
reached `π rad` tilt, reversed commanded progress, and ended inverted at
`0.0419 m` base height with 21 failing gates. Studio
`studio-a6dc77fa267d7cff` played to `18.895 s` / frame `1129/1129` at 2×. It
showed the event candidate stop/reverse and finish legs-up while the prior
`250 ms / 20 mm` candidate remained upright and standing. The browser console
was clean.

This result does not yet falsify an event handoff because its release condition
violated the project's retained-contact rule: the third contact had zero
positive dwell. One final Program probe must require a predeclared continuous
three-contact dwell before release. Failure of that probe routes to a compliant
force/load representation rather than more duration or extension search.
