import * as THREE from 'three';
import type { Walker } from '../game/floor.ts';

export const FIGURE_RADIUS = 0.24;

const box = new THREE.BoxGeometry(1, 1, 1);
const ball = new THREE.SphereGeometry(1, 16, 12);

export interface Figure {
  root: THREE.Group;
  /** `stride` is distance walked in meters; `moving` is 0 when standing still. */
  pose(stride: number, moving: number, time: number): void;
  dispose(): void;
}

/** A placeholder body. Monsters get long arms, a stoop, and red eyes, all fading with disguise. */
export function createFigure(walker: Walker, disguise: number): Figure {
  const monster = walker.kind === 'monster';
  const strange = monster ? 1 - disguise * 0.75 : 0;
  const color = new THREE.Color().setHSL(0.52 + walker.look * 0.12, 0.25, 0.5);
  if (monster) color.lerp(new THREE.Color(0x7a1626), 0.25 + 0.75 * strange);

  const skin = new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
  const cloth = new THREE.MeshStandardMaterial({
    color: color.clone().multiplyScalar(0.6),
    roughness: 0.9,
  });
  const eyes = new THREE.MeshBasicMaterial({
    color: monster ? new THREE.Color(0x222222).lerp(new THREE.Color(0xff2a10), 0.35 + 0.65 * strange) : 0x222222,
  });

  const root = new THREE.Group();
  const part = (
    parent: THREE.Object3D,
    shape: THREE.BufferGeometry,
    material: THREE.Material,
    size: [number, number, number],
    at: [number, number, number],
  ) => {
    const mesh = new THREE.Mesh(shape, material);
    mesh.scale.set(...size);
    mesh.position.set(...at);
    parent.add(mesh);
    return mesh;
  };
  /** A limb that swings from its top end. */
  const limb = (parent: THREE.Object3D, length: number, width: number, x: number, y: number, material: THREE.Material) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    part(pivot, box, material, [width, length, width], [0, -length / 2, 0]);
    parent.add(pivot);
    return pivot;
  };

  const legs = [-0.1, 0.1].map((x) => limb(root, 0.8, 0.14, x, 0.8, cloth));
  const torso = new THREE.Group();
  torso.position.y = 0.8;
  torso.rotation.x = strange * 0.3;
  root.add(torso);
  part(torso, box, skin, [0.42, 0.6, 0.24], [0, 0.3, 0]);
  const arms = [-0.27, 0.27].map((x) => limb(torso, 0.6 + strange * 0.4, 0.1, x, 0.58, skin));
  const head = new THREE.Group();
  head.position.y = 0.75;
  torso.add(head);
  part(head, ball, skin, [0.15, 0.18, 0.15], [0, 0, 0]);
  const eye = 0.02 + strange * 0.018;
  for (const x of [-0.055, 0.055]) part(head, ball, eyes, [eye, eye, eye], [x, 0.03, 0.135]);

  root.scale.setScalar(0.94 + walker.look * 0.12 + strange * 0.12);

  return {
    root,
    pose(stride, moving, time) {
      // People step evenly. Monsters lurch, and their heads twitch.
      const step = stride * 4.2 + walker.look * 6;
      const swing = Math.sin(step) * 0.5 * moving;
      legs[0]!.rotation.x = swing;
      legs[1]!.rotation.x = -swing;
      arms[0]!.rotation.x = -swing * (1 - strange) - strange * 0.7;
      arms[1]!.rotation.x = swing * (1 - strange) - strange * 0.7;
      const lurch = monster ? 0.06 + strange * 0.12 : 0;
      torso.rotation.z = Math.sin(step) * lurch * moving;
      head.rotation.z = monster ? (0.12 + strange * 0.2) * Math.sign(Math.sin(time * 5 + walker.look * 9)) : 0;
    },
    dispose() {
      skin.dispose();
      cloth.dispose();
      eyes.dispose();
    },
  };
}
