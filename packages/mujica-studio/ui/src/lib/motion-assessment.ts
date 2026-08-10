import type { StudioRun, TrajectoryRow } from "@/types";

const EPSILON = 1e-9;

export interface CommandPhaseEvidence {
  index: number;
  kind: "planar" | "yaw" | "combined" | "stop";
  atSeconds: number;
  endSeconds: number;
  durationSeconds: number;
  command: [number, number, number];
  actualPlanarDisplacement: [number, number];
  targetPlanarDisplacement: [number, number];
  planarProgress: number | null;
  planarPathLengthM: number;
  planarPathEfficiency: number | null;
  planarCrossTrackM: number | null;
  actualYawChangeRad: number;
  targetYawChangeRad: number;
  yawProgress: number | null;
  maximumPlanarExcursionM: number;
  maximumYawExcursionRad: number;
}

export interface CommandMotionAssessment {
  evidenceSource: "runtime-phase-metrics" | "studio-derived-legacy" | "unavailable";
  taskName: string;
  intent: string;
  phases: CommandPhaseEvidence[];
  planar: {
    targetDistanceM: number;
    signedDistanceM: number;
    rootPathM: number;
    directedPathFraction: number | null;
  };
  yaw: {
    targetRotationRad: number;
    signedRotationRad: number;
    progress: number | null;
  };
  uncommandedPlanarPathM: number;
  maximumStopPlanarExcursionM: number;
  maximumStopYawExcursionRad: number;
}

