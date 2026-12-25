import * as THREE from 'three';
import type { Walker } from '../game/floor.ts';
import { glow } from './body.ts';
import { gapingHead } from './gape.ts';
import type { Costume, Role } from './cast.ts';
import type { Build } from './figure.ts';
import {
  canvas,
  cloth,
  EYE,
  fur,
  hair,
  hand,
  head as headShape,
  loft,
  type FaceKind,
  type LoftOptions,
  longHair,
  MOUTH,
  noise,
  type Ring,
  scalpHair,
  shared,
  skin,
  SKULL,
  speckle,
} from './sculpt.ts';
import { pound } from './shutout.ts';

/** Figures for the scary tone: human proportions, sculpted faces, and working knees and elbows. */

type Vec3 = [number, number, number];
type Paint = (g: CanvasRenderingContext2D, size: number) => void;

const { smoothstep } = THREE.MathUtils;
const HIP = 0.92;
/** Heights above the hip. */
const SHOULDER = 0.452;
const NECK = 0.535;
const SKULL_LIFT = 0.14;
/** Real heads are small enough that faces get lost down a hallway, so these are a touch large. */
const HEAD_SCALE = 1.14;

const SKIN = [0xd9a98a, 0xc08a66, 0x96623f, 0x6b4329, 0x4a2d1e];
const HAIR = [0x1a1210, 0x2e1c12, 0x4a2c18, 0x6e5230, 0x0d0c0e];

function put(into: THREE.Object3D, shape: THREE.BufferGeometry, material: THREE.Material, at: Vec3 = [0, 0, 0], turn: Vec3 = [0, 0, 0]): THREE.Mesh {
  const mesh = new THREE.Mesh(shape, material);
  mesh.position.set(...at);
  mesh.rotation.set(...turn);
  into.add(mesh);
  return mesh;
}

const group = (into: THREE.Object3D, at: Vec3): THREE.Group => {
  const g = new THREE.Group();
  g.position.set(...at);
  into.add(g);
  return g;
};

const form = (key: string, rings: readonly Ring[], options?: LoftOptions) => shared(`loft:${key}`, () => loft(rings, options));
const ball = (r: number) => shared(`ball:${r}`, () => new THREE.SphereGeometry(r, 24, 18));

// ---- Faces ----

/** `gaping` opens the whole face. The others only drop the jaw. */
type Mouth = 'plain' | 'fangs' | 'gaping';

interface Face {
  skull: THREE.Group;
  /** 0 = shut, 1 = a scream, 2 = a jaw off its hinges. */
  open(amount: number): void;
}

/** Roughly how far forward the face is at a point, before the features. */
function faceZ(x: number, y: number): number {
  const low = smoothstep(-y, 0.012, 0.108);
  const width = SKULL.x * (1 - 0.3 * low);
  return SKULL.z * Math.sqrt(Math.max(0, 1 - (x / width) ** 2 - (y / SKULL.y) ** 2)) + 0.012 * low - 0.006;
}

/** A strip laid over the face: `path` gives the middle of it, and `half` its half-width, along t from 0 to 1. */
function strip(key: string, path: (t: number) => [number, number], half: (t: number) => number, lift: number): THREE.BufferGeometry {
  return shared(`strip:${key}`, () => {
    const g = new THREE.PlaneGeometry(1, 1, 40, 4);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const t = p.getX(i) + 0.5;
      const [x, y] = path(t);
      const [x2, y2] = path(Math.min(1, t + 0.01));
      const [dx, dy] = t < 0.99 ? [x2 - x, y2 - y] : [x - path(0.98)[0], y - path(0.98)[1]];
      const d = Math.hypot(dx, dy) || 1;
      const w = p.getY(i) * 2 * half(t);
      const [px, py] = [x - (dy / d) * w, y + (dx / d) * w];
      p.setXYZ(i, px, py, faceZ(px, py) + lift);
    }
    g.computeVertexNormals();
    return g;
  });
}

