import { resolve } from "node:path";
import { ensureStudioRendererBundle, studioRendererSourceHash } from "./renderer";

export type LiveStudioBootstrap = {
  version: 1;
  kind: "mujica-live-studio-bootstrap";
  project: { id: string; name: string };
  sessionId: string;
  capability: string;
  endpointBase: string;
};

export async function prepareLiveStudioRenderer(
  projectRoot: string,
): Promise<{ bundleRoot: string; sourceHash: string }> {
  const sourceHash = await studioRendererSourceHash("live-interactive-studio-v1");
  return {
    sourceHash,
    bundleRoot: await ensureStudioRendererBundle(resolve(projectRoot), sourceHash),
  };
}
