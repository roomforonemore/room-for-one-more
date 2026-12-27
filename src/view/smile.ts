import * as THREE from 'three';
import { noise } from '../math.ts';
import { cutFace, morphing } from './gape.ts';
import { MOUTH, shared, SKULL, type FaceKind } from './sculpt.ts';

/**
 * A face pulled into a grin far too big for it. The smile is cut into the skin: the corners are hauled up into the
 * cheeks, the jaw is dragged down to make room, and the teeth are set in gums inside. All the parts share one morph
 * target: 0 is how it looks from far off, and 1 is close to.
 */

const { smoothstep, lerp } = THREE.MathUtils;

/** Half the length of the cut. A real mouth is about 0.02. */
const CUT = 0.053;

interface Pull {
  /** How far the corners go up, and the middle down. */
  corner: number;
  sag: number;
  /** Half the opening, at the middle. */
  part: number;
  /** How much wider than the face it drags itself. */
  wide: number;
}
const FAR: Pull = { corner: 0.036, sag: 0.022, part: 0.0165, wide: 0.2 };
const NEAR: Pull = { corner: 0.043, sag: 0.078, part: 0.041, wide: 0.38 };

/** How far the lips move at a point along the smile, `u` from 0 in the middle to 1 at the corners. */
function lipShift({ corner, sag, part }: Pull, u: number, below: boolean): number {
  const curve = lerp(-sag, corner, u ** 1.9);
  return curve + (below ? -1 : 1) * part * Math.max(0, 1 - u ** 2.6) ** 0.6;
}

/** Where a point on the resting face ends up. */
function pulled(p: THREE.Vector3, below: boolean, pull: Pull): THREE.Vector3 {
  const ax = Math.abs(p.x);
  const u = Math.min(1, ax / CUT);
  const front = smoothstep(p.z / SKULL.z, -0.25, 0.3);
  // Past the corners, their pull dies away toward the ears.
  const near = Math.exp(-((Math.max(0, ax - CUT) / 0.02) ** 2));
  const lip = lipShift(pull, u, below) * near;
  const chin = lipShift(pull, 0, true);
  const height = p.y - MOUTH.y;
  let shift: number;
  if (below) {
    shift = lerp(lip, chin, smoothstep(-height, 0, 0.046));
  } else {
    // In the middle only the skin under the nose gives. At the sides, everything up to the eyes does.
    const reach = lerp(0.034, 0.068, smoothstep(u, 0.15, 0.75));
    shift = lip * Math.max(0, 1 - height / reach);
  }
  // Skin with nowhere to go bunches up under the eyes.
  const bunch = Math.exp(-(((ax - 0.05) / 0.016) ** 2) - ((height - 0.036) / 0.017) ** 2);
  // The lips roll outward along the edge.
  const roll = ax < CUT ? Math.exp(-((height / 0.0042) ** 2)) * (1 - u ** 4) : 0;
  const spread = pull.wide * smoothstep(u, 0, 0.8) * Math.exp(-((height / 0.042) ** 2));
  return new THREE.Vector3(
    p.x * (1 + front * (spread + 0.1 * bunch)),
    p.y + front * shift,
    p.z + front * (0.4 * Math.max(0, -shift) + 0.011 * bunch + 0.0035 * roll),
  );
}

/** Which way is out of the face at a point along a lip, ignoring up and down: ahead in the middle, sideways at the ends. */
function outward(lip: THREE.Vector3[], i: number): THREE.Vector3 {
  const [a, b] = [lip[Math.max(0, i - 1)]!, lip[Math.min(lip.length - 1, i + 1)]!];
  return new THREE.Vector3(a.z - b.z, 0, b.x - a.x).normalize();
}

export interface GrinningParts {
  face: THREE.BufferGeometry;
  gums: THREE.BufferGeometry;
  teeth: THREE.BufferGeometry;
}

