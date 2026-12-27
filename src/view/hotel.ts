import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TUNING as T } from '../game/tuning.ts';
import type { Look } from '../tones.ts';
import { DOOR } from './boarding.ts';
import { CEILING } from './breach.ts';
import { WALL } from './doorway.ts';
import { carpet, checkers, dialAngle, dialFace, wallpaper } from './patterns.ts';
import { Wreck } from './wreck.ts';

// See boarding.ts for which way is which. Meters.
const CAR = { width: 3, height: 2.6, depth: 3 };
/** One window in each door panel, spanning these heights. */
const PANE = { width: 0.5, bottom: 0.95, top: 2 };
/** The stretch of wall that slides past the glass between floors. */
export const SHAFT = { length: 9.6, clear: DOOR.height + 0.15 };
const HALL = { width: WALL * 2, height: CEILING, length: T.hallLength + 3 };
/** Pilasters down the hallway, evenly spaced so distance is easy to read. */
const BAY = { first: -2, length: 2.5 };
/** Every second pilaster, as far as the lights matter, holds a pair of sconces. */
const LAMPS = [0, 2, 4, 7].map((bay) => BAY.first - bay * BAY.length);
const DIAL = { radius: 0.17, y: 2.27, z: 0.12 };

type Vec3 = [number, number, number];

/** The elevator car and the hallway outside it, dressed for one tone. */
export class Hotel {
  readonly root = new THREE.Group();
  readonly doors: THREE.Group[] = [];
  readonly shaft = new THREE.Group();
  readonly line: THREE.Mesh;
  readonly lineGlow = new THREE.MeshBasicMaterial();
  readonly lamps: THREE.PointLight[] = [];
  readonly wreck: Wreck;
  private readonly shades: THREE.MeshBasicMaterial[] = [];
  private readonly look: Look;
  /** The doors that can open, each hung on its hinges. */
  private readonly rooms: { away: number; side: number; door: THREE.Group }[] = [];
  private readonly needle = new THREE.Group();
  private readonly dial: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly owned: { dispose(): void }[] = [];

