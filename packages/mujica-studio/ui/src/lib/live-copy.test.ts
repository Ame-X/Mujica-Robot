import { describe, expect, test } from "bun:test";
import {
  coalescedLabel,
  controllerFieldLabel,
  episodeProgress,
  liveControlHint,
  terminalContinueCopy,
} from "./live-copy";

describe("live session copy", () => {
  test("does not present missing controller telemetry as a broken dash", () => {
    expect(controllerFieldLabel(null)).toBe("not provided");
    expect(controllerFieldLabel("")).toBe("not provided");
    expect(controllerFieldLabel("locomotion")).toBe("locomotion");
  });

  test("explains coalesced display skips instead of a flickering raw count", () => {
    expect(coalescedLabel(0)).toBe("none this frame");
    expect(coalescedLabel(1)).toBe("1 skipped");
    expect(coalescedLabel(3)).toBe("3 skipped");
  });

  test("shows the authored 4 s / 200-step hexapod horizon", () => {
    const progress = episodeProgress({
      step: 87,
      timeSeconds: 1.74,
      horizonSteps: 200,
      horizonSeconds: 4,
    });
    expect(progress.label).toBe("87 / 200 · 1.74 / 4.00 s");
    expect(progress.fraction).toBeCloseTo(0.435);
  });

  test("tells the operator to reset after COMPLETED and why Save compact is disabled", () => {
    expect(liveControlHint({
      action: "step",
      connected: true,
      running: false,
      terminal: true,
    })).toBe("Episode finished. Reset to continue.");
    expect(liveControlHint({
      action: "save",
      connected: true,
      running: true,
      terminal: false,
      sessionId: "live-hex",
    })).toContain("Pause or wait for COMPLETED");
    expect(liveControlHint({
      action: "reset",
      connected: true,
      running: false,
      terminal: true,
    })).toContain("in-session attempt");
    expect(terminalContinueCopy("completed", { label: "200 / 200 · 4.00 / 4.00 s" }))
      .toContain("Reset to continue");
  });
});