function buildFace(into: THREE.Object3D, kind: FaceKind, flesh: THREE.Material, eyes: 'living' | 'staring' | 'milky' | 'hollow' | 'none', mouth: Mouth): Face {
  const fangs = mouth === 'fangs';
  const gaping = mouth === 'gaping' ? gapingHead(kind) : null;
  const skull = group(into, [0, SKULL_LIFT, 0.012]);
  skull.scale.setScalar(HEAD_SCALE);
  const face = put(skull, gaping?.face ?? headShape(kind), flesh);
  // Only the head itself has painted-on color.
  const plain = (flesh as THREE.MeshPhysicalMaterial).clone();
  plain.vertexColors = false;
  const lids: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    if (kind !== 'blank') {
      const ear = put(skull, shared('ear', () => new THREE.SphereGeometry(1, 14, 12).scale(0.008, 0.029, 0.017)), plain, [s * 0.075, -0.004, -0.008], [0, s * 0.35, s * 0.12]);
      put(ear, shared('earhole', () => new THREE.SphereGeometry(1, 10, 8).scale(0.005, 0.016, 0.009)), skin(0x2a1712), [s * 0.005, 0.001, 0.003]);
    }
    if (eyes === 'none') continue;
    const socket = group(skull, [s * EYE.x, EYE.y, EYE.z]);
    const wet = (color: number) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 });
    if (eyes === 'hollow') {
      const pit = put(socket, ball(0.0225), wet(0x020101), [0, 0, -0.006]);
      pit.scale.set(1, 1.12, 1);
      // Embers, a long way in. These carry down the whole hallway.
      put(socket, ball(0.0036), glow(0xff2412), [0, 0, 0.0155]);
      continue;
    }
    put(socket, ball(EYE.r), wet({ living: 0xa89d92, staring: 0xe4ded2, milky: 0xc9cdc2 }[eyes]));
    const iris = put(socket, ball(0.0073), wet(eyes === 'milky' ? 0xa3aba6 : [0x3a2414, 0x2c3a40, 0x33402a][Math.floor(noise(into.id) * 3)]!), [0, 0, 0.0086]);
    iris.scale.z = 0.76;
    const wide = eyes !== 'living';
    const pupil = put(socket, ball(eyes === 'staring' ? 0.0022 : 0.0033), wet(eyes === 'milky' ? 0x6d7472 : 0x030202), [0, 0, 0.0127]);
    pupil.scale.z = 0.5;
    const lid = (length: number) => shared(`lid:${length}`, () => new THREE.SphereGeometry(EYE.r + 0.0012, 20, 10, 0, Math.PI * 2, 0, Math.PI * length));
    lids.push(put(socket, lid(0.4), plain, [0, 0, 0], [wide ? -0.12 : 0.06, 0, 0]), put(socket, lid(0.36), plain, [0, 0, 0], [Math.PI + (wide ? 0.12 : 0.02), 0, 0]));
  }

  if (gaping) {
    const parts = [
      face,
      // Unlit, so there's a raw edge to the dark even at the far end of the hallway.
      put(skull, gaping.gullet, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })),
      put(skull, gaping.teeth, new THREE.MeshStandardMaterial({ color: 0xcabf9f, roughness: 0.35 })),
      put(skull, gaping.tongue, new THREE.MeshStandardMaterial({ color: 0x4a1012, roughness: 0.62 })),
    ];
    const rest = lids.map((lid) => lid.rotation.x);
    return {
      skull,
      open(amount) {
        for (const part of parts) part.morphTargetInfluences![0] = amount;
        // The eyelids are dragged apart with everything else.
        lids.forEach((lid, i) => (lid.rotation.x = rest[i]! + (i % 2 ? 0.26 : -0.3) * Math.min(1, amount)));
      },
    };
  }

  // A flat, unlit dark reads as a deep hole, and unlike a real one it can't show the neck behind it.
  const throat = put(skull, shared('throat', () => new THREE.CircleGeometry(1, 36)), new THREE.MeshBasicMaterial({
    map: canvas('throat', 128, (g, size) => {
      const depth = g.createRadialGradient(size / 2, size * 0.42, 0, size / 2, size / 2, size / 2);
      depth.addColorStop(0.45, '#000');
      depth.addColorStop(0.8, '#1a0304');
      depth.addColorStop(1, '#4a1010');
      g.fillStyle = depth;
      g.fillRect(0, 0, size, size);
    }),
  }));
  const enamel = new THREE.MeshStandardMaterial({ color: fangs ? 0xa89a72 : 0xd6cdb4, roughness: 0.3 });
  const rows = [0, 1].map((row) =>
    put(skull, shared(`teeth:${row}:${fangs}`, () => {
      const g = new THREE.BufferGeometry();
      const positions: number[] = [];
      const count = fangs ? 11 : 9;
      for (let i = 0; i < count; i++) {
        const x = (i - (count - 1) / 2) * (fangs ? 0.0034 : 0.0038);
        const length = fangs ? 0.009 + noise(i + row * 20) * 0.011 : 0.0065 + 0.0015 * noise(i + row * 9);
        const tooth = new THREE.CapsuleGeometry(1, 1, 3, 8).scale(0.0017, length / 3, 0.0014);
        if (fangs) tooth.rotateZ((noise(i + 40) - 0.5) * 0.35);
        tooth.translate(x, (row ? 1 : -1) * length * 0.35, 0.0745 - x * x * 11);
        const flat = tooth.toNonIndexed();
        positions.push(...flat.getAttribute('position').array);
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      g.computeVertexNormals();
      return g;
    }), enamel));

  return {
    skull,
    open(amount) {
      // Past about 1.2, the corners go too.
      const torn = Math.min(1, Math.max(0, (amount - 1.2) / 1.6));
      face.morphTargetInfluences![0] = amount;
      face.morphTargetInfluences![1] = torn;
      const shown = amount > 0.06;
      throat.visible = rows[0]!.visible = rows[1]!.visible = shown;
      const drop = 0.034 * amount + 0.012 * torn;
      throat.position.set(0, MOUTH.y - drop / 2, 0.066 + 0.0048 * amount);
      // Leans out at the bottom to follow the chin, clear of the chest.
      throat.rotation.x = -Math.atan2(0.0095 * amount, drop + 0.001);
      throat.scale.set(0.0225 + 0.021 * torn, 0.004 + drop * 0.56, 1);
      rows[0]!.position.y = MOUTH.y + 0.002;
      rows[1]!.position.y = MOUTH.y - 0.003 - drop * 0.92;
      rows[1]!.position.z = 0.0088 * amount;
      for (const row of rows) row.scale.set(1 + 0.95 * torn, 1 + 0.5 * torn, 1);
    },
  };
}

/** A smile from cheekbone to cheekbone. The result spreads it, from 0 to 1, until it's wider than the face. */
function grin(skull: THREE.Object3D): (spread: number) => void {
  const teeth = canvas('grin', 1024, (g, size) => {
    g.fillStyle = '#1c0305';
    g.fillRect(0, 0, size, size);
    const count = 22;
    const w = size / count;
    // Two rows of long teeth in raw gums, meeting in an uneven bite.
    for (const [edge, away] of [[0, 1], [size, -1]] as const) {
      const gum = g.createLinearGradient(0, edge, 0, edge + away * size * 0.24);
      gum.addColorStop(0, '#5a1218');
      gum.addColorStop(1, '#8a2a2c');
      g.fillStyle = gum;
      g.fillRect(0, away > 0 ? 0 : size * 0.8, size, size * 0.2);
      for (let i = 0; i < count; i++) {
        const root = edge + away * size * (0.1 + noise(i + (away > 0 ? 0 : 60)) * 0.05);
        const tip = size / 2 - away * size * (0.012 + noise(i + (away > 0 ? 9 : 80)) * 0.035);
        const shade = g.createLinearGradient(i * w, 0, (i + 1) * w, 0);
        shade.addColorStop(0, '#3d2f1e');
        shade.addColorStop(0.3, '#efe5c6');
        shade.addColorStop(0.7, '#d8caa2');
        shade.addColorStop(1, '#3d2f1e');
        g.fillStyle = shade;
        g.beginPath();
        g.roundRect(i * w + 2, Math.min(root, tip), w - 4, Math.abs(tip - root), [16, 16, 16, 16]);
        g.fill();
      }
    }
  });
  const material = new THREE.MeshStandardMaterial({ map: teeth, roughness: 0.2, emissive: 0xffffff, emissiveMap: teeth, emissiveIntensity: 0.8 });
  const curve = (t: number): [number, number] => {
    const u = t * 2 - 1;
    return [u * 0.066, MOUTH.y - 0.012 + 0.058 * Math.abs(u) ** 1.8];
  };
  const taper = (t: number) => 1 - Math.abs(t * 2 - 1) ** 3.2;
  // Grows from the middle of the mouth.
  const smile = group(skull, [0, MOUTH.y, 0.03]);
  const at: Vec3 = [0, -MOUTH.y, -0.03];
  put(smile, strip('lips', curve, (t) => 0.0285 * taper(t) + 0.003, 0.0115), skin(0x35090c), at);
  put(smile, strip('grin', curve, (t) => 0.0235 * taper(t) + 0.0008, 0.0145), material, at);
  return (spread) => smile.scale.set(1 + 0.38 * spread, 1 + 0.45 * spread, 1 + 0.2 * spread);
}

