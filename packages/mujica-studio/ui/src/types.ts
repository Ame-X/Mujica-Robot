export type JsonScalar = string | number | boolean | null;

export interface StudioReplay {
  id: string;
  renderer?: string;
  mujocoVersion?: string;
  renderMode?: "webgl-scene-v1";
  sceneScript?: string;
  sceneHash?: string;
  frameBase?: string;
  frameCount: number;
  sourceFrameCount?: number;
  sourceFrameIndices?: number[];
  frameTimes?: number[];
  sampling?: {
    kind?: string;
    sourceStride?: number;
    targetFramesPerSecond?: number;
    maximumFrames?: number;
    footContactThresholdNewton?: number;
    candidateFrameCount?: number;
    selectedFrameCount?: number;
    semanticCandidateFrameCount?: number;
    semanticSelectedFrameCount?: number;
    semanticDroppedFrameCount?: number;
  };
  settings?: {
    width?: number;
    height?: number;
  };
}

export interface ReplaySceneModel {
  geoms: Array<{
    id: number;
    name: string;
    type: number;
    size: [number, number, number];
    rgba: [number, number, number, number];
  }>;
}

export interface ReplaySceneFrame {
  qpos: number[];
  geomPositions: number[][];
  geomMatrices: number[][];
}

export interface ReplayScene {
  version: 1;
  kind: "mujica-webgl-replay-scene";
  replayId: string;
  model: ReplaySceneModel;
  frames: ReplaySceneFrame[];
}

export interface MotionQuality {
  actionSlewRatePerSec?: number[];
  jointJerkRadPerSec3?: number[];
  footSlipSpeedMps?: number[];
  footContactImpactNPerSec?: number[];
  [key: string]: unknown;
}

export interface ControllerTelemetry {
  mode?: string;
  phase?: string;
  filteredMotionCommand?: number[];
  locomotionRegime?: string;
  locomotionEnvelopeSpeedMps?: number;
  locomotionEnvelopeFrequencyHz?: number;
  locomotionEnvelopeDutyFactor?: number;
  disturbanceBraking?: boolean;
  fallenPose?: string;
  recoveryPose?: string;
  supportFeet?: number;
  targetStreakSteps?: number;
  transitionReason?: string;
  recoveryCompleted?: boolean;
  runtimeSchedule?: {
    kind: "deterministic-multi-rate-v1";
    completedStep: number;
    nextStep: number;
    dueStages: string[];
    stages: Array<{
      id: string;
      periodSteps: number;
      phaseSteps: number;
      invocationCount: number;
    }>;
  };
  policyActorExecution?: {
    kind: "deterministic-actor-hold-v1";
    periodSteps: number;
    phaseSteps: 0;
    hold: "zero-order-hold";
    completedStep: number;
    nextStep: number;
    due: boolean;
    inferenceCount: number;
  };
  [key: string]: unknown;
}

export interface TrajectoryRow {
  time?: number;
  step?: number;
  qpos?: number[];
  healthy?: boolean;
  pitchRad?: number;
  bodyTiltRad?: number;
  motionCommand?: number[];
  measuredMotion?: number[];
  footContactForce?: number[];
  action?: number[];
  motionQuality?: MotionQuality;
  missionStage?: string;
  controllerPhase?: string;
  controllerTelemetry?: ControllerTelemetry;
  recoveryTargetSatisfied?: boolean;
  recoveryTargetProgress?: number;
  recoveryTargetProgressComponents?: Record<string, number>;
  recoveryStableProgress?: number;
  recoveryStableLatched?: boolean;
  recoveryStableAtSeconds?: number;
  recoveryDeadlineExpired?: boolean;
  recoveryDeadlineExpiredAtSeconds?: number;
  jointLimitMarginRad?: number;
  disallowedSelfContact?: boolean;
  [key: string]: unknown;
}

export interface RunEvent {
  time?: number;
  type?: string;
  healthy?: boolean;
  [key: string]: unknown;
}

export interface ControllerPerformance {
  version: 1;
  kind: "host-controller-timing";
  sampleCount: number;
  controlHz: number;
  controlPeriodMs: number;
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maximumMs: number;
  deadlineMissCount: number;
  deadlineMissFraction: number;
  totalControllerSeconds: number;
  authorityBoundary: {
    hostSpecific: true;
    includedInResultHash: false;
    judgeAuthority: false;
    hardwareDeadlineEvidence: false;
  };
  runtimeSchedule?: {
    kind: "deterministic-multi-rate-v1";
    stages: Array<{
      id: string;
      periodSteps: number;
      phaseSteps: number;
      requestedRateHz: number;
      sampleCount: number;
      meanMs: number;
      p95Ms: number;
      p99Ms: number;
      maximumMs: number;
    }>;
  };
  policyActorExecution?: {
    kind: "deterministic-actor-hold-v1";
    periodSteps: number;
    phaseSteps: 0;
    hold: "zero-order-hold";
    requestedRateHz: number;
    sampleCount: number;
    meanMs: number;
    p95Ms: number;
    p99Ms: number;
    maximumMs: number;
    callbackDeadlineMs: number;
    deadlineMissCount: number;
  };
}

