import * as React from "react";
import * as THREE from "three";
import type { LiveModelDescription, LiveStateFrame, ReplaySceneFrame, ReplaySceneModel } from "@/types";

type SceneModel = Pick<LiveModelDescription, "geoms"> | ReplaySceneModel;
type SceneFrame = Pick<LiveStateFrame, "qpos" | "geomPositions" | "geomMatrices"> | ReplaySceneFrame;

function geometryFor(geom: SceneModel["geoms"][number]): THREE.BufferGeometry {
  const [first, second, third] = geom.size;
  if (geom.type === 0) return new THREE.PlaneGeometry(Math.max(20, first * 4), Math.max(20, second * 4));
  if (geom.type === 2) return new THREE.SphereGeometry(first, 24, 16);
  if (geom.type === 3) {
    const geometry = new THREE.CapsuleGeometry(first, second * 2, 8, 16);
    geometry.rotateX(Math.PI / 2);
    return geometry;
  }
  if (geom.type === 4) {
    const geometry = new THREE.SphereGeometry(1, 24, 16);
    geometry.scale(first, second, third);
    return geometry;
  }
  if (geom.type === 5) {
    const geometry = new THREE.CylinderGeometry(first, first, second * 2, 24);
    geometry.rotateX(Math.PI / 2);
    return geometry;
  }
  return new THREE.BoxGeometry(Math.max(first * 2, 0.01), Math.max(second * 2, 0.01), Math.max(third * 2, 0.01));
}

function applyFrame(meshes: THREE.Mesh[], frame: SceneFrame): void {
  const rootX = frame.qpos[0] ?? 0;
  const rootY = frame.qpos[1] ?? 0;
  meshes.forEach((mesh, index) => {
    const position = frame.geomPositions[index];
    const rotation = frame.geomMatrices[index];
    if (!position || !rotation || rotation.length !== 9) return;
    mesh.position.set(position[0]! - rootX, position[1]! - rootY, position[2]!);
    const orientation = new THREE.Matrix4().set(
      rotation[0]!, rotation[1]!, rotation[2]!, 0,
      rotation[3]!, rotation[4]!, rotation[5]!, 0,
      rotation[6]!, rotation[7]!, rotation[8]!, 0,
      0, 0, 0, 1,
    );
    mesh.quaternion.setFromRotationMatrix(orientation);
  });
}

export function LiveScene({
  model,
  frame,
  className = "h-[min(68vh,720px)] min-h-[420px] w-full overflow-hidden rounded-2xl bg-black",
}: {
  model: SceneModel | null;
  frame: SceneFrame | null;
  className?: string;
}): React.JSX.Element {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const frameRef = React.useRef(frame);
  frameRef.current = frame;

  React.useEffect(() => {
    const container = containerRef.current;
    if (!container || !model) return;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x05080d);
    scene.fog = new THREE.Fog(0x05080d, 4, 12);
    const camera = new THREE.PerspectiveCamera(48, 1, 0.01, 100);
    camera.up.set(0, 0, 1);
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.replaceChildren(renderer.domElement);

    scene.add(new THREE.HemisphereLight(0xbbe8ff, 0x171b27, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 3.2);
    key.position.set(3, -4, 7);
    key.castShadow = true;
    scene.add(key);
    const grid = new THREE.GridHelper(20, 40, 0x25445a, 0x16232f);
    grid.rotation.x = Math.PI / 2;
    grid.position.z = 0.001;
    scene.add(grid);

    const meshes = model.geoms.map((geom) => {
      const material = new THREE.MeshStandardMaterial({
        color: new THREE.Color(geom.rgba[0], geom.rgba[1], geom.rgba[2]),
        opacity: geom.rgba[3],
        transparent: geom.rgba[3] < 0.999,
        roughness: geom.type === 0 ? 0.88 : 0.54,
        metalness: geom.type === 0 ? 0 : 0.12,
      });
      const mesh = new THREE.Mesh(geometryFor(geom), material);
      mesh.name = geom.name;
      mesh.receiveShadow = true;
      mesh.castShadow = geom.type !== 0;
      scene.add(mesh);
      return mesh;
    });

    const resize = () => {
      const width = Math.max(1, container.clientWidth);
      const height = Math.max(1, container.clientHeight);
      renderer.setSize(width, height, true);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();
    let animation = 0;
    const draw = () => {
      const current = frameRef.current;
      if (current) {
        applyFrame(meshes, current);
        const z = current.qpos[2] ?? 0.35;
        camera.position.set(1.15, -1.5, z + 0.72);
        camera.lookAt(0, 0, Math.max(0.14, z * 0.72));
      } else {
        camera.position.set(1.4, -1.8, 1.2);
        camera.lookAt(0, 0, 0.3);
      }
      renderer.render(scene, camera);
      animation = requestAnimationFrame(draw);
    };
    draw();
    return () => {
      cancelAnimationFrame(animation);
      observer.disconnect();
      meshes.forEach((mesh) => {
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [model]);

  return <div ref={containerRef} className={className} />;
}
