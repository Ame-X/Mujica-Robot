export const LIVE_CAMERA_DEFAULT_OFFSET: [number, number, number] = [1.6, -2.1, 1.05];

export type SceneGeom = { type: number };

export function sceneFocusPoint(
  geoms: SceneGeom[],
  geomPositions: number[][],
  qpos: number[],
): [number, number, number] {
  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  let count = 0;
  geoms.forEach((geom, index) => {
    if (geom.type === 0) return;
    const position = geomPositions[index];
    if (!position || position.length < 3) return;
    const x = position[0] ?? Number.NaN;
    const y = position[1] ?? Number.NaN;
    const z = position[2] ?? Number.NaN;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    sumX += x;
    sumY += y;
    sumZ += z;
    count += 1;
  });
  if (count > 0) return [sumX / count, sumY / count, sumZ / count];
  return [qpos[0] ?? 0, qpos[1] ?? 0, qpos[2] ?? 0.3];
}

export function followCamera(
  previousFocus: [number, number, number] | null,
  nextFocus: [number, number, number],
  camera: [number, number, number],
  target: [number, number, number],
  defaultOffset: [number, number, number] = LIVE_CAMERA_DEFAULT_OFFSET,
): { camera: [number, number, number]; target: [number, number, number] } {
  if (!previousFocus) {
    return {
      camera: [
        nextFocus[0] + defaultOffset[0],
        nextFocus[1] + defaultOffset[1],
        nextFocus[2] + defaultOffset[2],
      ],
      target: [...nextFocus],
    };
  }
  const dx = nextFocus[0] - previousFocus[0];
  const dy = nextFocus[1] - previousFocus[1];
  const dz = nextFocus[2] - previousFocus[2];
  return {
    camera: [camera[0] + dx, camera[1] + dy, camera[2] + dz],
    target: [target[0] + dx, target[1] + dy, target[2] + dz],
  };
}
