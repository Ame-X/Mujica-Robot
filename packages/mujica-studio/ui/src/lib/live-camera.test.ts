import { describe, expect, test } from "bun:test";
import { followCamera, sceneFocusPoint } from "./live-camera";

describe("live scene camera", () => {
  test("frames non-plane geoms in world coordinates", () => {
    expect(sceneFocusPoint(
      [{ type: 0 }, { type: 6 }, { type: 6 }],
      [[10, 10, 0], [1, 0, 0.2], [3, 0, 0.2]],
      [99, 99, 99],
    )).toEqual([2, 0, 0.2]);
  });

  test("falls back to qpos when only the ground plane is present", () => {
    expect(sceneFocusPoint([{ type: 0 }], [[0, 0, 0]], [1.5, -0.2, 0.3])).toEqual([1.5, -0.2, 0.3]);
  });

  test("places the first camera from a fixed offset and then follows without overwriting orbit", () => {
    const first = followCamera(null, [0, 0, 0.2], [0, 0, 0], [0, 0, 0], [1.4, -1.8, 0.95]);
    expect(first.camera).toEqual([1.4, -1.8, 1.15]);
    expect(first.target).toEqual([0, 0, 0.2]);

    const orbited = followCamera(
      [0, 0, 0.2],
      [0.8, 0, 0.2],
      [0.2, -2.5, 1.5],
      [0.1, -0.2, 0.25],
      [1.4, -1.8, 0.95],
    );
    expect(orbited.camera).toEqual([1.0, -2.5, 1.5]);
    expect(orbited.target).toEqual([0.9, -0.2, 0.25]);
  });
});