/** Blood pouring from the eyes, down the face, and into the front of the clothes. */
function weep(skull: THREE.Object3D, torso: THREE.Object3D): void {
  // Faintly lit from within, or it would look black at the dark end of the hallway.
  const blood = (map: THREE.Texture | null = null) =>
    new THREE.MeshPhysicalMaterial({ color: 0x4a0204, map, roughness: 0.34, clearcoat: 0.25, clearcoatRoughness: 0.4, emissive: 0x5a0104, emissiveIntensity: 0.3, side: THREE.DoubleSide });
  for (const s of [-1, 1]) {
    for (const [i, [x, length, width]] of ([[0.018, 0.075, 0.0045], [0.028, 0.118, 0.0085], [0.038, 0.1, 0.0065], [0.047, 0.06, 0.004]] as const).entries()) {
      put(
        skull,
        strip(`stream:${s}:${i}`, (t) => [s * (x + 0.004 * Math.sin(t * 5 + i) - 0.006 * t), 0.006 - t * length], (t) => width * (0.75 + 0.35 * Math.sin(t * 9 + i * 2)) * (1 - t ** 6 * 0.6), 0.005 + i * 0.0004),
        blood(),
      );
    }
  }
  const soaked = canvas('soaked', 512, (g, size) => {
    g.clearRect(0, 0, size, size);
    g.fillStyle = '#fff';
    for (let i = 0; i < 34; i++) {
      const spread = noise(i * 3.7) - 0.5;
      const x = size * (0.5 + spread * 0.24);
      const long = size * (0.2 + noise(i + 30) ** 2 * 0.78) * (1 - Math.abs(spread) * 1.1);
      const w = 3 + noise(i + 60) * 7;
      g.beginPath();
      g.roundRect(x - w / 2, -20, w, long, w / 2);
      g.fill();
      g.beginPath();
      g.arc(x, long - 24, w * 0.72, 0, Math.PI * 2);
      g.fill();
    }
  }, true, THREE.ClampToEdgeWrapping);
  const front = blood(soaked);
  front.alphaTest = 0.5;
  // Loose enough to lie over any of the costumes.
  put(torso, form('bib', [[0.02, 0.19, 0.166], [0.2, 0.19, 0.165], [0.34, 0.205, 0.168], [0.43, 0.205, 0.152], [0.5, 0.15, 0.126], [0.545, 0.08, 0.088]], { around: 48 }), front);
}

// ---- Bodies ----

interface Body {
  bones: Build['bones'];
  knees: THREE.Group[];
  elbows: THREE.Group[];
}

interface Clothes {
  flesh: THREE.Material;
  top: THREE.Material;
  sleeves: THREE.Material;
  legs: THREE.Material;
  shoes: THREE.Material;
  /** Extra length in the forearms, in meters. */
  stretch?: number;
  fingers?: number;
  /** How thick the clothes are. */
  bulk?: number;
  /** Tucked in at the waist, to go under a coat or skirt. */
  tucked?: boolean;
}

function buildBody({ flesh, top, sleeves, legs: trousers, shoes, stretch = 0, fingers = 1, bulk = 1, tucked = false }: Clothes): Body {
  const root = new THREE.Group();
  const legs = [-1, 1].map((s) => group(root, [s * 0.092, HIP, 0]));
  const torso = group(root, [0, HIP, 0]);
  const arms = [-1, 1].map((s) => group(torso, [s * 0.176, SHOULDER, -0.006]));
  const head = group(torso, [0, NECK, 0.004]);

  const knees = legs.map((leg) => {
    put(leg, form('thigh', [[0.04, 0.06, 0.07], [-0.05, 0.088, 0.096], [-0.2, 0.078, 0.085], [-0.38, 0.062, 0.066], [-0.47, 0.058, 0.06]], { folds: 0.0025 }), trousers);
    const knee = group(leg, [0, -0.44, 0]);
    put(knee, form('shin', [[0.05, 0.056, 0.06], [-0.02, 0.059, 0.063], [-0.16, 0.058, 0.064, -0.006], [-0.34, 0.054, 0.058], [-0.43, 0.058, 0.064]], { folds: 0.003 }), trousers);
    put(knee, shared('shoe', () => {
      const g = new THREE.SphereGeometry(1, 20, 14).scale(0.047, 0.055, 0.135);
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) p.setY(i, Math.max(-0.03, p.getY(i) * (p.getZ(i) > 0.03 ? 0.72 : 1)));
      g.computeVertexNormals();
      return g;
    }), shoes, [0, -0.448, 0.045]);
    return knee;
  });

  put(torso, form(`torso:${bulk}:${tucked}`, [
    ...(tucked ? [[-0.14, 0.12, 0.08], [-0.05, 0.15, 0.1]] as const : [[-0.14, 0.2 * bulk, 0.168 * bulk], [-0.05, 0.19 * bulk, 0.148 * bulk]] as const),
    [0.02, 0.172 * bulk, 0.118 * bulk], [0.14, 0.152 * bulk, 0.105 * bulk], [0.29, 0.174 * bulk, 0.118 * bulk, 0.006],
    [0.4, 0.19 * bulk, 0.11 * bulk], [0.465, 0.186, 0.088, -0.006], [0.505, 0.135, 0.074, -0.008], [0.54, 0.078, 0.066, -0.004], [0.56, 0.063, 0.062, 0],
  ], { folds: 0.0028, around: 48, along: 40 }), top);
  // The neck is in two parts with a joint between, so a head can go further over than it should.
  put(torso, form('neckbase', [[0.46, 0.09, 0.062, -0.01], [0.52, 0.062, 0.058, -0.003], [0.55, 0.05, 0.052, 0.002], [0.57, 0.022, 0.024, 0.003]]), flesh);
  put(head, form('neck', [[-0.045, 0.02, 0.022], [-0.02, 0.05, 0.052], [0.02, 0.054, 0.056], [0.125, 0.053, 0.058]]), flesh);

  const elbows = arms.map((arm, i) => {
    const s = i ? 1 : -1;
    put(arm, form('upperarm', [[0.034, 0.008, 0.012], [0.026, 0.03, 0.036], [0.002, 0.048, 0.054], [-0.05, 0.054, 0.059], [-0.15, 0.05, 0.054], [-0.3, 0.043, 0.047]], { folds: 0.0025 }), sleeves);
    const elbow = group(arm, [0, -0.285, 0]);
    const length = 0.25 + stretch;
    put(elbow, form(`forearm:${stretch}`, [[0.03, 0.042, 0.046], [-0.03, 0.045, 0.048], [-length * 0.6, 0.039, 0.041], [-length, 0.036, 0.038]], { folds: 0.0025 }), sleeves);
    put(elbow, form('wrist', [[0.03, 0.027, 0.022], [-0.03, 0.025, 0.019]]), flesh, [0, -length, 0]);
    const palm = put(elbow, hand(fingers), flesh, [0, -length - 0.012, 0], [0, s * -1.25, 0]);
    if (s < 0) palm.scale.x = -1;
    // A mirrored shape needs its own material to be drawn the right way around.
    if (s < 0) (palm.material = (flesh as THREE.MeshPhysicalMaterial).clone()).side = THREE.DoubleSide;
    return elbow;
  });
  return { bones: { root, legs, torso, arms, head }, knees, elbows };
}

