# Research Lab V2

## Purpose

Research Lab V2 is Mujica's canonical autonomous experiment protocol. It generalizes the V1 Controller Research and Training Research loops from bounded numeric coordinate search to bounded source research while preserving the stronger robot-development guarantees already present in Mujica.

The architecture has three authorities:

1. The human-authored `program.md` defines research intent, simplicity preferences, and operating instructions.
2. The Researcher may change only an explicit project-relative source closure in an isolated project workspace.
3. The Judge is fixed by Benchmark locks and Mujica Runtime/Harness identity. It alone decides KEEP, REVERT, or CRASH.

This is the transferable structure of `autoresearch`. Mujica does not copy its single mutable file, destructive Git reset loop, untracked-only memory, or single unconstrained scalar because complete robot development has compiled hardware, Controller contracts, frozen Policies, hard capability gates, and Revision lineage.

## Canonical project shape

```text
research/
  <lab-id>/
    research.json
    program.md

research-runs/
  <lab-id>/
    sessions/
      <session-id>/
        manifest.json
        results.tsv
        experiments/
          <experiment-id>/
            proposal.json
            patch.diff
            before-source-hashes.json
            after-source-hashes.json
            execution.json
            evaluation.json
            verdict.json
            review.json
            manifest.json
```

Large content-addressed Simulation Runs, Training Runs, Policies, and Revisions remain in their existing top-level artifact stores. Experiment evidence references those immutable identities rather than duplicating model weights and trajectories.

## Lab contract

A V2 Lab declares:

- identity and human research program;
- an execution lane: `controller`, `policy`, or `development`;
- one primary locked Benchmark and optional locked regression Benchmarks;
- optional locked, gating, reject-only screening cases;
- exact editable files or directory closures;
- forbidden dependency and Judge surfaces;
- experiment count, training transition budget, and wall-clock ceiling;
- minimum same-tier score improvement;
- promotion target.

An editable path ending in `/**` owns that directory recursively. Other entries own one exact file. Paths are confined to the robot project. Symlinks are never followed. Mujica snapshots the project source before invoking the Researcher and rejects any changed, added, or deleted path outside the declared closure.

The Agent command receives a version-4 JSON request on stdin and runs with the
isolated robot folder as its working directory. It edits files directly and
returns only proposal metadata:

```json
{
  "strategy": "bounded-residual-actor",
  "hypothesis": "A smaller residual actor can smooth the upright prior without replacing its support logic.",
  "expectedEffect": "Reduce body motion and action jerk while retaining every upright gate."
}
```

The request includes `proposalContract`, a machine-readable description of the
required fields, exact id pattern, exhaustion form, and additional-property
rule. This makes formatting errors diagnosable before the Researcher replies.
The source diff, not a claimed list in the proposal, is authoritative.

An optional `researchBrief` carries a verified Human Observation handoff. Its
full evidence context, Brief id/hash, and closed authority boundary are frozen
into the Session and Experiment manifests. The Researcher may use it to
prioritize a hypothesis, but it does not widen the editable closure, budgets,
regressions, or promotion authority. A Brief whose Lab, program, or primary
Benchmark lock changed is stale and cannot execute. See [Human-guided Research
Briefs](human-guided-research-briefs.md).

After a KEEP/REVERT decision is locked, Mujica selects one deterministic
shared primary-case witness and persists both accepted and exact candidate
Simulation Runs before destroying the isolated workspace. A candidate rejected
by partial screening receives the same bounded capture attempt for one
evaluated gate case. That Review is explicitly
`non-promoting-screening`: it preserves the failure for diagnosis but cannot
claim that the complete primary or regression suites ran. Capture re-executes
only the selected case inside the Lab wall-clock deadline, verifies the locked
result plus imported Run manifest and behavior-artifact hashes, and fails
closed to an `UNAVAILABLE` Review if identity cannot be proven.

The resulting Research Review preserves Judge and Brief lineage for
post-experiment human inspection. It is never part of selection authority; a
capture error is recorded without changing the verdict. See
[Human-reviewed Research Outcomes](human-reviewed-research-outcomes.md).

## Execution lanes

### Controller

The staged Controller and Assembly are compiled and evaluated directly. A KEEP may publish a Robot Revision containing the accepted source closure and locked evaluation.

### Policy

The staged Trainer, model, Training definition, and optional policy wrapper are executed first. Training produces an immutable content-addressed Policy Artifact. The Judge then evaluates a temporary Controller that references that frozen Policy; evaluation cannot update weights or normalizers.

Every candidate Training Run and Policy is published even on REVERT. A KEEP atomically advances the declared source files and policy Controller, then publishes a Policy Revision. It does not become the whole-robot head unless a separate complete robot comparison justifies a Robot Revision.

Before a Policy Lab starts, Mujica resolves its executable baseline against the
Lab's current training Assembly. A frozen Policy is a valid `policy-head` only
when its execution, Observation, and Action identities still match. A stale
Policy must never fail later inside Python or be presented as an executable
Work Order lane. When the Lab declares a compatible Program
`referenceController`, Mujica records `reference-controller-retrain`, starts
the comparison from that Program, and trains a fresh candidate. Without that
explicit fallback the Lab fails closed before training. The resolution mode,
requested Policy, executable Controller, and compatibility issues are visible
in `research inspect`, the immutable Session manifest, Development Work
Orders, and Studio.

### Development

The staged Development Candidate may coordinate Assembly, Component, Observation/Action contract, Controller, Trainer, and Policy changes, but its `candidate.json` declaration and Lab editable closure must both authorize the diff. The normal Candidate compiler and semantic verifier judge the staged robot. Only a KEEP may publish the new Robot Revision.

