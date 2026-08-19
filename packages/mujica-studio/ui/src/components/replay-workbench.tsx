import * as React from "react";
import {
  Activity,
  Check,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  Gauge,
  Pause,
  Play,
  Route,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Slider } from "@/components/ui/slider";
import { LiveScene } from "@/components/live-scene";
import { assessLocomotionEnvelope } from "@/lib/locomotion-envelope";
import { assessCommandMotion } from "@/lib/motion-assessment";
import { nextPlaybackStep } from "@/lib/playback";
import { useReplayScene } from "@/lib/replay-scene";
import {
  squareWorldBounds,
  targetWorldTrajectory,
  worldTrajectory,
  type WorldPoint,
} from "@/lib/world-motion";
import type {
  ControllerTelemetry,
  MappedReplayFrame,
  ReplaySide,
  StudioReplay,
  StudioRun,
  StudioReplaySelection,
  TrajectoryRow,
} from "@/types";

const FRAME_DIGITS = 6;
const EPSILON_SECONDS = 1e-9;
const TIMELINE_NOISE_EVENT_TYPES = new Set([
  "controller.mode-changed",
  "episode.completed",
  "episode.reset",
  "motion-command.changed",
  "robot.recovery-target-entered",
  "robot.recovery-target-exited",
]);

function framePath(replay: StudioReplay, frame: number): string {
  if (!replay.frameBase) throw new Error(`Replay '${replay.id}' has no legacy frame base`);
  return `${replay.frameBase}/${String(frame).padStart(FRAME_DIGITS, "0")}.png`;
}

function timesFor(run: StudioRun, replay: StudioReplay | null): number[] {
  if (replay?.frameTimes?.length) return replay.frameTimes.map(Number);
  return run.trajectory.rows.map((row) => Number(row.time ?? 0));
}

function atOrBefore(times: number[], time: number): number {
  let found = 0;
  for (let index = 0; index < times.length; index += 1) {
    if (Number(times[index]) <= time + EPSILON_SECONDS) found = index;
    else break;
  }
  return found;
}

function mappedFrame(side: ReplaySide, time: number): MappedReplayFrame {
  const frameTimes = timesFor(side.run, side.replay);
  const frameIndex = frameTimes.length ? atOrBefore(frameTimes, time) : 0;
  const rowTimes = side.run.trajectory.rows.map((row) => Number(row.time ?? 0));
  const rowIndex = rowTimes.length ? atOrBefore(rowTimes, time) : 0;
  return {
    frameIndex,
    frameTime: frameTimes[frameIndex] ?? Number(side.run.trajectory.rows[rowIndex]?.time ?? 0),
    rowIndex,
    row: side.run.trajectory.rows[rowIndex] ?? null,
  };
}

function vector(value: unknown): string {
  return Array.isArray(value)
    ? value.map((item) => Number(item).toFixed(3)).join(", ")
    : "—";
}

function peak(value: unknown): number | null {
  return Array.isArray(value)
    ? Math.max(0, ...value.map((item) => Math.abs(Number(item))))
    : null;
}

function numberMetric(run: StudioRun, key: string): number | null {
  const value = Number(run.metrics?.[key]);
  return Number.isFinite(value) ? value : null;
}

interface CommandPhase {
  index?: number;
  kind?: string;
  command?: number[];
  actualPlanarDisplacement?: number[];
  targetPlanarDisplacement?: number[];
  planarProgress?: number | null;
  planarPathEfficiency?: number | null;
  actualYawChangeRad?: number;
  targetYawChangeRad?: number;
  yawProgress?: number | null;
}

function commandPhases(run: StudioRun): CommandPhase[] {
  return assessCommandMotion(run).phases;
}

function planarMagnitude(value: unknown): number | null {
  if (!Array.isArray(value)) return null;
  const x = Number(value[0]);
  const y = Number(value[1]);
  return Number.isFinite(x) && Number.isFinite(y) ? Math.hypot(x, y) : null;
}

export function phaseGateState(run: StudioRun): {
  label: string;
  variant: "success" | "destructive" | "warning";
  failures: string[];
} {
  const assessment = assessCommandMotion(run);
  if (assessment.evidenceSource === "unavailable") {
    return {
      label: "Legacy aggregate evidence",
      variant: "warning",
      failures: [],
    };
  }
  if (assessment.evidenceSource === "studio-derived-legacy") {
    return {
      label: "Legacy trajectory reconstruction",
      variant: "warning",
      failures: [],
    };
  }
  const gates = run.inputs?.objective?.gates ?? {};
  const failures: string[] = [];
  const lower = (metric: string, gate: string, label: string): void => {
    const value = numberMetric(run, metric);
    const threshold = Number(gates[gate]);
    if (value !== null && Number.isFinite(threshold) && value < threshold) {
      failures.push(label);
    }
  };
  const upper = (metric: string, gate: string, label: string): void => {
    const value = numberMetric(run, metric);
    const threshold = Number(gates[gate]);
    if (value !== null && Number.isFinite(threshold) && value > threshold) {
      failures.push(label);
    }
  };
  if ((numberMetric(run, "commandedPlanarPhaseCount") ?? 0) > 0) {
    lower("minimumCommandedPlanarProgress", "minimumCommandedPlanarProgress", "planar progress");
    lower("minimumCommandedPlanarPathEfficiency", "minimumCommandedPlanarPathEfficiency", "path efficiency");
    upper("maximumCommandedPlanarCrossTrackM", "maximumCommandedPlanarCrossTrackM", "cross-track");
  }
  if ((numberMetric(run, "commandedYawPhaseCount") ?? 0) > 0) {
    lower("minimumCommandedYawProgress", "minimumCommandedYawProgress", "yaw progress");
  }
  if ((numberMetric(run, "stopPhaseCount") ?? 0) > 0) {
    upper("maximumStopPlanarDriftM", "maximumStopPlanarDriftM", "stop drift");
    upper("maximumStopYawDriftRad", "maximumStopYawDriftRad", "stop yaw drift");
  }
  const outcomeFailures = runOutcomeFailures(run);
  if (outcomeFailures.length) {
    return {
      label: failures.length
        ? `${outcomeFailures[0]} · ${failures.length} command-phase failure${failures.length === 1 ? "" : "s"}`
        : `${outcomeFailures[0]} · phase metrics local-only`,
      variant: "destructive",
      failures: [...outcomeFailures, ...failures],
    };
  }
  return failures.length
    ? {
      label: `${failures.length} phase gate${failures.length === 1 ? "" : "s"} failed`,
      variant: "destructive",
      failures,
    }
    : {
      label: "Phase gates meet thresholds",
      variant: "success",
      failures: [],
    };
}

function stabilityKind(run: StudioRun): string | null {
  const declared = run.metrics?.stabilityEvaluationKind;
  if (typeof declared === "string") return declared;
  return run.metrics?.selfRightingTask ? "self-righting" : null;
}

function stabilityLabel(run: StudioRun, row: TrajectoryRow | null): string {
  if (row?.recoveryStableLatched) return "Stable latched";
  if (row?.recoveryTargetSatisfied) return "Target holding";
  const achieved = Boolean(run.metrics?.stabilityTargetAchieved)
    || Number(run.metrics?.selfRightingSuccess) === 1;
  if (!achieved) return "Not stable";
  return run.metrics?.recoveryTriggered ? "Recovered" : "Stable throughout";
}