// ---- Clothes ----

/** Paints a garment that wraps the torso: the front is the middle of the picture and the collar is the top. */
function garment(key: string, base: string, paint: Paint): THREE.CanvasTexture {
  return canvas(`garment:${key}`, 1024, (g, size) => {
    g.fillStyle = base;
    g.fillRect(0, 0, size, size);
    g.save();
    g.scale(size / 100, size / 100);
    paint(g, 100);
    g.restore();
    // Shade the sides, under the arms, and a few soft wrinkles.
    for (const x of [0.25, 0.75]) {
      const side = g.createLinearGradient((x - 0.09) * size, 0, (x + 0.09) * size, 0);
      side.addColorStop(0, 'rgba(0,0,0,0)');
      side.addColorStop(0.5, 'rgba(0,0,0,0.4)');
      side.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = side;
      g.fillRect(0, 0, size, size);
    }
    g.filter = 'blur(7px)';
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = i % 2 ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.07)';
      g.lineWidth = 6 + noise(i) * 10;
      const [x, y] = [(0.2 + noise(i + 3) * 0.6) * size, (0.3 + noise(i + 5) * 0.7) * size];
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + 50, y + 30 * noise(i), x + 90 * (noise(i + 8) - 0.5), y + 120);
      g.stroke();
    }
    g.filter = 'none';
    speckle(g, size, 26000, 0.05);
  }, true, THREE.ClampToEdgeWrapping);
}

const shape = (g: CanvasRenderingContext2D, fill: string, points: readonly (readonly [number, number])[]) => {
  g.fillStyle = fill;
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fill();
};
const button = (g: CanvasRenderingContext2D, x: number, y: number, r: number, light: string, dark: string) => {
  const shine = g.createRadialGradient(x - r * 0.35, y - r * 0.35, 0, x, y, r);
  shine.addColorStop(0, light);
  shine.addColorStop(1, dark);
  g.fillStyle = shine;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
};
const both = (draw: (s: number) => void) => [-1, 1].forEach(draw);

const SUIT: Paint = (g) => {
  shape(g, '#b9b5aa', [[43, 0], [57, 0], [54.5, 30], [50, 46], [45.5, 30]]);
  shape(g, '#4a1418', [[48.6, 7], [51.4, 7], [52.4, 38], [50, 45], [47.6, 38]]);
  shape(g, '#35090d', [[48.3, 5], [51.7, 5], [51, 10], [49, 10]]);
  both((s) => {
    shape(g, 'rgba(255,255,255,0.05)', [[50 + s * 7, 0], [50 + s * 13, 12], [50 + s * 10.5, 17], [50 + s * 11.5, 20], [50, 47]]);
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.lineWidth = 0.35;
    g.beginPath();
    g.moveTo(50 + s * 13, 12);
    g.lineTo(50 + s * 10.5, 17);
    g.lineTo(50 + s * 11.5, 20);
    g.lineTo(50, 47);
    g.stroke();
  });
  g.fillStyle = 'rgba(0,0,0,0.6)';
  g.fillRect(49.9, 47, 0.3, 53);
  for (const y of [52, 64]) button(g, 51, y, 0.9, '#3b3b40', '#0a0a0c');
};

function hat(key: string, profile: readonly (readonly [number, number])[], material: THREE.Material, into: THREE.Object3D, at: Vec3, turn: Vec3 = [0, 0, 0]): void {
  put(into, shared(`hat:${key}`, () => {
    const curve = new THREE.CatmullRomCurve3(profile.map(([r, y]) => new THREE.Vector3(r, y, 0)), false, 'catmullrom', 0.2);
    const g = new THREE.LatheGeometry(curve.getPoints(44).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y)), 44);
    return g.scale(0.92, 1, 1.12);
  }), material, at, turn);
  material.side = THREE.DoubleSide;
}

