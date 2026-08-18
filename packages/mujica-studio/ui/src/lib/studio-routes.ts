import type { StudioRouteManifest } from "@/types";

export function studioHomePath(
  manifest: Pick<StudioRouteManifest, "live" | "defaultRoute">,
): string {
  if (manifest.live) return "/live";
  return manifest.defaultRoute || "/overview";
}

export function studioHomeLabel(
  manifest: Pick<StudioRouteManifest, "live" | "defaultRoute">,
): string {
  return manifest.live ? "Live session" : "Project overview";
}

export function historicalRoutesAvailable(
  manifest: Pick<StudioRouteManifest, "live" | "paths">,
): boolean {
  return !manifest.live && Boolean(manifest.paths.project);
}
