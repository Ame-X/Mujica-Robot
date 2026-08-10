# Authority-scoped source identity

Robot evidence is invalidated by the executable authority that can change its
claim, not by the whole Mujica repository.

Mujica has three independent authority source closures:

- `evaluatorSourceHash` binds MuJoCo simulation, Controller execution,
  Benchmark request construction, fixed-input locking, diagnostic gates, and
  Research selection.
- `trainingSourceHash` binds the Training Runtime, Training request
  construction, frozen Policy loading, and optional reflex demonstrations.
- `deploymentSourceHash` binds Hardware Bundle construction, the frozen Driver
  protocol, safety-supervised Capture, and the Runtime code used by Capture.

Studio renderer identity remains independent and is always derived evidence.
The legacy repository-wide `harnessSourceHash` remains only on authority
surfaces that have not yet been split, such as Calibration and Digital Twin
Audit. It must not be added to Benchmark, Training, or Hardware identities.

## Source closure contract

Each scoped identity is a content hash of:

1. complete files whose entire behavior belongs to that authority; and
2. explicitly delimited source regions when a legacy file contains several
   authority domains.

Changing bytes outside the declared closure does not change the identity.
Changing an included file or delimited region does. Missing or malformed
region markers fail closed.

The delimited regions are a transition mechanism for the current CLI
monolith. New authority logic should prefer a focused module that can be
hashed as a complete file.

Runtime dispatch must also respect these boundaries at import time. The Python
CLI imports the implementation for only the requested operation, and shared
quaternion geometry lives in `geometry.py`. Evaluation-only simulation metrics
therefore do not enter Hardware Capture merely because deployment needs a body
tilt helper; evaluator changes invalidate Evaluator identity without changing
Deployment identity.

## Evidence contract

- Benchmark Lock version 2 carries `evaluatorSourceHash`.
- Training run and Policy identity carry `trainingSourceHash`.
- Hardware Bundle version 3 and Hardware Capture version 2 carry
  `deploymentSourceHash`.
- Exact dependency locks, compiled Assembly identity, Controller or Policy
  identity, Task, Scenario, Objective, seed, Driver package, contracts, and
  protocol inputs remain separately bound.
- A broad Runtime source hash may be recorded as informational provenance, but
  it is not an authority key when the scoped identity already covers the
  executable closure.

Historical immutable Hardware Bundle and Capture formats remain
integrity-verifiable by their declared version. They do not authorize a new
Capture under the current deployment closure.

## Required regression

The source-identity tests must prove both directions:

- an unrelated file and bytes outside a delimited authority region leave the
  hash unchanged;
- an included file or bytes inside the authority region change the hash.

Full TypeScript and Python regressions must pass after a lock or deployment
format migration. Relocking alone is not evidence that the source boundary is
correct.
