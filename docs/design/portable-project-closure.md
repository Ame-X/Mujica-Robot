# Portable project closure

Mujica robot source and Mujica execution artifacts have different storage
lifecycles, but a project must describe both to be portable. A project is
source-valid when its authored robot model and project contract compile. It is
runtime-ready only when every authority-bearing artifact required by the
selected project definitions is present and integrity-checked.

## Project-owned lock

Every `mujica.json` binds a checked-in Artifact lock. The lock names immutable
artifact directories by kind, id, confined project-relative path, and
`hashDirectory` content hash. An entry also declares how another checkout gets
the bytes:

- `repository`: the bounded artifact is shipped with the source checkout;
- `archive`: the artifact is a member of a named HTTPS archive whose byte size
  and SHA-256 are locked. The exact expanded file-byte total is locked too, so
  a small archive cannot expand without a finite project-owned bound.

The lock is not a history catalog. It contains the minimum authority artifacts
reachable from current authored references: frozen Policies used by Policy
Controllers or authority profiles, the selected Development Review, and its
selected Work Order. Runs, old Reviews, old Policies, generated Studio sites,
and training history stay outside the portable closure unless a current source
reference makes one necessary.

## Closure states

Closure inspection derives requirements from source and joins them to the
lock. Each requirement is one of:

- `present`: the directory exists and its locked hash matches;
- `recoverable`: the directory is absent but a locked archive can hydrate it;
- `missing`: a repository artifact is absent or no usable source exists;
- `integrity-failed`: bytes exist at the target path but differ from the lock;
- `undeclared`: authored source requires an artifact not named by the lock;
- `unreferenced`: the lock names bytes no current portable requirement uses.

`present` is the only runtime-ready state. `recoverable` is portable but must be
hydrated before execution. Missing, divergent, or undeclared authority state
always fails closed.

## Hydration boundary

Hydration is a materialization operation, not reproduction and not promotion.
It downloads only an HTTPS URL already frozen in the lock, verifies the archive
byte length and SHA-256, rejects absolute paths, parent traversal, devices, and
links, enforces the locked expanded byte length, and extracts into
`.mujica/tmp`. AppleDouble, Finder, and Python cache metadata are ignored.
Every requested artifact directory is then checked against its locked content
hash and atomically renamed into place.

Hydration never overwrites an existing directory. Matching existing bytes are
reused; divergent bytes require an explicit human decision outside the command.
The downloaded archive and staging directory are disposable derived data.

## Validation semantics

`mujica validate <project>` validates source: manifest and inception contract,
Assembly compilation, MuJoCo model loading, and Artifact-lock/reference
coverage. It reports whether the closure is already runtime-ready but does not
call missing recoverable bytes a source syntax failure.

`mujica validate <project> --runtime-ready` first requires every closure entry
to be present and hash-correct, then runs artifact-backed definition checks.
Commands that execute a Policy, inspect a current Review, export hardware, or
otherwise consume authority artifacts retain their existing fail-closed checks;
source validation never grants execution authority.

Studio verifies the frozen Policy independently from its producing Training
Run. When a portable checkout intentionally omits historical Training Runs,
Studio labels the Policy `VERIFIED-POLICY-ONLY` and leaves elapsed Training
evidence unavailable. A partially present lineage still fails closed; absent
history can never be mistaken for verified Training evidence.

## Fresh-checkout evidence

CI is the portability authority because a developer worktree may contain years
of ignored evidence. The smoke job begins from the Git checkout, installs Bun
and Python dependencies, runs repository/document/type/unit audits, validates
the source projects, requires the bootstrap fixture to be runtime-ready, and
executes its short MuJoCo episode. Local success without this clean boundary is
diagnostic only.