export interface StudioRun {
  id: string;
  modelHash?: string;
  trajectoryHash?: string;
  manifest?: {
    resultHash?: string;
    seed?: number;
    trainingSteps?: number;
    policyCheckpoint?: DiagnosticPolicyCheckpoint | null;
  };
  subject?: {
    assembly?: string;
    controller?: string;
    policy?: string;
  };
  inputs?: {
    task?: { id?: string; [key: string]: unknown };
    scenario?: { id?: string; [key: string]: unknown };
    objective?: {
      id?: string;
      gates?: Record<string, number>;
      [key: string]: unknown;
    };
  };
  trajectory: {
    total: number;
    stride?: number;
    sourceIndices?: number[];
    rows: TrajectoryRow[];
  };
  events?: {
    total?: number;
    rows?: RunEvent[];
  };
  metrics?: Record<string, unknown>;
  performance?: ControllerPerformance | null;
}

export interface DiagnosticPolicyCheckpoint {
  version: 1;
  kind: "diagnostic-policy-checkpoint";
  policy: string;
  policyHash: string;
  steps: number;
  modelHash: string;
  normalizerHash: string;
  evaluationHash: string;
  checkpointHash: string;
  authorityBoundary: {
    kind: "diagnostic-checkpoint";
    promotionAuthority: false;
    hardwareExecutionAuthority: false;
  };
}

export interface CapabilityStage {
  id: string;
  name?: string;
  question?: string;
  status: string;
  evidenceScopes?: Array<{
    assembly: string;
    controller: string;
    benchmark: string;
    revision?: string;
  }>;
  scenarios?: Array<Record<string, unknown>>;
  exitCriteria?: string[];
}

export interface StudioReplaySelection {
  selectedRun: StudioRun | null;
  selectedReplay: StudioReplay | null;
  comparisonRun: StudioRun | null;
  comparisonReplay: StudioReplay | null;
}

export interface StudioSnapshot extends StudioReplaySelection {
  version: number;
  kind: "mujica-studio-snapshot";
  renderer: {
    id: string;
    sourceHash: string;
  };
  project: {
    id: string;
    name: string;
  };
  charter: {
    title: string;
    proposition: string;
    capabilityStages: CapabilityStage[];
    northStar: {
      statement: string;
      stage?: string;
      benchmark?: string;
    };
  };
  currentDesignStudy?: {
    result?: {
      outcome?: string;
    };
  } | null;
  currentDesignProbe?: {
    result?: {
      outcome?: string;
      gatePassed?: boolean;
      nextDevelopmentEmphasis?: string;
    };
  } | null;
  currentDesignSeries?: {
    result?: {
      id?: string;
      retainedProbe?: string;
      exhaustedInterventionClasses?: string[];
      sourceClosureComplete?: boolean;
      route?: {
        nextDevelopmentEmphasis?: string;
        nextSurface?: string;
        rationale?: string;
        switchCondition?: string;
      };
      experiments?: Array<Record<string, unknown>>;
    };
  } | null;
  selectedRun: StudioRun | null;
  selectedReplay: StudioReplay | null;
  comparisonRun: StudioRun | null;
  comparisonReplay: StudioReplay | null;
  selectedResearchReview?: {
    review?: Record<string, unknown>;
  } | null;
  runs: Array<Record<string, unknown>>;
  policies: Array<Record<string, unknown>>;
  researchSessions: Array<{
    experiments?: unknown[];
  }>;
}

export interface StudioRouteManifest {
  version: 1;
  kind: "mujica-studio-route-manifest";
  renderer: StudioSnapshot["renderer"];
  project: StudioSnapshot["project"];
  defaultRoute: string;
  paths: {
    project: string;
    designs: string;
    runs: string;
    compare: string | null;
  };
  packagedRuns: Array<{
    id: string;
    path: string;
    hasReplay: boolean;
    role: "selected" | "comparison";
  }>;
  live?: {
    version: 1;
    sessionId: string;
    capability: string;
    endpointBase: string;
  };
}

