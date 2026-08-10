import { describe, expect, test } from "bun:test";
import { assessLocomotionEnvelope } from "./locomotion-envelope";
import type { StudioRun } from "@/types";

function envelopeRun(): StudioRun {
  return {
    id: "run-envelope",
    inputs: {
      objective: {
        gates: {
          minimumLocomotionPeakSpeedMps: 0.22,
          minimumAccelerationTransitionCount: 2,
          minimumDecelerationTransitionCount: 1,
          minimumAccelerationTerminalDirectedSpeedGainMps: 0.04,
          minimumDecelerationTerminalDirectedSpeedReductionMps: 0.04,
          minimumRunningAirbornePhaseCount: 1,
          minimumRunningAirborneDurationSeconds: 0.015,
          maximumPlanarBrakingSettlingTimeSeconds: 1.2,
          maximumStopPlanarDriftM: 0.08,
          minimumStableStandingDwellSeconds: 0.25,
        },
      },
    },
    metrics: {
      maximumCommandedPhaseTerminalDirectedSpeedMps: 0.247,
      accelerationTransitionCount: 2,
      decelerationTransitionCount: 1,
      minimumAccelerationTerminalDirectedSpeedGainMps: 0.081,
      minimumDecelerationTerminalDirectedSpeedReductionMps: 0.032,
      peakSpeedAirbornePhaseCount: 1,
      minimumPeakSpeedPhaseMaximumAirborneDurationSeconds: 0.02,
      maximumPlanarBrakingSettlingTimeSeconds: 0.75,
      maximumStopPlanarDriftM: 0.015,
      finalStableStandingDwellSeconds: 2.2,
      commandPhases: [
        {
          index: 0,
          atSeconds: 0,
          endSeconds: 1,
          commandedPlanarSpeedMps: 0,
          meanDirectedPlanarSpeedMps: null,
          terminalDirectedPlanarSpeedMps: null,
          physicalSupportEvidenceAvailable: true,
          meanPhysicalSupportCount: 4,
          airborneFraction: 0,
          maximumAirborneDurationSeconds: 0,
          diagonalSupportFraction: 0,
        },
        {
          index: 1,
          atSeconds: 1,
          endSeconds: 3,
          commandedPlanarSpeedMps: 0.12,
          meanDirectedPlanarSpeedMps: 0.084,
          terminalDirectedPlanarSpeedMps: 0.092,
          physicalSupportEvidenceAvailable: true,
          meanPhysicalSupportCount: 2,
          airborneFraction: 0,
          maximumAirborneDurationSeconds: 0,
          diagonalSupportFraction: 0.8,
        },
        {
          index: 2,
          atSeconds: 3,
          endSeconds: 5,
          commandedPlanarSpeedMps: 0.2,
          meanDirectedPlanarSpeedMps: 0.165,
          terminalDirectedPlanarSpeedMps: 0.177,
          physicalSupportEvidenceAvailable: true,
          meanPhysicalSupportCount: 1.8,
          airborneFraction: 0.1,
          maximumAirborneDurationSeconds: 0.02,
          diagonalSupportFraction: 0.7,
        },
      ],
      locomotionSpeedTransitions: [
        {
          fromPhaseIndex: 1,
          toPhaseIndex: 2,
          kind: "acceleration",
          commandedSpeedChangeMps: 0.08,
          measuredSpeedChangeMps: 0.081,
          signedResponseMps: 0.081,
        },
      ],
    },
    trajectory: {
      total: 4,
      rows: [
        {
          time: 0,
          motionCommand: [0, 0, 0],
          measuredMotion: [0, 0, 0],
          footContactForce: [8, 8, 8, 8],
          missionStage: "start",
          controllerTelemetry: {
            mode: "stand",
            filteredMotionCommand: [0, 0, 0],
            locomotionRegime: "stand",
          },
        },
        {
          time: 1,
          motionCommand: [0.12, 0, 0],
          measuredMotion: [0.02, 0, 0],
          footContactForce: [8, 0, 0, 8],
          missionStage: "launch",
          controllerTelemetry: {
            mode: "locomotion",
            filteredMotionCommand: [0.03, 0, 0],
            locomotionRegime: "walk",
          },
        },
        {
          time: 1.2,
          motionCommand: [0.12, 0, 0],
          measuredMotion: [0.1, 0, 0],
          footContactForce: [0, 0, 0, 0],
          missionStage: "launch",
          controllerTelemetry: {
            mode: "locomotion",
            filteredMotionCommand: [0.09, 0, 0],
            locomotionRegime: "walk",
          },
        },
        {
          time: 3,
          motionCommand: [0, 0, 0],
          measuredMotion: [-0.01, 0, 0],
          footContactForce: [8, 8, 8, 8],
          missionStage: "stop",
          controllerTelemetry: {
            mode: "stand",
            filteredMotionCommand: [0, 0, 0],
            locomotionRegime: "stand",
          },
        },
      ],
    },
  };
}

