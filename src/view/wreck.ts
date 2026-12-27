import * as THREE from 'three';
import { noise } from '../math.ts';
import type { Look } from '../tones.ts';
import { CEILING } from './breach.ts';
import { canvas } from './sculpt.ts';

const RADIUS = 0.68;
/** Broken boards left sticking out around the hole, then pieces that fly. */
const BOARDS = 18;
const CHUNKS = 46;
const PUFFS = 9;
const PLASTER = new THREE.Color(0xa39c88);
/** Seconds until everything has come to rest. */
const SETTLED = 2.5;

/** The hole a monster leaves in the ceiling or the floor, and everything that comes out of it. */
export class Wreck {
  readonly root = new THREE.Group();
  private readonly hole: THREE.Mesh;
  private readonly pieces: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  private readonly dust: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly look: Look;
  private readonly part = new THREE.Object3D();
  /** Everything has landed, so there's nothing to update until the next one. */
  private still = false;

  constructor(look: Look) {
    this.look = look;
    const puff = canvas('puff', 128, (g, size) => {
      const soft = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      soft.addColorStop(0, 'rgba(255,255,255,0.75)');
      soft.addColorStop(0.5, 'rgba(255,255,255,0.3)');
      soft.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = soft;
      g.fillRect(0, 0, size, size);
    });
    const edge = Array.from({ length: 22 }, (_, i) => {
      const [angle, r] = [(i / 22) * Math.PI * 2, RADIUS * (i % 2 ? 0.78 + 0.12 * noise(i) : 0.98 + 0.2 * noise(i + 30))];
      return new THREE.Vector2(Math.cos(angle) * r, Math.sin(angle) * r);
    });
    this.hole = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(edge)).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x010101, side: THREE.DoubleSide }));
    this.pieces = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.9 }), BOARDS + CHUNKS);
    this.dust = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: puff, transparent: true, depthWrite: false }), PUFFS);
    this.root.add(this.hole, this.pieces, this.dust);
    // Always drawn, if only out of sight, so nothing has to be prepared at the moment it's needed.
    for (const mesh of [this.hole, this.pieces, this.dust]) mesh.frustumCulled = false;
    this.show(null);
  }

  /** `age` is seconds since it broke through. Null, or an age below 0, is no hole at all. */
  show(at: { by: 'ceiling' | 'floor'; x: number; z: number; age: number } | null): void {
    if (!at || at.age < 0) {
      this.still = false;
      this.root.position.y = -50;
      return;
    }
    if (this.still) return;
    this.still = at.age >= SETTLED;
    const { by, x, z } = at;
    const age = Math.min(at.age, SETTLED);
    const above = by === 'ceiling';
    const out = above ? -1 : 1;
    const level = above ? CEILING : 0;
    this.root.position.set(x, 0, z);
    this.hole.position.y = level + out * 0.012;
    this.hole.scale.setScalar(Math.min(1, 0.3 + age / 0.09));
    this.pieces.material.color.set(above ? this.look.hallCeiling : this.look.wood).multiplyScalar(above ? 1.6 : 1.9);

    const { part } = this;
    const place = (mesh: THREE.InstancedMesh, i: number) => {
      part.updateMatrix();
      mesh.setMatrixAt(i, part.matrix);
    };
    for (let i = 0; i < BOARDS; i++) {
      const angle = ((i + 0.6 * noise(i)) / BOARDS) * Math.PI * 2;
      const long = 0.24 + 0.34 * noise(i + 60);
      const tilt = 0.45 + 0.75 * noise(i + 80);
      // Rooted at the edge, and bent out into the hallway.
      const reach = RADIUS * 0.98 + (Math.cos(tilt) * long) / 2 - 0.08;
      part.position.set(Math.cos(angle) * reach, level + (out * Math.sin(tilt) * long) / 2, Math.sin(angle) * reach);
      part.rotation.set(0, -angle, out * tilt, 'YXZ');
      part.scale.set(long, 0.022, 0.07 + 0.07 * noise(i + 40)).multiplyScalar(Math.min(1, age / 0.06 + 0.01));
      place(this.pieces, i);
    }
    for (let i = 0; i < CHUNKS; i++) {
      const angle = noise(i + 100) * Math.PI * 2;
      const from = RADIUS * 0.8 * noise(i + 140);
      const throwing = (above ? 0.5 : 0.7) + 1.3 * noise(i + 180);
      const rising = above ? -1.5 * noise(i + 220) : 2.2 + 3 * noise(i + 220);
      const start = above ? CEILING - 0.05 : 0.05;
      // When it hits the floor and stays put.
      const lands = (rising + Math.sqrt(rising * rising + 2 * 9.8 * (start - 0.02))) / 9.8;
      const t = Math.min(age, lands);
      const far = from + throwing * t;
      const wall = 1.7;
      part.position.set(
        THREE.MathUtils.clamp(x + Math.cos(angle) * far, -wall, wall) - x,
        Math.min(CEILING - 0.04, start + rising * t - 4.9 * t * t),
        Math.sin(angle) * far,
      );
      const spin = 9 * t * (noise(i + 260) - 0.5);
      const resting = age >= lands;
      part.rotation.set(resting ? 0 : spin * 2, noise(i + 300) * 6 + spin, resting ? 0 : spin);
      part.scale.set(0.07 + 0.28 * noise(i + 340) ** 2, 0.03, 0.05 + 0.11 * noise(i + 380));
      place(this.pieces, BOARDS + i);
    }
    this.pieces.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < PUFFS; i++) {
      const spread = 0.25 + 0.75 * (1 - Math.exp(-age * 3));
      part.position.set((noise(i + 420) - 0.5) * 1.5 * spread, level + out * (0.15 + noise(i + 440) * 1.3 * spread), (noise(i + 460) - 0.5) * 1.2);
      part.rotation.set(0, 0, noise(i + 480) * 6);
      part.scale.setScalar((0.6 + 0.9 * noise(i + 500)) * (0.4 + 1.5 * spread));
      place(this.dust, i);
    }
    this.dust.instanceMatrix.needsUpdate = true;
    this.dust.material.opacity = 0.85 * Math.min(1, age / 0.05) * Math.max(0, 1 - age / 1.9) ** 1.5;
    this.dust.material.color.set(above ? this.look.hallCeiling : this.look.wood).lerp(PLASTER, 0.7);
  }
}
