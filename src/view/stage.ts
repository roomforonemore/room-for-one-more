import * as THREE from 'three';
import type { Floor, Walker } from '../game/floor.ts';
import type { Run } from '../game/run.ts';
import { TUNING as T } from '../game/tuning.ts';
import { castFloor } from './cast.ts';
import { createFigure, type Figure } from './figure.ts';

// The doorway is at z = 0, the car toward +z, the hallway toward -z.
const CAR = { width: 3, height: 2.6, depth: 3 };
const DOOR = { width: 1.6, height: 2.25, z: -0.06 };
/** One window in each door panel, spanning these heights. */
const PANE = { width: 0.5, bottom: 0.95, top: 2 };
/** The stretch of wall that slides past the glass between floors. */
const SHAFT = { length: 9.6, clear: DOOR.height + 0.15 };
const HALL = { width: 3.6, height: 2.9, length: T.hallLength + 3 };
/** The operator stands close to the doors, backing up only when the screen is too narrow to show them. */
const EYE = { height: 1.5, near: 1.7, far: 2.7 };
const FOV = 65;
const MAX_FOV = 78;
/** Where riders stand: along the sides, so the doorway stays in view. */
const SPOTS: [number, number][] = [[-1.08, 0.3], [1.08, 0.3], [-1.22, 0.8], [1.22, 0.8]];
/** From the doorway to their spot. */
const SETTLE_TIME = 0.6;
/** How far a lunging face stops from the camera. */
const LUNGE_GAP = 0.5;
/** How close to the closing doors people and monsters get when shut out. */
const SHUT_OUT_DISTANCE = 0.62;
const LINE_COLOR = new THREE.Color(0xffb52e);
const CROSSED_COLOR = new THREE.Color(0x7dffa0);

const { smoothstep, lerp, clamp } = THREE.MathUtils;

