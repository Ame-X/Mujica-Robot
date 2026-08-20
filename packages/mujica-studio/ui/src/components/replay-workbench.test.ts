import { describe, expect, test } from "bun:test";
import {
  controllerDiagnostics,
  evidenceStatus,
  phaseGateState,
  runOutcomeFailures,
  telemetry,
} from "./replay-workbench";
import type { StudioRun } from "@/types";

describe("replay workbench evidence status", () => {
  test("projects bounded controller transition diagnostics without dumping telemetry", () => {
    const diagnostics = controllerDiagnostics({
      locomotionFlightTransition: "measured-touchdown-v1",
      locomotionFlightRequestedMode: "grounded",
      locomotionFlightAppliedMode: "flight",
      locomotionFlightPendingMode: "grounded",
      locomotionFlightTransitionConstraint: "disturbance",
      locomotionRequestedFlightDutyFloor: 0.5,
      locomotionAppliedFlightDutyFloor: 0.42,
      locomotionFlightRearmRemainingSeconds: 1.23456,
      locomotionFlightTransitionPendingSeconds: 0.072,
      locomotionFlightTransitionSupportCount: 2,
      locomotionFlightTransitionContactOnsetCount: 1,
      locomotionFlightTransitionSwitchCount: 3,
      locomotionFlightRequestedAuthority: 0.9,
      locomotionFlightAuthority: 0.4,
      locomotionFlightTrackingReadiness: 0.75,
      locomotionFlightEntryArmed: true,
      locomotionFlightEntryStabilityDwellSeconds: 0.048,
      locomotionFlightEntryPlanarTrackingErrorMps: 0.061,
      locomotionFlightEntryYawRateErrorRadPerSec: 0.12,
      locomotionImpactParameterResidual: 99,
      desiredContactForcesN: [1, 2, 3, 4],
    });

    expect(diagnostics).toHaveLength(12);
    expect(diagnostics).toContainEqual(["Flight requested", "grounded"]);
    expect(diagnostics).toContainEqual(["Flight applied", "flight"]);
    expect(diagnostics).toContainEqual(["Applied duty floor", "0.420"]);
    expect(diagnostics).toContainEqual(["Tracking readiness", "0.750"]);
    expect(diagnostics).toContainEqual(["Entry armed", "true"]);
    expect(diagnostics).toContainEqual(["Entry stable dwell", "0.048"]);
    expect(diagnostics).not.toContainEqual([
      "Impact parameter residual",
      "99",
    ]);
  });

  test("does not call a later stable stand successful in-motion recovery", () => {
    const run: StudioRun = {
      id: "run-moving-recovery-timeout",
      trajectory: { total: 0, rows: [] },
      metrics: {
        stabilityEvaluationKind: "disturbance-recovery",
        stabilityTargetAchieved: true,
        recoveryTriggered: true,
        mission: {
          phases: [
            {
              id: "recover",
              intent: "recover",
              command: {
                linearVelocityMps: [0.28, 0],
                yawRateRadPerSec: 0,
              },
              timedOut: true,
            },
            {
              id: "stop",
              intent: "stop",
              timedOut: false,
            },
          ],
        },
      },
    };

    expect(evidenceStatus(run, null)).toEqual({
      label: "Recovery timed out",
      variant: "destructive",
    });
    expect(runOutcomeFailures(run)).toContain("Recovery timed out");
  });

  test("does not present local motion gates as a passing run after recovery timeout", () => {
    const run: StudioRun = {
      id: "run-local-motion-pass-overall-fail",
      trajectory: { total: 0, rows: [] },
      inputs: {
        objective: {
          gates: {
            minimumCommandedPlanarProgress: 0.5,
            minimumCommandedPlanarPathEfficiency: 0.5,
            maximumCommandedPlanarCrossTrackM: 0.2,
            maximumMissionPhaseTimeouts: 0,
            minimumMissionCompletion: 1,
          },
        },
      },
      metrics: {
        stabilityEvaluationKind: "disturbance-recovery",
        stabilityTargetAchieved: false,
        recoveryTriggered: true,
        commandedPlanarPhaseCount: 1,
        minimumCommandedPlanarProgress: 0.9,
        minimumCommandedPlanarPathEfficiency: 0.8,
        maximumCommandedPlanarCrossTrackM: 0.02,
        missionCompleted: 0,
        missionPhaseTimeoutCount: 1,
        mission: {
          phases: [{
            id: "recover",
            intent: "recover",
            timedOut: true,
          }],
        },
        commandPhases: [{
          index: 0,
          command: [0.3, 0, 0],
          targetPlanarDisplacement: [0.3, 0],
          actualPlanarDisplacement: [0.27, 0],
          planarProgress: 0.9,
          planarPathEfficiency: 0.8,
          planarCrossTrackM: 0.02,
        }],
      },
    };

    const state = phaseGateState(run);
    expect(state.variant).toBe("destructive");
    expect(state.label).toContain("Recovery timed out");
    expect(state.label.toLowerCase()).not.toContain("pass");
    expect(state.label.toLowerCase()).not.toContain("meet thresholds");
  });

  test("shows an honest empty for unset mission stage", () => {
    const run: StudioRun = {
      id: "run-mission-stage",
      trajectory: { total: 0, rows: [] },
    };

    expect(telemetry(run, null)).toContainEqual(["Mission stage", "—"]);
    expect(telemetry(run, {})).toContainEqual(["Mission stage", "—"]);
    expect(telemetry(run, { missionStage: "walk" })).toContainEqual(["Mission stage", "walk"]);
  });
});