The compiler/verifier and the Lab Judge have different authority. The former
proves that the declared morphology, ABI, source closure, Benchmark lock, and
evaluation hashes are the ones actually tested. The latter makes the
lexicographic KEEP/REVERT decision against the current accepted state of that
Lab branch. Publication must not rerun the legacy all-gates-feasible Candidate
selector as a second Judge: coupled robot development often needs several
immutable, monotonically improving revisions before the branch reaches the
North Star.

A Development Lab KEEP is therefore branch-level acceptance, not a claim that
the complete robot is ready. Its Robot Revision records `kind:
research-lab-development`, the parent Revision, Lab/Experiment identity,
before/after violation counts, selection reason, exact changed files, semantic
contract changes, and the complete source closure. The executable Development
Review and Charter remain the whole-robot acceptance authority.

## Isolation and transactions

Each experiment receives a disposable copy of the robot project. Generated caches and prior mutable experiment directories are excluded; immutable Policies needed by the current Controller are included. Agent edits and all candidate execution happen in that copy.

A Researcher must not depend on an undeclared path outside that copied project
to construct its proposal. When an immutable but non-promoted diagnostic
candidate seeds a later Lab, the seed must be copied into checked-in Lab source
and its expected content hash bound by the human program and verified before
use. Reaching back into `research-runs/` or assuming the original repository's
virtualenv/layout is not a reproducible source closure. A future typed
read-only-input declaration should make this copy-and-hash boundary native to
the Lab manifest rather than leaving it to each Researcher.

Before promotion, Mujica verifies that every original editable source still matches the experiment's before hash. It then stages accepted files and imported immutable artifacts, verifies their hashes, and atomically swaps the mutable pointers. A failed promotion restores the previous source bytes. REVERT and CRASH never copy candidate source into the project.

This mechanism is deliberately independent of Git. Git remains useful human history, while Research Experiment identities and transactions remain valid for robot folders embedded in any workspace.

## Judge and budget

Robot selection is lexicographic:

1. Never regress a previously passing enforced gate.
2. Never exceed the Objective's allowed severity regression on a named,
   still-failing protected capability gate.
3. Prefer lower protected-gate severity.
4. Prefer fewer enforced gate violations.
5. At equal count, prefer lower normalized violation severity.
6. At equal feasibility, require the declared minimum score improvement.
7. Record sample, compute, model, component, and complexity costs in the score
   and evidence.

Protected gates are intentionally narrow. They prevent a candidate from buying
smoothness or score by weakening the unresolved north-star behavior; they do
not turn every diagnostic metric into an immovable constraint. The Objective
and locked Benchmark own this declaration, not the Researcher.

Policy training uses fixed environment transitions as its primary comparable sample budget. A wall-clock ceiling prevents runaway experiments and records platform-specific efficiency without pretending heterogeneous computers are identical. Runtime, Harness, dependencies, Trainer source, contracts, seed, budget, and model bytes remain part of Policy identity.

Training reward is diagnostic. Only frozen-policy evaluation on locked Benchmarks governs promotion.

Repeated locked-case execution may reuse Mujica's bounded derived evaluation
cache. Cache identity includes the exact Runtime/Harness/dependency source,
compiled model and execution contracts, candidate Controller or Policy,
Task/Scenario/Objective, and seed. Readers verify exact key material and result
bytes and fail closed on corruption. A cache hit changes only evaluation
latency; it cannot publish evidence, decide KEEP, or become a Revision.

### Reject-only screening

A Controller or Policy Lab may name a non-empty subset of gating cases from its
primary locked Benchmark:

```json
{
  "screening": {
    "cases": ["stand", "forward", "tour"],
    "policy": "reject-on-gate-regression"
  }
}
```

The staged candidate runs those cases in declared order. After each case,
Mujica compares the accumulated evidence with the matching accepted and
locked-baseline cases using the normal passing-gate and protected-severity
regression rules. The first gate reason writes immutable screening evidence,
records the configured cases, evaluated prefix, and stopping case, returns
`screened-revert`, skips later screening cases plus the rest of the primary
suite and all regression suites. It may capture one exact, explicitly
non-promoting Review witness from the evaluated prefix, but cannot label that
witness as a whole-suite Review.

A screening pass means only “not falsified cheaply.” It has no KEEP or
promotion authority, so Mujica immediately continues to the complete primary
Judge and all declared regressions. Candidate case results are reusable through
the deterministic evaluation cache. Unknown or non-gating cases fail project
validation, and Development Candidate Labs cannot use partial screening because
their coupled semantic verifier already owns the complete proposed robot.

A Lab targeting an already-declared protected capability may instead choose
`reject-on-gate-regression-or-protected-failure`. It preserves the same
relative no-regression rule and additionally rejects the evaluated prefix while
any protected gate remains absolutely failing. Use it when a partial
improvement is scientifically useful but cannot justify spending the complete
primary and regression budget. The immutable screening result still records
the reduced violation count and severity; it simply cannot masquerade as
readiness for promotion evaluation.

## Agent topology

Mujica defines Researcher, Integrator, and Judge authorities, not a required number of AI processes. One Agent may work sequentially, or multiple Agents may exchange immutable artifacts. The important separation is:

- a Researcher cannot edit the Judge;
- an Integrator cannot mutate frozen Policy weights;
- the Judge cannot silently train or repair the candidate.

This keeps the development loop reproducible while allowing future multi-Agent research organizations to evolve entirely through `program.md` and external orchestration.

## Compatibility

V1 `research/*.research.json` and `training-research/*.training-research.json` remain executable during migration and retain their historical ledgers. New Labs use `research/<id>/research.json`. They do not rewrite or reinterpret completed V1 Experiments or Revisions.