export class Stage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 60);
  private readonly fog = new THREE.FogExp2(0x08080c, 0.03);
  private readonly doors: THREE.Group[] = [];
  private readonly shaft = new THREE.Group();
  private readonly carLight = new THREE.PointLight(0xffe2b0, 1, 9);
  private readonly hallLights: THREE.PointLight[] = [];
  /** Lights a lunging face from below, like a flashlight under the chin. */
  private readonly scareLight = new THREE.PointLight(0xd8ffb0, 0, 3);
  private readonly ambient = new THREE.AmbientLight(0xffffff, 0.35);
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private figures: Figure[] = [];
  private shownFloor: Floor | null = null;
  private line!: THREE.Mesh;
  private readonly lineGlow = new THREE.MeshBasicMaterial({ color: LINE_COLOR });
  private eyeZ = EYE.near;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.scene.background = this.fog.color;
    this.scene.fog = this.fog;
    this.build();
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  render(run: Run | null, time: number): void {
    const floor = run?.floor ?? null;
    if (floor !== this.shownFloor) this.showFloor(floor);

    const riding = run?.phase === 'riding';
    const doorOpen = run?.doorOpen ?? 0;
    this.doors.forEach((door, i) => {
      const side = i === 0 ? -1 : 1;
      door.position.x = side * (DOOR.width / 4 + (doorOpen * DOOR.width) / 2);
    });

    // The car goes down, so the shaft wall slides up past the glass: over the old floor, then off the new one.
    // With no old floor to leave (the menu and the first ride), it starts out covering the glass.
    const ridden = riding ? run.phaseTime / T.rideTime : 0;
    const below = -SHAFT.length - 0.1;
    const slide = below + (SHAFT.clear - below) * smoothstep(ridden, 0, 1);
    const leaving = run !== null && run.clock >= 0;
    this.shaft.visible = !run || riding;
    this.shaft.position.y = leaving ? slide : Math.max(slide, SHAFT.clear - SHAFT.length);

    if (run) run.floor.walkers.forEach((w, i) => this.placeFigure(run, w, this.figures[i]!, time));

    // The line flashes as each person makes it across.
    const sinceCrossing = run
      ? Math.min(...run.floor.walkers.filter((w) => w.kind === 'person' && run.isAboard(w)).map((w) => run.clock - w.arriveAt))
      : Infinity;
    this.line.visible = run?.level.showLine ?? true;
    this.lineGlow.color.copy(LINE_COLOR).lerp(CROSSED_COLOR, 1 - smoothstep(sinceCrossing, 0.15, 0.4));

    // The lights dip mid-ride, which hides the passengers getting off.
    const light = riding
      ? smoothstep(Math.abs(run.phaseTime - T.rideTime / 2), 0.08, 0.4)
      : 1;
    const darkness = floor?.darkness ?? 0;
    this.carLight.intensity = 9 * light;
    this.ambient.intensity = 0.45 * light;
    for (const lamp of this.hallLights) lamp.intensity = lerp(16, 4, darkness);
    this.fog.density = lerp(0.025, 0.075, darkness);

    this.scareLight.position.set(0, EYE.height - 0.55, this.eyeZ - 0.1);
    this.camera.position.set(0, EYE.height, this.eyeZ);
    if (!this.calm.matches) {
      if (riding) this.camera.position.y += Math.sin(time * 23) * 0.004;
      if (run?.phase === 'caught') {
        this.camera.position.x += Math.sin(time * 61) * 0.03;
        this.camera.position.y += Math.sin(time * 47) * 0.03;
      }
    }
    this.renderer.render(this.scene, this.camera);
  }

  private placeFigure(run: Run, w: Walker, figure: Figure, time: number): void {
    const { root } = figure;
    const distance = run.distanceTo(w);

    if (run.caughtBy === w) {
      // Straight at the operator, its face ending up right in front of theirs.
      const t = run.phase === 'over' ? 1 : clamp(run.phaseTime / (T.caughtTime * 0.55), 0, 1);
      const { height, depth } = figure.face;
      root.position.set(0, (EYE.height - height) * t * t, lerp(-T.lineDistance, this.eyeZ - LUNGE_GAP - depth, t * t));
      figure.pose({ stride: root.position.z * 2, moving: 1 - t, time, lunge: t });
      this.scareLight.intensity = 1.2 * t;
      return;
    }

    if (run.isAboard(w)) {
      const [x, z] = SPOTS[w.id % SPOTS.length]!;
      const since = run.clock - w.arriveAt;
      if (since < T.boardTime) {
        root.position.set(0, 0, -T.lineDistance * (1 - since / T.boardTime));
        figure.pose({ stride: root.position.z, moving: 1, time });
        return;
      }
      // Through the doors: move to the side and turn to face front.
      const t = clamp((since - T.boardTime) / SETTLE_TIME, 0, 1);
      root.position.set(x * smoothstep(t, 0, 1), 0, z * Math.min(1, t * 1.4));
      root.rotation.y = Math.PI * smoothstep(t, 0.3, 1);
      figure.pose({ stride: t, moving: 1 - smoothstep(t, 0.7, 1), time });
      return;
    }

    let shown = distance + T.lineDistance;
    let moving = 1;
    let x = w.lane * (HALL.width / 2 - 0.6) * smoothstep(shown, T.lineDistance, T.lineDistance + 4);
    if (distance < 0) {
      // Too late: slow to a stop at the doors, each behind a window, two to a row.
      const place = w.id - run.floor.walkers.filter((other) => run.isAboard(other)).length;
      const stop = SHUT_OUT_DISTANCE + Math.floor(place / 2) * 0.5;
      const room = T.lineDistance - stop;
      moving = Math.exp(distance / room);
      shown = stop + room * moving;
      x = (place % 2 === 0 ? -1 : 1) * (DOOR.width / 4) * (1 - moving ** 3);
    }
    root.visible = distance <= T.hallLength + 0.01;
    root.position.set(x, 0, -shown);
    root.rotation.y = 0;
    figure.pose({ stride: -shown, moving, time, plead: w.kind === 'person' ? 1 - moving : 0 });
  }

  private showFloor(floor: Floor | null): void {
    for (const figure of this.figures) {
      this.scene.remove(figure.root);
      figure.dispose();
    }
    const roles = floor ? castFloor(floor) : [];
    this.figures = (floor?.walkers ?? []).map((w, i) => createFigure(w, roles[i]!));
    this.scareLight.intensity = 0;
    for (const figure of this.figures) this.scene.add(figure.root);
    this.shownFloor = floor;
  }

  private build(): void {
    const mat = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
    const block = (material: THREE.Material, size: [number, number, number], at: [number, number, number]) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
      mesh.position.set(...at);
      this.scene.add(mesh);
      return mesh;
    };
    /** Floor, ceiling, and side walls of a corridor running from z1 to z2. */
    const tube = (width: number, height: number, z1: number, z2: number, wall: THREE.Material, ground: THREE.Material) => {
      const length = z2 - z1;
      const z = (z1 + z2) / 2;
      block(ground, [width, 0.1, length], [0, -0.05, z]);
      block(wall, [width, 0.1, length], [0, height + 0.05, z]);
      block(wall, [0.1, height, length], [-width / 2 - 0.05, height / 2, z]);
      block(wall, [0.1, height, length], [width / 2 + 0.05, height / 2, z]);
    };
    /** A wall across the view with the doorway cut out of it. */
    const front = (width: number, height: number, z: number, material: THREE.Material) => {
      const side = (width - DOOR.width) / 2;
      for (const s of [-1, 1]) {
        block(material, [side, height, 0.06], [s * (DOOR.width / 2 + side / 2), height / 2, z]);
      }
      block(material, [DOOR.width, height - DOOR.height, 0.06], [0, (height + DOOR.height) / 2, z]);
    };

    const carWall = mat(0x8a8078);
    tube(CAR.width, CAR.height, DOOR.z, CAR.depth, carWall, mat(0x4a4640));
    front(CAR.width, CAR.height, 0.03, carWall);

    const hallWall = mat(0x777c84);
    tube(HALL.width, HALL.height, -HALL.length, DOOR.z, hallWall, mat(0x55585e));
    front(HALL.width, HALL.height, DOOR.z - 0.09, hallWall);
    block(hallWall, [HALL.width, HALL.height, 0.1], [0, HALL.height / 2, -HALL.length]);
    // Wall ribs, so distance is easy to read.
    const rib = mat(0x4d5157);
    for (let z = -2; z > -HALL.length; z -= 2.5) {
      for (const s of [-1, 1]) block(rib, [0.08, HALL.height, 0.2], [(s * HALL.width) / 2, HALL.height / 2, z]);
    }

    this.line = block(this.lineGlow, [HALL.width, 0.02, 0.1], [0, 0.01, -T.lineDistance]);

    const steel = mat(0xa9adb3);
    const glass = new THREE.MeshStandardMaterial({
      color: 0xbfe0e6,
      roughness: 0.2,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    });
    const panel = DOOR.width / 2;
    const stile = (panel - PANE.width) / 2;
    const paneHeight = PANE.top - PANE.bottom;
    const paneMiddle = (PANE.top + PANE.bottom) / 2;
    for (let i = 0; i < 2; i++) {
      const door = new THREE.Group();
      door.position.z = DOOR.z;
      door.add(
        block(steel, [panel, PANE.bottom, 0.05], [0, PANE.bottom / 2, 0]),
        block(steel, [panel, DOOR.height - PANE.top, 0.05], [0, (DOOR.height + PANE.top) / 2, 0]),
        block(steel, [stile, paneHeight, 0.05], [-(panel - stile) / 2, paneMiddle, 0]),
        block(steel, [stile, paneHeight, 0.05], [(panel - stile) / 2, paneMiddle, 0]),
        block(glass, [PANE.width, paneHeight, 0.01], [0, paneMiddle, 0]),
      );
      this.doors.push(door);
      this.scene.add(door);
    }

    // Origin at the bottom edge. Sits between the doors and the hallway's front wall.
    this.shaft.add(block(mat(0x2b2c31), [DOOR.width + 0.1, SHAFT.length, 0.02], [0, SHAFT.length / 2, -0.1]));
    const beam = mat(0x8a7440);
    for (let y = 0.1; y < SHAFT.length; y += 1.88) {
      this.shaft.add(block(beam, [DOOR.width + 0.1, 0.16, 0.024], [0, y, -0.1]));
    }
    this.scene.add(this.shaft);

    this.carLight.position.set(0, 2.3, 1.5);
    this.scene.add(this.carLight, this.scareLight, this.ambient);
    for (const z of [-2.5, -7.5, -13, -19]) {
      const lamp = new THREE.PointLight(0xfff1d8, 1, 10);
      lamp.position.set(0, HALL.height - 0.3, z);
      this.hallLights.push(lamp);
      this.scene.add(lamp);
    }
  }

  private resize(): void {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    // On tall screens, step back and then widen until the whole doorway fits.
    const halfDoor = DOOR.width / 2 + 0.15;
    const reach = Math.tan((MAX_FOV / 2) * THREE.MathUtils.DEG2RAD) * this.camera.aspect;
    this.eyeZ = clamp(halfDoor / reach, EYE.near, EYE.far);
    const needed = 2 * Math.atan(halfDoor / this.eyeZ / this.camera.aspect) * THREE.MathUtils.RAD2DEG;
    this.camera.fov = Math.max(FOV, needed);
    this.camera.updateProjectionMatrix();
  }
}