const recoveryGateLabels: Record<string, string> = {
  height: "height",
  tilt: "body tilt",
  linearSpeed: "linear speed",
  angularSpeed: "angular speed",
  planarTracking: "planar tracking",
  yawTracking: "yaw tracking",
};

function weakestRecoveryGate(row: TrajectoryRow | null): string {
  const components = row?.recoveryTargetProgressComponents;
  if (!components) return "not recorded";
  const candidates = Object.entries(components)
    .filter(([name, value]) => (
      name !== "combined"
      && name !== "measurementWindow"
      && Number.isFinite(Number(value))
    ))
    .map(([name, value]) => [name, Number(value)] as const)
    .sort((left, right) => left[1] - right[1]);
  if (!candidates.length) return "not recorded";
  const [name, progress] = candidates[0]!;
  return `${recoveryGateLabels[name] ?? name} · ${(100 * progress).toFixed(0)}%`;
}

function recoveryPhaseTimedOut(run: StudioRun): boolean {
  const mission = run.metrics?.mission;
  if (!mission || typeof mission !== "object") return false;
  const phases = (mission as Record<string, unknown>).phases;
  if (!Array.isArray(phases)) return false;
  return phases.some((phase) => {
    if (!phase || typeof phase !== "object") return false;
    const evidence = phase as Record<string, unknown>;
    return evidence.intent === "recover" && evidence.timedOut === true;
  });
}

export function runOutcomeFailures(run: StudioRun): string[] {
  const failures: string[] = [];
  const gates = run.inputs?.objective?.gates ?? {};
  const timedOut = recoveryPhaseTimedOut(run);
  if (timedOut) failures.push("Recovery timed out");

  const phaseTimeoutCount = numberMetric(run, "missionPhaseTimeoutCount");
  const maximumPhaseTimeouts = Number(gates.maximumMissionPhaseTimeouts);
  if (
    phaseTimeoutCount !== null
    && phaseTimeoutCount > (
      Number.isFinite(maximumPhaseTimeouts) ? maximumPhaseTimeouts : 0
    )
    && !timedOut
  ) {
    failures.push("Mission phase timed out");
  }

  const missionCompleted = numberMetric(run, "missionCompleted");
  const minimumMissionCompletion = Number(gates.minimumMissionCompletion);
  if (
    missionCompleted !== null
    && missionCompleted < (
      Number.isFinite(minimumMissionCompletion) ? minimumMissionCompletion : 1
    )
  ) {
    failures.push("Mission incomplete");
  }

  const recovered = Boolean(run.metrics?.stabilityTargetAchieved)
    || Number(run.metrics?.selfRightingSuccess) === 1;
  if (
    stabilityKind(run)
    && !timedOut
    && !recovered
    && (
      Boolean(run.metrics?.recoveryTriggered)
      || Boolean(run.metrics?.selfRightingTask)
    )
  ) {
    failures.push("Recovery target not achieved");
  }
  return [...new Set(failures)];
}

export function evidenceStatus(run: StudioRun, row: TrajectoryRow | null): {
  label: string;
  variant: "success" | "destructive" | "warning";
} {
  if (stabilityKind(run)) {
    if (recoveryPhaseTimedOut(run)) {
      return { label: "Recovery timed out", variant: "destructive" };
    }
    const recovered = Boolean(run.metrics?.stabilityTargetAchieved)
      || Number(run.metrics?.selfRightingSuccess) === 1;
    return {
      label: stabilityLabel(run, row),
      variant: recovered ? "success" : "destructive",
    };
  }
  const healthy = row?.healthy !== false;
  return { label: healthy ? "Healthy" : "Unhealthy", variant: healthy ? "success" : "destructive" };
}

function telemetry(run: StudioRun, row: TrajectoryRow | null): Array<[string, string]> {
  const quality = row?.motionQuality;
  const schedule = row?.controllerTelemetry?.runtimeSchedule;
  const actorExecution = row?.controllerTelemetry?.policyActorExecution;
  const cells: Array<[string, string]> = [
    ["Time", `${Number(row?.time ?? 0).toFixed(3)} s`],
    ["Step", row?.step === undefined ? "—" : String(row.step)],
    ["Mission stage", row?.missionStage ?? "atomic benchmark"],
    ["Pitch", `${Number(row?.pitchRad ?? 0).toFixed(3)} rad`],
    ["Body tilt", `${Number(row?.bodyTiltRad ?? 0).toFixed(3)} rad`],
    ["Command", vector(row?.motionCommand)],
    ["Measured", vector(row?.measuredMotion)],
    ["Action slew", peak(quality?.actionSlewRatePerSec)?.toFixed(2) ?? "—"],
    ["Joint jerk", peak(quality?.jointJerkRadPerSec3)?.toFixed(2) ?? "—"],
    ["Foot slip", peak(quality?.footSlipSpeedMps)?.toFixed(3) ?? "—"],
    ["Contact impact", peak(quality?.footContactImpactNPerSec)?.toFixed(1) ?? "—"],
  ];
  if (schedule) {
    cells.push(
      ["Controller tick", String(schedule.completedStep)],
      [
        "Scheduled stages",
        schedule.dueStages.length ? schedule.dueStages.join(", ") : "cached action",
      ],
    );
  }
  if (actorExecution) {
    cells.push(
      [
        "Policy actor",
        actorExecution.due
          ? `inference #${actorExecution.inferenceCount}`
          : "held output",
      ],
      [
        "Actor cadence",
        `every ${actorExecution.periodSteps} tick${actorExecution.periodSteps === 1 ? "" : "s"}`,
      ],
    );
  }
  if (stabilityKind(run)) {
    cells.push(
      ["Fallen pose", row?.controllerTelemetry?.fallenPose ?? "unreported"],
      ["Recovery pose", row?.controllerTelemetry?.recoveryPose ?? "unreported"],
      ["Support feet", row?.controllerTelemetry?.supportFeet === undefined ? "unreported" : String(row.controllerTelemetry.supportFeet)],
      ["Recovery target", row?.recoveryTargetSatisfied ? "inside · holding" : "outside"],
      ["Weakest recovery gate", weakestRecoveryGate(row)],
      ["Stable dwell", Number.isFinite(Number(row?.recoveryStableProgress)) ? `${(100 * Number(row?.recoveryStableProgress)).toFixed(0)}%` : "not declared"],
      ["Joint-limit margin", `${Number(row?.jointLimitMarginRad ?? 0).toFixed(3)} rad`],
      ["Self-contact", row?.disallowedSelfContact ? "CONTACT" : "clear"],
    );
  }
  return cells;
}

const CONTROLLER_DIAGNOSTIC_FIELDS: Array<[
  keyof ControllerTelemetry,
  string,
]> = [
  ["locomotionFlightRequestedMode", "Flight requested"],
  ["locomotionFlightAppliedMode", "Flight applied"],
  ["locomotionFlightPendingMode", "Flight pending"],
  ["locomotionFlightTransitionConstraint", "Flight constraint"],
  ["locomotionAppliedFlightDutyFloor", "Applied duty floor"],
  ["locomotionFlightRequestedAuthority", "Requested authority"],
  ["locomotionFlightAuthority", "Applied authority"],
  ["locomotionFlightTrackingReadiness", "Tracking readiness"],
  ["locomotionFlightEntryArmed", "Entry armed"],
  ["locomotionFlightEntryStabilityDwellSeconds", "Entry stable dwell"],
  ["locomotionFlightEntryPlanarTrackingErrorMps", "Planar tracking error"],
  ["locomotionFlightEntryYawRateErrorRadPerSec", "Yaw-rate error"],
];

