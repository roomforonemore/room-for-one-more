import * as THREE from 'three';
import { noise } from '../math.ts';
import { head, HEAD_GRID, MOUTH, shared, SKULL, type FaceKind } from './sculpt.ts';

/**
 * A face that opens. The lips are really cut, and everything below the eyes stretches with the jaw, so an
 * ordinary face turns into one great hole. All the parts share one morph target: 0 is shut and 1 is wide open.
 */

const { smoothstep, lerp } = THREE.MathUtils;

/** How far the jaw drops and swings forward, in meters. A whole head is about 0.23 tall. */
const DROP = 0.172;
const LEAN = 0.085;
/** Half the length of the cut between the lips. */
const CUT = 0.034;

/** Where a point on the shut face ends up. `below` says which lip or side of the cut it belongs to. */
function stretch(p: THREE.Vector3, below: boolean): THREE.Vector3 {
  const ax = Math.abs(p.x);
  const front = smoothstep(p.z / SKULL.z, -0.25, 0.3);
  // Off to the sides, skin is pulled down gradually from the eyes to the jaw.
  const cheek = smoothstep(-p.y, -0.012, 0.105);
  // Between the corners of the mouth, the jaw goes all the way and the top lip curls up a little.
  const middle = Math.sqrt(Math.max(0, 1 - (ax / CUT) ** 2));
  const lip = below ? 1 : -0.09 * (1 - smoothstep(p.y - MOUTH.y, 0, 0.045));
  const pull = front * lerp(cheek, lip, middle);
  const corner = Math.exp(-(((p.y - MOUTH.y) / 0.024) ** 2) - (ax / 0.052) ** 4);
  return new THREE.Vector3(
    p.x * (1 + front * (0.1 * cheek + 0.55 * corner)),
    p.y - DROP * pull,
    p.z + LEAN * Math.max(0, pull),
  );
}

/** Builds a shape along with its open position, working out the shading for both. */
export function morphing(shut: number[], open: number[], index: number[] | null, colors?: ArrayLike<number>): THREE.BufferGeometry {
  const normals = (positions: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    if (index) g.setIndex(index);
    g.computeVertexNormals();
    return g.getAttribute('normal').array;
  };
  const [from, to] = [normals(shut), normals(open)];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(shut, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(from, 3));
  if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  if (index) g.setIndex(index);
  g.morphTargetsRelative = true;
  g.morphAttributes.position = [new THREE.Float32BufferAttribute(open.map((v, i) => v - shut[i]!), 3)];
  g.morphAttributes.normal = [new THREE.Float32BufferAttribute(Array.from(to, (v, i) => v - from[i]!), 3)];
  return g;
}

export interface CutFace {
  /** Every point of the shut face, and whether it's on the lower side of the cut. */
  points: { at: THREE.Vector3; below: boolean }[];
  index: number[];
  colors: ArrayLike<number>;
  /** The edges of the cut, from one corner to the other. */
  top: THREE.Vector3[];
  bottom: THREE.Vector3[];
}

/** Cuts a face open between the lips, out to `half` meters on either side of the middle. Shut, it's only a line. */
export function cutFace(kind: FaceKind, half: number): CutFace {
  const whole = head(kind);
  const source = whole.getAttribute('position');
  const { columns, rows } = HEAD_GRID;
  const width = columns + 1;
  const at = (row: number, column: number) => new THREE.Vector3().fromBufferAttribute(source, row * width + column);

  // Every row is level, so the cut runs between two of them.
  let upper = 0;
  while (at(upper + 1, columns / 2).y > MOUTH.y) upper++;
  const lower = upper + 1;
  const cut = Array.from({ length: width }, (_, c) => c).filter((c) => {
    const p = at(upper, c);
    return p.z > 0 && Math.abs(p.x) < half;
  });
  const [first, last] = [cut[0]!, cut.at(-1)!];

  const points: CutFace['points'] = [];
  const [top, bottom]: [THREE.Vector3[], THREE.Vector3[]] = [[], []];
  for (let row = 0; row <= rows; row++) {
    for (let c = 0; c <= columns; c++) {
      const p = at(row, c);
      if (c >= first && c <= last && (row === upper || row === lower)) {
        p.y = MOUTH.y + (row === upper ? 0.0005 : -0.0005);
        (row === upper ? top : bottom).push(p);
      }
      points.push({ at: p, below: row >= lower });
    }
  }
  const index: number[] = [];
  for (let row = 0; row < rows; row++) {
    for (let c = 0; c < columns; c++) {
      if (row === upper && c >= first && c < last) continue;
      const a = row * width + c;
      index.push(a, a + width, a + 1, a + 1, a + width, a + width + 1);
    }
  }
  return { points, index, colors: whole.getAttribute('color').array, top, bottom };
}

export interface GapingParts {
  face: THREE.BufferGeometry;
  gullet: THREE.BufferGeometry;
  teeth: THREE.BufferGeometry;
  tongue: THREE.BufferGeometry;
}