export type LiveSessionStatus = "created" | "ready" | "running" | "paused" | "completed" | "failed" | "terminated";

export interface LiveModelDescription {
  version: 1;
  kind: "model";
  sessionId: string;
  project: { id: string; name: string };
  subject: { assembly: string; controller: string; task: string; scenario: string; seed: number };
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
}

export interface LiveStateFrame {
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
}

export interface LiveSessionState {
  version: 1;
  kind: "state";
  sessionId: string;
  status: LiveSessionStatus;
  attempt: number;
  step: number;
  simulationTimeSeconds: number;
  message?: string;
}

export interface LiveSessionReceipt {
  version: 1;
  kind: "receipt";
  commandId: string;
  command: string;
  request?: Record<string, unknown>;
  accepted: boolean;
  status: LiveSessionStatus;
  attempt: number;
  step: number;
  simulationTimeSeconds: number;
  reason?: string;
}

export interface LiveSessionEvent {
  version: 1;
  kind: "event";
  sessionId: string;
  attempt: number;
  event: Record<string, unknown>;
}

export type LiveSessionMessage = LiveModelDescription | LiveStateFrame | LiveSessionState | LiveSessionReceipt | LiveSessionEvent;

export interface ProjectRouteData {
  version: 1;
  kind: "mujica-studio-project-route";
  project: StudioSnapshot["project"];
  inception: {
    status: "RESEARCH_COMPLETE" | "DEMO_FIXTURE_ONLY";
    mode: "robot-development" | "demo-fixture";
    studyHash?: string;
    purpose?: string;
    promotionGate?: string;
    study?: {
      decision: {
        route: "adapt" | "fork" | "combine" | "original";
        selectedSources: string[];
      };
      discovery: {
        tracks: Array<{ id: string; question: string }>;
        knownUnknowns: string[];
        refreshTriggers: string[];
      };
      sources: Array<{ id: string; name: string }>;
    };
  };
  charter: StudioSnapshot["charter"];
  renderer: StudioSnapshot["renderer"];
  developmentReview: Record<string, unknown> | null;
  developmentWorkOrder: Record<string, unknown> | null;
  currentDesignProbe: StudioSnapshot["currentDesignProbe"];
  currentDesignSeries: StudioSnapshot["currentDesignSeries"];
  counts: {
    assemblies: number;
    runs: number;
    policies: number;
    researchSessions: number;
    researchExperiments: number;
    revisions: number;
  };
  selectedRunId: string | null;
  comparisonRunId: string | null;
}

export interface StudioAssembly {
  id: string;
  name?: string;
  hash?: string;
  totalMassKg?: number;
  componentCost?: number;
  components?: Array<Record<string, unknown>>;
  observationContract?: { size?: number; [key: string]: unknown };
  actionContract?: { size?: number; [key: string]: unknown };
}

export interface DesignRouteData {
  version: 1;
  kind: "mujica-studio-design-route";
  selectedAssembly: string;
  assemblies: StudioAssembly[];
  components: Array<Record<string, unknown>>;
  revisions: Array<Record<string, unknown>>;
  currentDesignStudy: Record<string, any> | null;
  currentDesignProbe: Record<string, any> | null;
  currentDesignSeries: Record<string, any> | null;
  capabilityStages: CapabilityStage[];
}

export interface RunSummary {
  id: string;
  seed?: number;
  completed?: boolean;
  resultHash?: string;
  assemblyHash?: string;
  controllerHash?: string;
  modelHash?: string;
  trainingSteps?: number;
  policyCheckpoint?: DiagnosticPolicyCheckpoint | null;
  mujocoVersion?: string;
  [key: string]: unknown;
}

export interface RunsRouteData {
  version: 1;
  kind: "mujica-studio-runs-route";
  runs: RunSummary[];
  packagedRuns: StudioRouteManifest["packagedRuns"];
}

export interface RunRouteData {
  version: 1;
  kind: "mujica-studio-run-route";
  run: StudioRun;
  replay: StudioReplay | null;
  role: "selected" | "comparison";
}

export interface CompareRouteData {
  version: 1;
  kind: "mujica-studio-compare-route";
  runs: {
    left: { id: string; path: string };
    right: { id: string; path: string };
  };
  selectedResearchReview: Record<string, unknown> | null;
  authorityCounterfactual: Record<string, unknown> | null;
  researchTimeline: Record<string, unknown> | null;
}

export interface ReplaySide {
  key: "A" | "B";
  run: StudioRun;
  replay: StudioReplay | null;
}

export interface MappedReplayFrame {
  frameIndex: number;
  frameTime: number;
  rowIndex: number;
  row: TrajectoryRow | null;
}
