import { describe, expect, test } from "bun:test";
import {
  historicalRoutesAvailable,
  studioHomeLabel,
  studioHomePath,
} from "./studio-routes";

const historical = {
  defaultRoute: "/overview",
  paths: { project: "./data/project.json", designs: "./data/designs.json", runs: "./data/runs.json", compare: null },
};

const live = {
  defaultRoute: "/live",
  live: {
    version: 1 as const,
    sessionId: "live-test",
    capability: "cap",
    endpointBase: "/api/live/v1",
  },
  paths: { project: "", designs: "", runs: "", compare: null },
};

describe("Studio route homes", () => {
  test("sends live 404 and missing historical routes to /live", () => {
    expect(studioHomePath(live)).toBe("/live");
    expect(studioHomeLabel(live)).toBe("Live session");
    expect(historicalRoutesAvailable(live)).toBe(false);
  });

  test("keeps historical Studio on its packaged overview", () => {
    expect(studioHomePath(historical)).toBe("/overview");
    expect(studioHomeLabel(historical)).toBe("Project overview");
    expect(historicalRoutesAvailable(historical)).toBe(true);
  });
});