/** Dresses a person. */
function dress(costume: Costume, look: number, eyes: 'living' | 'staring' | 'hollow', mouth: Mouth): Build & { face3d: Face } {
  const tone = SKIN[Math.floor(look * 997) % SKIN.length]!;
  const flesh = skin(tone);
  const faceSkin = skin(tone, { painted: true });
  const hairColor = HAIR[Math.floor(look * 613) % HAIR.length]!;
  const leather = new THREE.MeshStandardMaterial({ color: 0x120d0b, roughness: 0.38 });
  const brass = new THREE.MeshStandardMaterial({ color: 0x9c7a3a, roughness: 0.35, metalness: 0.7 });

  const assemble = (clothes: Omit<Clothes, 'flesh' | 'shoes' | 'stretch'> & { shoes?: THREE.Material }, kind: FaceKind, extra: Partial<Build> = {}) => {
    const body = buildBody({ flesh, shoes: leather, ...clothes });
    const face3d = buildFace(body.bones.head, kind, faceSkin, eyes, mouth);
    return { ...body, face3d, openMaw: face3d.open, step: 0.75, ...extra };
  };
  const short = (into: THREE.Object3D, color = hairColor) => put(into, scalpHair('short', 0.062, -0.052, 0.006), hair(color));

  switch (costume) {
    case 'bellhop': {
      const wool = 0x4e1318;
      const b = assemble({
        top: cloth(0xffffff, garment('bellhop', '#4e1318', (g) => {
          g.fillStyle = 'rgba(0,0,0,0.5)';
          g.fillRect(49.8, 0, 0.4, 100);
          both((s) => {
            g.fillStyle = '#7d6130';
            shape(g, '#7d6130', [[50 + s * 9.6, 6], [50 + s * 10.4, 6], [50 + s * 6.4, 88], [50 + s * 5.6, 88]]);
            for (let i = 0; i < 7; i++) button(g, 50 + s * (7.4 - i * 0.42), 14 + i * 11, 1.15, '#f2d58a', '#5a4116');
          });
          g.fillStyle = '#7d6130';
          g.fillRect(0, 3.5, 100, 0.9);
        })),
        sleeves: cloth(wool),
        legs: cloth(0x17171f),
      }, 'plain');
      short(b.face3d.skull);
      hat('pillbox', [[0, 0.062], [0.05, 0.062], [0.066, 0.058], [0.069, 0.05], [0.07, 0]], cloth(wool), b.face3d.skull, [0.01, 0.085, 0], [0, 0, -0.14]);
      hat('band', [[0.0715, 0.013], [0.0725, 0.007], [0.0715, 0]], brass, b.face3d.skull, [0.01, 0.085, 0], [0, 0, -0.14]);
      return b;
    }
    case 'socialite': {
      const silk = cloth(0x2c1226);
      const b = assemble({ tucked: true, top: silk, sleeves: cloth(0x5d5146), legs: cloth(0x17131a), shoes: leather }, 'gaunt', { step: 0.35 });
      const coat = form('furcoat', [[-0.52, 0.24, 0.2], [-0.3, 0.215, 0.18], [0, 0.19, 0.15], [0.16, 0.18, 0.135], [0.32, 0.196, 0.14], [0.42, 0.21, 0.13], [0.485, 0.175, 0.115], [0.525, 0.125, 0.1], [0.545, 0.095, 0.082]], { folds: 0.006, around: 44, along: 34 });
      b.bones.torso.add(fur(coat, 'coat', 0x9a8a76));
      for (const [i, arm] of b.bones.arms.entries()) {
        arm.add(fur(form('fursleeve', [[0.034, 0.012, 0.014], [0.01, 0.052, 0.058], [-0.05, 0.066, 0.07], [-0.15, 0.064, 0.066], [-0.31, 0.058, 0.06]]), 'sleeve', 0x9a8a76));
        b.elbows[i]!.add(fur(form('furcuff', [[0.02, 0.056, 0.058], [-0.12, 0.058, 0.06], [-0.22, 0.064, 0.066]]), 'cuff', 0x9a8a76));
      }
      put(b.face3d.skull, scalpHair('swept', 0.058, -0.06, 0.009), hair(hairColor));
      put(b.face3d.skull, form('chignon', [[-0.05, 0.004, 0.004], [-0.035, 0.036, 0.03], [0, 0.047, 0.038], [0.035, 0.034, 0.03], [0.05, 0.004, 0.004]], { folds: 0.002 }), hair(hairColor), [0, 0.035, -0.105]);
      const pearl = new THREE.MeshPhysicalMaterial({ color: 0xcfc7b8, roughness: 0.2, clearcoat: 1 });
      for (let i = -5; i <= 5; i++) put(b.bones.torso, ball(0.008), pearl, [Math.sin(i * 0.24) * 0.066, 0.55 - Math.cos(i * 0.3) * 0.02, 0.012 + Math.cos(i * 0.24) * 0.056]);
      for (const s of [-1, 1]) put(b.face3d.skull, ball(0.007), pearl, [s * 0.078, -0.036, -0.004]);
      return b;
    }
    case 'businessman': {
      const wool = 0x23262d;
      const b = assemble({ top: cloth(0xffffff, garment('suit', '#23262d', SUIT)), sleeves: cloth(wool), legs: cloth(wool), bulk: 1.05 }, 'plain', { carry: [0, 0.6] });
      short(b.face3d.skull);
      const felt = cloth(0x191a1e);
      hat('fedora', [[0, 0.088], [0.03, 0.094], [0.066, 0.084], [0.079, 0.04], [0.084, 0.002], [0.115, -0.006], [0.138, 0.001]], felt, b.face3d.skull, [0, 0.056, -0.004], [-0.06, 0, 0]);
      const bag = group(b.elbows[1]!, [0, -0.36, 0]);
      put(bag, shared('bag', () => new THREE.BoxGeometry(0.09, 0.27, 0.4, 2, 2, 2)), new THREE.MeshStandardMaterial({ color: 0x2d1a10, roughness: 0.5 }), [0, -0.14, 0]);
      for (const z of [-0.1, 0.1]) put(bag, shared('clasp', () => new THREE.BoxGeometry(0.096, 0.03, 0.03)), brass, [0, -0.03, z]);
      return { ...b, held: bag };
    }
    case 'kid': {
      const b = assemble({
        top: cloth(0xffffff, garment('kid', '#2a4a41', (g) => {
          g.fillStyle = '#a8a292';
          for (const y of [26, 43, 60, 77]) g.fillRect(0, y, 100, 6);
          g.fillStyle = '#1d3530';
          g.fillRect(0, 0, 100, 5);
        })),
        sleeves: cloth(0x2a4a41),
        legs: cloth(0x232c40),
      }, 'child', { scale: 0.7, carry: [0, -0.5] });
      b.face3d.skull.scale.multiplyScalar(1.24);
      b.face3d.skull.position.y += 0.02;
      put(b.face3d.skull, scalpHair('fringe', 0.043, -0.062, 0.01), hair(hairColor));
      const balloon = group(b.bones.root, [0.3, 0.95, 0.16]);
      const rubber = new THREE.MeshPhysicalMaterial({ color: 0x7d1218, roughness: 0.22, clearcoat: 0.7 });
      put(balloon, shared('string', () => new THREE.CylinderGeometry(0.0025, 0.0025, 1.1, 5)), cloth(0x8a857a), [0, 0.55, 0]);
      put(balloon, form('balloon', [[1.08, 0.004, 0.004], [1.12, 0.03, 0.03], [1.24, 0.14, 0.14], [1.4, 0.175, 0.175], [1.53, 0.12, 0.12], [1.58, 0.003, 0.003]]), rubber);
      return {
        ...b,
        // Leans in over the kid's head, so it doesn't cover the face of whatever is behind.
        drift: (time) => balloon.rotation.set(-0.08 + Math.sin(time * 1.1) * 0.03, 0, 0.2 + Math.sin(time * 1.4) * 0.04),
      };
    }
    case 'tourist': {
      const b = assemble({
        top: cloth(0xffffff, garment('tourist', '#22505c', (g) => {
          for (let i = 0; i < 90; i++) {
            const [x, y, r] = [noise(i) * 100, noise(i + 200) * 100, 1.8 + noise(i + 400) * 1.8];
            g.fillStyle = ['#a8733a', '#8f3f34', '#4c7049'][i % 3]!;
            for (let petal = 0; petal < 5; petal++) {
              g.beginPath();
              g.ellipse(x + Math.cos(petal * 1.257) * r * 0.6, y + Math.sin(petal * 1.257) * r * 0.6, r * 0.55, r * 0.3, petal * 1.257, 0, Math.PI * 2);
              g.fill();
            }
          }
          shape(g, `#${new THREE.Color(tone).multiplyScalar(0.9).getHexString()}`, [[45, 0], [55, 0], [50, 17]]);
          g.fillStyle = 'rgba(0,0,0,0.4)';
          g.fillRect(49.9, 17, 0.3, 83);
        })),
        sleeves: cloth(0x22505c),
        legs: cloth(0x6e634c),
        bulk: 1.1,
      }, 'plain');
      short(b.face3d.skull);
      hat('straw', [[0, 0.076], [0.04, 0.078], [0.072, 0.062], [0.082, 0.02], [0.087, 0], [0.13, -0.008], [0.18, 0.004]], cloth(0x9a8558), b.face3d.skull, [0, 0.062, -0.006], [-0.1, 0, 0]);
      const camera = group(b.bones.torso, [0, 0.24, 0.15]);
      put(camera, shared('camera', () => new THREE.BoxGeometry(0.12, 0.075, 0.045)), leather);
      put(camera, shared('lens', () => new THREE.CylinderGeometry(0.026, 0.028, 0.04, 20).rotateX(Math.PI / 2)), leather, [0, 0, 0.036]);
      put(camera, shared('glass', () => new THREE.SphereGeometry(0.021, 16, 10).scale(1, 1, 0.3)), new THREE.MeshPhysicalMaterial({ color: 0x11182a, roughness: 0.05, clearcoat: 1 }), [0, 0, 0.055]);
      return b;
    }
    case 'granny': {
      const b = assemble({
        tucked: true,
        top: cloth(0xffffff, garment('granny', '#4b3f55', (g) => {
          shape(g, '#a39a90', [[44, 0], [56, 0], [54, 100], [46, 100]]);
          g.strokeStyle = 'rgba(0,0,0,0.45)';
          g.lineWidth = 0.4;
          for (const x of [46, 54]) g.strokeRect(x, 0, 0.1, 100);
          for (let i = 0; i < 6; i++) button(g, 50, 12 + i * 14, 0.8, '#d8d0c4', '#6b645a');
        })),
        sleeves: cloth(0x4b3f55),
        legs: cloth(0x2a2426),
      }, 'old', { scale: 0.93, step: 0.3, stoop: 0.1, carry: [0, 0.6] });
      put(b.bones.torso, form('skirt', [[-0.6, 0.24, 0.23], [-0.3, 0.222, 0.2], [-0.05, 0.19, 0.142], [0.04, 0.165, 0.112]], { folds: 0.007 }), cloth(0x2e2830));
      const silver = 0x9b9a98;
      put(b.face3d.skull, scalpHair('thin', 0.066, -0.05, 0.007), hair(silver));
      put(b.face3d.skull, ball(0.036), hair(silver), [0, 0.085, -0.07]);
      const wire = new THREE.MeshStandardMaterial({ color: 0x8c8371, metalness: 0.8, roughness: 0.3 });
      for (const s of [-1, 1]) put(b.face3d.skull, shared('rim', () => new THREE.TorusGeometry(0.019, 0.0014, 8, 28)), wire, [s * 0.031, 0.008, 0.086]);
      put(b.face3d.skull, shared('bridge', () => new THREE.CylinderGeometry(0.0013, 0.0013, 0.024, 6).rotateZ(Math.PI / 2)), wire, [0, 0.013, 0.09]);
      const held = put(b.elbows[1]!, form('handbag', [[-0.14, 0.05, 0.11], [-0.1, 0.055, 0.12], [0, 0.03, 0.09], [0.02, 0.01, 0.06]]), leather, [0, -0.42, 0]);
      return { ...b, held };
    }
  }
}

