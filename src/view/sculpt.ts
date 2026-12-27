import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { noise } from '../math.ts';

/**
 * Smooth, organic shapes and painted surfaces for the lifelike figures. Everything here is cached and shared
 * for the life of the page, so figures must never dispose of it.
 */

const { smoothstep, lerp } = THREE.MathUtils;
const cache = new Map<string, unknown>();

export function shared<T>(key: string, make: () => T): T {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key) as T;
}

/** One cross-section: height, half-width, half-depth, and how far forward it sits. */
export type Ring = readonly [y: number, rx: number, rz: number, z?: number];

export interface LoftOptions {
  /** Depth of creases, in meters. */
  folds?: number;
  around?: number;
  along?: number;
  /** Extra displacement along the surface; `angle` is 0 at the front. */
  shape?: (angle: number, y: number) => number;
}

/** A skin stretched smoothly over a stack of ovals. u runs around with the front at 0.5, v runs up. */
export function loft(rings: readonly Ring[], { folds = 0, around = 32, along = 28, shape }: LoftOptions = {}): THREE.BufferGeometry {
  const curve = (pick: (r: Ring) => number) => {
    const line = new THREE.CatmullRomCurve3(rings.map((r) => new THREE.Vector3(pick(r), 0, 0)), false, 'catmullrom', 0.5);
    return (t: number) => line.getPoint(t).x;
  };
  const [y, rx, rz, cz] = [curve((r) => r[0]), curve((r) => r[1]), curve((r) => r[2]), curve((r) => r[3] ?? 0)];
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= along; j++) {
    const t = j / along;
    for (let i = 0; i <= around; i++) {
      const angle = (i / around) * Math.PI * 2 - Math.PI;
      const h = y(t);
      const crease = folds * (Math.sin(h * 38 + Math.sin(angle * 2) * 2.2) * 0.6 + Math.sin(angle * 5 + h * 17) * 0.4);
      const out = crease + (shape?.(angle, h) ?? 0);
      positions.push(Math.sin(angle) * (Math.max(0, rx(t)) + out), h, Math.cos(angle) * (Math.max(0, rz(t)) + out) + cz(t));
      uvs.push(i / around, t);
    }
  }
  const row = around + 1;
  const up = rings.at(-1)![0] > rings[0]![0];
  for (let j = 0; j < along; j++) {
    for (let i = 0; i < around; i++) {
      const [a, b, c, d] = [j * row + i, j * row + i + 1, (j + 1) * row + i, (j + 1) * row + i + 1];
      if (up) index.push(a, b, c, b, d, c);
      else index.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  // Match the two sides of the seam at the back.
  const normal = g.getAttribute('normal');
  for (let j = 0; j <= along; j++) {
    const [a, b] = [j * row, j * row + around];
    const n = new THREE.Vector3().fromBufferAttribute(normal, a).add(new THREE.Vector3().fromBufferAttribute(normal, b)).normalize();
    normal.setXYZ(a, n.x, n.y, n.z);
    normal.setXYZ(b, n.x, n.y, n.z);
  }
  return g;
}

/** A strap worn around the neck. `side` runs from what hangs on it, up over one shoulder, to the middle of the nape. */
export function strap(key: string, side: readonly (readonly [x: number, y: number, z: number])[], thickness: number): THREE.BufferGeometry {
  return shared(`strap:${key}`, () => {
    const right = side.map((p) => new THREE.Vector3(...p));
    const left = right.slice(0, -1).reverse().map((p) => new THREE.Vector3(-p.x, p.y, p.z));
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3([...right, ...left]), 72, thickness, 8);
  });
}

/** Half-extents of a head, in meters, centered on the skull. */
export const SKULL = { x: 0.076, y: 0.114, z: 0.094 };
export const EYE = { x: 0.031, y: 0.012, z: 0.0615, r: 0.0135 };
export const MOUTH = { y: -0.0545, z: 0.081 };

/** `blank` has the ghost of a face. `smooth` has nothing at all but two faint hollows. */
export type FaceKind = 'plain' | 'gaunt' | 'old' | 'child' | 'blank' | 'smooth';

/** A direction on a sphere, with points crowded toward the face where the detail is. */
function eachPoint(columns: number, rows: number, place: (x: number, y: number, z: number, i: number) => void): void {
  let i = 0;
  for (let row = 0; row <= rows; row++) {
    const down = (row / rows) * Math.PI;
    for (let column = 0; column <= columns; column++) {
      const turn = (column / columns) * Math.PI * 2 - Math.PI;
      const angle = turn - 0.62 * Math.sin(turn);
      place(Math.sin(down) * Math.sin(angle), Math.cos(down), Math.sin(down) * Math.cos(angle), i++);
    }
  }
}