  constructor(look: Look) {
    this.look = look;
    const fixed = new THREE.Group();
    const wood = this.paint(look.wood);
    const brass = this.paint(look.brass, 0.4);
    this.buildCar(fixed, wood, brass);
    this.buildHall(fixed, wood, brass);
    this.root.add(this.merge(fixed));
    this.buildDoors(brass);
    this.wreck = new Wreck(look);
    this.root.add(this.wreck.root);
    this.buildShaft(brass);
    this.line = block(this.root, this.lineGlow, [HALL.width, 0.02, 0.1], [0, 0.015, -T.lineDistance]);

    const plate = new THREE.CircleGeometry(DIAL.radius, 32, 0, Math.PI);
    const uv = plate.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, (uv.getY(i) - 0.5) * 2);
    this.dial = new THREE.Mesh(plate, new THREE.MeshBasicMaterial());
    this.dial.position.set(0, DIAL.y, DIAL.z);
    this.root.add(this.dial);
    block(this.needle, this.paint(0xc9302c), [0.008, DIAL.radius * 0.72, 0.006], [0, DIAL.radius * 0.36, 0]);
    this.needle.position.set(0, DIAL.y + 0.01, DIAL.z + 0.012);
    this.root.add(this.needle);
    this.labelDial(10);
  }

  /** Prints the floor numbers for a shift, or a question mark at the bottom of an endless one. */
  labelDial(shiftLength: number): void {
    const names = shiftLength === Infinity
      ? ['?', '', '', '', 'B1']
      : Array.from({ length: shiftLength }, (_, i) => i + 1).map((n) =>
        shiftLength <= 10 || n === 1 || n % 5 === 0 ? String(n) : '');
    this.dial.material.map?.dispose();
    this.dial.material.map = dialFace(names, this.look);
    this.dial.material.needsUpdate = true;
  }

  /** `stop` counts up from 1 and can be between floors. */
  pointDial(stop: number, shiftLength: number): void {
    const position = shiftLength === Infinity
      ? 1 / (1 + (stop - 1) * 0.12)
      : 1 - (stop - 1) / Math.max(1, shiftLength - 1);
    this.needle.rotation.z = Math.PI / 2 - dialAngle(position);
  }

  /** Dims the car's dial along with its lights. */
  lightDial(brightness: number): void {
    this.dial.material.color.setScalar(brightness);
  }

  /** Swings one room's door into the hallway, `open` from 0 to 1, and shuts the rest. */
  openRoom(guest: { away: number; side: number; open: number } | null): void {
    for (const { away, side, door } of this.rooms) {
      const open = guest && guest.away === away && guest.side === side ? guest.open : 0;
      door.rotation.y = -side * open * 1.75;
    }
  }

  /** Sets one pair of sconces and the light they cast. */
  lightLamp(index: number, intensity: number, brightness: number): void {
    this.lamps[index]!.intensity = intensity * brightness;
    this.shades[index]!.color.set(this.look.lampColor).multiplyScalar(0.25 + 1.1 * brightness);
  }

  dispose(): void {
    this.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    this.dial.material.map?.dispose();
    for (const thing of this.owned) thing.dispose();
  }

  private paint(color: number, metalness = 0): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({ color, roughness: metalness ? 0.45 : 0.8, metalness });
  }

  private print(texture: THREE.Texture, across: number, down: number): THREE.MeshStandardMaterial {
    texture.repeat.set(across, down);
    this.owned.push(texture);
    return new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9 });
  }

  private buildCar(into: THREE.Group, wood: THREE.Material, brass: THREE.Material): void {
    const { width, height, depth } = CAR;
    const middle = depth / 2;
    block(into, this.print(checkers(this.look), 3, 3), [width, 0.1, depth], [0, -0.05, middle]);
    block(into, this.paint(this.look.carCeiling), [width, 0.1, depth], [0, height + 0.05, middle]);
    for (const s of [-1, 1]) {
      block(into, wood, [0.1, height, depth], [s * (width / 2 + 0.05), height / 2, middle]);
      for (const [y, thick] of [[0.9, 0.04], [2.3, 0.03], [2.37, 0.015]] as const) {
        block(into, brass, [0.03, thick, depth], [s * (width / 2 - 0.01), y, middle]);
      }
      for (let z = 0.35; z < depth; z += 0.55) block(into, brass, [0.02, 1.3, 0.018], [s * (width / 2 - 0.005), 1.6, z]);
    }

    // The wall the doors are in.
    front(into, wood, width, height, 0.03);
    for (const s of [-1, 1]) {
      // The door frame steps outward, like a skyscraper lying on its side.
      for (let step = 0; step < 3; step++) {
        const material = step === 1 ? wood : brass;
        const x = DOOR.width / 2 + 0.025 + step * 0.045;
        const top = DOOR.height + 0.05 + step * 0.045;
        block(into, material, [0.045, top, 0.05 - step * 0.012], [s * x, top / 2, 0.08]);
        block(into, material, [x, 0.045, 0.05 - step * 0.012], [(s * x) / 2, top - 0.022, 0.08]);
      }
      // Fluting on either side, longest nearest the doors.
      for (let i = 0; i < 4; i++) {
        const tall = 1.95 - i * 0.24;
        block(into, brass, [0.016, tall, 0.02], [s * (1.06 + i * 0.09), 0.32 + tall / 2, 0.065]);
      }
      block(into, brass, [0.42, 0.03, 0.03], [s * 1.2, 0.3, 0.07]);
    }
    // Dial surround.
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(DIAL.radius + 0.025, DIAL.radius + 0.025, 0.04, 32, 1, false, 0, Math.PI), brass);
    rim.geometry.rotateX(Math.PI / 2).rotateZ(Math.PI / 2);
    rim.position.set(0, DIAL.y, DIAL.z - 0.025);
    into.add(rim);
    block(into, brass, [DIAL.radius * 2 + 0.09, 0.03, 0.05], [0, DIAL.y - 0.012, DIAL.z - 0.015]);

    // A stepped ceiling light.
    for (const [r, y] of [[0.62, 0.02], [0.48, 0.045]] as const) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.04, 24), brass);
      ring.position.set(0, height - y, 1.3);
      into.add(ring);
    }
    const bulb = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.36, 0.04, 24),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(this.look.carLightColor).multiplyScalar(0.45) }),
    );
    bulb.position.set(0, height - 0.07, 1.3);
    into.add(bulb);
  }

  private buildHall(into: THREE.Group, wood: THREE.Material, brass: THREE.Material): void {
    const { width, height, length } = HALL;
    const middle = DOOR.z - length / 2;
    const paper = this.print(wallpaper(this.look), this.look.grime ? 8 : 32, this.look.grime ? 1 : 3.7);
    const plaster = this.paint(this.look.hallCeiling);
    const dark = new THREE.MeshBasicMaterial({ color: 0x010101 });

    block(into, wood, [width, 0.1, length], [0, -0.05, middle]);
    block(into, plaster, [width, 0.1, length], [0, height + 0.05, middle]);
    const runner = new THREE.Mesh(new THREE.PlaneGeometry(2.3, length), this.print(carpet(this.look), 1, 11));
    runner.rotation.x = -Math.PI / 2;
    runner.position.set(0, 0.006, middle);
    into.add(runner);
    front(into, wood, width, height, DOOR.z - 0.09);
    block(into, wood, [width, height, 0.1], [0, height / 2, -length]);

    for (const s of [-1, 1]) {
      const wall = (s * width) / 2;
      const papered = new THREE.Mesh(new THREE.PlaneGeometry(length, height), paper);
      papered.rotation.y = (-s * Math.PI) / 2;
      papered.position.set(wall, height / 2, middle);
      into.add(papered);
      block(into, wood, [0.05, 0.85, length], [wall, 0.425, middle]);
      block(into, brass, [0.08, 0.035, length], [wall, 0.86, middle]);
      block(into, brass, [0.08, 0.05, length], [wall, 2.62, middle]);
    }

    for (let z = BAY.first; z > -length + 1; z -= BAY.length) {
      block(into, wood, [width, 0.14, 0.2], [0, height - 0.07, z]);
      block(into, brass, [width, 0.02, 0.22], [0, height - 0.15, z]);
      const lamp = LAMPS.indexOf(z);
      if (lamp >= 0) this.shades[lamp] = new THREE.MeshBasicMaterial();
      for (const s of [-1, 1]) {
        const wall = (s * width) / 2;
        block(into, wood, [0.14, height, 0.24], [wall, height / 2, z]);
        for (let step = 0; step < 3; step++) {
          block(into, brass, [0.17 - step * 0.01, 0.03, 0.28 - step * 0.05], [wall, 2.5 - step * 0.07, z]);
        }
        if (lamp >= 0) {
          const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.04, 0.26, 10), this.shades[lamp]!);
          shade.position.set(wall - s * 0.13, 1.92, z);
          into.add(shade);
          block(into, brass, [0.1, 0.05, 0.08], [wall - s * 0.11, 1.77, z]);
        }

        // A guest room between each pair of pilasters.
        const door = z - BAY.length / 2;
        if (door < -length + 1) continue;
        block(into, brass, [0.07, 2.12, 1.02], [wall, 1.06, door]);
        // Hung on the far side, so an open one doesn't hide who's coming out.
        const hinge = door - 0.45;
        const leaf = new THREE.Group();
        block(leaf, wood, [0.1, 2.05, 0.9], [0, 1.025, 0.45]);
        for (const [y, tall] of [[0.55, 0.7], [1.45, 0.75]] as const) {
          block(leaf, brass, [0.104, tall, 0.62], [0, y, 0.45]);
          block(leaf, wood, [0.108, tall - 0.04, 0.58], [0, y, 0.45]);
        }
        block(leaf, brass, [0.16, 0.05, 0.05], [0, 1, 0.83]);
        const away = T.entrances.find((far) => Math.abs(-door - T.lineDistance - far) < 0.01);
        if (away === undefined) {
          leaf.position.set(wall, 0, hinge);
          into.add(leaf);
          continue;
        }
        const swinging = this.merge(leaf);
        swinging.position.set(wall, 0, hinge);
        this.rooms.push({ away, side: s, door: swinging });
        this.root.add(swinging);
        // No light in the room. This covers the wall and the rail that run on behind the door.
        block(into, dark, [0.092, 2.05, 0.9], [wall, 1.025, door]);
      }
    }

    for (const z of LAMPS) {
      const light = new THREE.PointLight(this.look.lampColor, 1, 10);
      light.position.set(0, 2.05, z);
      this.lamps.push(light);
      this.root.add(light);
    }
  }

  private buildDoors(brass: THREE.Material): void {
    const metal = this.paint(this.look.doors, 0.3);
    const glass = new THREE.MeshStandardMaterial({
      color: 0xbfe0e6,
      roughness: 0.2,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
    });
    const rubber = this.paint(0x070606);
    const panel = DOOR.width / 2;
    const stile = (panel - PANE.width) / 2;
    const tall = PANE.top - PANE.bottom;
    const middle = (PANE.top + PANE.bottom) / 2;
    for (const side of [-1, 1]) {
      const parts = new THREE.Group();
      block(parts, metal, [panel, PANE.bottom, 0.05], [0, PANE.bottom / 2, 0]);
      block(parts, metal, [panel, DOOR.height - PANE.top, 0.05], [0, (DOOR.height + PANE.top) / 2, 0]);
      for (const s of [-1, 1]) {
        block(parts, metal, [stile, tall, 0.05], [(s * (panel - stile)) / 2, middle, 0]);
        block(parts, brass, [0.014, tall, 0.06], [(s * PANE.width) / 2, middle, 0]);
        block(parts, brass, [PANE.width, 0.014, 0.06], [0, middle + (s * tall) / 2, 0]);
      }
      // A dark rubber edge and a strip of trim where the doors meet, so the seam shows when they're shut.
      const edge = -side * (panel / 2);
      block(parts, rubber, [0.011, DOOR.height, 0.06], [edge + side * 0.0055, DOOR.height / 2, 0]);
      block(parts, brass, [0.009, DOOR.height, 0.064], [edge + side * 0.0175, DOOR.height / 2, 0]);
      // Half a sunrise on each door, meeting where they close.
      for (let i = 0; i < 6; i++) {
        const angle = (i / 5) * (Math.PI / 2) * 0.86 + 0.16;
        const reach = Math.min(0.72 / Math.max(0.01, Math.sin(angle)), 0.68 / Math.max(0.01, Math.cos(angle)), 0.76);
        const ray = block(parts, brass, [reach - 0.12, 0.014, 0.056], [
          -side * (panel / 2 - Math.sin(angle) * (reach / 2 + 0.06)),
          0.1 + Math.cos(angle) * (reach / 2 + 0.06),
          0,
        ]);
        ray.rotation.z = side * (Math.PI / 2 - angle);
      }
      const door = this.merge(parts);
      block(door, glass, [PANE.width, tall, 0.01], [0, middle, 0]);
      door.position.z = DOOR.z;
      this.doors.push(door);
      this.root.add(door);
    }
  }

  private buildShaft(brass: THREE.Material): void {
    // Origin at the bottom edge. Sits between the doors and the hallway's front wall.
    const parts = new THREE.Group();
    block(parts, this.paint(0x26242a), [DOOR.width + 0.1, SHAFT.length, 0.02], [0, SHAFT.length / 2, -0.1]);
    for (let y = 0.1; y < SHAFT.length; y += 1.88) {
      block(parts, brass, [DOOR.width + 0.1, 0.16, 0.024], [0, y, -0.1]);
    }
    this.shaft.add(this.merge(parts));
    this.root.add(this.shaft);
  }

  /** Joins everything that shares a material into one mesh, so phones have far fewer things to draw. */
  private merge(parts: THREE.Group): THREE.Group {
    parts.updateMatrixWorld(true);
    const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
    parts.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const shapes = byMaterial.get(o.material) ?? [];
      shapes.push(o.geometry.applyMatrix4(o.matrixWorld));
      byMaterial.set(o.material, shapes);
    });
    const merged = new THREE.Group();
    for (const [material, shapes] of byMaterial) {
      merged.add(new THREE.Mesh(mergeGeometries(shapes), material));
      for (const shape of shapes) shape.dispose();
    }
    return merged;
  }
}

function block(into: THREE.Object3D, material: THREE.Material, size: Vec3, at: Vec3): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.position.set(...at);
  into.add(mesh);
  return mesh;
}

/** A wall across the view with the doorway cut out of it. */
function front(into: THREE.Object3D, material: THREE.Material, width: number, height: number, z: number): void {
  const side = (width - DOOR.width) / 2;
  for (const s of [-1, 1]) block(into, material, [side, height, 0.06], [s * (DOOR.width / 2 + side / 2), height / 2, z]);
  block(into, material, [DOOR.width, height - DOOR.height, 0.06], [0, (height + DOOR.height) / 2, z]);
}
