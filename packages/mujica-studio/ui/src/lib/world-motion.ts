import type { TrajectoryRow } from "@/types";

export interface WorldPoint {
  x: number;
  y: number;
  time: number;
}
export interface WorldBounds {
  minimumX: number;
  maximumX: number;
  minimumY: number;
  maximumY: number;
}

function decimate<T>(values: T[], maximum: number): T[] {
  if (values.length <= maximum) return values;
  return Array.from({ length: maximum }, (_, index) => (
    values[Math.round(index * (values.length - 1) / (maximum - 1))]!
  ));
}

export function worldTrajectory(
  rows: TrajectoryRow[],
  maximumPoints = 600,
): WorldPoint[] {
  const points = rows.flatMap((row) => {
    const x = Number(row.qpos?.[0]);
    const y = Number(row.qpos?.[1]);
    const time = Number(row.time ?? 0);
    return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(time)
      ? [{ x, y, time }]
      : [];
  });
  return decimate(points, Math.max(2, maximumPoints));
}

export function targetWorldTrajectory(
  metrics: Record<string, unknown> | undefined,
  origin: WorldPoint | undefined,
): WorldPoint[] {
  if (!origin || !Array.isArray(metrics?.commandPhases)) return [];
  let x = origin.x;
  let y = origin.y;
  const points: WorldPoint[] = [{ ...origin }];
  for (const raw of metrics.commandPhases) {
    if (!raw || typeof raw !== "object") continue;
    const phase = raw as Record<string, unknown>;
    const displacement = phase.targetPlanarDisplacement;
    if (!Array.isArray(displacement)) continue;
    const deltaX = Number(displacement[0]);
    const deltaY = Number(displacement[1]);
    if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) continue;
    x += deltaX;
    y += deltaY;
    points.push({
      x,
      y,
      time: Number(phase.endSeconds ?? points.at(-1)?.time ?? 0),
    });
  }
  return points;
}

export function squareWorldBounds(
  groups: WorldPoint[][],
  minimumSpan = 0.1,
): WorldBounds {
  const points = groups.flat();
  if (!points.length) {
    return {
      minimumX: -minimumSpan / 2,
      maximumX: minimumSpan / 2,
      minimumY: -minimumSpan / 2,
      maximumY: minimumSpan / 2,
    };
  }
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const centerX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const centerY = (Math.min(...ys) + Math.max(...ys)) / 2;
  const span = Math.max(
    minimumSpan,
    Math.max(...xs) - Math.min(...xs),
    Math.max(...ys) - Math.min(...ys),
  ) * 1.2;
  return {
    minimumX: centerX - span / 2,
    maximumX: centerX + span / 2,
    minimumY: centerY - span / 2,
    maximumY: centerY + span / 2,
  };
}
