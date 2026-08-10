# Project inception research

## Decision

Mujica treats prior-art research as Stage 0 of robot development. The Harness
does not begin a real robot at “optimize this assembly.” It first asks what
should be built, which existing designs have already paid down that uncertainty,
and what may legally and technically be reused.

This is a small operational gate, not a literature-review ceremony. Its output
is a checked-in source ledger, a short recommendation, and one architecture
route that the next design Plan can test.

## Entry and exit

Run a Prior Art Study before a new robot's first capability Plan or substantial
embodiment iteration. Start with the mission, operating environment, required
capabilities, hardware constraints, and the design question that outside work
could answer.

The study is complete when it has:

1. compared at least four materially different primary references;
2. inspected at least two promising repositories through temporary shallow
   clones and recorded their exact commits;
3. covered at least three explicit discovery questions, including reusable
   physical architecture, a mission-critical capability precedent, and
   asset/license boundaries;
4. separated evidence for hardware, CAD, electronics, software, simulation
   models, documentation, and trained artifacts;
5. recorded license evidence and unresolved boundaries for each useful asset;
6. stated a search stop condition, known unknowns, and refresh triggers;
7. chosen `adapt`, `fork`, `combine`, or `original` with a falsifiable reason;
8. produced a bounded design brief and named the human visual-review point.

The next Plan begins from that decision. It does not silently turn every
reference into a dependency.

## Executable project gate

`mujica.json` makes project intent explicit:

- `inception.kind = prior-art-study` names the checked-in study for a real
  robot-development project;
- `inception.kind = demo-fixture` names the fixture's narrow purpose and fixes
  its promotion gate to `prior-art-study-required`.

Core validates the study as a typed definition. It requires four distinct
primary references, two exact 40-character Git commits with inspected paths,
at least three question-led discovery tracks, and separate status for hardware,
CAD, electronics, software, simulation, trained weights, and documentation.
Every track must resolve to declared repository or supplemental primary
evidence. Selected sources and repository inspection records must resolve back
to the source ledger. `adapt`, `fork`, and `combine` must name selected sources.
Asset reuse may be authorized only when at least one confined attribution
record is present.

`mujica validate` runs this gate, while `project inspect` and Workspace project
listing expose `RESEARCH_COMPLETE` or `DEMO_FIXTURE_ONLY`. A demo fixture may
still compile and simulate because it is useful for testing the Harness, but
`project work` refuses to generate autonomous Development Work Orders until the
manifest points at a valid Prior Art Study. This is the enforcement point that
prevents an executable demo from silently becoming the design north star.

## Research protocol

Prefer primary sources in this order:

- the upstream repository and its license files;
- official build and model documentation;
- the architecture paper from its authors;
- manufacturer documentation for components and commercial robots.

Discovery pages, videos, and secondary summaries can suggest candidates but
cannot establish reuse rights or engineering facts. For each candidate, record:

- source URL, upstream commit, maintenance state, and inspected paths;
- the problem the design solves and the mission assumptions it embeds;
- degrees of freedom, actuation, sensing, packaging, and available physical
  evidence relevant to the project;
- which concrete assets exist rather than which assets the README promises;
- license and attribution evidence per asset layer;
- fit, customization surface, missing evidence, and rejection or selection
  reason.

Keep clones under a disposable directory outside the workspace. Do not commit
downloaded screenshots, papers, videos, generated renders, or repository
archives as research evidence. Stable links, commits, extracted engineering
facts, and our own text/JSON are the durable record.

Repository count is a guard against tunnel vision, not a definition of
coverage. Start from search tracks that can change the architecture decision:

- reusable embodiment and build evidence;
- the hardest mission capability and its demonstrated physical mechanism;
- simulation/model fidelity appropriate to the first Runtime;
- whole-system integration, safety, calibration, and maintenance;
- source, license, attribution, and redistribution boundaries.

Each track names its evidence. The study may stop broad discovery when every
mission-critical track has materially different primary evidence, the strongest
reuse candidates have exact source identities, and the remaining uncertainty
has become a named design probe rather than another vague search request.

## Refresh protocol

Stage 0 is historically immutable in intent but not eternally current. A
targeted refresh is required when a new capability depends on an unstudied
mechanism, repeated experiments expose a structural failure, the mission
changes, a selected license changes, or upstream evidence becomes stale.

The refresh appends sources or supplemental evidence, revisits the affected
discovery track and decision rationale, and preserves the prior result. It does
not restart broad research by default. If the new evidence changes `adapt`,
`fork`, `combine`, or `original`, open a new embodiment Plan and suspend
behavior-heavy work until the new baseline is qualified.

## Reuse routes

### Adapt

Choose `adapt` when an upstream physical architecture fits the mission but
Mujica should own a new parameterized Assembly and MuJoCo representation. Copy
only selected licensed assets, preserve notices and provenance, and document
every intentional departure from the upstream geometry or hardware envelope.

### Fork

Choose `fork` when the selected upstream source itself should remain the working
tree and its history is useful. Preserve history, upstream remote, license,
notices, and attribution. A GitHub fork is an implementation action after this
decision, not a substitute for the study.

### Combine

Choose `combine` when mechanical, simulation, and control references come from
different sources. Keep their licenses and source identities separate. In
particular, a permissively licensed simulation model may calibrate a twin
without granting rights to manufacture or redistribute the corresponding
commercial robot.

### Original

Choose `original` only after recording why the credible candidates fail the
mission, licensing, availability, safety, or customization requirements.
Original design still uses prior work as engineering evidence; it simply
copies no protected source assets.

## License boundary

“Public on GitHub” is not a license. A root repository license may not cover
submodules, linked cloud CAD, model subdirectories, meshes, photographs,
weights, or vendor files. The source ledger therefore records `verified`,
`partial`, `reference-only`, or `unknown` for each asset layer. Unknown assets
are not copied.

Before vendoring, add an attribution record that names the upstream URL and
commit, copied paths, applicable license, local destination, modifications,
and required notices. If that record cannot be made confidently, use the work
as reference only.

## Human checkpoint

After research and before baseline selection, generate the candidate designs
locally and ask a human to inspect the overall form, plausible force paths,
packaging, ground contact, and obvious recovery limitations. The Agent supplies
dimensions and evidence; the human may reject a form using ordinary physical
judgment. That rejection becomes a design hypothesis for a cheap probe, not an
invitation to hide the problem with more Training.

## Demo-fixture exception

A tutorial or Harness smoke project may declare itself a `demo-fixture` and
skip the full comparison. The declaration states its narrow purpose and must
not make a real capability claim. Before it becomes a development baseline,
receives substantial optimization budget, or informs hardware, it must complete
Stage 0 retroactively.

The first Mujica quadruped crossed this boundary: it was useful Harness
scaffolding, but repeated self-righting work exposed that no architecture had
ever been selected. Its retroactive study is recorded in
`examples/quadruped/prior-art-study.json` and `examples/quadruped/PRIOR_ART.md`.
