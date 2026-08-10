import { describe, expect, test } from "bun:test";
import {
  squareWorldBounds,
  targetWorldTrajectory,
  worldTrajectory,
} from "@/lib/world-motion";

describe("fixed-world motion evidence", () => {
  test("decimation retains exact first and last root positions", () => {
    const rows = Array.from({ length: 1_001 }, (_, index) => ({
      time: index / 100,
      qpos: [index / 1_000, -index / 2_000],
    }));
    const points = worldTrajectory(rows, 11);
    expect(points).toHaveLength(11);
    expect(points[0]?.x).toBe(0);
    expect(points[0]?.y).toBeCloseTo(0);
    expect(points.at(-1)).toMatchObject({ x: 1, y: -0.5 });
  });

  test("target path accumulates phase displacement without camera motion", () => {
    const target = targetWorldTrajectory({
      commandPhases: [
        { endSeconds: 1, targetPlanarDisplacement: [0.3, 0] },
        { endSeconds: 2, targetPlanarDisplacement: [-0.2, 0] },
        { endSeconds: 3, targetPlanarDisplacement: [0, 0.1] },
      ],
    }, { x: 1, y: 2, time: 0 });
    expect(target).toEqual([
      { x: 1, y: 2, time: 0 },
      { x: 1.3, y: 2, time: 1 },
      { x: 1.1, y: 2, time: 2 },
      { x: 1.1, y: 2.1, time: 3 },
    ]);
  });

  test("plot bounds preserve equal world-axis scale", () => {
    const bounds = squareWorldBounds([[
      { x: 0, y: 0, time: 0 },
      { x: 0.4, y: 0.1, time: 1 },
    ]]);
    expect(bounds.maximumX - bounds.minimumX)
      .toBeCloseTo(bounds.maximumY - bounds.minimumY);
  });
});
