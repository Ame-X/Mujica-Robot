import type { LiveModelDescription, LiveSessionStatus } from "@/types";

export function controllerFieldLabel(value: string | null | undefined): string {
  return value && value.trim() ? value : "not provided";
}

export function coalescedLabel(steps: number | null | undefined): string {
  if (steps == null) return "—";
  if (steps <= 0) return "none this frame";
  return steps === 1 ? "1 skipped" : `${steps} skipped`;
}

export function episodeProgress(input: {
  step: number;
  timeSeconds: number;
  horizonSteps?: number;
  horizonSeconds?: number;
}): { label: string; fraction: number | null } {
  const { step, timeSeconds, horizonSteps, horizonSeconds } = input;
  if (horizonSteps && horizonSteps > 0 && horizonSeconds && horizonSeconds > 0) {
    return {
      label: `${step} / ${horizonSteps} · ${timeSeconds.toFixed(2)} / ${horizonSeconds.toFixed(2)} s`,
      fraction: Math.min(1, Math.max(0, Math.max(step / horizonSteps, timeSeconds / horizonSeconds))),
    };
  }
  return {
    label: `${step} · ${timeSeconds.toFixed(3)} s`,
    fraction: null,
  };
}

export function liveControlHint(input: {
  action: "run" | "step" | "apply" | "push" | "save" | "reset";
  connected: boolean;
  running: boolean;
  terminal: boolean;
  sessionId?: string;
}): string {
  if (!input.connected && input.action !== "reset") return "Runtime is disconnected.";
  if (input.action === "reset") {
    return "Starts a new in-session attempt from the same recipe. Nothing is written to disk until you Save compact.";
  }
  if (input.action === "save") {
    const path = input.sessionId
      ? `.mujica/live-sessions/${input.sessionId}/`
      : ".mujica/live-sessions/<session>/";
    if (input.running) return `Pause or wait for COMPLETED before writing ${path}`;
    return `Writes a compact session artifact to ${path} in this project.`;
  }
  if (input.terminal) return "Episode finished. Reset to continue.";
  if (input.action === "step" && input.running) return "Pause before single-stepping.";
  return "";
}

export function terminalContinueCopy(
  status: LiveSessionStatus,
  progress: { label: string },
): string | null {
  if (status === "completed") {
    return `Episode complete (${progress.label}). Reset to continue, or Save compact to keep the in-session artifact.`;
  }
  if (status === "failed") return "Session failed. Reset to continue in this browser, or Terminate.";
  if (status === "terminated") return "Session terminated. Reset is in-session only; the Runtime process has already stopped.";
  return null;
}

export function liveHorizonFromModel(model: LiveModelDescription | null): {
  horizonSteps?: number;
  horizonSeconds?: number;
} {
  if (!model) return {};
  return {
    ...(model.horizonSteps != null ? { horizonSteps: model.horizonSteps } : {}),
    ...(model.horizonSeconds != null ? { horizonSeconds: model.horizonSeconds } : {}),
  };
}
