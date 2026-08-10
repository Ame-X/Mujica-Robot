# Phase-honest command evidence

Updated: 2026-07-28

## Outcome

Mujica distinguishes joint activity, path length, and actual commanded robot
motion. Every non-zero planar or yaw phase in a composite Task publishes a
signed world-frame response witness, every stop phase publishes drift, and the
Judge rejects standing, wrong-way motion, and cyclic thrashing even when an
aggregate score or net endpoint looks favorable. Studio makes the same evidence
legible to a human without relying on a tracking camera.

## Context

Human inspection of the accepted Solo12 command-tour pair contradicted its
zero-violation verdict. The baseline moved only about 0.021 m net in 20 seconds;
the candidate moved about 0.042 m net while accumulating about 1.18 m of path,
which is predominantly oscillation and slip. The Task commands only 0.06 to
0.10 m/s of planar speed, but the Objective permits 0.11 m/s planar error, so a
zero-velocity response can be classified as settled. Aggregate target
displacement also collapses forward, reverse, and lateral phases into one net
vector and cannot prove that each phase worked.

The completed `solo12-command-foundation` qualification is therefore suspended
pending re-evaluation under this stronger evidence contract. Immutable Runs
remain historical evidence; they are not rewritten.

## Scope

- Keep the compiled `solo12-informed` Assembly fixed while measuring the
  existing readable and command-crawl Controllers honestly.
- Add Runtime evidence for signed per-phase planar displacement, yaw rotation,
  path efficiency, cross-track displacement, and stop drift.
- Add typed Objective gates and gate-first diagnosis for those metrics.
- Tighten the Solo12 command Objective so no-motion is outside every active
  command tolerance.
- Add a fixed-world Studio trajectory and phase-response view.
- Re-run the existing A/B command tour and atomic cases before tuning.
- Do not train a Policy or change morphology merely to preserve the prior
  acceptance result.

## Development emphasis

`behavior-heavy` for the first requalification probe, because the Assembly
already exposes independent HAA/HFE/KFE actuation and the purpose of this slice
is to distinguish whether the existing Controller creates any signed response.
No behavior optimization budget is authorized until that probe is measured.

Exit to bounded Controller tuning only if every commanded axis produces a
correctly signed, non-trivial response without violating safety. Switch to
`design-reassessment` if one or more required axes remain absent or wrong-signed
across readable bounded controllers, or if progress requires collision,
joint-limit use, saturation, or predominantly sliding path length.

## Acceptance

- A synthetic zero-motion trajectory fails every active planar and yaw phase.
- Forward/reverse cancellation cannot hide a failed or wrong-signed phase.
- A long oscillatory path with little signed displacement exposes poor phase
  efficiency instead of earning locomotion credit.
- Stop phases separately expose planar and yaw drift.
- Objective validation rejects a transient tolerance that is not strictly
  smaller than the smallest commanded speed covered by the Objective's Tasks,
  or the locked project fixtures prove the equivalent constraint explicitly.
- Candidate, Diagnose, and Research Lab all use the same typed phase gates.
- Studio plots A/B root trajectories in one fixed world coordinate system and
  reports phase response without granting visual evidence promotion authority.
- Fresh immutable Runs and locked Judge output reclassify the current Solo12
  command foundation from measured evidence.
- Relevant Python and TypeScript tests, project validation, and the affected
  Runtime loop pass.

## Work

1. Add phase-level Runtime metrics and synthetic tests.
2. Add Objective schema, Judge gates, diagnosis, and contract tests.
3. Tighten the Solo12 command Objective.
4. Add Studio fixed-world trajectory and phase evidence.
5. Re-run A/B and atomic cases, then choose Controller tuning or design
   reassessment from the measured result.
6. Update durable design rules and qualification records.

## Findings and decisions

- Path length is activity evidence, not progress evidence.
- Aggregate endpoint displacement is insufficient for a multi-command Task.
- Velocity settling is non-discriminating when its tolerance equals or exceeds
  the commanded magnitude.
- Tracking cameras are useful for close inspection but hide small world
  translation; Studio needs an independent fixed-world witness.
- All requested axes have the correct response sign, so the first probe stayed
  behavior-heavy rather than blaming morphology without evidence.
- Lower jerk, slip, or aggregate score severity may not offset worse unresolved
  commanded progress. Those capability gates are protected in the Objective.
- Identical fixed-case evaluation is safe to cache only as verified bounded
  derived data with no promotion authority.
- Blind scalar tuning near the current controller is exhausted; the next lane
  must change controller structure or use bounded phase-protected RL.

## Progress log

- 2026-07-28: Opened after human inspection questioned whether either accepted
  replay moved. Direct trajectory analysis found about 0.021 m and 0.042 m net
  planar displacement over 20 seconds for Runs `run-1e30033d4420aedc` and
  `run-b21ed98d977bffe6`; the latter accumulated about 1.18 m of path.
- 2026-07-28: Added phase-local signed planar/yaw progress, planar path
  efficiency, cross-track motion, and stop drift to Runtime, typed Objective
  gates, Candidate/Diagnose/Research judgement, and synthetic regression tests.
  Tightened transient tolerances so zero motion cannot settle.
- 2026-07-28: Added fixed-world actual/target trajectory and phase response to
  Studio alongside the tracking-camera replay.
- 2026-07-28: Re-locked the complete eight-case suite. Formal diagnosis of the
  current controller is `FAIL`, aggregate score `101.42299185409489`, delta
  `+0.4711911902868309`, 23 violations, with `tour` the worst case.
- 2026-07-28: Research Lab V2 sessions `session-28b86370816cc3c8` and
  `session-d70db102d442da3c` rejected all six Cartesian longitudinal
  foot-path proposals. Legacy bounded research retained only lateral
  half-stroke `0.0225 -> 0.025`.
- 2026-07-28: Audited a false KEEP whose smoother motion worsened protected
  tour progress. Added protected-gate selection, reclassified it as REVERT,
  and used governed experiment `015-0a48d8c4fb5b` / Revision
  `quadruped-r-70d0288d9c95` to restore hip/knee values while retaining the
  lateral improvement.
- 2026-07-28: Added bounded fail-closed evaluation caching. The first complete
  Diagnose took about 91 seconds; the identical eight-case repeat had 8 hits,
  0 misses, identical result hashes, and effectively zero evaluation latency.
- 2026-07-28: Fixed built-in coordinate scheduling so a KEEP no longer restarts
  already attempted path/value pairs under the same program and lock.
- 2026-07-28: Final verification passed project validation, TypeScript
  typecheck, all 85 Python Runtime tests, the Studio production build, and the
  targeted Core/CLI Judge, cache, and scheduling regressions. The broader
  TypeScript fixture suite reported 89 passes and 21 failures: old
  Benchmarks/Hardware Bundles correctly rejected the new Harness source hash,
  one inventory assertion predates the added recovery-cage Assembly, and one
  Studio fixture expects a Work Order that the dirty project head no longer
  selects. These historical fixture migrations are recorded rather than
  weakening frozen identity checks in this slice.
