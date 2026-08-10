# Solo12 yaw-protected planar recovery research

Reconstruct immutable candidate `run-2feb604e7641c5de` exactly inside the
isolated workspace. It is the strongest known prior with two qualifying
physical-flight phases, `0.947 m` signed progress, `0.0366 m` lateral drift,
and only three locked failures. It is not accepted project source and must not
be promoted merely to seed this experiment.

The previous joint recovery-wrench Program proved that a direct phase-aware
contact wrench can clear the recovery timeout and physical-running gates. Run
`run-6cbb57e9145463e4` recovered in `1.434 s`, retained two `38–39 ms` flight
phases, and reduced the candidate to one failure. It was correctly reverted
because deceleration settling regressed to `1.737 s`.

That implementation changed the prior yaw path and assumed `Fx/Fy/Mz` were
independently controllable under every measured support set. Two-contact
telemetry disproved the assumption: requested yaw moment peaked at only
`0.00208 Nm`, while joint least-squares projection produced `0.268 Nm`.
Protected `Fz/Mx/My` remained numerical zero, so this was task-axis crosstalk,
not numerical leakage.

This Program makes one structural correction:

- preserve the prior contact-nullspace yaw allocator and its WBC composition
  byte-for-byte;
- during causal Runtime recovery only, intersect planned contacts with
  measured contacts and request bounded `Fx/Fy` from world-frame velocity
  error;
- allocate that planar request in the exact SVD null space of
  `Fz/Mx/My/Mz`, so the new layer cannot change vertical force, roll moment,
  pitch moment, or yaw moment;
- accept that two diagonal contacts expose only a rank-one planar subspace,
  project onto the physically attainable direction, and publish rank plus
  requested/applied/projection-error vectors instead of fabricating authority;
- uniformly scale the incremental contact vector against existing contact
  force, friction, and `0.75 N` per-contact incremental bounds;
- add the resulting joint torque after the unchanged prior action composition
  but before its existing actuator torque and slew limits.

Before Runtime execution, deterministic four-contact and diagonal-two-contact
probes must establish full rank and rank one respectively, with
`Fz/Mx/My/Mz` residual below `1e-9` in both cases. Runtime telemetry must retain
the same bound.

KEEP requires all accepted passing gates plus both peak-speed flight phases.
The target is zero primary violations: recovery below `1.6 s`, no timeout,
and every enforced planar transition at or below `1.5 s`. If the rank-aware
projection cannot satisfy that contract, preserve the REVERT and begin a new
Program around contact-sequence planning or a bounded phase-local residual;
do not tune this Program's scalar limits.

## Result

Session `session-c69a5484c496dfc0`, experiment `001-a8e5afebcb4f`, candidate
Run `run-1804d312adf3bcc0` was reverted. The allocator satisfied its numerical
contract: maximum `Fz/Mx/My/Mz` residual was `2.76e-16`. Runtime also exposed
the authored contact-rank boundary honestly: `1,180` samples had rank one,
only `170` had rank two, and requested planar components up to `0.910 N` left
projection error up to `1.002 N`.

The physically attainable correction was insufficient. Recovery took
`1.910 s`, the Mission recovery phase timed out, maximum enforced planar
settling reached `3.0 s`, and four gates failed. The candidate nevertheless
remained upright, advanced `1.038 m`, limited drift/cross-track to
`0.0223/0.0276 m`, and retained two measured flight phases with a `25 ms`
minimum witness. Judge severity increased from `1.804` to `3.310` and the
locked screen correctly stopped after the nominal lateral Case.

Full Studio `studio-a6aba4755c99cae3` was played to `18.895 s` at `2×` with
an empty browser console. At the `8.395 s` recovery deadline the candidate was
upright and moving, not fallen; it also ended upright. Machine and visual
evidence agree that the deficit is command-relative settling under insufficient
two-contact planar authority.

This Program is exhausted. Do not increase its force ceiling: a larger request
cannot create a missing task-space dimension. The next bounded mechanism must
either acquire a third measured support contact before applying a yaw-protected
planar wrench, or intentionally permit bounded yaw coupling only inside the
Runtime recovery phase while proving exact zero delta in ordinary gait. A
localized learned residual is eligible only if it owns that contact/coupling
choice explicitly.