export function buildLifelike({ look, speed }: Walker, { costume, species, flaw }: Role): Build {
  const build = species ? buildHorror(species, speed) : buildGuest(costume, look, flaw);
  build.bones.root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    // Fur sets this for itself, one layer only.
    if (!(o.material as THREE.MeshStandardMaterial).alphaTest) o.castShadow = true;
    o.receiveShadow = true;
  });
  return build;
}

function buildGuest(costume: Costume, look: number, flaw: Role['flaw']): Build {
  const { face3d, ...build } = dress(costume, look, flaw === 'eyes' ? 'hollow' : flaw === 'grin' ? 'staring' : 'living', flaw === 'jaw' ? 'gaping' : flaw ? 'fangs' : 'plain');
  const scale = build.scale ?? 1;
  build.face = { height: (flaw === 'jaw' ? 1.4 : 1.53) * scale, depth: (flaw === 'jaw' ? 0.31 : 0.19) * scale };
  if (!flaw) return build;
  build.jaw = 2.3;
  build.lurch = 0.04;
  build.twitch = 0.07;
  if (flaw === 'head') build.backward = true;
  if (flaw === 'neck') {
    build.loll = true;
    build.twitch = 0;
  }
  if (flaw === 'jaw') {
    build.gapes = true;
    build.jaw = 1.15;
    build.twitch = 0.03;
  }
  if (flaw === 'grin') build.spread = grin(face3d.skull);
  if (flaw === 'eyes') weep(face3d.skull, build.bones.torso);
  return build;
}

