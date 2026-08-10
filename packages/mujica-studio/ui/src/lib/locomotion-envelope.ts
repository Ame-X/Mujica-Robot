import type { StudioRun } from "@/types";

export interface LocomotionSpeedPhase {
  index: number;
  missionPhase: string | null;
  missionIntent: string | null;
  atSeconds: number;
  endSeconds: number;
  commandedSpeedMps: number;
  meanDirectedSpeedMps: number | null;
  terminalDirectedSpeedMps: number | null;
  physicalSupportEvidenceAvailable: boolean;
  meanPhysicalSupportCount: number | null;
  airborneFraction: number | null;
  maximumAirborneDurationSeconds: number;
  diagonalSupportFraction: number | null;
}

export interface LocomotionTracePoint {
  timeSeconds: number;
  missionStage: string | null;
  regime: string | null;
  commandedSpeedMps: number;
  filteredSpeedMps: number | null;
  instantaneousDirectedSpeedMps: number;
  measuredDirectedSpeedMps: number;
  physicalSupportCount: number | null;
  physicalFootCount: number | null;
  airborne: boolean;
  disturbanceBraking: boolean;
}

export interface LocomotionSpeedTransition {
  fromPhaseIndex: number;
  toPhaseIndex: number;
  kind: "acceleration" | "deceleration";
  commandedSpeedChangeMps: number;
  measuredSpeedChangeMps: number;
  signedResponseMps: number;
}

export interface LocomotionEnvelopeGate {
  id:
    | "peak-speed"
    | "acceleration-count"
    | "deceleration-count"
    | "acceleration-gain"
    | "deceleration-reduction"
    | "running-airborne-phase-count"
    | "running-airborne-duration"
    | "braking-settling"
    | "stop-drift"
    | "stable-hold";
  label: string;
  value: number;
  threshold: number;
  passed: boolean;
  unit: "m/s" | "m" | "s" | "transitions" | "phases";
  comparison: "minimum" | "maximum";
}

export interface LocomotionEnvelopeAssessment {
  evidenceSource: "runtime-speed-envelope" | "unavailable";
  phases: LocomotionSpeedPhase[];
  trace: LocomotionTracePoint[];
  transitions: LocomotionSpeedTransition[];
  peakMeasuredSpeedMps: number;
  accelerationTransitionCount: number;
  decelerationTransitionCount: number;
  minimumAccelerationGainMps: number;
  minimumDecelerationReductionMps: number;
  peakSpeedAirbornePhaseCount: number;
  minimumPeakSpeedAirborneDurationSeconds: number;
  maximumBrakingSettlingTimeSeconds: number;
  maximumStopDriftM: number;
  finalStableStandingDwellSeconds: number;
  gates: LocomotionEnvelopeGate[];
}

