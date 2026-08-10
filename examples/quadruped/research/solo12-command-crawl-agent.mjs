const request = JSON.parse(await new Response(Bun.stdin.stream()).text());
if (request.research?.id !== "solo12-command-crawl") {
  throw new Error(
    "This bounded researcher only accepts solo12-command-crawl",
  );
}

const tried = new Set(
  (Array.isArray(request.history) ? request.history : [])
    .map((entry) => entry?.proposal?.strategy)
    .filter((value) => typeof value === "string"),
);

const candidates = [
  {
    strategy: "couple-forward-amplitude-with-lower-cadence",
    desired: {
      "/config/hipAmplitudeRad": 0.13,
      "/config/frequencyHz": 0.9,
    },
    hypothesis:
      "A 0.13 rad forward amplitude previously reduced gate violations but regressed joint jerk. Reducing cadence to 0.9 Hz should retain the extra stance impulse while lowering target acceleration and impact frequency.",
    expectedEffect:
      "Recover the forward-progress improvement without losing the forward joint-jerk gate, and improve the weakest tour phase.",
  },
  {
    strategy: "couple-forward-amplitude-with-lower-clearance",
    desired: {
      "/config/hipAmplitudeRad": 0.13,
      "/config/frequencyHz": 1.0,
      "/config/kneeLiftRad": 0.24,
    },
    hypothesis:
      "The larger forward hip stroke may only violate jerk because the 0.26 rad knee swing compounds touchdown acceleration. A 0.24 rad knee lift should preserve horizontal impulse with a smoother swing.",
    expectedEffect:
      "Reduce joint jerk and foot impact while retaining the phase-progress gain from the larger forward amplitude.",
  },
  {
    strategy: "couple-forward-amplitude-with-lower-cadence-and-clearance",
    desired: {
      "/config/hipAmplitudeRad": 0.13,
      "/config/frequencyHz": 0.9,
      "/config/kneeLiftRad": 0.24,
    },
    hypothesis:
      "If cadence and swing clearance each remove only part of the jerk regression, combining both bounded reductions may preserve the extra horizontal authority inside the complete safety envelope.",
    expectedEffect:
      "Reduce gate count or normalized violation severity without regressing any already passing case gate.",
  },
  {
    strategy: "bisect-forward-amplitude-012-clearance-024",
    desired: {
      "/config/hipAmplitudeRad": 0.12,
      "/config/frequencyHz": 1.0,
      "/config/kneeLiftRad": 0.24,
    },
    hypothesis:
      "The 0.13 rad, 0.24 rad-clearance probe improved forward progress from 0.183 to 0.245 and tour progress from 0.065 to 0.084, but crossed the 6000 joint-jerk limit at 6609. A midpoint 0.12 rad hip stroke should retain part of that measured progress gain while returning below the locked jerk boundary.",
    expectedEffect:
      "Preserve every passing gate and reduce normalized violation severity through better forward and tour phase progress.",
  },
  {
    strategy: "bisect-forward-amplitude-012-clearance-025",
    desired: {
      "/config/hipAmplitudeRad": 0.12,
      "/config/frequencyHz": 1.0,
      "/config/kneeLiftRad": 0.25,
    },
    hypothesis:
      "If 0.24 rad clearance contributes to a harder swing transition, restoring half of the removed clearance at the 0.12 rad midpoint may improve contact timing without returning to the original horizontal under-response.",
    expectedEffect:
      "Remain below the forward jerk threshold while improving signed phase displacement and preserving foot-impact and slip gates.",
  },
  {
    strategy: "bisect-forward-amplitude-012-clearance-023",
    desired: {
      "/config/hipAmplitudeRad": 0.12,
      "/config/frequencyHz": 1.0,
      "/config/kneeLiftRad": 0.23,
    },
    hypothesis:
      "If the midpoint still narrowly exceeds the jerk boundary, a further 0.01 rad clearance reduction should lower touchdown acceleration without changing cadence or the proven lateral/yaw basis.",
    expectedEffect:
      "Trade a small amount of swing clearance for a gate-safe improvement in forward and tour progress.",
  },
  {
    strategy: "restore-protected-tour-progress-after-judge-upgrade",
    desired: {
      "/config/hipAmplitudeRad": 0.11,
      "/config/frequencyHz": 1.0,
      "/config/kneeLiftRad": 0.26,
    },
    hypothesis:
      "The previous Judge accepted 0.12 rad hip amplitude and 0.24 rad knee lift because secondary quality offset three regressions in the failing tour-progress gate. The upgraded protected-gate Judge makes task progress lexicographically prior, so restoring the pre-experiment longitudinal parameters should recover the stronger 6.1–6.8% tour floor.",
    expectedEffect:
      "Improve protected commanded-planar-progress severity in every tour while retaining all passing safety gates and the accepted 25 mm lateral stroke.",
  },
];

const current = request.currentController?.config ?? {};
const selected = candidates.find((candidate) => {
  if (tried.has(candidate.strategy)) return false;
  return Object.entries(candidate.desired).some(([path, value]) => {
    const key = path.slice("/config/".length);
    return current[key] !== value;
  });
});
if (!selected) {
  throw new Error("The bounded coupled longitudinal hypotheses are exhausted");
}

const values = Object.fromEntries(
  Object.entries(selected.desired).filter(([path, value]) => {
    const key = path.slice("/config/".length);
    return current[key] !== value;
  }),
);

process.stdout.write(
  JSON.stringify({
    strategy: selected.strategy,
    hypothesis: selected.hypothesis,
    expectedEffect: selected.expectedEffect,
    values,
  }),
);