function buildHorror(species: NonNullable<Role['species']>, speed: number): Build {
  switch (species) {
    case 'faceless': {
      const flesh = skin(0xa39b90, { clammy: true });
      const wool = 0x0c0c0f;
      const body = buildBody({
        flesh,
        top: cloth(0xffffff, garment('mourning', '#0c0c0f', SUIT)),
        sleeves: cloth(wool),
        legs: cloth(wool),
        shoes: new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.35 }),
        stretch: 0.3,
        fingers: 2.1,
        bulk: 0.86,
      });
      const face = buildFace(body.bones.head, 'blank', skin(0xa39b90, { clammy: true, painted: true }), 'none', 'fangs');
      face.skull.scale.multiply(new THREE.Vector3(1.02, 1, 1.05));
      body.bones.root.scale.set(0.96, 1.26, 0.96);
      return { ...body, openMaw: face.open, jaw: 2.8, face: { height: 1.85, depth: 0.2 }, armSpan: 1.12, step: 0.8, headTilt: 0.3, twitch: 0.04, stutter: true };
    }
    case 'widow': {
      const flesh = skin(0x8d958f, { clammy: true });
      const linen = canvas('shroud', 1024, (g, size) => {
        g.fillStyle = '#8b887b';
        g.fillRect(0, 0, size, size);
        for (let i = 0; i < 60; i++) {
          const [x, y, r] = [noise(i) * size, size * (1 - noise(i + 9) ** 2 * 0.9), 40 + noise(i + 70) * 150];
          const blot = g.createRadialGradient(x, y, 0, x, y, r);
          blot.addColorStop(0, 'rgba(34,26,17,0.45)');
          blot.addColorStop(1, 'rgba(34,26,17,0)');
          g.fillStyle = blot;
          g.fillRect(x - r, y - r, r * 2, r * 2);
        }
        for (let i = 0; i < 70; i++) {
          g.fillStyle = `rgba(0,0,0,${0.05 + noise(i) * 0.12})`;
          g.fillRect(noise(i + 31) * size, 0, 3 + noise(i + 5) * 12, size);
        }
        // Torn along the bottom.
        g.globalCompositeOperation = 'destination-out';
        for (let i = 0; i < 90; i++) {
          const x = (i / 90) * size;
          g.beginPath();
          g.moveTo(x - 9, size);
          g.lineTo(x + noise(i + 3) * 8, size - 20 - noise(i) ** 3 * 190);
          g.lineTo(x + 9, size);
          g.fill();
        }
      });
      const shroud = cloth(0xffffff, linen);
      shroud.alphaTest = 0.5;
      shroud.side = THREE.DoubleSide;
      const sleeves = cloth(0x77746a);
      const body = buildBody({ flesh, top: sleeves, sleeves, legs: flesh, shoes: flesh, stretch: 0.05, fingers: 1.55, bulk: 0.88 });
      const gown = put(body.bones.torso, form('gown', [[-0.9, 0.3, 0.27, -0.03], [-0.55, 0.235, 0.21, -0.02], [-0.1, 0.17, 0.125], [0.14, 0.148, 0.105], [0.3, 0.166, 0.112], [0.4, 0.184, 0.112], [0.47, 0.18, 0.092], [0.51, 0.13, 0.08], [0.54, 0.08, 0.07]], { folds: 0.011, around: 64, along: 44 }), shroud);
      gown.castShadow = true;
      for (const leg of body.bones.legs) leg.visible = false;
      const face = buildFace(body.bones.head, 'gaunt', skin(0x9aa39c, { clammy: true, painted: true }), 'milky', 'fangs');
      const wet = hair(0x0b0a0c, true);
      put(face.skull, scalpHair('wet', 0.05, -0.08, 0.007), wet);
      // Hangs from the crown, so it can stay straight down while the head lolls.
      const crown = group(face.skull, [0, 0.11, 0]);
      put(crown, longHair('back', 0.75, Math.PI * 2 - 0.75, 90, 0.62), wet, [0, -0.11, 0]);
      const veils = [-1, 1].map((s) => put(group(crown, [0, 0, 0]), longHair(`veil:${s}`, s < 0 ? -0.95 : 0.02, s < 0 ? -0.02 : 0.95, 19, 0.6), wet, [0, -0.11, 0]).parent!);
      return {
        ...body,
        openMaw: face.open,
        jaw: 2.4,
        face: { height: 1.5, depth: 0.2 },
        armSpan: 0.82,
        step: 0,
        glide: true,
        carry: [-0.1, -0.1],
        headTilt: 0.16,
        stoop: 0.06,
        // The hair falls away from the face, at last.
        onLunge: (lunge) => {
          crown.rotation.z = -0.13 * (1 - lunge);
          veils.forEach((veil, i) => veil.rotation.set(0, (i ? 1 : -1) * 0.95 * Math.min(1, lunge * 1.8), 0));
        },
      };
    }
    default:
      return buildCrawler(speed);
  }
}