function finite(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function metric(run: StudioRun, key: string, fallback = 0): number {
  return finite(run.metrics?.[key]) ?? fallback;
}

function phases(run: StudioRun): LocomotionSpeedPhase[] {
  if (!Array.isArray(run.metrics?.commandPhases)) return [];
  return run.metrics.commandPhases.flatMap((raw, position) => {
    if (!raw || typeof raw !== "object") return [];
    const phase = raw as Record<string, unknown>;
    const commandedSpeed = finite(phase.commandedPlanarSpeedMps);
    if (commandedSpeed === null) return [];
    return [{
      index: finite(phase.index) ?? position,
      missionPhase: typeof phase.missionPhase === "string" ? phase.missionPhase : null,
      missionIntent: typeof phase.missionIntent === "string" ? phase.missionIntent : null,
      atSeconds: finite(phase.atSeconds) ?? 0,
      endSeconds: finite(phase.endSeconds) ?? 0,
      commandedSpeedMps: commandedSpeed,
      meanDirectedSpeedMps: finite(phase.meanDirectedPlanarSpeedMps),
      terminalDirectedSpeedMps:
        finite(phase.terminalDirectedPlanarSpeedMps),
      physicalSupportEvidenceAvailable:
        phase.physicalSupportEvidenceAvailable === true,
      meanPhysicalSupportCount: finite(phase.meanPhysicalSupportCount),
      airborneFraction: finite(phase.airborneFraction),
      maximumAirborneDurationSeconds:
        finite(phase.maximumAirborneDurationSeconds) ?? 0,
      diagonalSupportFraction: finite(phase.diagonalSupportFraction),
    }];
  });
}

function planarVector(value: unknown): [number, number] | null {
  if (!Array.isArray(value)) return null;
  const x = finite(value[0]);
  const y = finite(value[1]);
  return x === null || y === null ? null : [x, y];
}

function unitDirection(value: [number, number] | null): [number, number] | null {
  if (!value) return null;
  const magnitude = Math.hypot(value[0], value[1]);
  return magnitude > 1e-9
    ? [value[0] / magnitude, value[1] / magnitude]
    : null;
}

function trace(run: StudioRun): LocomotionTracePoint[] {
  const instantaneous: Array<Omit<LocomotionTracePoint, "measuredDirectedSpeedMps">> = [];
  let lastDirection: [number, number] | null = null;
  for (const row of run.trajectory?.rows ?? []) {
    const timeSeconds = finite(row.time);
    const command = planarVector(row.motionCommand);
    const measured = planarVector(row.measuredMotion);
    if (timeSeconds === null || !command || !measured) continue;
    const telemetry = row.controllerTelemetry;
    const filtered = planarVector(telemetry?.filteredMotionCommand);
    const contactForce = Array.isArray(row.footContactForce)
      ? row.footContactForce.map(finite)
      : null;
    const physicalSupportCount = contactForce?.length
      && contactForce.every((value) => value !== null)
      ? contactForce.filter((value) => (value ?? 0) >= 1).length
      : null;
    const currentDirection = unitDirection(command) ?? unitDirection(filtered);
    if (currentDirection) lastDirection = currentDirection;
    const direction = currentDirection ?? lastDirection;
    const instantaneousDirectedSpeedMps = direction
      ? measured[0] * direction[0] + measured[1] * direction[1]
      : Math.hypot(measured[0], measured[1]);
    const filteredSpeedMps = filtered
      ? direction
        ? filtered[0] * direction[0] + filtered[1] * direction[1]
        : Math.hypot(filtered[0], filtered[1])
      : null;
    instantaneous.push({
      timeSeconds,
      missionStage: typeof row.missionStage === "string" ? row.missionStage : null,
      regime: typeof telemetry?.locomotionRegime === "string"
        ? telemetry.locomotionRegime
        : typeof telemetry?.mode === "string"
          ? telemetry.mode
          : null,
      commandedSpeedMps: Math.hypot(command[0], command[1]),
      filteredSpeedMps,
      instantaneousDirectedSpeedMps,
      physicalSupportCount,
      physicalFootCount: physicalSupportCount === null
        ? null
        : contactForce?.length ?? null,
      airborne: physicalSupportCount === 0,
      disturbanceBraking: telemetry?.disturbanceBraking === true,
    });
  }
  const smoothingSeconds = 0.2;
  let windowStart = 0;
  let windowSum = 0;
  return instantaneous.map((point, index) => {
    windowSum += point.instantaneousDirectedSpeedMps;
    while (
      windowStart < index
      && instantaneous[windowStart]!.timeSeconds
        < point.timeSeconds - smoothingSeconds
    ) {
      windowSum -= instantaneous[windowStart]!.instantaneousDirectedSpeedMps;
      windowStart += 1;
    }
    return {
      ...point,
      measuredDirectedSpeedMps: windowSum / (index - windowStart + 1),
    };
  });
}

function transitions(run: StudioRun): LocomotionSpeedTransition[] {
  if (!Array.isArray(run.metrics?.locomotionSpeedTransitions)) return [];
  return run.metrics.locomotionSpeedTransitions.flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];
    const transition = raw as Record<string, unknown>;
    const kind = transition.kind;
    const fromPhaseIndex = finite(transition.fromPhaseIndex);
    const toPhaseIndex = finite(transition.toPhaseIndex);
    const commandedChange = finite(transition.commandedSpeedChangeMps);
    const measuredChange = finite(transition.measuredSpeedChangeMps);
    const signedResponse = finite(transition.signedResponseMps);
    if (
      (kind !== "acceleration" && kind !== "deceleration")
      || fromPhaseIndex === null
      || toPhaseIndex === null
      || commandedChange === null
      || measuredChange === null
      || signedResponse === null
    ) {
      return [];
    }
    return [{
      fromPhaseIndex,
      toPhaseIndex,
      kind,
      commandedSpeedChangeMps: commandedChange,
      measuredSpeedChangeMps: measuredChange,
      signedResponseMps: signedResponse,
    }];
  });
}

