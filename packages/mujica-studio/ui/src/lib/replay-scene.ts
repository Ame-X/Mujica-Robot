import * as React from "react";
import type { ReplayScene, StudioReplay } from "@/types";

declare global {
  interface Window {
    __MUJICA_STUDIO_REPLAY_SCENES__?: Record<string, ReplayScene>;
  }
}

const sceneRequests = new Map<string, Promise<ReplayScene>>();

function verifiedScene(replay: StudioReplay): ReplayScene {
  const scene = window.__MUJICA_STUDIO_REPLAY_SCENES__?.[replay.id];
  if (
    !scene
    || scene.version !== 1
    || scene.kind !== "mujica-webgl-replay-scene"
    || scene.replayId !== replay.id
    || !Array.isArray(scene.model?.geoms)
    || !Array.isArray(scene.frames)
    || scene.frames.length !== replay.frameCount
  ) throw new Error(`Replay scene '${replay.id}' did not publish its verified frame contract`);
  return scene;
}

function loadReplayScene(replay: StudioReplay): Promise<ReplayScene> {
  const existing = window.__MUJICA_STUDIO_REPLAY_SCENES__?.[replay.id];
  if (existing) return Promise.resolve(verifiedScene(replay));
  if (!replay.sceneScript) return Promise.reject(new Error(`Replay '${replay.id}' has no WebGL scene script`));
  let request = sceneRequests.get(replay.id);
  if (!request) {
    request = new Promise<ReplayScene>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = replay.sceneScript!;
      script.onload = () => {
        script.remove();
        try { resolve(verifiedScene(replay)); }
        catch (error) { reject(error); }
      };
      script.onerror = () => {
        script.remove();
        reject(new Error(`Replay scene '${script.src}' could not be loaded`));
      };
      document.head.append(script);
    });
    sceneRequests.set(replay.id, request);
  }
  return request;
}

export function useReplayScene(replay: StudioReplay | null): {
  scene: ReplayScene | null;
  error: Error | null;
  loading: boolean;
} {
  const webglReplay = replay?.renderMode === "webgl-scene-v1" ? replay : null;
  const [state, setState] = React.useState<{
    id: string | null;
    scene: ReplayScene | null;
    error: Error | null;
  }>({ id: null, scene: null, error: null });

  React.useEffect(() => {
    let current = true;
    if (!webglReplay) {
      setState({ id: null, scene: null, error: null });
      return () => { current = false; };
    }
    void loadReplayScene(webglReplay).then(
      (scene) => { if (current) setState({ id: webglReplay.id, scene, error: null }); },
      (error: unknown) => {
        if (current) setState({
          id: webglReplay.id,
          scene: null,
          error: error instanceof Error ? error : new Error(String(error)),
        });
      },
    );
    return () => { current = false; };
  }, [webglReplay?.id, webglReplay?.sceneScript]);

  return {
    scene: state.id === webglReplay?.id ? state.scene : null,
    error: state.id === webglReplay?.id ? state.error : null,
    loading: Boolean(webglReplay) && state.id !== webglReplay?.id,
  };
}
