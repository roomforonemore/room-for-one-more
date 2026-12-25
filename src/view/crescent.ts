import * as THREE from 'three';

/** A cartoon grin that lies on the front of a round head. Its one morph target draws it down to a chin far below. */

/** Half its width, how high the corners are, and how low the middle hangs: at first, and extra once it's long. */
const HALF = 0.19;
const CORNER = 0.06;
const DEPTH = 0.125;
const EXTRA = 0.37;
const TEETH = 12;

/** A point on it: `u` runs from -1 to 1 across, `v` from 0 on the top edge to 1 on the bottom. */
function point(u: number, v: number, long: number, margin: number, lift: number): THREE.Vector3 {
  const edge = Math.abs(u);
  const top = CORNER * edge ** 2 + margin;
  const bottom = THREE.MathUtils.lerp(-(DEPTH + EXTRA * long), CORNER, edge ** 2.5) - margin;
  const x = u * (HALF + margin);
  // Juts out toward the bottom as it grows, to clear collars and cameras.
  const jut = 0.16 * long * v * (1 - edge ** 2);
  return new THREE.Vector3(x, top + (bottom - top) * v, 0.18 * Math.sqrt(Math.max(0, 1 - (x / 0.225) ** 2)) + lift + jut);
}

function build(patches: readonly (readonly [u0: number, u1: number, v0: number, v1: number])[], margin: number, lift: number): THREE.BufferGeometry {
  const [short, long]: [number[], number[]] = [[], []];
  for (const [u0, u1, v0, v1] of patches) {
    const steps = Math.max(1, Math.ceil((u1 - u0) * 16));
    for (let i = 0; i < steps; i++) {
      const [a, b] = [u0 + ((u1 - u0) * i) / steps, u0 + ((u1 - u0) * (i + 1)) / steps];
      for (const [u, v] of [[a, v0], [a, v1], [b, v0], [b, v0], [a, v1], [b, v1]] as const) {
        short.push(...point(u, v, 0, margin, lift));
        long.push(...point(u, v, 1, margin, lift));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(short, 3));
  g.morphTargetsRelative = true;
  g.morphAttributes.position = [new THREE.Float32BufferAttribute(long.map((y, i) => y - short[i]!), 3)];
  return g;
}

const LIPS = build([[-1, 1, 0, 1]], 0.016, 0.012);
const BITE = build([[-1, 1, 0, 1]], 0, 0.017);
/** The gaps between the teeth, and between the two rows. */
const GAPS = build([
  [-0.97, 0.97, 0.43, 0.57],
  ...Array.from({ length: TEETH - 1 }, (_, i) => {
    const u = ((i + 1) / TEETH) * 2 - 1;
    return [u - 0.016, u + 0.016, 0, 1] as const;
  }),
], 0, 0.021);

export function crescent(): { root: THREE.Group; lengthen(amount: number): void } {
  const root = new THREE.Group();
  const parts = ([[LIPS, 0xa3122c], [BITE, 0xfff6d8], [GAPS, 0x2a0410]] as const).map(([shape, color]) => {
    const mesh = new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    root.add(mesh);
    return mesh;
  });
  return {
    root,
    lengthen(amount) {
      for (const part of parts) part.morphTargetInfluences![0] = amount;
    },
  };
}