function buildCrawler(speed: number): Build {
  const flesh = skin(0x8f837c, { clammy: true });
  const root = new THREE.Group();
  // Hung well back, so the head doesn't come through closed doors.
  const BACK = -0.62;
  const legs = [-1, 1].map((s) => group(root, [s * 0.09, 0.55, BACK]));
  const torso = group(root, [0, 0.55, BACK]);
  const arms = [-1, 1].map((s) => group(torso, [s * 0.15, 0.5, 0]));
  const head = group(torso, [0, 0.6, 0.01]);

  put(torso, form('starved', [
    [-0.09, 0.05, 0.04], [-0.05, 0.115, 0.075], [0.03, 0.12, 0.08], [0.13, 0.074, 0.056], [0.24, 0.105, 0.09], [0.36, 0.135, 0.11], [0.46, 0.14, 0.09], [0.53, 0.09, 0.055], [0.58, 0.045, 0.045],
  ], {
    around: 72,
    along: 110,
    shape: (angle, y) => {
      const side = Math.abs(Math.sin(angle));
      const ribs = 0.0065 * Math.sin(y * 185 - Math.cos(angle) * 2.2) * smoothstep(y, 0.2, 0.26) * (1 - smoothstep(y, 0.43, 0.48)) * smoothstep(side, 0.12, 0.5);
      const spine = Math.exp(-(((Math.abs(angle) - Math.PI) / 0.16) ** 2)) * (0.012 + 0.009 * Math.sin(y * 150));
      const hips = 0.018 * Math.exp(-(((y - 0.01) / 0.035) ** 2)) * smoothstep(side, 0.6, 0.95);
      return ribs + spine + hips;
    },
  }), flesh);
  put(torso, form('craned', [[0.5, 0.045, 0.042], [0.6, 0.036, 0.036], [0.68, 0.04, 0.042]]), flesh);

  /** One bone, all knob and tendon, standing up from its origin. */
  const bone = (name: string, length: number, a: number, b: number) =>
    put(root, form(`bone:${name}`, [
      [0, a * 0.7, a * 0.7], [length * 0.06, a * 1.25, a * 1.15], [length * 0.3, a, a * 1.1], [length * 0.65, b * 0.8, b * 0.85], [length * 0.93, b * 1.3, b * 1.25], [length, b * 0.8, b * 0.8],
    ], { around: 16, along: 26 }), flesh);

  /** Where each limb joins the body, where it rests on the floor, and when in the cycle it steps. */
  const limbs = ([
    { front: true, s: 1, beat: 0 },
    { front: false, s: -1, beat: 0.09 },
    { front: true, s: -1, beat: 0.5 },
    { front: false, s: 1, beat: 0.57 },
  ] as const).map(({ front, s, beat }) => {
    const [upper, lower] = front ? [0.38, 0.78] : [0.38, 0.66];
    const name = front ? 'arm' : 'leg';
    const paw = put(root, hand(1.7), flesh);
    if (s < 0) {
      paw.scale.x = -1;
      (paw.material = flesh.clone()).side = THREE.DoubleSide;
    }
    return {
      front,
      s,
      beat,
      lengths: [upper, lower] as const,
      bones: [bone(`${name}:upper`, upper, 0.034, 0.027), bone(`${name}:lower`, lower, 0.027, 0.019)] as const,
      socket: put(root, ball(0.045), flesh),
      joint: put(root, ball(0.034), flesh),
      paw,
      root: new THREE.Vector3(s * (front ? 0.15 : 0.09), front ? 0.5 : 0, 0),
      rest: new THREE.Vector3(s * (front ? 0.46 : 0.5), 0.045, front ? BACK + 0.72 : BACK - 0.16),
      // Elbows and knees point up and out, like a spider's.
      pole: new THREE.Vector3(s * 0.6, 1, front ? 0.1 : -0.35),
    };
  });

  /** Meters covered by one full cycle. Longer at a sprint, or the legs would only be a blur. */
  const cycle = Math.max(0.78, speed * 0.3);
  /** The share of a cycle that a hand or foot spends planted. */
  const PLANTED = 0.6;
  // No further than the limbs can reach. Below that, planted hands and feet stay exactly still on the floor.
  const reach = Math.min(PLANTED * cycle, 0.6);
  const UP = new THREE.Vector3(0, 1, 0);
  const [from, to, along, bend, middle] = Array.from({ length: 5 }, () => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];

  const gait: Build['gait'] = ({ stride, moving, time, lunge, hit }) => {
    const turn = (stride / cycle) * Math.PI * 2;
    const crawl = 1 - lunge;
    // The spine rolls, twists, and heaves with the steps.
    torso.position.y = 0.55 + (0.04 * Math.sin(turn * 2 + 0.6) - 0.02) * crawl;
    torso.rotation.z = 0.16 * Math.sin(turn) * crawl;
    torso.rotation.y = 0.2 * Math.cos(turn) * crawl;
    torso.updateMatrix();

    limbs.forEach((limb, i) => {
      const at = THREE.MathUtils.euclideanModulo(stride / cycle + limb.beat, 1);
      let [ahead, lift] = [0, 0];
      if (at < PLANTED) {
        ahead = reach * (0.5 - at / PLANTED);
      } else {
        const swing = (at - PLANTED) / (1 - PLANTED);
        ahead = reach * (smoothstep(swing, 0, 1) - 0.5);
        lift = Math.sin(swing * Math.PI);
      }
      // Standing still, it can't quite keep still.
      const fidget = (1 - moving) * Math.max(0, Math.sin(time * 3.1 + i * 2.3)) ** 10;
      from.copy(limb.root).applyMatrix4(torso.matrix);
      to.copy(limb.rest);
      to.z += ahead * crawl;
      to.y += (0.24 * lift * moving + 0.1 * fidget) * crawl;
      to.x += limb.s * 0.07 * lift * crawl;
      if (limb.front && lunge) {
        middle.set(from.x + limb.s * 0.24, from.y + 0.12 + 0.04 * Math.sin(time * 27 + i), from.z + 0.72);
        // Drawn back between blows on the glass.
        if (hit !== null) middle.add(bend.set(0, 0.16, -0.3).multiplyScalar(1 - pound(hit, limb.s > 0 ? 1 : 0)));
        to.lerp(middle, lunge);
      }

      // Two bones of fixed length reaching from the body to the floor: find where the joint between them has to be.
      const [a, b] = limb.lengths;
      along.subVectors(to, from);
      const distance = Math.min(a + b - 0.005, Math.max(b - a + 0.005, along.length()));
      along.normalize();
      const foot = (a * a - b * b + distance * distance) / (2 * distance);
      bend.copy(limb.pole).addScaledVector(along, -limb.pole.dot(along)).normalize();
      middle.copy(from).addScaledVector(along, foot).addScaledVector(bend, Math.sqrt(Math.max(0, a * a - foot * foot)));
      to.copy(from).addScaledVector(along, distance);

      const [upper, lower] = limb.bones;
      limb.socket.position.copy(from);
      limb.joint.position.copy(middle);
      upper.position.copy(from);
      upper.quaternion.setFromUnitVectors(UP, along.subVectors(middle, from).normalize());
      lower.position.copy(middle);
      lower.quaternion.setFromUnitVectors(UP, along.subVectors(to, middle).normalize());
      limb.paw.position.copy(to);
      // Flat on the floor, limp when lifted, and clawing upward in a lunge.
      const slack = limb.front ? -1.42 : -1.3;
      limb.paw.rotation.x = slack + 0.95 * lift * moving * crawl - (limb.front ? 1.2 * lunge : 0);
      limb.paw.rotation.y = -limb.s * 0.25;
    });
  };

  const face = buildFace(head, 'gaunt', skin(0x9b8e86, { clammy: true, painted: true }), 'milky', 'fangs');
  const wet = hair(0x0d0a0a, true);
  put(face.skull, scalpHair('sparse', 0.07, -0.03, 0.002), wet);
  put(face.skull, longHair('sparse', 0.9, Math.PI * 2 - 0.9, 26, 0.3), wet);
  for (const s of [-1, 1]) put(face.skull, ball(0.0016), glow(0xb9c4b4), [s * EYE.x, EYE.y + 0.002, EYE.z + 0.0142]);
  return {
    bones: { root, legs, torso, arms, head },
    gait,
    openMaw: face.open,
    jaw: 2.6,
    gape: 0.45,
    face: { height: 1.25, depth: -0.3 },
    glass: 0.5,
    stoop: 1.35,
    rise: 0.85,
    twitch: 0.12,
    // Upside down, until it isn't.
    headTilt: Math.PI,
    stutter: true,
  };
}