export function gapingHead(kind: FaceKind): GapingParts {
  return shared(`gape:${kind}`, () => {
    const { points, index, colors, top, bottom } = cutFace(kind, CUT);
    const lips = { top, bottom };
    const shut = points.flatMap(({ at }) => [...at]);
    const open = points.flatMap(({ at, below }) => [...stretch(at, below)]);

    // The lining: rings running from the lips back to a dark center, shallow enough to stay in front of the neck.
    const loop = [
      ...lips.top.map((p) => [p, stretch(p, false)] as const),
      ...[...lips.bottom].reverse().map((p) => [p, stretch(p, true)] as const),
    ];
    const center = loop.reduce((sum, [, o]) => sum.add(o), new THREE.Vector3()).divideScalar(loop.length);
    const RINGS = [
      { depth: 0, shrink: 0, color: [0.4, 0.035, 0.03] },
      { depth: 0.008, shrink: 0.01, color: [0.33, 0.02, 0.02] },
      { depth: 0.022, shrink: 0.12, color: [0.15, 0.006, 0.006] },
      { depth: 0.033, shrink: 0.32, color: [0.035, 0, 0] },
      { depth: 0.04, shrink: 0.65, color: [0.004, 0, 0] },
      { depth: 0.042, shrink: 1, color: [0, 0, 0] },
    ];
    const [liningShut, liningOpen, liningColor, liningIndex]: [number[], number[], number[], number[]] = [[], [], [], []];
    RINGS.forEach(({ depth, shrink, color }, k) => {
      loop.forEach(([s, o], i) => {
        liningShut.push(s.x * (1 - shrink), s.y, s.z - 0.003 - depth);
        const y = lerp(o.y, center.y, shrink);
        // There's less room at the top, where the neck is right behind.
        const room = lerp(0.4, 1, smoothstep(MOUTH.y - y, 0, 0.11));
        liningOpen.push(lerp(o.x, center.x, shrink), y, lerp(o.z, center.z, shrink * 0.6) - depth * room);
        // Ridges of wet flesh.
        const ridge = 0.78 + 0.22 * Math.sin(i * 1.9 + k);
        liningColor.push(...color.map((v) => v * ridge));
        if (k === 0) return;
        const [a, b] = [(k - 1) * loop.length + i, (k - 1) * loop.length + ((i + 1) % loop.length)];
        liningIndex.push(a, a + loop.length, b, b, a + loop.length, b + loop.length);
      });
    });

    // Ordinary teeth, which look small in a mouth this size.
    const [teethShut, teethOpen]: [number[], number[]] = [[], []];
    for (const [lip, below] of [[lips.top, false], [lips.bottom, true]] as const) {
      const COUNT = 14;
      for (let i = 0; i < COUNT; i++) {
        const along = ((i + 0.5) / COUNT - 0.5) * 1.5 * CUT;
        const root = lip.reduce((best, p) => (Math.abs(p.x - along) < Math.abs(best.x - along) ? p : best));
        const to = stretch(root, below);
        const length = 0.0052 + 0.0016 * noise(i + (below ? 30 : 0));
        const tooth = new THREE.CapsuleGeometry(1, 1, 3, 8).scale(0.0021, length / 3, 0.0017).toNonIndexed().getAttribute('position');
        const lean = (noise(i + (below ? 70 : 50)) - 0.5) * 0.25;
        for (let v = 0; v < tooth.count; v++) {
          const [x, y, z] = [tooth.getX(v) + tooth.getY(v) * lean, tooth.getY(v), tooth.getZ(v)];
          teethShut.push(root.x + x, root.y + y * 0.4 + (below ? -0.004 : 0.004), root.z + z - 0.008);
          teethOpen.push(to.x * 0.97 + x * 1.35, to.y + y * 1.35 + (below ? 1 : -1) * length * 0.4, to.z + z * 1.35 - (below ? 0.006 : 0.0015));
        }
      }
    }

    // A tongue, lying slack behind the bottom teeth.
    const [tongueShut, tongueOpen]: [number[], number[]] = [[], []];
    const blob = new THREE.SphereGeometry(1, 20, 14);
    const chin = stretch(new THREE.Vector3(0, MOUTH.y - 0.001, 0.08), true);
    const flesh = blob.getAttribute('position');
    for (let v = 0; v < flesh.count; v++) {
      const [x, y, z] = [flesh.getX(v), flesh.getY(v), flesh.getZ(v)];
      const groove = 0.003 * Math.exp(-((x / 0.18) ** 2)) * Math.max(0, z);
      tongueShut.push(x * 0.012, MOUTH.y - 0.012 + y * 0.004, 0.045 + z * 0.01);
      tongueOpen.push(x * (0.02 - 0.004 * y), chin.y + 0.012 + y * 0.026, chin.z - 0.025 + z * 0.01 - groove - y * 0.013);
    }

    return {
      face: morphing(shut, open, index, colors),
      gullet: morphing(liningShut, liningOpen, liningIndex, liningColor),
      teeth: morphing(teethShut, teethOpen, null),
      tongue: morphing(tongueShut, tongueOpen, Array.from(blob.getIndex()!.array)),
    };
  });
}