function finite(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function pair(value: unknown): [number, number] {
  return Array.isArray(value)
    ? [finite(value[0]), finite(value[1])]
    : [0, 0];
}

function command(value: unknown): [number, number, number] {
  if (Array.isArray(value)) {
    return [finite(value[0]), finite(value[1]), finite(value[2])];
  }
  if (!value || typeof value !== "object") return [0, 0, 0];
  const source = value as Record<string, unknown>;
  const linear = pair(source.linearVelocityMps);
  return [linear[0], linear[1], finite(source.yawRateRadPerSec)];
}

function phaseKind(value: [number, number, number]): CommandPhaseEvidence["kind"] {
  const planar = Math.hypot(value[0], value[1]) > EPSILON;
  const yaw = Math.abs(value[2]) > EPSILON;
  if (planar && yaw) return "combined";
  if (planar) return "planar";
  if (yaw) return "yaw";
  return "stop";
}

function yawFromRow(row: TrajectoryRow | undefined): number {
  const qpos = row?.qpos;
  if (!Array.isArray(qpos) || qpos.length < 7) return 0;
  const [w, x, y, z] = qpos.slice(3, 7).map(Number);
  return Math.atan2(2 * (w! * z! + x! * y!), 1 - 2 * (y! * y! + z! * z!));
}

function wrappedDelta(current: number, previous: number): number {
  let delta = current - previous;
  while (delta > Math.PI) delta -= 2 * Math.PI;
  while (delta < -Math.PI) delta += 2 * Math.PI;
  return delta;
}

function runtimePhases(run: StudioRun): CommandPhaseEvidence[] {
  if (!Array.isArray(run.metrics?.commandPhases)) return [];
  return run.metrics.commandPhases.flatMap((raw, position) => {
    if (!raw || typeof raw !== "object") return [];
    const phase = raw as Record<string, unknown>;
    const phaseCommand = command(phase.command);
    const targetPlanar = pair(phase.targetPlanarDisplacement);
    const actualPlanar = pair(phase.actualPlanarDisplacement);
    const planarProgress = phase.planarProgress == null ? null : finite(phase.planarProgress);
    const planarEfficiency = phase.planarPathEfficiency == null
      ? null
      : finite(phase.planarPathEfficiency);
    const crossTrack = phase.planarCrossTrackM == null
      ? null
      : finite(phase.planarCrossTrackM);
    return [{
      index: finite(phase.index, position),
      kind: phaseKind(phaseCommand),
      atSeconds: finite(phase.atSeconds),
      endSeconds: finite(phase.endSeconds),
      durationSeconds: finite(
        phase.durationSeconds,
        finite(phase.endSeconds) - finite(phase.atSeconds),
      ),
      command: phaseCommand,
      actualPlanarDisplacement: actualPlanar,
      targetPlanarDisplacement: targetPlanar,
      planarProgress,
      planarPathLengthM: finite(phase.planarPathLengthM),
      planarPathEfficiency: planarEfficiency,
      planarCrossTrackM: crossTrack,
      actualYawChangeRad: finite(phase.actualYawChangeRad),
      targetYawChangeRad: finite(phase.targetYawChangeRad),
      yawProgress: phase.yawProgress == null ? null : finite(phase.yawProgress),
      maximumPlanarExcursionM: finite(phase.maximumPlanarExcursionM),
      maximumYawExcursionRad: finite(phase.maximumYawExcursionRad),
    }];
  });
}

function taskSchedule(run: StudioRun): Array<{
  atSeconds: number;
  command: [number, number, number];
}> {
  const task = run.inputs?.task;
  if (!task) return [];
  if (Array.isArray(task.motionCommandSchedule)) {
    return task.motionCommandSchedule.flatMap((raw) => {
      if (!raw || typeof raw !== "object") return [];
      const segment = raw as Record<string, unknown>;
      return [{
        atSeconds: finite(segment.atSeconds),
        command: command(segment.command),
      }];
    });
  }
  if (task.motionCommand) {
    return [{ atSeconds: 0, command: command(task.motionCommand) }];
  }
  return [];
}

function derivedLegacyPhases(run: StudioRun): CommandPhaseEvidence[] {
  const schedule = taskSchedule(run);
  const rows = run.trajectory.rows;
  const task = run.inputs?.task;
  const controlHz = finite(task?.controlHz);
  const durationSeconds = finite(
    task?.durationSeconds,
    finite(rows.at(-1)?.time),
  );
  if (!schedule.length || !rows.length || controlHz <= 0 || durationSeconds <= 0) {
    return [];
  }

  return schedule.map((segment, index) => {
    const atSeconds = segment.atSeconds;
    const endSeconds = schedule[index + 1]?.atSeconds ?? durationSeconds;
    const atStep = Math.round(atSeconds * controlHz);
    const endStep = Math.round(endSeconds * controlHz);
    const indexedRows = rows.flatMap((row, rowIndex) => {
      const commandStep = finite(row.commandStep, finite(row.step) - 1);
      return commandStep >= atStep && commandStep < endStep
        ? [{ row, rowIndex }]
        : [];
    });
    const selectedRows = indexedRows.map((item) => item.row);
    const boundary = indexedRows[0]?.rowIndex
      ? rows[indexedRows[0]!.rowIndex - 1]
      : selectedRows[0];
    const positionRows = [boundary, ...selectedRows].flatMap((row) => (
      Array.isArray(row?.qpos) && row.qpos.length >= 2
        ? [[finite(row.qpos[0]), finite(row.qpos[1])] as [number, number]]
        : []
    ));
    const start = positionRows[0] ?? [0, 0];
    const finish = positionRows.at(-1) ?? start;
    const actualPlanar: [number, number] = [
      finish[0] - start[0],
      finish[1] - start[1],
    ];
    let pathLength = 0;
    let maximumPlanarExcursion = 0;
    for (let position = 1; position < positionRows.length; position += 1) {
      const previous = positionRows[position - 1]!;
      const current = positionRows[position]!;
      pathLength += Math.hypot(current[0] - previous[0], current[1] - previous[1]);
      maximumPlanarExcursion = Math.max(
        maximumPlanarExcursion,
        Math.hypot(current[0] - start[0], current[1] - start[1]),
      );
    }
    const yawRows = [boundary, ...selectedRows].map(yawFromRow);
    let actualYaw = 0;
    let maximumYawExcursion = 0;
    for (let position = 1; position < yawRows.length; position += 1) {
      actualYaw += wrappedDelta(yawRows[position]!, yawRows[position - 1]!);
      maximumYawExcursion = Math.max(maximumYawExcursion, Math.abs(actualYaw));
    }

    const phaseDuration = Math.max(0, endSeconds - atSeconds);
    const targetPlanar: [number, number] = [
      segment.command[0] * phaseDuration,
      segment.command[1] * phaseDuration,
    ];
    const targetPlanarNorm = Math.hypot(...targetPlanar);
    const targetYaw = segment.command[2] * phaseDuration;
    let planarProgress: number | null = null;
    let planarEfficiency: number | null = null;
    let crossTrack: number | null = null;
    if (targetPlanarNorm > EPSILON) {
      const direction: [number, number] = [
        targetPlanar[0] / targetPlanarNorm,
        targetPlanar[1] / targetPlanarNorm,
      ];
      const signed = actualPlanar[0] * direction[0] + actualPlanar[1] * direction[1];
      planarProgress = signed / targetPlanarNorm;
      planarEfficiency = Math.max(0, Math.min(1, signed / Math.max(pathLength, EPSILON)));
      crossTrack = Math.hypot(
        actualPlanar[0] - signed * direction[0],
        actualPlanar[1] - signed * direction[1],
      );
    }

    return {
      index,
      kind: phaseKind(segment.command),
      atSeconds,
      endSeconds,
      durationSeconds: phaseDuration,
      command: segment.command,
      actualPlanarDisplacement: actualPlanar,
      targetPlanarDisplacement: targetPlanar,
      planarProgress,
      planarPathLengthM: pathLength,
      planarPathEfficiency: planarEfficiency,
      planarCrossTrackM: crossTrack,
      actualYawChangeRad: actualYaw,
      targetYawChangeRad: targetYaw,
      yawProgress: Math.abs(targetYaw) > EPSILON ? actualYaw / targetYaw : null,
      maximumPlanarExcursionM: maximumPlanarExcursion,
      maximumYawExcursionRad: maximumYawExcursion,
    };
  });
}

function phaseIntent(phase: CommandPhaseEvidence): string {
  const [x, y, yaw] = phase.command;
  const duration = `${phase.durationSeconds.toFixed(2)}s`;
  if (phase.kind === "stop") return `stop · ${duration}`;
  const parts = [];
  if (phase.kind === "planar" || phase.kind === "combined") {
    parts.push(`planar [${x.toFixed(2)}, ${y.toFixed(2)}] m/s`);
  }
  if (phase.kind === "yaw" || phase.kind === "combined") {
    parts.push(`yaw ${yaw >= 0 ? "+" : ""}${yaw.toFixed(2)} rad/s`);
  }
  return `${parts.join(" + ")} · ${duration}`;
}

export function assessCommandMotion(run: StudioRun): CommandMotionAssessment {
  const authoritative = runtimePhases(run);
  const phases = authoritative.length ? authoritative : derivedLegacyPhases(run);
  const evidenceSource = authoritative.length
    ? "runtime-phase-metrics"
    : phases.length
      ? "studio-derived-legacy"
      : "unavailable";
  let planarTarget = 0;
  let planarSigned = 0;
  let planarPath = 0;
  let yawTarget = 0;
  let yawSigned = 0;
  let uncommandedPlanarPath = 0;
  let maximumStopPlanarExcursion = 0;
  let maximumStopYawExcursion = 0;
  for (const phase of phases) {
    const targetPlanar = Math.hypot(...phase.targetPlanarDisplacement);
    planarTarget += targetPlanar;
    if (targetPlanar > EPSILON && phase.planarProgress !== null) {
      planarSigned += phase.planarProgress * targetPlanar;
      planarPath += phase.planarPathLengthM;
    } else {
      uncommandedPlanarPath += phase.planarPathLengthM;
    }
    const targetYaw = Math.abs(phase.targetYawChangeRad);
    yawTarget += targetYaw;
    if (targetYaw > EPSILON) {
      yawSigned += phase.actualYawChangeRad * Math.sign(phase.targetYawChangeRad);
    }
    if (phase.kind === "stop") {
      maximumStopPlanarExcursion = Math.max(
        maximumStopPlanarExcursion,
        phase.maximumPlanarExcursionM,
      );
      maximumStopYawExcursion = Math.max(
        maximumStopYawExcursion,
        phase.maximumYawExcursionRad,
      );
    }
  }
  return {
    evidenceSource,
    taskName: String(run.inputs?.task?.name ?? run.inputs?.task?.id ?? "Motion task"),
    intent: phases.length ? phases.map(phaseIntent).join(" → ") : "No typed motion command found.",
    phases,
    planar: {
      targetDistanceM: planarTarget,
      signedDistanceM: planarSigned,
      rootPathM: planarPath,
      directedPathFraction: planarTarget > EPSILON
        ? Math.max(0, planarSigned) / Math.max(planarPath, EPSILON)
        : null,
    },
    yaw: {
      targetRotationRad: yawTarget,
      signedRotationRad: yawSigned,
      progress: yawTarget > EPSILON ? yawSigned / yawTarget : null,
    },
    uncommandedPlanarPathM: uncommandedPlanarPath,
    maximumStopPlanarExcursionM: maximumStopPlanarExcursion,
    maximumStopYawExcursionRad: maximumStopYawExcursion,
  };
}
