import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Floor, Walker } from '../game/floor.ts';
import type { Run } from '../game/run.ts';
import { TUNING as T } from '../game/tuning.ts';
import { dimming, flicker, TONES, type Tone, type ToneName } from '../tones.ts';
import { castFloor, COSTUMES, type Role } from './cast.ts';
import { createFigure, type Figure } from './figure.ts';
import { boarding, DOOR, intruding } from './boarding.ts';
import { between, close, closeness, EYE_HEIGHT, faceToFace, isTall, wide, type Frame } from './framing.ts';
import { bursting, LEAP } from './breach.ts';
import { emerging, roomDoor } from './doorway.ts';
import { Hotel, SHAFT } from './hotel.ts';
import { impact, now, shutOut } from './shutout.ts';

/** From the doorway to right in front of the camera, in seconds. */
const LUNGE_TIME = 0.2;
const LINE_COLOR = new THREE.Color(0xffb52e);
const CROSSED_COLOR = new THREE.Color(0x7dffa0);

const { smoothstep, lerp, clamp } = THREE.MathUtils;

export class Stage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(65, 1, 0.05, 60);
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
  private readonly settled = new WeakSet<Figure>();
  private waiting: Role[] = [];
  private readonly rehearsed: Figure[] = [];
  private shownFloor: Floor | null = null;
  private shownRun: Run | null = null;
  private frames!: { wide: Frame; close: Frame };
  private frame!: Frame;
  private eyeZ = 0;
  /** The shaft wall covers the whole doorway, so nobody in the hallway can be seen. */
  private covered = false;
  /** How hard the doors are being hit right now, 0–1. */
  private shake = 0;
  /** Where along the doors something is looking in, if anything is. */
  private atWindow: number | null = null;

  constructor(canvas: HTMLCanvasElement, tone: ToneName) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    // Asking after every program whether it compiled makes the browser stop and wait for the answer.
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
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
    for (const extra of this.rehearsed.splice(0)) {
      this.scene.remove(extra.root);
      extra.dispose();
    }
    this.scheduleRehearsal();
    return hotel;
  }

  render(run: Run | null, time: number): void {
    // Never while there's something to watch.
    if (!run || run.phase === 'riding') this.rehearse();
    const floor = run?.floor ?? null;
    if (floor !== this.shownFloor) this.showFloor(floor);
    if (run && run !== this.shownRun) this.hotel.labelDial(run.shiftLength);
    this.shownRun = run;
    const { look, scare, lifelike } = this.tone;
    const { doors, shaft, line, lineGlow, lamps } = this.hotel;

    this.frame = between(this.frames.wide, this.frames.close, run ? closeness(run) : 0);
    this.aim(this.frame);
    const riding = run?.phase === 'riding';
    const doorOpen = run?.doorOpen ?? 0;

    // The car goes down, so the shaft wall slides up past the glass: over the old floor, then off the new one.
    // With no old floor to leave (the menu and the first ride), it starts out covering the glass.
    const ridden = riding ? run.phaseTime / T.rideTime : 0;
    const below = -SHAFT.length - 0.1;
    const slide = below + (SHAFT.clear - below) * smoothstep(ridden, 0, 1);
    const leaving = run !== null && run.clock >= 0;
    shaft.visible = !run || riding;
    shaft.position.y = leaving ? slide : Math.max(slide, SHAFT.clear - SHAFT.length);
    this.covered = shaft.visible && shaft.position.y <= 0 && shaft.position.y + SHAFT.length >= DOOR.height;

    this.shake = 0;
    this.atWindow = null;
    if (run) run.floor.walkers.forEach((w, i) => this.placeFigure(run, w, this.figures[i]!, time));

    const guest = run?.floor.walkers.find((w) => w.entrance?.by === 'room');
    this.hotel.openRoom(guest ? { away: guest.entrance!.away, side: Math.sign(guest.lane), open: roomDoor(guest, run!.clock, run!.cutoff) } : null);

    // Something coming through the ceiling or the floor, and the thud of it.
    const breaker = run?.floor.walkers.find((w) => w.entrance && w.entrance.by !== 'room');
    const since = breaker ? now(run!) - breaker.entrance!.outAt : -1;
    if (breaker) {
      const { by, away } = breaker.entrance!;
      const below = by === 'floor';
      this.hotel.wreck.show({ by: below ? 'floor' : 'ceiling', x: breaker.lane, z: -(away + T.lineDistance + (below ? LEAP : 0)), age: since });
    } else {
      this.hotel.wreck.show(null);
    }
    const jolt = since > 0 ? Math.exp(-since * 6) * Math.sin(time * 71) : 0;

    // Blows from outside rattle the doors in their track, and force the seam open a crack.
    const rattle = this.shake * Math.sin(time * 95);
    doors.forEach((door, i) => {
      const side = i === 0 ? -1 : 1;
      door.position.x = side * (DOOR.width / 4 + (doorOpen * DOOR.width) / 2 + this.shake * 0.014);
      door.position.z = DOOR.z + this.shake * 0.016 + rattle * 0.006;
    });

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
    // On some levels everything goes half dark now and then, while there's a hallway to watch.
    const watching = run?.phase === 'open' || run?.phase === 'closing' || run?.phase === 'closed';
    const dim = watching && run.level.dims && !this.calm ? dimming(time) : 1;
    this.renderer.toneMappingExposure = blackout ? 0 : look.exposure;
    // Fades the finished picture toward the dark page behind it. Halving the light instead gives a different result in each tone.
    this.renderer.domElement.style.opacity = String(dim);

    // The needle sweeps all the way through a ride, and the floor changes halfway.
    if (run) {
      const { number } = run.floor;
      const between = !riding ? 0 : leaving ? ridden : ridden - 1;
      this.hotel.pointDial(Math.max(1, number + between), run.shiftLength);
    }

    if (this.atWindow !== null) {
      // A little light on the face at the glass, from just below it.
      this.scareLight.position.set(this.atWindow, 1.15, -0.13);
      this.scareLight.intensity = lifelike ? 0.16 : 0.1;
    } else if (run?.phase !== 'caught' && run?.phase !== 'over') {
      this.scareLight.intensity = 0;
    }
    this.camera.position.set(0, EYE_HEIGHT, this.eyeZ);
    if (!this.calm) {
      this.camera.position.y += rattle * 0.007 + jolt * 0.018;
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
      const { x, ahead } = intruding(w, run.clock);
      if (run.phase === 'intruded') {
        root.position.set(x, 0, -ahead);
        figure.pose({ stride: -ahead, moving: 1, time });
        return;
      }
      const { blackout, gap } = this.tone.scare;
      // Straight at the operator, its face ending up right in front of theirs.
      const t = run.phase === 'over' ? 1 : clamp((run.phaseTime - blackout) / LUNGE_TIME, 0, 1);
      // Already at a run, so there's no pause before it moves.
      const rush = t * (0.5 + 0.5 * t);
      const { height, depth } = figure.face;
      const end = faceToFace(this.frame, this.frames.wide, gap);
      root.position.set(0, (end.height - height) * rush, lerp(-ahead, this.eyeZ - end.distance - depth, rush));
      root.position.x = x * (1 - t);
      figure.pose({ stride: root.position.z * 2, moving: 1 - t, time, lunge: t });
      this.scareLight.position.set(0, end.height - 0.55, this.eyeZ - end.distance + gap - 0.1);
      this.scareLight.intensity = (this.tone.lifelike ? 0.35 : 1.2) * t;
      return;
    }

    if (run.isAboard(w)) {
      const { x, z, stride, turn, moving } = boarding(w, run.clock, run.cutoff);
      root.position.set(x, 0, z);
      root.rotation.y = turn;
      figure.pose({ stride, moving, time });
      // Settled beside you, with nothing in sight for a shadow to fall on.
      if (moving === 0 && !this.settled.has(figure)) {
        this.settled.add(figure);
        root.traverse((o) => void (o.castShadow = false));
      }
      return;
    }

    const { x, ahead, up, moving, hit } = shutOut(run, w, this.tone.taken, figure.glass);
    if (hit !== null) {
      this.shake = Math.max(this.shake, impact(hit));
      this.atWindow = x;
    }
    const { aside, turn } = emerging(w, run.clock);
    const burst = bursting(w, now(run));
    root.visible = !this.covered && distance <= T.hallLength + 0.01 && !run.isHidden(w, now(run));
    root.position.set(x + aside, up + (burst?.up ?? 0), -ahead - (burst?.back ?? 0));
    root.rotation.set(burst?.crouch ?? 0, turn, 0);
    figure.pose({ stride: -ahead - Math.abs(aside), moving: moving * (burst?.moving ?? 1), time, plead: w.kind === 'person' ? 1 - moving : 0, hit });
  }

  /** Lines up one of every character in this tone, for `rehearse` to go through. */
  private scheduleRehearsal(): void {
    const { species, flaws } = this.tone;
    const costume = COSTUMES[0];
    this.waiting = [
      ...COSTUMES.map((each) => ({ costume: each, species: null, flaw: null })),
      ...species.map((each) => ({ costume, species: each, flaw: null })),
      ...flaws.map((each) => ({ costume, species: null, flaw: each })),
    ];
  }

  /**
   * Draws the next character once, out of sight, so nothing has to be prepared when it first appears.
   * They're kept afterward: the graphics card's programs are thrown away with the last material that uses them,
   * and rebuilding those is slow enough to see as a stutter at every new floor.
   */
  private rehearse(): void {
    const last = this.rehearsed.at(-1);
    if (last) this.scene.remove(last.root);
    const role = this.waiting.shift();
    if (!role) return;
    const extra = createFigure(
      { id: 0, kind: 'person', arriveAt: 0, speed: 1, lane: 0, look: 0, lurker: false },
      role,
      this.tone.lifelike,
    );
    extra.root.position.y = -50;
    extra.root.traverse((o) => void (o.frustumCulled = false));
    this.scene.add(extra.root);
    this.rehearsed.push(extra);
  }

  private showFloor(floor: Floor | null): void {
    for (const figure of this.figures) {
      this.scene.remove(figure.root);
      figure.dispose();
    }
    const roles = floor ? castFloor(floor, this.tone) : [];
    this.figures = (floor?.walkers ?? []).map((w, i) => createFigure(w, roles[i]!, this.tone.lifelike, isTall(innerWidth, innerHeight)));
    this.scareLight.intensity = 0;
    for (const figure of this.figures) this.scene.add(figure.root);
    this.shownFloor = floor;
  }

  private resize(): void {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.frames = { wide: wide(innerWidth, innerHeight), close: close(innerWidth, innerHeight) };
  }

  private aim({ eyeZ, halfHeight, horizon }: Frame): void {
    this.eyeZ = eyeZ;
    this.camera.fov = 2 * Math.atan(halfHeight) * THREE.MathUtils.RAD2DEG;
    this.camera.updateProjectionMatrix();
    // Slide the picture up or down without tilting, so the walls stay upright.
    this.camera.projectionMatrix.elements[9] = 2 * horizon - 1;
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
  }
}
