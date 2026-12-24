import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Floor, Walker } from '../game/floor.ts';
import type { Run } from '../game/run.ts';
import { TUNING as T } from '../game/tuning.ts';
import { flicker, TAKEN_AT, TONES, type Tone, type ToneName } from '../tones.ts';
import { castFloor, COSTUMES, type Role } from './cast.ts';
import { createFigure, type Figure } from './figure.ts';
import { DOOR, Hotel, SHAFT } from './hotel.ts';

/** The operator stands close to the doors, backing up only when the screen is too narrow to show them. */
const EYE = { height: 1.5, near: 1.7, far: 2.7 };
const FOV = 65;
const MAX_FOV = 78;
/** Where riders stand: along the sides, so the doorway stays in view. */
const SPOTS = [{ x: 1.08, z: 0.3 }, { x: 1.22, z: 0.8 }];
/** Half the width of a person, plus a little. */
const ELBOW_ROOM = 0.28;
/** From the doorway to their spot. */
const SETTLE_TIME = 0.6;
/** How sharply people are dragged off, in tones where that happens. */
const TAKEN_PULL = 26;
/** How close to the closing doors people and monsters get when shut out. */
const SHUT_OUT_DISTANCE = 0.62;
const LINE_COLOR = new THREE.Color(0xffb52e);
const CROSSED_COLOR = new THREE.Color(0x7dffa0);

const { smoothstep, lerp, clamp } = THREE.MathUtils;

