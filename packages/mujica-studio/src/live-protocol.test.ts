import { describe, expect, test } from "bun:test";
import { parseLiveSessionCommand } from "./live-protocol";
import { liveStudioHtml } from "./renderer";

describe("Live Studio protocol", () => {
  test("accepts bounded lifecycle and normalized disturbance commands", () => {
    expect(parseLiveSessionCommand({ version: 1, id: "resume-1", kind: "resume" })).toEqual({
      version: 1,
      id: "resume-1",
      kind: "resume",
    });
    expect(parseLiveSessionCommand({ version: 1, id: "finalize-1", kind: "finalize" }).kind).toBe("finalize");
    expect(parseLiveSessionCommand({
      version: 1,
      id: "push-1",
      kind: "disturbance",
      forceNewton: 20,
      directionXY: [3, 4],
      durationSeconds: 0.2,
    })).toEqual({
      version: 1,
      id: "push-1",
      kind: "disturbance",
      forceNewton: 20,
      directionXY: [0.6, 0.8],
      durationSeconds: 0.2,
    });
  });

  test("rejects unbounded or ambiguous mutations", () => {
    expect(() => parseLiveSessionCommand({ version: 1, id: "x", kind: "python", code: "pass" })).toThrow("Unknown");
    expect(() => parseLiveSessionCommand({ version: 1, id: "x", kind: "motion-command", value: [5, 0, 0] })).toThrow("bounds");
    expect(() => parseLiveSessionCommand({ version: 1, id: "x", kind: "disturbance", forceNewton: 20, directionXY: [0, 0], durationSeconds: 0.2 })).toThrow("non-zero");
    expect(() => parseLiveSessionCommand({ version: 1, id: "x", kind: "disturbance", forceNewton: 500, directionXY: [1, 0], durationSeconds: 0.2 })).toThrow("200");
  });

  test("embeds /live as the live Studio default route", () => {
    const html = liveStudioHtml({
      version: 1,
      kind: "mujica-studio-route-manifest",
      renderer: { id: "react-v2", sourceHash: "abc" },
      project: { id: "hexapod", name: "Hexapod" },
      defaultRoute: "/live",
      paths: { project: "", designs: "", runs: "", compare: null },
      packagedRuns: [],
      live: { version: 1, sessionId: "live-x", capability: "cap", endpointBase: "/api/live/v1" },
    });
    expect(html).toContain('"defaultRoute":"/live"');
    expect(html).toContain('"endpointBase":"/api/live/v1"');
  });
});
