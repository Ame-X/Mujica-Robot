# Solo12 phase-honest command research

## Question

Can the fixed, source-grounded `solo12-informed` Assembly produce efficient,
correctly signed stop, forward, reverse, lateral, and yaw motion with one
readable four-beat Controller?

## Authority

The locked `solo12-command-foundation` Judge is authoritative. Preserve every
passing gate and never regress the Objective's protected commanded planar/yaw
progress. Prefer lower protected severity before ordinary violation count,
aggregate severity, and score. A longer root path, more joint motion, or a
better-looking tracking-camera replay is not progress without improved signed
phase displacement.

## Fixed inputs

- Assembly geometry, joints, sensors, 1 kHz plant, joint limits, and 2.5 Nm
  actuator authority.
- Tasks, Scenarios, Objective, Benchmark cases, seeds, and Benchmark lock.
- Four-beat single-swing support schedule and readable analytic IK structure.
- Standing, collision, joint-margin, actuator, jerk, slew, slip, and impact
  gates.

## Bounded findings

- Cartesian longitudinal foot-path source refactors at 0.030–0.045 m and both
  sign conventions were rejected. Some reduced jerk, but none improved the
  protected forward/reverse behavior.
- Increasing lateral half-stroke from 0.0225 m to 0.025 m was the only retained
  scalar coordinate.
- A hip/knee candidate was initially kept by aggregate severity despite
  worsening commanded progress in all three tours. The protected-gate Judge
  upgrade correctly reclassified it as REVERT, and a governed follow-up
  restored the better-progress hip/knee values.
- The current locked result remains `FAIL` with 23 violations. Aggregate score
  is not a capability claim.

Do not widen an Objective tolerance, remove a case, increase actuator
authority, or change morphology merely to make a failing candidate pass.

## Exit and switch-back

Scalar coordinate tuning near the current controller is exhausted. The next
bounded lane must either redesign the controller around stance/contact-coupled
body propulsion or train a small policy under the same phase-protected locked
Judge. Continue behavior work only while each required axis retains correctly
signed response and safety headroom. Route to `design-reassessment` if
meaningfully different controller structures or bounded RL still cannot exceed
the physical-response floor without collision, joint-limit use, saturation, or
predominantly sliding root path.