export class Stage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 60);
  private readonly fog = new THREE.FogExp2(0, 0.03);
  private readonly carLight = new THREE.PointLight(0xffffff, 1, 9);
  /** Lights a lunging face from below, like a flashlight under the chin. */
  private readonly scareLight = new THREE.PointLight(0xd8ffb0, 0, 3);
  private readonly ambient = new THREE.HemisphereLight();
  /** Shines from down the hallway toward the doors, so whatever is coming throws its shadow ahead of it. */
  private readonly backLight = new THREE.SpotLight(0xffffff, 0, 30, 0.42, 0.7, 1.1);
  /** Set to leave out shaking and flickering. */
  calm = false;
  private readonly reflections: THREE.Texture;
  private tone: Tone;
  private hotel: Hotel;
  private figures: Figure[] = [];
  private shownFloor: Floor | null = null;
  private shownRun: Run | null = null;
  private eyeZ = EYE.near;

  constructor(canvas: HTMLCanvasElement, tone: ToneName) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene.background = this.fog.color;
    this.scene.fog = this.fog;
    this.carLight.position.set(0, 2.05, 1.45);
    this.backLight.position.set(0.5, 2.55, -15);
    this.backLight.target.position.set(0, 0.6, 0);
    this.backLight.castShadow = true;
    this.backLight.shadow.mapSize.set(1024, 1024);
    this.backLight.shadow.bias = -0.0006;
    this.backLight.shadow.normalBias = 0.02;
    this.backLight.shadow.radius = 4;
    this.scene.add(this.carLight, this.scareLight, this.ambient, this.backLight, this.backLight.target);
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const maker = new THREE.PMREMGenerator(this.renderer);
    this.reflections = maker.fromScene(new RoomEnvironment(), 0.04).texture;
    maker.dispose();
    this.tone = TONES[tone];
    this.hotel = this.redecorate();
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  /** Call between runs. */
  setTone(tone: ToneName): void {
    if (this.tone === TONES[tone]) return;
    this.tone = TONES[tone];
    this.scene.remove(this.hotel.root);
    this.hotel.dispose();
    this.hotel = this.redecorate();
  }

  private redecorate(): Hotel {
    const { look, lifelike } = this.tone;
    const hotel = new Hotel(look);
    this.renderer.shadowMap.enabled = lifelike;
    this.backLight.visible = lifelike;
    this.backLight.color.set(look.lampColor);
    this.scene.environment = lifelike ? this.reflections : null;
    this.scene.environmentIntensity = 0.12;
    if (lifelike) hotel.root.traverse((o) => void (o.receiveShadow = true));
    this.scene.add(hotel.root);
    this.fog.color.set(look.fog);
    this.carLight.color.set(look.carLightColor);
    this.ambient.color.set(look.ambientSky);
    this.ambient.groundColor.set(look.ambientGround);
    this.showFloor(null);
    this.shownRun = null;
    if (lifelike) this.rehearse();
    return hotel;
  }

  render(run: Run | null, time: number): void {
    const floor = run?.floor ?? null;
    if (floor !== this.shownFloor) this.showFloor(floor);
    if (run && run !== this.shownRun) this.hotel.labelDial(run.shiftLength);
    this.shownRun = run;
    const { look, scare } = this.tone;
    const { doors, shaft, line, lineGlow, lamps } = this.hotel;

    const riding = run?.phase === 'riding';
    const doorOpen = run?.doorOpen ?? 0;
    doors.forEach((door, i) => {
      const side = i === 0 ? -1 : 1;
      door.position.x = side * (DOOR.width / 4 + (doorOpen * DOOR.width) / 2);
    });

    // The car goes down, so the shaft wall slides up past the glass: over the old floor, then off the new one.
    // With no old floor to leave (the menu and the first ride), it starts out covering the glass.
    const ridden = riding ? run.phaseTime / T.rideTime : 0;
    const below = -SHAFT.length - 0.1;
    const slide = below + (SHAFT.clear - below) * smoothstep(ridden, 0, 1);
    const leaving = run !== null && run.clock >= 0;
    shaft.visible = !run || riding;
    shaft.position.y = leaving ? slide : Math.max(slide, SHAFT.clear - SHAFT.length);

    if (run) run.floor.walkers.forEach((w, i) => this.placeFigure(run, w, this.figures[i]!, time));

    // The line flashes as each person makes it across.
    const sinceCrossing = run
      ? Math.min(...run.floor.walkers.filter((w) => w.kind === 'person' && run.isAboard(w)).map((w) => run.clock - w.arriveAt))
      : Infinity;
    line.visible = run?.level.showLine ?? true;
    lineGlow.color.copy(LINE_COLOR).lerp(CROSSED_COLOR, 1 - smoothstep(sinceCrossing, 0.15, 0.4));

    // The lights dip mid-ride, which hides the passengers getting off.
    const light = riding
      ? smoothstep(Math.abs(run.phaseTime - T.rideTime / 2), 0.08, 0.4)
      : 1;
    const darkness = floor?.darkness ?? 0;
    this.carLight.intensity = look.carLight * light;
    this.ambient.intensity = look.ambient * (0.35 + 0.65 * light);
    this.hotel.lightDial(0.25 + 0.75 * light);
    lamps.forEach((_, i) => {
      const steady = this.calm ? 1 : flicker(time, i, look.flicker);
      this.hotel.lightLamp(i, lerp(...look.lamps, darkness), steady);
    });
    this.backLight.intensity = 60 * (0.55 + 0.45 * (this.calm ? 1 : flicker(time, 2, look.flicker)));
    this.fog.density = lerp(...look.fogDensity, darkness);
    // In some tones the lights go out for a moment first.
    const blackout = run?.phase === 'caught' && run.phaseTime < scare.blackout;
    this.renderer.toneMappingExposure = blackout ? 0 : look.exposure;

    // The needle sweeps all the way through a ride, and the floor changes halfway.
    if (run) {
      const { number } = run.floor;
      const between = !riding ? 0 : leaving ? ridden : ridden - 1;
      this.hotel.pointDial(Math.max(1, number + between), run.shiftLength);
    }

    this.scareLight.position.set(0, EYE.height - 0.55, this.eyeZ - 0.1);
    this.camera.position.set(0, EYE.height, this.eyeZ);
    if (!this.calm) {
      if (riding) this.camera.position.y += Math.sin(time * 23) * 0.004;
      if (run?.phase === 'caught' && !blackout) {
        this.camera.position.x += Math.sin(time * 61) * scare.shake;
        this.camera.position.y += Math.sin(time * 47) * scare.shake;
      }
    }
    this.renderer.render(this.scene, this.camera);
  }

  private placeFigure(run: Run, w: Walker, figure: Figure, time: number): void {
    const { root } = figure;
    const distance = run.distanceTo(w);

    if (run.caughtBy === w) {
      const { blackout, gap } = this.tone.scare;
      // Straight at the operator, its face ending up right in front of theirs.
      const t = run.phase === 'over' ? 1 : clamp((run.phaseTime - blackout) / (blackout ? 0.18 : T.caughtTime * 0.55), 0, 1);
      const { height, depth } = figure.face;
      root.position.set(0, (EYE.height - height) * t * t, lerp(-T.lineDistance, this.eyeZ - gap - depth, t * t));
      root.position.x = w.lane * (1 - t);
      figure.pose({ stride: root.position.z * 2, moving: 1 - t, time, lunge: t });
      this.scareLight.intensity = (this.tone.lifelike ? 0.35 : 1.2) * t;
      return;
    }

    if (run.isAboard(w)) {
      const spot = SPOTS[Math.floor(w.id / 2) % SPOTS.length]!;
      // Stay in lane through the doorway, squeezing toward the middle only if the doors are closing.
      const passing = Math.min(run.clock, w.arriveAt + T.boardTime);
      const open = 1 - clamp((passing - run.cutoff) / T.closeTime, 0, 1);
      const room = Math.max(0, (open * DOOR.width) / 2 - ELBOW_ROOM);
      const x = clamp(w.lane, -room, room);
      const since = run.clock - w.arriveAt;
      if (since < T.boardTime) {
        root.position.set(x, 0, -T.lineDistance * (1 - since / T.boardTime));
        figure.pose({ stride: root.position.z, moving: 1, time });
        return;
      }
      // Through the doors: move to the side and turn to face front.
      const t = clamp((since - T.boardTime) / SETTLE_TIME, 0, 1);
      root.position.set(lerp(x, Math.sign(w.lane) * spot.x, smoothstep(t, 0, 1)), 0, spot.z * Math.min(1, t * 1.4));
      root.rotation.y = Math.PI * smoothstep(t, 0.3, 1);
      figure.pose({ stride: t, moving: 1 - smoothstep(t, 0.7, 1), time });
      return;
    }

    let shown = distance + T.lineDistance;
    let moving = 1;
    let x = w.lane;
    if (distance < 0) {
      // Too late: slow to a stop at the doors, each behind a window, two to a row.
      const place = w.id - run.floor.walkers.filter((other) => run.isAboard(other)).length;
      const stop = SHUT_OUT_DISTANCE + Math.floor(place / 2) * 0.5;
      const room = T.lineDistance - stop;
      moving = Math.exp(distance / room);
      shown = stop + room * moving;
      x = lerp((Math.sign(w.lane) * DOOR.width) / 4, w.lane, moving ** 3);
      if (this.tone.taken && w.kind === 'person' && run.phase !== 'closing') {
        // Something has them.
        const since = run.phase === 'closed' ? run.phaseTime - TAKEN_AT : 1;
        if (since > 0) shown += TAKEN_PULL * since ** 2;
      }
    }
    root.visible = distance <= T.hallLength + 0.01;
    root.position.set(x, 0, -shown);
    root.rotation.y = 0;
    figure.pose({ stride: -shown, moving, time, plead: w.kind === 'person' ? 1 - moving : 0 });
  }

  /** Builds each lifelike character once, a little at a time, so none of them causes a stutter when they first appear. */
  private rehearse(): void {
    const { tone } = this;
    const roles: Role[] = [
      ...COSTUMES.map((costume) => ({ costume, species: null, flaw: null })),
      ...tone.species.map((species) => ({ costume: COSTUMES[0], species, flaw: null })),
      ...(['grin', 'eyes', 'arms'] as const).map((flaw) => ({ costume: COSTUMES[0], species: null, flaw })),
    ];
    const next = () => {
      const role = roles.shift();
      if (!role || this.tone !== tone) return;
      const extra = createFigure({ id: 0, kind: 'person', arriveAt: 0, speed: 1, lane: 0, look: 0, lurker: false }, role, true);
      this.scene.add(extra.root);
      extra.root.position.y = -50;
      this.renderer.compile(this.scene, this.camera);
      this.scene.remove(extra.root);
      extra.dispose();
      setTimeout(next, 30);
    };
    setTimeout(next, 100);
  }

  private showFloor(floor: Floor | null): void {
    for (const figure of this.figures) {
      this.scene.remove(figure.root);
      figure.dispose();
    }
    const roles = floor ? castFloor(floor, this.tone) : [];
    this.figures = (floor?.walkers ?? []).map((w, i) => createFigure(w, roles[i]!, this.tone.lifelike));
    this.scareLight.intensity = 0;
    for (const figure of this.figures) this.scene.add(figure.root);
    this.shownFloor = floor;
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