function diagnosticValue(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number" && Number.isFinite(value)) {
    return Number.isInteger(value) ? String(value) : value.toFixed(3);
  }
  return null;
}

function diagnosticLabel(key: string): string {
  return key
    .replace(/^locomotion/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/^./, (value) => value.toUpperCase());
}

export function controllerDiagnostics(
  controllerTelemetry: ControllerTelemetry | null | undefined,
): Array<[string, string]> {
  if (!controllerTelemetry) return [];
  const selected: Array<[string, string]> = [];
  const consumed = new Set<string>();
  for (const [key, label] of CONTROLLER_DIAGNOSTIC_FIELDS) {
    const value = diagnosticValue(controllerTelemetry[key]);
    if (value === null) continue;
    selected.push([label, value]);
    consumed.add(String(key));
  }
  if (selected.length >= CONTROLLER_DIAGNOSTIC_FIELDS.length) return selected;

  const fallbackKeys = Object.keys(controllerTelemetry)
    .filter((key) => !consumed.has(key))
    .filter((key) => (
      /(transition|requested|applied|pending|constraint|rearm|switch)/i.test(key)
    ))
    .sort();
  for (const key of fallbackKeys) {
    const value = diagnosticValue(controllerTelemetry[key]);
    if (value === null) continue;
    selected.push([diagnosticLabel(key), value]);
    if (selected.length >= CONTROLLER_DIAGNOSTIC_FIELDS.length) break;
  }
  return selected;
}

function agentSideContext(side: ReplaySide, frame: MappedReplayFrame): Record<string, unknown> {
  return {
    runId: side.run.id,
    resultHash: side.run.manifest?.resultHash ?? null,
    policyCheckpoint: side.run.manifest?.policyCheckpoint ?? null,
    replayId: side.replay?.id ?? null,
    replayFrame: frame.frameIndex,
    mappedFrameTimeSeconds: frame.frameTime,
    simulationStep: frame.row?.step ?? null,
    rowTimeSeconds: frame.row?.time ?? null,
    missionStage: frame.row?.missionStage ?? null,
    healthy: frame.row?.healthy ?? null,
    pitchRad: frame.row?.pitchRad ?? null,
    bodyTiltRad: frame.row?.bodyTiltRad ?? null,
    motionCommand: frame.row?.motionCommand ?? null,
    measuredMotion: frame.row?.measuredMotion ?? null,
    footContactForce: frame.row?.footContactForce ?? null,
    recovery: {
      targetSatisfied: frame.row?.recoveryTargetSatisfied ?? null,
      targetProgress: frame.row?.recoveryTargetProgress ?? null,
      targetProgressComponents: (
        frame.row?.recoveryTargetProgressComponents ?? null
      ),
      stableProgress: frame.row?.recoveryStableProgress ?? null,
      stableLatched: frame.row?.recoveryStableLatched ?? null,
      deadlineExpired: frame.row?.recoveryDeadlineExpired ?? null,
    },
    controller: {
      phase: frame.row?.controllerPhase ?? frame.row?.controllerTelemetry?.phase ?? null,
      telemetry: frame.row?.controllerTelemetry ?? null,
    },
    action: frame.row?.action ?? null,
  };
}

