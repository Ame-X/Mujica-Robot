# Authority-scoped source identity

Status: completed

## Outcome

Mujica invalidates robot evidence only when source inside that evidence
authority changes. Judge locks, Training artifacts, Hardware Bundles, and
Studio projections carry separate source identities, so a project-governance
or presentation change cannot stop autonomous robot evaluation or require
unrelated hardware reauthorization.

## Context

The current Runtime already gives Studio its own renderer hash, but Benchmark
locks, Training, and Hardware Bundles still share one `harnessSourceHash`
covering all Runtime, Core, and CLI production files. Adding Design Experiment
Series routing changed no Solo12 dynamics, scoring, Controller execution, or
device protocol, yet the current TypeScript sweep produced `109` passes and
`18` failures because old locks and Bundles no longer matched the monolithic
hash. Batch relocking would restore a green tree while preserving the defect.

## Development emphasis

`balanced`. This is Harness infrastructure discovered while exercising the
completed locomotion capability. Preserve fail-closed authority and exact
behavior identity while reducing false invalidation.

Return to robot behavior work when the full regression passes and tests prove
that an unrelated governance/Studio mutation leaves Judge and deployment
identity unchanged. Escalate back to infrastructure if a behavior-affecting
mutation also leaves its corresponding identity unchanged.

## Scope

- Give Benchmark locks an evaluator/Judge source identity rather than the
  monolithic Harness hash.
- Give Training and Hardware execution distinct source identities.
- Keep exact Runtime, dependency, Assembly, Controller/Policy, Task, Scenario,
  Objective, and protocol inputs bound as before.
- Migrate current checked-in pre-alpha authority artifacts while preserving
  integrity verification for immutable versioned Hardware history.
- Preserve Studio's independent renderer identity.

## Acceptance

- A governance- or Studio-only source mutation does not change evaluator,
  Training, or deployment identity.
- A Judge-semantic mutation changes evaluator identity.
- A Training-runtime mutation changes Training identity.
- A hardware protocol/runtime mutation changes deployment identity.
- Benchmark locks and checked-in hardware authority migrate to the new typed
  identity.
- Full TypeScript and Python regressions pass.

## Work

1. Map current authority closures and select the smallest executable source
   witnesses.
2. Implement typed scoped hashes and replace monolithic consumers.
3. Migrate locks, Bundles, Capture Plans, and bound evidence.
4. Add positive and negative source-scope tests.
5. Run the complete project validation and regression suite.

## Findings and decisions

- Studio UI source is already outside `harnessSourceHash`; the immediate drift
  came from governance code sharing the CLI/Core closure with Judge and
  Hardware. Presentation isolation alone is therefore insufficient.
- Exact compiled/input hashes already bind most orchestration semantics.
  Scoped identities should cover executable authority code, not every parser,
  report, project-routing, or visualization file that helped produce it.
- Benchmark Lock version 2 now carries `evaluatorSourceHash`; Training carries
  `trainingSourceHash`; Hardware Bundle version 3 and Capture version 2 carry
  `deploymentSourceHash`.
- Source regions fail closed when markers are absent or malformed. New
  authority code should move into focused whole-file modules rather than
  expanding regions in the CLI monolith.
- Current Benchmark locks for both example projects, the two active Hardware
  Bundles, all seven Capture Plans, their protocol evidence, and the current
  Solo12 Development Review/Work Order were migrated.
- Python Runtime dispatch is operation-local, and shared quaternion geometry
  moved out of simulation into a focused module. Evaluation-only metrics no
  longer invalidate deployment Bundles through an incidental import.

## Progress log

- `2026-07-30`: source-scope regression proves unrelated files and
  presentation bytes do not change authority identity, while included files
  and Judge bytes do.
- `2026-07-30`: migrated Evaluator, Training, and Deployment execution paths
  away from the monolithic Harness identity.
- `2026-07-30`: TypeScript typecheck passed, TypeScript regression passed
  `129/129`, Python Runtime regression passed `110/110`, quadruped project
  validation passed with `23` Assemblies and `26` Benchmarks, and
  `git diff --check` passed.
