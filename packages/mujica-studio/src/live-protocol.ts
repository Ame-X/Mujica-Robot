export const LIVE_STUDIO_PROTOCOL_VERSION = 1 as const;

export type LiveSessionStatus =
  | "created"
  | "ready"
  | "running"
  | "paused"
  | "completed"
  | "failed"
  | "terminated";

export type LiveSessionCommand =
  | { version: 1; id: string; kind: "resume" }
  | { version: 1; id: string; kind: "pause" }
  | { version: 1; id: string; kind: "step" }
  | { version: 1; id: string; kind: "reset" }
  | { version: 1; id: string; kind: "terminate" }
  | { version: 1; id: string; kind: "finalize" }
  | {
    version: 1;
    id: string;
    kind: "motion-command";
    value: [number, number, number];
  }
  | {
    version: 1;
    id: string;
    kind: "disturbance";
    forceNewton: number;
    directionXY: [number, number];
    durationSeconds: number;
  };

export type LiveSessionReceipt = {
  version: 1;
  kind: "receipt";
  commandId: string;
  command: LiveSessionCommand["kind"];
  request?: LiveSessionCommand;
  accepted: boolean;
  status: LiveSessionStatus;
  attempt: number;
  step: number;
  simulationTimeSeconds: number;
  reason?: string;
};

export type LiveModelDescription = {
  version: 1;
  kind: "model";
  sessionId: string;
  project: { id: string; name: string };
  subject: {
    assembly: string;
    controller: string;
    task: string;
    scenario: string;
    seed: number;
  };
  controlHz: number;
  displayHz: number;
  diagnosticTrace: boolean;
  horizonSeconds?: number;
  horizonSteps?: number;
  geoms: Array<{
    id: number;
    name: string;
    type: number;
    size: [number, number, number];
    rgba: [number, number, number, number];
  }>;
};

export type LiveStateFrame = {
  version: 1;
  kind: "frame";
  sessionId: string;
  status: LiveSessionStatus;
  attempt: number;
  sequence: number;
  step: number;
  time: number;
  qpos: number[];
  qvel: number[];
  motionCommand: [number, number, number];
  measuredMotion: [number, number, number];
  healthy: boolean;
  controllerPhase: string | null;
  controllerMode: string | null;
  footContactForce: number[] | null;
  geomPositions: number[][];
  geomMatrices: number[][];
  coalescedPhysicsSteps: number;
};

export type LiveSessionEvent = {
  version: 1;
  kind: "event";
  sessionId: string;
  attempt: number;
  event: Record<string, unknown>;
};

export type LiveSessionState = {
  version: 1;
  kind: "state";
  sessionId: string;
  status: LiveSessionStatus;
  attempt: number;
  step: number;
  simulationTimeSeconds: number;
  message?: string;
};

export type LiveSessionMessage =
  | LiveModelDescription
  | LiveStateFrame
  | LiveSessionEvent
  | LiveSessionReceipt
  | LiveSessionState;

const commandIdPattern = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;

function finiteNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Live Studio command '${field}' must be finite`);
  }
  return value;
}

function tuple(
  value: unknown,
  size: number,
  field: string,
): number[] {
  if (!Array.isArray(value) || value.length !== size) {
    throw new Error(`Live Studio command '${field}' must contain ${size} values`);
  }
  return value.map((item, index) => finiteNumber(item, `${field}[${index}]`));
}

export function parseLiveSessionCommand(value: unknown): LiveSessionCommand {
  if (typeof value !== "object" || value === null) {
    throw new Error("Live Studio command must be an object");
  }
  const input = value as Record<string, unknown>;
  if (input.version !== LIVE_STUDIO_PROTOCOL_VERSION) {
    throw new Error("Live Studio command protocol version is unsupported");
  }
  if (typeof input.id !== "string" || !commandIdPattern.test(input.id)) {
    throw new Error("Live Studio command id is invalid");
  }
  if (!["resume", "pause", "step", "reset", "terminate", "finalize", "motion-command", "disturbance"].includes(String(input.kind))) {
    throw new Error(`Unknown Live Studio command '${String(input.kind)}'`);
  }
  if (["resume", "pause", "step", "reset", "terminate", "finalize"].includes(String(input.kind))) {
    return { version: 1, id: input.id, kind: input.kind } as LiveSessionCommand;
  }
  if (input.kind === "motion-command") {
    const values = tuple(input.value, 3, "value");
    if (Math.abs(values[0]!) > 1 || Math.abs(values[1]!) > 1 || Math.abs(values[2]!) > 2) {
      throw new Error("Live Studio motion command exceeds the simulation bounds");
    }
    return { version: 1, id: input.id, kind: "motion-command", value: values as [number, number, number] };
  }
  const direction = tuple(input.directionXY, 2, "directionXY");
  const norm = Math.hypot(...direction);
  if (norm < 1e-9) throw new Error("Live Studio disturbance direction must be non-zero");
  const forceNewton = finiteNumber(input.forceNewton, "forceNewton");
  const durationSeconds = finiteNumber(input.durationSeconds, "durationSeconds");
  if (forceNewton <= 0 || forceNewton > 200) {
    throw new Error("Live Studio disturbance force must be within (0, 200] N");
  }
  if (durationSeconds < 0.01 || durationSeconds > 1) {
    throw new Error("Live Studio disturbance duration must be within [0.01, 1] seconds");
  }
  return {
    version: 1,
    id: input.id,
    kind: "disturbance",
    forceNewton,
    directionXY: direction.map((item) => item / norm) as [number, number],
    durationSeconds,
  };
}
