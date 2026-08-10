import { describe, expect, test } from "bun:test";
import { assessCommandMotion } from "./motion-assessment";
import type { StudioRun, TrajectoryRow } from "@/types";

function quaternionRow(
  commandStep: number,
  x: number,
  yaw: number,
): TrajectoryRow {
  return {
    commandStep,
    step: commandStep + 1,
    time: commandStep + 1,
    qpos: [
      x,
      0,
      0.4,
      Math.cos(yaw / 2),
      0,
      0,
      Math.sin(yaw / 2),
    ],
  };
}

describe("command motion assessment", () => {
  test("reconstructs task intent for immutable legacy Runs without retroactive Judge authority", () => {
    const run: StudioRun = {
      id: "run-legacy-yaw",
      inputs: {
        task: {
          id: "yaw-redirection",
          name: "Reverse yaw direction and stop",
          controlHz: 1,
          durationSeconds: 5,
          motionCommandSchedule: [
            {
              atSeconds: 0,
              command: {
                linearVelocityMps: [0, 0],
                yawRateRadPerSec: 0.5,
              },
            },
            {
              atSeconds: 2,
              command: {
                linearVelocityMps: [0, 0],
                yawRateRadPerSec: -0.5,
              },
            },
            {
              atSeconds: 4,
              command: {
                linearVelocityMps: [0, 0],
                yawRateRadPerSec: 0,
              },
            },
          ],
        },
      },
      trajectory: {
        total: 5,
        rows: [
          quaternionRow(0, 0, 0.2),
          quaternionRow(1, 0.02, 0.5),
          quaternionRow(2, 0.04, 0.3),
          quaternionRow(3, 0.05, 0.1),
          quaternionRow(4, 0.15, 0.1),
        ],
      },
    };

    const assessment = assessCommandMotion(run);
    expect(assessment).toMatchObject({
      evidenceSource: "studio-derived-legacy",
      taskName: "Reverse yaw direction and stop",
      yaw: { targetRotationRad: 2 },
    });
    expect(assessment.yaw.progress).toBeCloseTo(0.35);
    expect(assessment.uncommandedPlanarPathM).toBeCloseTo(0.15);
    expect(assessment.maximumStopPlanarExcursionM).toBeCloseTo(0.1);
    expect(assessment.intent).toBe(
      "yaw +0.50 rad/s · 2.00s → yaw -0.50 rad/s · 2.00s → stop · 1.00s",
    );
  });

  test("prefers authoritative Runtime phase metrics and separates useful motion from root path", () => {
    const run: StudioRun = {
      id: "run-phase-aware",
      inputs: { task: { id: "forward", name: "Forward then stop" } },
      metrics: {
        commandPhases: [
          {
            index: 0,
            kind: "planar",
            atSeconds: 0,
            endSeconds: 2,
            durationSeconds: 2,
            command: [0.12, 0, 0],
            actualPlanarDisplacement: [0.06, 0.01],
            targetPlanarDisplacement: [0.24, 0],
            planarProgress: 0.25,
            planarPathLengthM: 0.4,
            planarPathEfficiency: 0.15,
            planarCrossTrackM: 0.01,
            actualYawChangeRad: 0,
            targetYawChangeRad: 0,
            yawProgress: null,
            maximumPlanarExcursionM: 0.07,
            maximumYawExcursionRad: 0.02,
          },
          {
            index: 1,
            kind: "stop",
            atSeconds: 2,
            endSeconds: 3,
            durationSeconds: 1,
            command: [0, 0, 0],
            actualPlanarDisplacement: [0.02, 0],
            targetPlanarDisplacement: [0, 0],
            planarProgress: null,
            planarPathLengthM: 0.03,
            planarPathEfficiency: null,
            planarCrossTrackM: null,
            actualYawChangeRad: 0.01,
            targetYawChangeRad: 0,
            yawProgress: null,
            maximumPlanarExcursionM: 0.025,
            maximumYawExcursionRad: 0.01,
          },
        ],
      },
      trajectory: { total: 0, rows: [] },
    };

    expect(assessCommandMotion(run)).toMatchObject({
      evidenceSource: "runtime-phase-metrics",
      planar: {
        targetDistanceM: 0.24,
        signedDistanceM: 0.06,
        rootPathM: 0.4,
        directedPathFraction: 0.15,
      },
      uncommandedPlanarPathM: 0.03,
      maximumStopPlanarExcursionM: 0.025,
    });
  });
});