function grid(columns: number, rows: number): number[] {
  const index: number[] = [];
  const width = columns + 1;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const a = row * width + column;
      index.push(a, a + width, a + 1, a + 1, a + width, a + width + 1);
    }
  }
  return index;
}

/** Where a direction lands on the skull, before any features. */
function onSkull(x: number, y: number, z: number, jaw: number): THREE.Vector3 {
  const p = new THREE.Vector3(x * SKULL.x, y * SKULL.y, z * SKULL.z);
  const front = smoothstep(z, 0, 0.5);
  const low = smoothstep(-p.y, 0.012, 0.108);
  p.x *= 1 - 0.3 * low * jaw - 0.05 * smoothstep(p.y, 0.02, 0.07) * front;
  // Under the back of the skull, make room for the neck.
  if (z < 0) p.z *= 1 - 0.38 * low;
  p.z += front * (0.012 * low - 0.006);
  return p;
}

/** How finely heads are divided. */
export const HEAD_GRID = { columns: 92, rows: 104 };

/**
 * A sculpted head with painted-on brows, lips, and shadows. The first morph target drops the jaw into a scream,
 * and past 1 it goes further than a jaw should. The second tears the mouth open to the cheeks.
 */
export function head(kind: FaceKind): THREE.BufferGeometry {
  return shared(`head:${kind}`, () => {
    const { columns, rows } = HEAD_GRID;
    const jaw = kind === 'child' ? 1.15 : kind === 'gaunt' ? 1.25 : 1;
    const features = kind === 'blank' ? 0.35 : 1;
    const gaunt = kind === 'gaunt' ? 1 : kind === 'old' ? 0.7 : kind === 'blank' ? 0.9 : 0.15;
    const positions: number[] = [];
    const colors: number[] = [];
    const uvs: number[] = [];
    const scream: number[] = [];
    const split: number[] = [];
    eachPoint(columns, rows, (x, y, z) => {
      const p = onSkull(x, y, z, jaw);
      const front = smoothstep(z, 0, 0.5);
      const [ax, h] = [Math.abs(p.x), p.y];
      const bump = (cx: number, cy: number, sx: number, sy: number) =>
        Math.exp(-(((ax - cx) / sx) ** 2) - ((h - cy) / sy) ** 2);

      const socket = bump(EYE.x, EYE.y, 0.0165, 0.0115);
      const lips = bump(0, -0.0545, 0.019, 0.0085);
      const crease = bump(0, MOUTH.y, 0.021, 0.0016);
      let out = -0.017 * socket * (kind === 'blank' ? 1.6 : 1) + 0.006 * bump(0.028, 0.034, 0.022, 0.008);
      out += features * (0.011 * bump(0, 0.004, 0.0065, 0.02) + 0.022 * bump(0, -0.0185, 0.0092, 0.0145) + 0.008 * bump(0.0118, -0.0265, 0.0055, 0.0055));
      out += 0.005 * bump(0.047, -0.006, 0.014, 0.013) - 0.01 * gaunt * bump(0.045, -0.045, 0.014, 0.022);
      if (kind !== 'blank') out += 0.0045 * bump(0, -0.0495, 0.0175, 0.0042) + 0.0055 * bump(0, -0.0605, 0.0145, 0.0048) - 0.004 * crease;
      out += 0.008 * bump(0, -0.093, 0.016, 0.012);
      // The fold from nose to mouth, and the lines of a forehead.
      const fold = Math.exp(-(((ax - (0.017 + (-0.026 - h) * 0.45)) / 0.0035) ** 2)) * smoothstep(-h, 0.024, 0.032) * (1 - smoothstep(-h, 0.055, 0.066));
      const aged = kind === 'old' ? 1 : kind === 'gaunt' ? 0.6 : 0.12;
      const furrow = aged * Math.max(0, Math.sin(h * 720)) * smoothstep(h, 0.046, 0.054) * (1 - smoothstep(h, 0.072, 0.08)) * (1 - smoothstep(ax, 0.02, 0.045));
      if (kind !== 'child' && kind !== 'blank') out -= (0.0022 * fold * (0.4 + aged) + 0.0011 * furrow);
      if (kind === 'smooth') out = -0.005 * socket;
      p.z += front * out;
      positions.push(p.x, p.y, p.z);
      uvs.push(x * 0.5 + 0.5, y * 0.5 + 0.5);

      const color = new THREE.Color(1, 1, 1);
      const tint = (r: number, g: number, b: number, amount: number) => color.lerp(new THREE.Color(r, g, b), Math.min(1, amount) * front);
      if (kind !== 'smooth') {
        tint(0.42, 0.28, 0.27, socket * (0.45 + 0.45 * gaunt));
        tint(1, 0.72, 0.66, 0.35 * (1 - gaunt) * bump(0.045, -0.02, 0.018, 0.016));
        tint(0.55, 0.42, 0.38, 0.6 * gaunt * bump(0.045, -0.045, 0.014, 0.022));
        if (kind !== 'blank') {
          tint(0.62, 0.32, 0.31, lips * 0.75);
          tint(0.12, 0.05, 0.05, crease * 0.9);
          tint(0.1, 0.05, 0.05, bump(0.0062, -0.0315, 0.0036, 0.0022));
          tint(0.13, 0.09, 0.07, 0.9 * bump(0.031 , 0.033 + (0.031 - Math.min(ax, 0.031)) * -0.1, 0.016, 0.0034));
          tint(0.45, 0.3, 0.28, 0.4 * fold + 0.35 * furrow);
        }
      }
      const mottle = 0.93 + 0.07 * Math.sin(x * 31 + Math.sin(y * 27) * 2) * Math.sin(y * 23 + z * 19);
      colors.push(color.r * mottle, color.g * mottle, color.b * mottle);

      // Below the mouth everything drops; the mouth itself folds inward to make a hole.
      const below = smoothstep(-h, 0.052, 0.063) * (1 - 0.55 * smoothstep(ax, 0.045, 0.075));
      const hole = front * Math.exp(-((ax / 0.0185) ** 4)) * smoothstep(-h, 0.049, 0.053) * (1 - smoothstep(-h, 0.057, 0.0635));
      scream.push(-Math.sign(p.x) * 0.006 * below * smoothstep(ax, 0.01, 0.05), -0.034 * below, 0.0095 * below - 0.045 * hole);
      // The same hole, torn out to the cheeks.
      const wide = front * Math.exp(-((ax / 0.04) ** 4)) * smoothstep(-h, 0.049, 0.053) * (1 - smoothstep(-h, 0.057, 0.0635));
      split.push(0, -0.012 * below, -0.04 * wide);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(grid(columns, rows));
    g.computeVertexNormals();
    g.morphTargetsRelative = true;
    g.morphAttributes.position = [scream, split].map((offsets) => new THREE.Float32BufferAttribute(offsets, 3));
    return g;
  });
}

/** Hair that follows the skull. `front` and `back` are how low it grows; `lift` is how thick it is. */
export function scalpHair(style: string, front: number, back: number, lift: number): THREE.BufferGeometry {
  return shared(`hair:${style}`, () => {
    const [columns, rows] = [120, 70];
    /** Points below the hairline, which are tucked inside the head. */
    const buried: boolean[] = [];
    const positions: number[] = [];
    const uvs: number[] = [];
    eachPoint(columns, rows, (x, y, z, i) => {
      const p = onSkull(x, y, z, 1);
      const line = lerp(back, front, smoothstep(z, -0.15, 0.72)) + 0.002 * Math.sin(x * 15);
      const grown = smoothstep(p.y - line, 0, 0.012);
      const full = smoothstep(p.y - line, 0.004, 0.035);
      const lock = 0.0035 * Math.sin(Math.atan2(x, z) * 46 + y * 6) + 0.002 * noise(i % 97);
      p.addScaledVector(new THREE.Vector3(x, y, z), grown * (lift * (0.35 + 0.65 * full) + lock * full) - (1 - grown) * 0.02);
      buried.push(grown === 0);
      positions.push(p.x, p.y, p.z);
      uvs.push(Math.atan2(x, z) * 2, y * 0.6);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(grid(columns, rows));
    g.computeVertexNormals();
    // Nobody sees what's inside, so it isn't drawn.
    const all = Array.from(g.getIndex()!.array);
    g.setIndex(all.filter((_, i) => {
      const corner = i - (i % 3);
      return !(buried[all[corner]!] && buried[all[corner + 1]!] && buried[all[corner + 2]!]);
    }));
    // The head underneath casts the same shadow.
    g.userData.hugsSkull = true;
    return g;
  });
}

/** Long strands hanging around the head between two angles, 0 being straight ahead. */
export function longHair(key: string, from: number, to: number, count: number, length: number): THREE.BufferGeometry {
  return shared(`strands:${key}`, () => {
    const strands: THREE.BufferGeometry[] = [];
    for (let i = 0; i < count; i++) {
      const angle = lerp(from, to, (i + noise(i)) / count);
      const width = 0.013 + noise(i + 50) * 0.016;
      const fall = length * (0.72 + noise(i + 90) * 0.4);
      const g = new THREE.PlaneGeometry(1, 1, 2, 12);
      const p = g.getAttribute('position');
      for (let v = 0; v < p.count; v++) {
        const across = p.getX(v);
        const t = 0.5 - p.getY(v);
        const top = Math.min(1, t * 4.5);
        // Over the crown, down past the face, then loose.
        const reach = Math.sin((top * Math.PI) / 2) * (0.094 + noise(i + 7) * 0.012) + Math.max(0, t - 0.22) * 0.035;
        const a = angle + (across * width * (1 - 0.6 * t)) / 0.09 + Math.sin(t * 9 + i) * 0.05 * t;
        p.setXYZ(v, Math.sin(a) * reach * 0.9, 0.122 * Math.cos((top * Math.PI) / 2) + 0.004 - Math.max(0, t - 0.1) * fall, Math.cos(a) * reach * 1.08);
      }
      const uv = g.getAttribute('uv');
      for (let v = 0; v < uv.count; v++) uv.setX(v, noise(i + 20) + uv.getX(v) * 0.09);
      g.computeVertexNormals();
      strands.push(g);
    }
    return mergeGeometries(strands);
  });
}

/** A hand hanging down from the wrist, fingers slightly curled. `reach` stretches the fingers. */
export function hand(reach = 1): THREE.BufferGeometry {
  return shared(`hand:${reach}`, () => {
    const parts: THREE.BufferGeometry[] = [];
    const palm = new THREE.SphereGeometry(1, 14, 12).scale(0.038, 0.05, 0.017).translate(0, -0.045, 0);
    parts.push(palm);
    const bone = (length: number, r: number) => new THREE.CapsuleGeometry(r, length, 4, 8);
    for (let f = 0; f < 4; f++) {
      const x = -0.026 + f * 0.0175;
      const length = [0.026, 0.031, 0.029, 0.021][f]! * reach;
      const splay = (x / 0.03) * 0.09;
      let [px, py, pz] = [x, -0.086 + Math.abs(x) * 0.25, 0.001];
      for (let joint = 0; joint < 3; joint++) {
        const curl = -(0.12 + joint * 0.2) / Math.sqrt(reach);
        const l = length * (1 - joint * 0.16);
        const r = 0.0082 - joint * 0.0013;
        const [dx, dy, dz] = [Math.sin(splay), -Math.cos(curl), -Math.sin(curl)];
        parts.push(bone(l, r).rotateX(curl).rotateZ(splay).translate(px + (dx * l) / 2, py + (dy * l) / 2, pz + (dz * l) / 2));
        [px, py, pz] = [px + dx * l, py + dy * l, pz + dz * l];
      }
    }
    parts.push(bone(0.034 * reach, 0.0095).rotateZ(0.75).translate(0.043, -0.045, 0.006));
    parts.push(bone(0.026 * reach, 0.008).rotateZ(0.35).translate(0.059 + 0.005 * reach, -0.072 * Math.sqrt(reach), 0.01));
    return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
  });
}

// ---- Surfaces ----

export function canvas(key: string, size: number, paint: (g: CanvasRenderingContext2D, size: number) => void, color = true, wrapUp: THREE.Wrapping = THREE.RepeatWrapping): THREE.CanvasTexture {
  return shared(`canvas:${key}`, () => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    paint(c.getContext('2d')!, size);
    const t = new THREE.CanvasTexture(c);
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = wrapUp;
    t.anisotropy = 4;
    return t;
  });
}

/** Random speckle, for pores, felt, and worn cloth. */
export function speckle(g: CanvasRenderingContext2D, size: number, count: number, alpha: number, r = 1.2): void {
  for (let i = 0; i < count; i++) {
    g.fillStyle = Math.random() < 0.5 ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha})`;
    g.fillRect(Math.random() * size, Math.random() * size, r + Math.random() * r, r + Math.random() * r);
  }
}

const relief = (key: string, repeat: number, paint: (g: CanvasRenderingContext2D, size: number) => void) => {
  const t = canvas(`relief:${key}`, 256, (g, size) => {
    g.fillStyle = '#808080';
    g.fillRect(0, 0, size, size);
    paint(g, size);
  }, false);
  t.repeat.set(repeat, repeat);
  return t;
};

/** `clammy` skin is wet and pale-veined. */
export function skin(color: THREE.ColorRepresentation, { clammy = false, painted = false } = {}): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: clammy ? 0.42 : 0.6,
    // A little light carried under the edges, which is most of what makes skin look like skin.
    sheen: 0.35,
    sheenRoughness: 0.5,
    sheenColor: clammy ? 0x6d7a86 : 0x8a3a2a,
    bumpMap: relief('pores', 5, (g, size) => speckle(g, size, 9000, 0.16, 1)),
    bumpScale: clammy ? 1.4 : 0.7,
    map: clammy
      ? canvas('veins', 512, (g, size) => {
        g.fillStyle = '#fff';
        g.fillRect(0, 0, size, size);
        for (let i = 0; i < 70; i++) {
          const [x, y, r] = [Math.random() * size, Math.random() * size, 20 + Math.random() * 70];
          const blot = g.createRadialGradient(x, y, 0, x, y, r);
          blot.addColorStop(0, ['rgba(70,50,70,0.2)', 'rgba(60,75,55,0.2)', 'rgba(110,40,40,0.15)'][i % 3]!);
          blot.addColorStop(1, 'rgba(80,80,80,0)');
          g.fillStyle = blot;
          g.fillRect(x - r, y - r, r * 2, r * 2);
        }
        g.strokeStyle = 'rgba(50,55,90,0.3)';
        for (let i = 0; i < 46; i++) {
          let [x, y] = [Math.random() * size, Math.random() * size];
          let a = Math.random() * 7;
          g.lineWidth = 0.6 + Math.random() * 1.5;
          g.beginPath();
          g.moveTo(x, y);
          for (let s = 0; s < 16; s++) {
            a += (Math.random() - 0.5) * 1.1;
            g.lineTo((x += Math.cos(a) * 11), (y += Math.sin(a) * 11));
          }
          g.stroke();
        }
      })
      : null,
    vertexColors: painted,
  });
}

export function cloth(color: THREE.ColorRepresentation, map: THREE.Texture | null = null): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    map,
    roughness: 0.92,
    bumpMap: relief('weave', 14, (g, size) => {
      for (let i = 0; i < size; i += 4) {
        g.fillStyle = 'rgba(0,0,0,0.3)';
        g.fillRect(i, 0, 1.5, size);
        g.fillRect(0, i, size, 1.5);
      }
      speckle(g, size, 3000, 0.12);
    }),
    bumpScale: 0.8,
  });
}

const strands = () => canvas('strands', 256, (g, size) => {
  g.fillStyle = '#777';
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 500; i++) {
    const shade = Math.floor(60 + Math.random() * 195);
    g.fillStyle = `rgba(${shade},${shade},${shade},0.5)`;
    g.fillRect(Math.random() * size, 0, 0.6 + Math.random() * 1.6, size);
  }
});

export function hair(color: THREE.ColorRepresentation, wet = false): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, map: strands(), bumpMap: strands(), bumpScale: 2, roughness: wet ? 0.35 : 0.62, side: THREE.DoubleSide });
}

/** Layers of thinning hairs over a shape. */
export function fur(shape: THREE.BufferGeometry, key: string, color: THREE.ColorRepresentation): THREE.Group {
  const hairs = canvas('fur', 256, (g, size) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 5200; i++) {
      const v = Math.floor(90 + Math.random() * 165);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(Math.random() * size, Math.random() * size, 1.6, 3.2);
    }
  }, false);
  hairs.repeat.set(5, 6);
  const coat = new THREE.Group();
  const LAYERS = 7;
  for (let i = 0; i < LAYERS; i++) {
    const layer = shared(`fur:${key}:${i}`, () => {
      const g = shape.clone();
      const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
      for (let v = 0; v < p.count; v++) {
        const out = i * 0.0042;
        p.setXYZ(v, p.getX(v) + n.getX(v) * out, p.getY(v) + n.getY(v) * out - i * i * 0.0004, p.getZ(v) + n.getZ(v) * out);
      }
      return g;
    });
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color).multiplyScalar(0.4 + (0.6 * i) / (LAYERS - 1)),
      roughness: 1,
      alphaMap: i ? hairs : null,
      alphaTest: i ? 0.3 + i * 0.075 : 0,
    });
    const mesh = new THREE.Mesh(layer, material);
    mesh.castShadow = i === 0;
    coat.add(mesh);
  }
  return coat;
}
