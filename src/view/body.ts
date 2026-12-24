import * as THREE from 'three';

type Vec3 = [number, number, number];

export const SMILE_ARC = Math.PI * 0.72;

const SHAPES = {
  ball: new THREE.SphereGeometry(1, 14, 10),
  box: new THREE.BoxGeometry(1, 1, 1),
  tube: new THREE.CylinderGeometry(1, 1, 1, 12),
  /** Narrower at the top. */
  taper: new THREE.CylinderGeometry(0.75, 1, 1, 12),
  cone: new THREE.ConeGeometry(1, 1, 8),
  ring: new THREE.TorusGeometry(1, 0.16, 6, 16),
  /** A shallow arc, open at the top: a smile. */
  smile: new THREE.TorusGeometry(1, 0.2, 6, 16, SMILE_ARC).rotateZ(-Math.PI / 2 - SMILE_ARC / 2),
};

export type Shape = keyof typeof SHAPES;

export function paint(color: THREE.ColorRepresentation): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true });
}

/** The same paint after years in the dark. */
export function faded(color: THREE.ColorRepresentation): THREE.MeshStandardMaterial {
  const { h, s, l } = new THREE.Color(color).getHSL({ h: 0, s: 0, l: 0 });
  return paint(new THREE.Color().setHSL(h, s * 0.5, l * 0.72));
}

/** Unlit, so it still shows at the dark end of the hallway. */
export function glow(color: THREE.ColorRepresentation): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color });
}

export function add(
  parent: THREE.Object3D,
  shape: Shape,
  material: THREE.Material,
  size: Vec3,
  at: Vec3,
  turn: Vec3 = [0, 0, 0],
): THREE.Mesh {
  const mesh = new THREE.Mesh(SHAPES[shape], material);
  mesh.scale.set(...size);
  mesh.position.set(...at);
  mesh.rotation.set(...turn);
  parent.add(mesh);
  return mesh;
}

function group(parent: THREE.Object3D, at: Vec3): THREE.Group {
  const g = new THREE.Group();
  g.position.set(...at);
  parent.add(g);
  return g;
}

/** The joints every figure moves by. Figures face +z, with their feet at y = 0. */
export interface Bones {
  root: THREE.Group;
  legs: THREE.Group[];
  torso: THREE.Group;
  /** Pivot at the shoulders. A negative x rotation raises an arm forward. */
  arms: THREE.Group[];
  head: THREE.Group;
}

export function bones(hip: number, hipWidth: number, shoulder: number, shoulderWidth: number, neck: number): Bones {
  const root = new THREE.Group();
  const legs = [-1, 1].map((s) => group(root, [s * hipWidth, hip, 0]));
  const torso = group(root, [0, hip, 0]);
  const arms = [-1, 1].map((s) => group(torso, [s * shoulderWidth, shoulder - hip, 0]));
  const head = group(torso, [0, neck - hip, 0]);
  return { root, legs, torso, arms, head };
}

export interface Outfit {
  skin: THREE.Material;
  top: THREE.Material;
  bottom: THREE.Material;
  shoes: THREE.Material;
  armLength?: number;
}

/** Heights, in meters, of a standard human figure. */
export const HUMAN = { hip: 0.8, shoulder: 1.34, neck: 1.42, face: 1.62, headRadius: 0.19 };

/** A plain person: everything but the face, hair, and accessories. */
export function human({ skin, top, bottom, shoes, armLength = 0.58 }: Outfit): Bones {
  const b = bones(HUMAN.hip, 0.1, HUMAN.shoulder, 0.25, HUMAN.neck);
  for (const leg of b.legs) {
    add(leg, 'tube', bottom, [0.08, HUMAN.hip - 0.06, 0.08], [0, -HUMAN.hip / 2 + 0.03, 0]);
    add(leg, 'box', shoes, [0.13, 0.08, 0.25], [0, -HUMAN.hip + 0.04, 0.05]);
  }
  add(b.torso, 'taper', bottom, [0.22, 0.16, 0.16], [0, 0, 0]);
  add(b.torso, 'tube', top, [0.23, 0.5, 0.16], [0, 0.32, 0]);
  add(b.torso, 'ball', top, [0.25, 0.1, 0.16], [0, 0.55, 0]);
  add(b.torso, 'tube', skin, [0.065, 0.12, 0.065], [0, 0.62, 0]);
  for (const arm of b.arms) {
    add(arm, 'tube', top, [0.062, armLength, 0.062], [0, -armLength / 2, 0]);
    add(arm, 'ball', skin, [0.07, 0.085, 0.06], [0, -armLength - 0.04, 0]);
  }
  const r = HUMAN.headRadius;
  add(b.head, 'ball', skin, [r * 0.92, r * 1.08, r * 0.95], [0, 0.2, 0]);
  return b;
}

/** A dark mouth lined with teeth. At 0 it's shut and hidden, at 1 it's wide open. */
export function maw(parent: THREE.Object3D, width: number, height: number, at: Vec3, teeth: number): (open: number) => void {
  const jaw = group(parent, at);
  add(jaw, 'ball', glow(0x16020a), [width, height, 0.05], [0, 0, 0]);
  const enamel = paint(0xfff3d0);
  for (const row of [1, -1]) {
    for (let i = 0; i < teeth; i++) {
      const x = ((i + 0.5) / teeth) * 2 - 1;
      const edge = Math.sqrt(1 - x * x);
      const length = height * (0.42 + 0.2 * ((i * 7) % 3));
      add(
        jaw,
        'cone',
        enamel,
        [(width / teeth) * 0.95, length, 0.025],
        [x * width * 0.95, row * (height * edge * 0.95 - length / 2), 0.045],
        [row > 0 ? Math.PI : 0, 0, 0],
      );
    }
  }
  return (open) => {
    jaw.visible = open > 0.02;
    jaw.scale.set(0.6 + 0.4 * open, Math.max(0.02, open), 1);
  };
}

/** Frees everything a figure made for itself. The shapes are shared, so they stay. */
export function disposeMaterials(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) (o.material as THREE.Material).dispose();
  });
}