describe("locomotion envelope assessment", () => {
  test("projects Runtime speed phases, transitions, and opt-in Objective gates", () => {
    const assessment = assessLocomotionEnvelope(envelopeRun());
    expect(assessment).toMatchObject({
      evidenceSource: "runtime-speed-envelope",
      peakMeasuredSpeedMps: 0.247,
      accelerationTransitionCount: 2,
      decelerationTransitionCount: 1,
      phases: [
        { index: 0, commandedSpeedMps: 0, terminalDirectedSpeedMps: null },
        { index: 1, commandedSpeedMps: 0.12, terminalDirectedSpeedMps: 0.092 },
        { index: 2, commandedSpeedMps: 0.2, terminalDirectedSpeedMps: 0.177 },
      ],
      transitions: [
        {
          fromPhaseIndex: 1,
          toPhaseIndex: 2,
          kind: "acceleration",
          signedResponseMps: 0.081,
        },
      ],
    });
    expect(assessment.trace.slice(0, 2)).toMatchObject([
      {
        timeSeconds: 0,
        missionStage: "start",
        regime: "stand",
        commandedSpeedMps: 0,
        filteredSpeedMps: 0,
        measuredDirectedSpeedMps: 0,
        physicalSupportCount: 4,
        physicalFootCount: 4,
        airborne: false,
      },
      {
        timeSeconds: 1,
        missionStage: "launch",
        regime: "walk",
        commandedSpeedMps: 0.12,
        filteredSpeedMps: 0.03,
        measuredDirectedSpeedMps: 0.02,
        physicalSupportCount: 2,
        physicalFootCount: 4,
        airborne: false,
      },
    ]);
    expect(assessment.gates).toHaveLength(10);
    expect(assessment.gates.find((gate) => gate.id === "peak-speed")?.passed).toBe(true);
    expect(assessment.gates.find((gate) => gate.id === "deceleration-reduction")?.passed).toBe(false);
    expect(assessment.gates.find((gate) => gate.id === "braking-settling")).toMatchObject({
      passed: true,
      comparison: "maximum",
    });
    expect(assessment.gates.find((gate) => gate.id === "stable-hold")?.passed).toBe(true);
    expect(assessment.gates.find((gate) => gate.id === "running-airborne-phase-count")?.passed).toBe(true);
    expect(assessment.gates.find((gate) => gate.id === "running-airborne-duration")?.passed).toBe(true);
    expect(assessment.trace.at(-1)).toMatchObject({
      missionStage: "stop",
      regime: "stand",
      commandedSpeedMps: 0,
      physicalSupportCount: 4,
    });
    expect(assessment.trace.at(-1)?.measuredDirectedSpeedMps).toBeCloseTo(-0.01);
  });

  test("does not invent a speed-envelope claim from ordinary phase evidence", () => {
    const run = envelopeRun();
    run.metrics = {
      commandPhases: run.metrics?.commandPhases,
    };
    expect(assessLocomotionEnvelope(run)).toMatchObject({
      evidenceSource: "unavailable",
      transitions: [],
      gates: [],
    });
  });
});