export function grinningHead(kind: FaceKind): GrinningParts {
  return shared(`grinning:${kind}`, () => {
    const { points, index, colors, top, bottom } = cutFace(kind, CUT);
    const both = (build: (pull: Pull) => number[]) => [build(FAR), build(NEAR)] as const;

    // Raw along the lips, and creased where the cheeks fold.
    const tinted = Array.from(colors);
    const tint = new THREE.Color();
    points.forEach(({ at }, i) => {
      if (at.z <= 0) return;
      const [ax, height] = [Math.abs(at.x), at.y - MOUTH.y];
      tint.fromArray(tinted, i * 3);
      const raw = Math.exp(-((height / 0.0055) ** 2)) * (1 - smoothstep(ax, CUT - 0.004, CUT + 0.006));
      const crease = Math.exp(-(((ax - CUT - 0.008) / 0.005) ** 2)) * Math.exp(-(((height - 0.004) / 0.02) ** 2));
      tint.lerp(new THREE.Color(0.42, 0.07, 0.07), 0.9 * raw).lerp(new THREE.Color(0.35, 0.2, 0.18), 0.6 * crease);
      tint.toArray(tinted, i * 3);
    });
    const face = morphing(...both((pull) => points.flatMap(({ at, below }) => [...pulled(at, below, pull)])), index, tinted);

    // Gums run back from each lip, into the dark between the rows.
    const RINGS = [
      { depth: 0.0005, inward: 0, color: [0.3, 0.03, 0.035] },
      { depth: 0.006, inward: 0.1, color: [0.36, 0.06, 0.06] },
      { depth: 0.0105, inward: 0.42, color: [0.15, 0.012, 0.014] },
      { depth: 0.014, inward: 0.75, color: [0.008, 0, 0] },
      { depth: 0.015, inward: 1, color: [0, 0, 0] },
    ];
    const count = top.length;
    const gumIndex: number[] = [];
    const gumColor: number[] = [];
    for (const side of [0, 1]) {
      RINGS.forEach(({ color }, k) => {
        for (let i = 0; i < count; i++) {
          gumColor.push(...color);
          if (k === 0 || i === count - 1) continue;
          const a = (side * RINGS.length + k - 1) * count + i;
          gumIndex.push(a, a + count, a + 1, a + 1, a + count, a + count + 1);
        }
      });
    }
    const gums = morphing(...both((pull) => {
      const [up, low] = [top.map((p) => pulled(p, false, pull)), bottom.map((p) => pulled(p, true, pull))];
      return [[up, low], [low, up]].flatMap(([from, to]) =>
        RINGS.flatMap(({ depth, inward }) =>
          from!.flatMap((p, i) => {
            const middle = p.clone().add(to![i]!).multiplyScalar(0.5);
            return [...p.clone().lerp(middle, inward).addScaledVector(outward(from!, i), -depth)];
          })
        )
      );
    }), gumIndex, gumColor);

    // Teeth are blocks with rounded corners, each as long as the smile allows where it stands.
    const ACROSS = 22;
    const block = new THREE.SphereGeometry(1, 10, 8).toNonIndexed().getAttribute('position');
    const round = (v: number, power: number) => Math.sign(v) * Math.abs(v) ** power;
    const teeth = morphing(...both((pull) => {
      const out: number[] = [];
      const rows = [top.map((p) => pulled(p, false, pull)), bottom.map((p) => pulled(p, true, pull))] as const;
      /** A point along a lip, `t` from 0 at one corner to 1 at the other, evenly spaced across. */
      const along = (lip: THREE.Vector3[], t: number) => {
        const x = lerp(lip[0]!.x, lip.at(-1)!.x, t);
        const i = Math.max(1, lip.findIndex((p) => (lip[0]!.x < lip.at(-1)!.x ? p.x >= x : p.x <= x)));
        const [a, b] = [lip[i - 1]!, lip[i]!];
        return a.clone().lerp(b, (x - a.x) / (b.x - a.x || 1));
      };
      for (const row of [0, 1] as const) {
        for (let i = 0; i < ACROSS; i++) {
          const [t0, t1] = [0.06 + (0.88 * i) / ACROSS, 0.06 + (0.88 * (i + 1)) / ACROSS];
          const [a, b, mid] = [along(rows[row], t0), along(rows[row], t1), along(rows[row], (t0 + t1) / 2)];
          const other = along(rows[1 - row]!, (t0 + t1) / 2);
          const seed = i + row * 40;
          // Up into the gum at one end, and stopping a little short of the row opposite at the other.
          const tip = 0.4 + 0.05 * noise(seed);
          const root = -0.04;
          const [centre, half] = [mid.clone().lerp(other, (tip + root) / 2), (Math.abs(other.y - mid.y) * (tip - root)) / 2];
          const wide = Math.hypot(b.x - a.x, b.z - a.z) / 2;
          const turn = -Math.atan2(b.z - a.z, b.x - a.x);
          const lean = (noise(seed + 9) - 0.5) * 0.1;
          // Set back into the jaw, a little further toward the ends where the cheek curves around.
          const side = Math.abs((t0 + t1) - 1);
          const inset = 0.0058 + 0.0025 * side ** 3;
          centre.x -= inset * Math.sin(turn);
          centre.z -= inset * Math.cos(turn);
          // Sheared to follow the smile, so the row makes a line.
          const slope = (0.8 * (b.y - a.y)) / (2 * wide);
          for (let v = 0; v < block.count; v++) {
            const [x, y, z] = [round(block.getX(v), 0.55), round(block.getY(v), 0.62), round(block.getZ(v), 0.7)];
            // Narrower at the root than the biting edge.
            const biting = row ? y : -y;
            const lx = x * wide * (0.9 + 0.06 * biting) + y * half * lean;
            const lz = z * (0.0032 - 0.0012 * side);
            out.push(centre.x + lx * Math.cos(turn) + lz * Math.sin(turn), centre.y + y * half + lx * slope, centre.z - lx * Math.sin(turn) + lz * Math.cos(turn));
          }
        }
      }
      return out;
    }), null);

    return { face, gums, teeth };
  });
}