function RunReplayCard({
  side,
  time,
}: {
  side: ReplaySide;
  time: number;
}): React.JSX.Element {
  const mapped = mappedFrame(side, time);
  const status = evidenceStatus(side.run, mapped.row);
  const title = side.run.subject?.assembly ?? side.run.id;
  const details = telemetry(side.run, mapped.row);
  const diagnostics = controllerDiagnostics(mapped.row?.controllerTelemetry);
  const replayScene = useReplayScene(side.replay);
  const webglReplay = side.replay?.renderMode === "webgl-scene-v1";

  React.useEffect(() => {
    if (!side.replay?.frameBase || webglReplay) return;
    const preload = new Image();
    preload.src = framePath(
      side.replay,
      Math.min(side.replay.frameCount - 1, mapped.frameIndex + 1),
    );
  }, [mapped.frameIndex, side.replay, webglReplay]);

  return (
    <Card className="min-w-0 overflow-hidden bg-slate-950/70">
      <CardHeader className="border-b border-white/[0.07] pb-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="mb-2 flex items-center gap-2">
              <Badge>{side.key}</Badge>
              <Badge variant={status.variant}>{status.label}</Badge>
              {side.run.manifest?.policyCheckpoint ? (
                <Badge variant="warning">
                  checkpoint {side.run.manifest.policyCheckpoint.steps} · diagnostic
                </Badge>
              ) : null}
            </div>
            <CardTitle className="truncate text-lg">{title}</CardTitle>
            <CardDescription className="truncate">
              {side.run.subject?.controller ?? "unknown controller"} · seed {side.run.manifest?.seed ?? "—"}
            </CardDescription>
          </div>
          <span className="font-mono text-[11px] text-slate-500">
            {side.run.id.slice(0, 18)}
          </span>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <div className="relative aspect-[4/3] overflow-hidden bg-[#04070a]">
          {webglReplay && replayScene.scene ? (
            <LiveScene
              model={replayScene.scene.model}
              frame={replayScene.scene.frames[mapped.frameIndex] ?? null}
              className="size-full bg-black"
            />
          ) : webglReplay ? (
            <div className="grid size-full place-items-center px-8 text-center text-sm text-slate-500">
              {replayScene.error ? replayScene.error.message : "Loading local WebGL scene…"}
            </div>
          ) : side.replay?.frameBase ? (
            <img
              src={framePath(side.replay, mapped.frameIndex)}
              alt={`${side.key} ${title} MuJoCo replay`}
              className="size-full object-contain"
            />
          ) : (
            <div className="grid size-full place-items-center px-8 text-center text-sm text-slate-500">
              This immutable Run has no rendered replay.
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/90 to-transparent px-4 pb-3 pt-10 font-mono text-[11px] text-slate-300">
            <span>
              frame {mapped.frameIndex + 1} / {Math.max(1, side.replay?.frameCount ?? side.run.trajectory.total)}
              {side.replay?.sourceFrameIndices?.[mapped.frameIndex] !== undefined
                ? ` · source ${side.replay.sourceFrameIndices[mapped.frameIndex]! + 1} / ${side.replay.sourceFrameCount ?? side.run.trajectory.total}`
                : ""}
            </span>
            <span>{mapped.frameTime.toFixed(3)} s · step {mapped.row?.step ?? "—"}</span>
          </div>
        </div>
        <details className="group border-t border-white/[0.07]">
          <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 text-sm font-medium text-slate-300 hover:bg-white/[0.03]">
            Frame telemetry
            <span className="text-xs text-slate-500 group-open:hidden">show {details.length} fields</span>
            <span className="hidden text-xs text-slate-500 group-open:inline">collapse</span>
          </summary>
          <div className="grid grid-cols-2 gap-px border-t border-white/[0.07] bg-white/[0.06] sm:grid-cols-3">
            {details.map(([label, value]) => (
              <div key={label} className="min-w-0 bg-slate-950/90 px-4 py-3">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</div>
                <div className="truncate font-mono text-xs text-slate-200" title={value}>{value}</div>
              </div>
            ))}
          </div>
        </details>
        {diagnostics.length ? (
          <details className="group border-t border-white/[0.07]">
            <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 text-sm font-medium text-slate-300 hover:bg-white/[0.03]">
              Controller diagnostics
              <span className="text-xs text-slate-500 group-open:hidden">
                show {diagnostics.length} bounded fields
              </span>
              <span className="hidden text-xs text-slate-500 group-open:inline">
                collapse
              </span>
            </summary>
            <div className="grid grid-cols-2 gap-px border-t border-white/[0.07] bg-white/[0.06] sm:grid-cols-3">
              {diagnostics.map(([label, value]) => (
                <div key={label} className="min-w-0 bg-slate-950/90 px-4 py-3">
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                    {label}
                  </div>
                  <div className="truncate font-mono text-xs text-slate-200" title={value}>
                    {value}
                  </div>
                </div>
              ))}
            </div>
          </details>
        ) : null}
      </CardContent>
    </Card>
  );
}

function WorldMotionEvidence({
  sides,
  time,
}: {
  sides: ReplaySide[];
  time: number;
}): React.JSX.Element {
  const actual = sides.map((side) => worldTrajectory(side.run.trajectory.rows));
  const target = targetWorldTrajectory(
    { commandPhases: sides[0] ? commandPhases(sides[0].run) : [] },
    actual[0]?.[0],
  );
  const bounds = squareWorldBounds([...actual, target]);
  const width = 760;
  const height = 360;
  const margin = 38;
  const plotWidth = width - margin * 2;
  const plotHeight = height - margin * 2;
  const x = (value: number): number => margin + (
    (value - bounds.minimumX) / (bounds.maximumX - bounds.minimumX)
  ) * plotWidth;
  const y = (value: number): number => height - margin - (
    (value - bounds.minimumY) / (bounds.maximumY - bounds.minimumY)
  ) * plotHeight;
  const polyline = (points: WorldPoint[]): string => (
    points.map((point) => `${x(point.x)},${y(point.y)}`).join(" ")
  );
  const colors = ["#67e8f9", "#fbbf24"];
  const current = sides.map((side) => {
    const row = mappedFrame(side, time).row;
    const currentX = Number(row?.qpos?.[0]);
    const currentY = Number(row?.qpos?.[1]);
    return Number.isFinite(currentX) && Number.isFinite(currentY)
      ? { x: currentX, y: currentY, time }
      : null;
  });
  const grid = Array.from({ length: 5 }, (_, index) => index / 4);

  return (
    <Card className="overflow-hidden bg-white/[0.025]">
      <CardHeader className="pb-3">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Route className="size-4 text-cyan-200" />
              Fixed-world motion evidence
            </CardTitle>
            <CardDescription className="mt-1">
              Root X/Y in metres. The MuJoCo tracking camera cannot move these axes.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2 text-[11px]">
            <Badge variant="secondary"><span className="mr-1.5 inline-block size-2 rounded-full bg-cyan-300" />A actual</Badge>
            {sides[1] ? <Badge variant="secondary"><span className="mr-1.5 inline-block size-2 rounded-full bg-amber-300" />B actual</Badge> : null}
            {target.length ? <Badge variant="secondary">-- commanded path</Badge> : null}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#05090e]">
          <svg
            aria-label="Robot root trajectory in fixed world coordinates"
            className="block h-auto w-full"
            viewBox={`0 0 ${width} ${height}`}
            role="img"
          >
            {grid.map((ratio) => {
              const gridX = margin + ratio * plotWidth;
              const gridY = margin + ratio * plotHeight;
              return (
                <g key={ratio}>
                  <line x1={gridX} y1={margin} x2={gridX} y2={height - margin} stroke="rgba(148,163,184,0.11)" />
                  <line x1={margin} y1={gridY} x2={width - margin} y2={gridY} stroke="rgba(148,163,184,0.11)" />
                </g>
              );
            })}
            {target.length > 1 ? (
              <polyline
                points={polyline(target)}
                fill="none"
                stroke="#94a3b8"
                strokeDasharray="8 7"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
              />
            ) : null}
            {actual.map((points, index) => points.length > 1 ? (
              <polyline
                key={sides[index]!.key}
                points={polyline(points)}
                fill="none"
                stroke={colors[index]}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeOpacity="0.9"
                strokeWidth="2.5"
              />
            ) : null)}
            {actual.map((points, index) => points[0] ? (
              <circle
                key={`start-${sides[index]!.key}`}
                cx={x(points[0].x)}
                cy={y(points[0].y)}
                fill="#05090e"
                r="5"
                stroke={colors[index]}
                strokeWidth="2"
              />
            ) : null)}
            {current.map((point, index) => point ? (
              <g key={`current-${sides[index]!.key}`}>
                <circle cx={x(point.x)} cy={y(point.y)} fill={colors[index]} r="6" />
                <circle cx={x(point.x)} cy={y(point.y)} fill="none" r="11" stroke={colors[index]} strokeOpacity="0.35" />
              </g>
            ) : null)}
            <text x={width - margin} y={height - 7} textAnchor="end" fill="#64748b" fontFamily="monospace" fontSize="11">world X (m)</text>
            <text x="12" y={margin - 8} fill="#64748b" fontFamily="monospace" fontSize="11">world Y (m)</text>
            <text x={margin} y={height - margin + 18} fill="#64748b" fontFamily="monospace" fontSize="10">
              {bounds.minimumX.toFixed(2)}
            </text>
            <text x={width - margin} y={height - margin + 18} textAnchor="end" fill="#64748b" fontFamily="monospace" fontSize="10">
              {bounds.maximumX.toFixed(2)}
            </text>
          </svg>
        </div>

        <div className={`grid gap-3 ${sides.length === 2 ? "md:grid-cols-2" : ""}`}>
          {sides.map((side) => {
            const state = phaseGateState(side.run);
            const net = planarMagnitude(side.run.metrics?.netDisplacement);
            const distance = numberMetric(side.run, "distanceTraveled");
            const pathRatio = net !== null && distance !== null && net > 1e-6
              ? distance / net
              : null;
            return (
              <div key={side.key} className="rounded-xl border border-white/[0.07] bg-slate-950/55 p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="font-mono text-xs text-slate-300">{side.key} · {side.run.id}</div>
                  <Badge variant={state.variant}>{state.label}</Badge>
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                  <div>
                    <div className="text-slate-500">Net X/Y</div>
                    <div className="mt-1 font-mono text-slate-100">{net?.toFixed(3) ?? "—"} m</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Root path</div>
                    <div className="mt-1 font-mono text-slate-100">{distance?.toFixed(3) ?? "—"} m</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Path / net</div>
                    <div className="mt-1 font-mono text-slate-100">{pathRatio?.toFixed(1) ?? "—"}×</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Worst phase</div>
                    <div className="mt-1 font-mono text-slate-100">
                      {numberMetric(side.run, "minimumCommandedPlanarProgress")?.toFixed(3) ?? "—"}
                    </div>
                  </div>
                </div>
                {state.failures.length ? (
                  <div className="mt-3 text-xs text-rose-300">
                    Failing: {state.failures.join(", ")}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        {commandPhases(sides[0]!.run).length ? (
          <details className="group rounded-xl border border-white/[0.07] bg-slate-950/35">
            <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium text-slate-300">
              Per-phase physical response
              <span className="text-xs text-slate-500 group-open:hidden">show witnesses</span>
              <span className="hidden text-xs text-slate-500 group-open:inline">collapse</span>
            </summary>
            <div className="overflow-x-auto border-t border-white/[0.07]">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead className="text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">Phase</th>
                    <th className="px-4 py-3 font-medium">Command</th>
                    {sides.map((side) => <th key={side.key} className="px-4 py-3 font-medium">{side.key} actual · progress · efficiency</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] font-mono text-slate-300">
                  {commandPhases(sides[0]!.run).map((phase, index) => (
                    <tr key={phase.index ?? index}>
                      <td className="px-4 py-3">{phase.index ?? index} · {phase.kind ?? "unknown"}</td>
                      <td className="px-4 py-3">{vector(phase.command)}</td>
                      {sides.map((side) => {
                        const item = commandPhases(side.run)[index];
                        const activeYaw = item?.kind === "yaw";
                        const actualValue = activeYaw
                          ? `${Number(item.actualYawChangeRad ?? 0).toFixed(3)} rad`
                          : `${vector(item?.actualPlanarDisplacement)} m`;
                        const progress = activeYaw ? item?.yawProgress : item?.planarProgress;
                        return (
                          <td key={side.key} className="px-4 py-3">
                            {actualValue} · {progress == null ? "—" : Number(progress).toFixed(3)} · {item?.planarPathEfficiency == null ? "—" : Number(item.planarPathEfficiency).toFixed(3)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        ) : null}

        <p className="text-xs leading-5 text-slate-500">
          This view exposes immutable numerical evidence and Objective thresholds. It does not replace the locked Judge or turn visual inspection into promotion authority.
        </p>
      </CardContent>
    </Card>
  );
}

function OutcomeStrip({ sides }: { sides: ReplaySide[] }): React.JSX.Element {
  const kind = sides.map((side) => stabilityKind(side.run)).find(Boolean);
  const keys = kind === "self-righting"
    ? ["selfRightingSuccess", "timeToStableStandSeconds", "finalBodyTiltRad", "minimumJointLimitMarginRad"]
    : kind
      ? ["maximumPlanarDisplacementM", "timeToStableStandSeconds", "maximumBodyTiltRad", "peakActuator"]
    : ["meanJointJerkRadPerSec3", "meanActionSlewRatePerSec", "meanFootSlipSpeedMps", "totalFootSlipDistanceM"];
  return (
    <div className="grid gap-3 md:grid-cols-4">
      {keys.map((key) => (
        <Card key={key} className="bg-white/[0.025]">
          <CardContent className="p-4">
            <div className="mb-2 truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500" title={key}>
              {key.replaceAll(/([A-Z])/g, " $1")}
            </div>
            <div className="flex items-baseline gap-3 font-mono">
              <span className="text-lg text-cyan-200">{numberMetric(sides[0]!.run, key)?.toFixed(4) ?? "—"}</span>
              {sides[1] ? <span className="text-sm text-amber-200">→ {numberMetric(sides[1].run, key)?.toFixed(4) ?? "—"}</span> : null}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function MotionContractSummary({ sides }: { sides: ReplaySide[] }): React.JSX.Element | null {
  const assessments = sides.map((side) => ({
    side,
    assessment: assessCommandMotion(side.run),
  }));
  const primary = assessments[0]?.assessment;
  if (!primary || primary.evidenceSource === "unavailable") return null;
  const legacy = assessments.some(
    ({ assessment }) => assessment.evidenceSource === "studio-derived-legacy",
  );
  return (
    <Card className="border-amber-300/15 bg-amber-300/[0.025]">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Route className="size-4 text-amber-200" />
              Task motion contract · {primary.taskName}
            </CardTitle>
            <CardDescription className="mt-2 font-mono text-xs leading-5 text-slate-300">
              {primary.intent}
            </CardDescription>
          </div>
          <Badge variant={legacy ? "warning" : "secondary"}>
            {legacy ? "Legacy trajectory reconstruction" : "Runtime phase evidence"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className={`grid gap-3 ${assessments.length === 2 ? "md:grid-cols-2" : ""}`}>
          {assessments.map(({ side, assessment }) => (
            <div key={side.key} className="rounded-xl border border-white/[0.07] bg-slate-950/45 p-4">
              <div className="mb-3 font-mono text-xs text-slate-400">
                {side.key} · {side.run.id}
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                {assessment.planar.targetDistanceM > EPSILON_SECONDS ? (
                  <>
                    <div>
                      <div className="text-slate-500">Planar target</div>
                      <div className="mt-1 font-mono text-slate-100">
                        {assessment.planar.targetDistanceM.toFixed(3)} m
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Toward target</div>
                      <div className="mt-1 font-mono text-slate-100">
                        {assessment.planar.signedDistanceM.toFixed(3)} m
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Commanded-phase path</div>
                      <div className="mt-1 font-mono text-slate-100">
                        {assessment.planar.rootPathM.toFixed(3)} m
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Directed path</div>
                      <div className="mt-1 font-mono text-slate-100">
                        {assessment.planar.directedPathFraction == null
                          ? "—"
                          : `${(assessment.planar.directedPathFraction * 100).toFixed(1)}%`}
                      </div>
                    </div>
                  </>
                ) : null}
                {assessment.yaw.targetRotationRad > EPSILON_SECONDS ? (
                  <>
                    <div>
                      <div className="text-slate-500">Yaw target</div>
                      <div className="mt-1 font-mono text-slate-100">
                        {assessment.yaw.targetRotationRad.toFixed(3)} rad
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Toward target</div>
                      <div className="mt-1 font-mono text-slate-100">
                        {assessment.yaw.signedRotationRad.toFixed(3)} rad
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Yaw response</div>
                      <div className="mt-1 font-mono text-slate-100">
                        {assessment.yaw.progress == null
                          ? "—"
                          : `${(assessment.yaw.progress * 100).toFixed(1)}%`}
                      </div>
                    </div>
                  </>
                ) : null}
                <div>
                  <div className="text-slate-500">Uncommanded root path</div>
                  <div className="mt-1 font-mono text-slate-100">
                    {assessment.uncommandedPlanarPathM.toFixed(3)} m
                  </div>
                </div>
                {assessment.phases.some((phase) => phase.kind === "stop") ? (
                  <div>
                    <div className="text-slate-500">Stop excursion</div>
                    <div className="mt-1 font-mono text-slate-100">
                      {assessment.maximumStopPlanarExcursionM.toFixed(3)} m · {assessment.maximumStopYawExcursionRad.toFixed(3)} rad
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
        <p className="text-xs leading-5 text-slate-500">
          {legacy
            ? "This immutable Run predates phase-aware Runtime metrics. Studio reconstructed the response from its frozen Task and trajectory for inspection only; the historical Judge is not upgraded retroactively."
            : "Target motion, directed response, path spent outside commanded translation, and stop excursion come from immutable Runtime phase evidence. Locked Objective gates retain promotion authority."}
        </p>
      </CardContent>
    </Card>
  );
}

function LocomotionEnvelopeEvidence({
  sides,
  time,
}: {
  sides: ReplaySide[];
  time: number;
}): React.JSX.Element | null {
  const assessments = sides.map((side) => ({
    side,
    assessment: assessLocomotionEnvelope(side.run),
  }));
  const available = assessments.filter(
    ({ assessment }) => assessment.evidenceSource === "runtime-speed-envelope",
  );
  const primary = available[0]?.assessment;
  if (!primary) return null;

  const width = 1000;
  const height = 300;
  const left = 78;
  const right = 24;
  const top = 28;
  const bottom = 48;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const endSeconds = Math.max(
    1,
    ...available.flatMap(({ assessment }) => assessment.phases.map((phase) => phase.endSeconds)),
    ...available.flatMap(({ assessment }) => assessment.trace.map((point) => point.timeSeconds)),
  );
  const traceSpeeds = available.flatMap(({ assessment }) => assessment.trace.flatMap((point) => [
    point.commandedSpeedMps,
    point.filteredSpeedMps ?? 0,
    point.measuredDirectedSpeedMps,
  ]));
  const maximumSpeed = Math.max(
    0.1,
    ...available.flatMap(({ assessment }) => assessment.phases.flatMap((phase) => [
      phase.commandedSpeedMps,
      phase.terminalDirectedSpeedMps ?? 0,
    ])),
    ...traceSpeeds,
  ) * 1.15;
  const minimumObservedSpeed = Math.min(0, ...traceSpeeds);
  const minimumSpeed = minimumObservedSpeed < 0
    ? minimumObservedSpeed * 1.15
    : 0;
  const speedRange = Math.max(0.1, maximumSpeed - minimumSpeed);
  const x = (seconds: number): number => left + (seconds / endSeconds) * plotWidth;
  const y = (speed: number): number => (
    top + plotHeight - ((speed - minimumSpeed) / speedRange) * plotHeight
  );
  const commandPath = primary.phases.map((phase, index) => {
    const start = `${index === 0 ? "M" : "L"} ${x(phase.atSeconds)} ${y(phase.commandedSpeedMps)}`;
    const end = `L ${x(phase.endSeconds)} ${y(phase.commandedSpeedMps)}`;
    const next = primary.phases[index + 1];
    return next ? `${start} ${end} L ${x(phase.endSeconds)} ${y(next.commandedSpeedMps)}` : `${start} ${end}`;
  }).join(" ");
  type PrimaryAssessment = NonNullable<typeof primary>;
  type TracePoint = PrimaryAssessment["trace"][number];
  const tracePath = (
    points: PrimaryAssessment["trace"],
    value: (point: TracePoint) => number | null,
  ): string => {
    let drawing = false;
    return points.flatMap((point) => {
      const speed = value(point);
      if (speed === null || !Number.isFinite(speed)) {
        drawing = false;
        return [];
      }
      const command = drawing ? "L" : "M";
      drawing = true;
      return [`${command} ${x(point.timeSeconds)} ${y(speed)}`];
    }).join(" ");
  };
  const pointAt = (
    points: PrimaryAssessment["trace"],
  ): TracePoint | null => {
    let selected: TracePoint | null = null;
    for (const point of points) {
      if (point.timeSeconds > time) break;
      selected = point;
    }
    return selected ?? points[0] ?? null;
  };
  const phaseLabel = (
    assessment: typeof primary,
    index: number,
  ): string => (
    assessment.phases.find((phase) => phase.index === index)?.missionPhase
    ?? `P${index}`
  );
  const tickFractions = [0, 0.25, 0.5, 0.75, 1];
  const colors = ["#67e8f9", "#facc15"];
  const primaryGates = primary.gates;
  const speedFailureCount = available.reduce(
    (count, { assessment }) => (
      count + assessment.gates.filter((gate) => !gate.passed).length
    ),
    0,
  );
  const outcomeFailureCount = available.filter(
    ({ side }) => runOutcomeFailures(side.run).length > 0,
  ).length;
  const speedStatus = speedFailureCount > 0
    ? {
        label: `${speedFailureCount} speed gate failure${speedFailureCount === 1 ? "" : "s"}`,
        variant: "destructive" as const,
      }
    : outcomeFailureCount > 0
      ? {
          label: `${outcomeFailureCount} run outcome failure${outcomeFailureCount === 1 ? "" : "s"} · speed metrics local-only`,
          variant: "destructive" as const,
        }
      : {
          label: "Locomotion speed gates pass",
          variant: "success" as const,
        };

  return (
    <Card className="border-cyan-300/15 bg-cyan-300/[0.025]">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Activity className="size-4 text-cyan-200" />
              Locomotion envelope evidence
            </CardTitle>
            <CardDescription className="mt-2 max-w-3xl">
              One continuous control domain from launch through fast trot, deceleration,
              braking, and stable hold. Raw Task intent, the Controller&apos;s
              acceleration-limited target, and measured response stay separate.
            </CardDescription>
          </div>
          <Badge variant={speedStatus.variant}>{speedStatus.label}</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-4 text-xs text-slate-400">
          <span className="inline-flex items-center gap-2">
            <span className="w-7 border-t-2 border-dashed border-slate-400" />
            raw command
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-7 border-t-2 border-emerald-300" />
            filtered Controller target
          </span>
          {available.map(({ side }, index) => (
            <span key={side.key} className="inline-flex items-center gap-2">
              <span className="h-0.5 w-7" style={{ backgroundColor: colors[index] ?? colors[0] }} />
              {side.key} measured · 0.2 s mean
            </span>
          ))}
          <span className="inline-flex items-center gap-2">
            <span className="h-4 border-l border-emerald-300" />
            current replay time
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="h-3 w-7 rounded-sm bg-fuchsia-300/30" />
            measured all-feet-airborne
          </span>
        </div>

        <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-slate-950/65">
          <svg
            aria-label="Raw command, filtered target, and measured locomotion speed"
            className="block h-auto min-w-[720px] w-full"
            role="img"
            viewBox={`0 0 ${width} ${height}`}
          >
            <title>Raw command, filtered target, and measured locomotion speed</title>
            {tickFractions.map((fraction) => {
              const speed = minimumSpeed + speedRange * fraction;
              return (
                <g key={`speed-${fraction}`}>
                  <line
                    stroke="rgba(148,163,184,0.16)"
                    x1={left}
                    x2={width - right}
                    y1={y(speed)}
                    y2={y(speed)}
                  />
                  <text
                    fill="#64748b"
                    fontFamily="ui-monospace, SFMono-Regular, monospace"
                    fontSize="12"
                    textAnchor="end"
                    x={left - 12}
                    y={y(speed) + 4}
                  >
                    {speed.toFixed(2)}
                  </text>
                </g>
              );
            })}
            {primary.phases.map((phase) => (
              <g key={`phase-${phase.index}`}>
                <line
                  stroke="rgba(148,163,184,0.12)"
                  x1={x(phase.atSeconds)}
                  x2={x(phase.atSeconds)}
                  y1={top}
                  y2={height - bottom}
                />
                <text
                  fill="#64748b"
                  fontFamily="ui-monospace, SFMono-Regular, monospace"
                  fontSize="10"
                  textAnchor="middle"
                  x={(x(phase.atSeconds) + x(phase.endSeconds)) / 2}
                  y={height - (phase.index % 2 === 0 ? 24 : 9)}
                >
                  {phase.missionPhase ?? `P${phase.index}`}
                </text>
              </g>
            ))}
            {primary.trace.map((point, index) => {
              if (!point.airborne) return null;
              const next = primary.trace[index + 1];
              const end = next?.timeSeconds ?? point.timeSeconds + 0.001;
              return (
                <rect
                  key={`flight-${point.timeSeconds}-${index}`}
                  fill="rgba(240,171,252,0.22)"
                  height={plotHeight}
                  width={Math.max(1, x(end) - x(point.timeSeconds))}
                  x={x(point.timeSeconds)}
                  y={top}
                />
              );
            })}
            <path
              d={commandPath}
              fill="none"
              stroke="#94a3b8"
              strokeDasharray="8 7"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="3"
            />
            {primary.trace.length ? (
              <path
                d={tracePath(primary.trace, (point) => point.filteredSpeedMps)}
                fill="none"
                stroke="#6ee7b7"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="3"
              />
            ) : null}
            {available.map(({ side, assessment }, sideIndex) => (
              <g key={side.key}>
                <path
                  d={tracePath(
                    assessment.trace,
                    (point) => point.measuredDirectedSpeedMps,
                  )}
                  fill="none"
                  opacity="0.9"
                  stroke={colors[sideIndex] ?? colors[0]}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2.5"
                />
                {assessment.phases.map((phase) => phase.terminalDirectedSpeedMps === null
                  ? null
                  : (
                    <circle
                      key={`${side.key}-${phase.index}`}
                      cx={(x(phase.atSeconds) + x(phase.endSeconds)) / 2}
                      cy={y(phase.terminalDirectedSpeedMps)}
                      fill={colors[sideIndex] ?? colors[0]}
                      opacity="0.8"
                      r="4"
                    />
                  ))}
              </g>
            ))}
            <line
              stroke="#6ee7b7"
              strokeWidth="2"
              x1={x(Math.max(0, Math.min(endSeconds, time)))}
              x2={x(Math.max(0, Math.min(endSeconds, time)))}
              y1={top}
              y2={height - bottom}
            />
            <text
              fill="#94a3b8"
              fontFamily="ui-monospace, SFMono-Regular, monospace"
              fontSize="12"
              x="18"
              y="18"
            >
              m/s
            </text>
          </svg>
        </div>

        <div className="grid gap-3 lg:grid-cols-2">
          {available.map(({ side, assessment }) => {
            const point = pointAt(assessment.trace);
            return (
              <div
                key={`current-${side.key}`}
                className="rounded-xl border border-white/[0.07] bg-slate-950/40 p-4"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs text-slate-300">
                    {side.key} · continuous Controller state
                  </span>
                  <div className="flex items-center gap-2">
                    {point?.disturbanceBraking ? (
                      <Badge variant="warning">disturbance braking</Badge>
                    ) : null}
                    <Badge variant="secondary">{point?.regime ?? "unreported"}</Badge>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  {[
                    ["Mission stage", point?.missionStage ?? "—"],
                    ["Raw command", point ? `${point.commandedSpeedMps.toFixed(3)} m/s` : "—"],
                    ["Filtered target", point?.filteredSpeedMps == null ? "—" : `${point.filteredSpeedMps.toFixed(3)} m/s`],
                    ["Measured", point ? `${point.measuredDirectedSpeedMps.toFixed(3)} m/s` : "—"],
                    [
                      "Physical support",
                      point?.physicalSupportCount == null
                        ? "—"
                        : `${point.physicalSupportCount}/${point.physicalFootCount ?? "?"}${point.airborne ? " · FLIGHT" : ""}`,
                    ],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">
                        {label}
                      </div>
                      <div className="mt-1 font-mono text-xs text-slate-200">{value}</div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {primaryGates.length ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {primaryGates.map((gate) => (
              <div
                key={gate.id}
                className={`rounded-xl border p-3 ${
                  gate.passed
                    ? "border-emerald-300/15 bg-emerald-300/[0.035]"
                    : "border-rose-300/20 bg-rose-300/[0.05]"
                }`}
              >
                <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">
                  {gate.label}
                </div>
                <div className="mt-2 flex items-baseline gap-2 font-mono">
                  <span className={gate.passed ? "text-emerald-200" : "text-rose-200"}>
                    {gate.unit === "transitions" || gate.unit === "phases" ? gate.value.toFixed(0) : gate.value.toFixed(3)}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    / {gate.comparison === "minimum" ? "≥" : "≤"}{" "}
                    {gate.unit === "transitions" || gate.unit === "phases" ? gate.threshold.toFixed(0) : gate.threshold.toFixed(3)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        <div className="grid gap-3 lg:grid-cols-2">
          {available.map(({ side, assessment }) => (
            <div key={side.key} className="rounded-xl border border-white/[0.07] bg-slate-950/40 p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <span className="font-mono text-xs text-slate-300">{side.key} · {side.run.id}</span>
                <Badge variant="secondary">
                  {assessment.accelerationTransitionCount} accel · {assessment.decelerationTransitionCount} decel
                </Badge>
              </div>
              <div className="space-y-2 font-mono text-xs">
                {assessment.transitions.map((transition) => (
                  <div
                    key={`${transition.fromPhaseIndex}-${transition.toPhaseIndex}`}
                    className="flex items-center justify-between gap-4 rounded-lg bg-white/[0.025] px-3 py-2"
                  >
                    <span className="text-slate-400">
                      {phaseLabel(assessment, transition.fromPhaseIndex)}
                      {" → "}
                      {phaseLabel(assessment, transition.toPhaseIndex)}
                      {" · "}
                      {transition.kind}
                    </span>
                    <span className={transition.signedResponseMps >= 0 ? "text-emerald-200" : "text-rose-200"}>
                      {transition.signedResponseMps >= 0 ? "+" : ""}
                      {transition.signedResponseMps.toFixed(3)} m/s
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <p className="text-xs leading-5 text-slate-500">
          The filtered target is exact Controller telemetry; measured velocity is
          a causal 0.2 s mean projected onto the active command direction, carrying
          the prior direction through braking. Terminal steady-window speeds are
          the immutable speed-ordering evidence judged by the locked Objective;
          whole-phase means remain diagnostic context. Physical support and flight
          come from measured foot forces, never the Controller&apos;s regime label.
          The chart is a diagnostic view and does not change promotion authority.
        </p>
      </CardContent>
    </Card>
  );
}

export function ReplayWorkbench({ selection }: { selection: StudioReplaySelection }): React.JSX.Element {
  const sides = React.useMemo<ReplaySide[]>(() => {
    const values: ReplaySide[] = [];
    if (selection.selectedRun) values.push({ key: "A", run: selection.selectedRun, replay: selection.selectedReplay });
    if (selection.comparisonRun) values.push({ key: "B", run: selection.comparisonRun, replay: selection.comparisonReplay });
    return values;
  }, [selection]);
  const clockTimes = React.useMemo(() => {
    const values = sides.flatMap((side) => timesFor(side.run, side.replay));
    const unique = [...new Set(values.map((value) => Number(value).toFixed(9)))].map(Number).sort((a, b) => a - b);
    return unique.length ? unique : [0];
  }, [sides]);
  const [clockIndex, setClockIndex] = React.useState(0);
  const [playing, setPlaying] = React.useState(false);
  const [speed, setSpeed] = React.useState(1);
  const [copyStatus, setCopyStatus] = React.useState("Copying preserves exact Run and frame identity.");
  const time = clockTimes[Math.min(clockIndex, clockTimes.length - 1)] ?? 0;

  const seek = React.useCallback((index: number) => {
    setPlaying(false);
    setClockIndex(Math.max(0, Math.min(clockTimes.length - 1, index)));
  }, [clockTimes.length]);

  React.useEffect(() => {
    if (!playing) return undefined;
    if (clockIndex >= clockTimes.length - 1) {
      setPlaying(false);
      return undefined;
    }
    const step = nextPlaybackStep(clockTimes, clockIndex, speed);
    const timer = window.setTimeout(
      () => setClockIndex(step.nextIndex),
      step.delayMs,
    );
    return () => window.clearTimeout(timer);
  }, [clockIndex, clockTimes, playing, speed]);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.target as HTMLElement | null)?.matches("input,select,textarea,button")) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        seek(clockIndex - 1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        seek(clockIndex + 1);
      } else if (event.key === " ") {
        event.preventDefault();
        setPlaying((value) => !value);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [clockIndex, seek]);

  const copyContext = async (): Promise<void> => {
    if (!sides[0]) return;
    const baseline = sides[0];
    const subject = sides[1] ?? null;
    const baselineFrame = mappedFrame(baseline, time);
    const subjectFrame = subject ? mappedFrame(subject, time) : null;
    const context = {
      kind: subject ? "mujica-run-comparison-context" : "mujica-frame-context",
      authority: "immutable-evidence-selector",
      headlessArgv: [
        "evidence",
        "inspect",
        ".",
        "--run",
        baseline.run.id,
        "--time",
        String(time),
        ...(subject ? ["--compare-run", subject.run.id] : []),
      ],
      sharedTimeSeconds: time,
      baseline: agentSideContext(baseline, baselineFrame),
      subject: subject && subjectFrame ? agentSideContext(subject, subjectFrame) : null,
      authorityBoundary: {
        visualInput: "hypothesis-only",
        numericalEvidence: "immutable-run",
        promotion: "locked-judge-only",
      },
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(context, null, 2));
      setCopyStatus("Copied exact immutable Run selector and headless reproduction command.");
    } catch {
      setCopyStatus("Clipboard unavailable. Open Evidence for the legacy copy fallback.");
    }
  };

  if (!sides.length) {
    return (
      <Card className="grid min-h-[420px] place-items-center">
        <CardContent className="max-w-lg p-10 text-center">
          <RotateCcw className="mx-auto mb-5 size-10 text-cyan-200" />
          <h2 className="font-display text-2xl font-semibold">No Simulation Run selected</h2>
          <p className="mt-3 text-sm leading-6 text-slate-400">
            Generate a Run, then use <code>mujica studio . --run ID</code> to open its local WebGL replay.
          </p>
        </CardContent>
      </Card>
    );
  }

  const kind = sides.map((side) => stabilityKind(side.run)).find(Boolean);
  const heading = kind === "self-righting"
    ? sides[1] ? "Self-righting morphology comparison" : "Self-righting robot replay"
    : kind === "disturbance-recovery"
      ? sides[1] ? "Disturbance-recovery comparison" : "Disturbance-recovery robot replay"
      : kind === "standing"
        ? sides[1] ? "Standing stability comparison" : "Standing stability replay"
    : sides[1] ? "Synchronized MuJoCo Run comparison" : "Authoritative MuJoCo robot replay";
  const events = sides
    .flatMap((side) => (side.run.events?.rows ?? []).map((event) => ({ side: side.key, event })))
    .filter((item) => (
      item.event.time !== undefined
      && !TIMELINE_NOISE_EVENT_TYPES.has(String(item.event.type))
    ))
    .sort((a, b) => Number(a.event.time) - Number(b.event.time))
    .slice(0, 24);

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <Badge><Sparkles className="size-3" /> Local WebGL replay</Badge>
            <Badge variant="secondary">{sides.length === 2 ? "A/B synchronized" : "single Run"}</Badge>
          </div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-white md:text-3xl">{heading}</h2>
          <p className="mt-2 text-sm text-slate-400">
            Studio renders immutable qpos-derived geometry locally on one typed simulation clock; no PNG sequence is packaged. Visual interpretation remains a hypothesis.
          </p>
        </div>
        <div className="flex flex-col items-stretch gap-2 sm:items-end">
          <Button variant="outline" onClick={() => void copyContext()}>
            {copyStatus.startsWith("Copied")
              ? <Check className="size-4 text-emerald-300" />
              : <Clipboard className="size-4" />}
            {copyStatus.startsWith("Copied") ? "Copied…" : "Copy frame context"}
          </Button>
          <p role="status" className="max-w-sm text-right text-xs leading-5 text-slate-500">
            {copyStatus}
          </p>
        </div>
      </div>

      <Card className="sticky top-[132px] z-30 border-cyan-300/15 bg-[#0a1119]/95 shadow-[0_12px_45px_-18px_rgba(34,211,238,0.35)] lg:top-[76px]">
        <CardContent className="flex flex-col gap-3 p-3 md:flex-row md:items-center">
          <div className="flex items-center gap-2">
            <Button aria-label="Previous frame" size="icon" variant="secondary" onClick={() => seek(clockIndex - 1)}>
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              aria-label={playing ? "Pause replay" : "Play replay"}
              className="min-w-24"
              onClick={() => setPlaying((value) => !value)}
            >
              {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
              {playing ? "Pause" : "Play"}
            </Button>
            <Button aria-label="Next frame" size="icon" variant="secondary" onClick={() => seek(clockIndex + 1)}>
              <ChevronRight className="size-4" />
            </Button>
          </div>
          <Slider
            aria-label="Shared simulation time"
            aria-valuetext={`frame ${clockIndex + 1} of ${clockTimes.length}, ${time.toFixed(3)} seconds`}
            className="min-w-0 flex-1"
            min={0}
            max={Math.max(0, clockTimes.length - 1)}
            step={1}
            value={[clockIndex]}
            onValueChange={([value]) => seek(value ?? 0)}
          />
          <div className="flex items-center justify-between gap-3 md:justify-start">
            <select
              aria-label="Playback speed"
              value={speed}
              onChange={(event) => setSpeed(Number(event.target.value))}
              className="h-10 rounded-lg border border-white/10 bg-white/[0.05] px-3 text-sm text-slate-200 outline-none focus:border-cyan-300/50"
            >
              <option value={0.25}>0.25×</option>
              <option value={0.5}>0.5×</option>
              <option value={1}>1×</option>
              <option value={2}>2×</option>
            </select>
            <div className="min-w-36 text-right font-mono text-xs text-slate-400">
              <div className="text-slate-200">{time.toFixed(3)} s</div>
              <div>{clockIndex + 1} / {clockTimes.length}</div>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className={`grid gap-5 ${sides.length === 2 ? "md:grid-cols-2" : ""}`}>
        {sides.map((side) => <RunReplayCard key={side.key} side={side} time={time} />)}
      </div>

      <MotionContractSummary sides={sides} />

      <LocomotionEnvelopeEvidence sides={sides} time={time} />

      <WorldMotionEvidence sides={sides} time={time} />

      <OutcomeStrip sides={sides} />

      {events.length ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2"><Gauge className="size-4 text-cyan-200" /> Evidence events</CardTitle>
            <CardDescription>Seek the shared clock without changing Run evidence.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {events.map(({ side, event }, index) => (
              <Button
                key={`${side}-${event.type}-${event.time}-${index}`}
                size="sm"
                variant="secondary"
                onClick={() => seek(atOrBefore(clockTimes, Number(event.time)))}
              >
                <Badge variant="secondary" className="px-1.5 py-0">{side}</Badge>
                {Number(event.time).toFixed(2)}s · {event.type ?? "event"}
              </Button>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <div className="flex items-center gap-2 text-xs text-slate-500">
        {copyStatus.startsWith("Copied") ? <Check className="size-3.5 text-emerald-300" /> : <Clipboard className="size-3.5" />}
        {copyStatus}
      </div>
    </div>
  );
}