function gates(
  run: StudioRun,
  values: Omit<
    LocomotionEnvelopeAssessment,
    "evidenceSource" | "phases" | "trace" | "transitions" | "gates"
  >,
): LocomotionEnvelopeGate[] {
  const objective = run.inputs?.objective?.gates ?? {};
  const definitions: Array<{
    id: LocomotionEnvelopeGate["id"];
    label: string;
    key: string;
    value: number;
    unit: LocomotionEnvelopeGate["unit"];
    comparison: LocomotionEnvelopeGate["comparison"];
  }> = [
    {
      id: "peak-speed",
      label: "Peak measured speed",
      key: "minimumLocomotionPeakSpeedMps",
      value: values.peakMeasuredSpeedMps,
      unit: "m/s",
      comparison: "minimum",
    },
    {
      id: "acceleration-count",
      label: "Acceleration transitions",
      key: "minimumAccelerationTransitionCount",
      value: values.accelerationTransitionCount,
      unit: "transitions",
      comparison: "minimum",
    },
    {
      id: "deceleration-count",
      label: "Deceleration transitions",
      key: "minimumDecelerationTransitionCount",
      value: values.decelerationTransitionCount,
      unit: "transitions",
      comparison: "minimum",
    },
    {
      id: "acceleration-gain",
      label: "Weakest acceleration gain",
      key: "minimumAccelerationTerminalDirectedSpeedGainMps",
      value: values.minimumAccelerationGainMps,
      unit: "m/s",
      comparison: "minimum",
    },
    {
      id: "deceleration-reduction",
      label: "Weakest deceleration reduction",
      key: "minimumDecelerationTerminalDirectedSpeedReductionMps",
      value: values.minimumDecelerationReductionMps,
      unit: "m/s",
      comparison: "minimum",
    },
    {
      id: "running-airborne-phase-count",
      label: "Peak-speed flight phases",
      key: "minimumRunningAirbornePhaseCount",
      value: values.peakSpeedAirbornePhaseCount,
      unit: "phases",
      comparison: "minimum",
    },
    {
      id: "running-airborne-duration",
      label: "Shortest peak-speed flight",
      key: "minimumRunningAirborneDurationSeconds",
      value: values.minimumPeakSpeedAirborneDurationSeconds,
      unit: "s",
      comparison: "minimum",
    },
    {
      id: "braking-settling",
      label: "Worst braking settle",
      key: "maximumPlanarBrakingSettlingTimeSeconds",
      value: values.maximumBrakingSettlingTimeSeconds,
      unit: "s",
      comparison: "maximum",
    },
    {
      id: "stop-drift",
      label: "Final stop drift",
      key: "maximumStopPlanarDriftM",
      value: values.maximumStopDriftM,
      unit: "m",
      comparison: "maximum",
    },
    {
      id: "stable-hold",
      label: "Stable standing hold",
      key: "minimumStableStandingDwellSeconds",
      value: values.finalStableStandingDwellSeconds,
      unit: "s",
      comparison: "minimum",
    },
  ];
  return definitions.flatMap((definition) => {
    const threshold = finite(objective[definition.key]);
    return threshold === null
      ? []
      : [{
        id: definition.id,
        label: definition.label,
        value: definition.value,
        threshold,
        passed: definition.comparison === "minimum"
          ? definition.value >= threshold
          : definition.value <= threshold,
        unit: definition.unit,
        comparison: definition.comparison,
      }];
  });
}

export function assessLocomotionEnvelope(run: StudioRun): LocomotionEnvelopeAssessment {
  const phaseEvidence = phases(run);
  const traceEvidence = trace(run);
  const transitionEvidence = transitions(run);
  const evidenceSource = transitionEvidence.length
    ? "runtime-speed-envelope"
    : "unavailable";
  const values = {
    peakMeasuredSpeedMps: metric(run, "maximumCommandedPhaseTerminalDirectedSpeedMps"),
    accelerationTransitionCount: metric(run, "accelerationTransitionCount"),
    decelerationTransitionCount: metric(run, "decelerationTransitionCount"),
    minimumAccelerationGainMps: metric(run, "minimumAccelerationTerminalDirectedSpeedGainMps"),
    minimumDecelerationReductionMps: metric(run, "minimumDecelerationTerminalDirectedSpeedReductionMps"),
    peakSpeedAirbornePhaseCount: metric(run, "peakSpeedAirbornePhaseCount"),
    minimumPeakSpeedAirborneDurationSeconds: metric(
      run,
      "minimumPeakSpeedPhaseMaximumAirborneDurationSeconds",
    ),
    maximumBrakingSettlingTimeSeconds: metric(
      run,
      "maximumPlanarBrakingSettlingTimeSeconds",
    ),
    maximumStopDriftM: metric(run, "maximumStopPlanarDriftM"),
    finalStableStandingDwellSeconds: metric(
      run,
      "finalStableStandingDwellSeconds",
    ),
  };
  return {
    evidenceSource,
    phases: phaseEvidence,
    trace: traceEvidence,
    transitions: transitionEvidence,
    ...values,
    gates: evidenceSource === "runtime-speed-envelope" ? gates(run, values) : [],
  };
}
