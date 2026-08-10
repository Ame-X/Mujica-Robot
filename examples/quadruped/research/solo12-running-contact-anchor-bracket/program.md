# Solo12 measured-contact anchor bracket

Reconstruct immutable candidate `run-2feb604e7641c5de` from the exact frozen
`seed.patch` carried inside this Lab source closure, then install the
already-audited Program-owned measured third-contact
retention mechanism. Do not change the gait, recovery WBC, yaw allocator,
torque/slew bounds, contact threshold, `20 ms` causal selection dwell, entry or
release rate, or any ordinary behavior.

The seed patch SHA-256 is
`79d57f9c55cb466710ceb1284db6a54e53eec647d8000f1a668638114913b7b3`;
the Researcher verifies it before changing source.

The previous `250 ms` / `20 mm` probe selected FL after real unplanned load,
kept that foot physically loaded for the complete hold, reduced recovery from
`2.490 s` to `1.584 s`, removed the timeout, preserved both physical-flight
phases, and improved path evidence. It missed deceleration settling by only
`5 ms`. It did not extend simultaneous three-contact dwell, so this Lab tests
the contact-anchor and phase-handoff interpretation rather than claiming a
rank-three support mechanism.

Run at most this predeclared ordered bracket:

1. `200 ms` hold with at most `15 mm` downward target.
2. Only if the first candidate still has a locked violation, `150 ms` hold
   with at most `12.5 mm` downward target.

The Program deterministically owns the discrete foot choice. It may select the
lowest gait-unplanned foot only after measured force has exceeded `1 N` for
`20 ms`. WBC inclusion is ANDed with current measured contact, so the mechanism
has no pre-contact or fabricated-contact authority. It executes at most once
per Runtime recovery phase and every added target, override, and selection
value is zero outside recovery.

The dynamic mechanism gate for this bracket is all of:

- the selected foot remains physically loaded for the authored hold;
- recovery completes below `1.6 s` with no Mission timeout;
- both peak-speed flight phases remain at least `15 ms`;
- deceleration planar settling is at most `1.5 s`;
- no passing safety, transition, path, motion-quality, or regression gate is
  lost;
- telemetry proves zero added authority before measured selection and outside
  recovery.

Stop at the first zero-violation complete evaluation. A screened or complete
failure may advance only to the next authored point. If both points fail, this
contact-anchor scalar family is exhausted and no Policy Training is authorized
from it. A pass authorizes a separate decision about a bounded continuous
Policy around the Program-selected foot; it does not authorize a learned
contact chooser.

## Result — 2026-07-31

Two proposal-command CRASH Sessions first exposed missing Research source
closure: the original helper reached into excluded `research-runs/` and then
assumed the repository-relative virtualenv path. The Lab now carries and
hash-verifies the exact seed patch and uses sandbox-visible `python3` for its
source-only checks. Neither CRASH produced a candidate or behavior conclusion.

Session `session-061a8b32ec7f1439` then executed both authored points. Both
were **REVERTED** by the first locked lateral-impact screen:

- Experiment `001-28e26d55632e`, Run `run-49621ac43e17cd87`, held FL for
  exactly `200 ms` at `15 mm`. It later inverted, reached `π rad` body tilt,
  timed out recovery, ended at `0.0419 m` base height, and failed 27 gates.
- Experiment `002-57b04175e575`, Run `run-974980983c706507`, held FL for
  exactly `150 ms` at `12.5 mm`. It stayed upright, recovered without timeout
  in `1.742 s`, retained two `41–42 ms` flight phases, advanced with `0.978`
  signed progress, and ended in a four-foot stand. It still regressed pitch,
  recovery/settling, and stable-stand gates; maximum planar settling was
  `1.729 s`, so four violations remained.

For both candidates, selection occurred at `6.443 s` only after exactly
`20 ms` measured FL load. The selected foot remained physically loaded for
every active sample. WBC override and all added selection/extension authority
were zero outside Runtime recovery.

Complete Studio `studio-8e0e2bb88be0d1ac` played to `18.895 s` / frame
`1125/1125` at 2× with a clean browser console. It showed the 200 ms candidate
reverse and eventually finish inverted, while the 150 ms candidate oscillated
after impact but continued forward and finished upright on four feet. The
fixed-world plot exposed the first candidate's looping/reversal rather than
camera-relative apparent motion.

The response is not monotonic in fixed hold duration. At release, the 150 ms
candidate had only FL physically loaded, the 200 ms candidate had FL+RR, and
the previously useful 250 ms candidate had FL+RL+RR. The next mechanism is an
event-driven Program handoff after a minimum hold, selected-foot planned
support, and measured multi-foot support—not another hold/extension scalar or
Policy Training run.
