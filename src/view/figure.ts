import * as THREE from 'three';
import type { Walker } from '../game/floor.ts';
import { add, bones, disposeMaterials, glow, human, HUMAN, maw, paint, type Bones } from './body.ts';
import type { Role } from './cast.ts';
import { crescent } from './crescent.ts';
import { dressGuest } from './guests.ts';
import { buildLifelike } from './lifelike.ts';
import { noise } from './sculpt.ts';
import { butt, pound } from './shutout.ts';

const { lerp, smoothstep } = THREE.MathUtils;
const FACE_Y = HUMAN.face - HUMAN.neck;

export interface Pose {
  /** Distance walked, in meters. */
  stride: number;
  /** 1 = walking, 0 = standing still. */
  moving: number;
  time: number;
  /** 0–1: a person shut out, begging at the glass. */
  plead?: number;
  /** 0–1: a monster going for the operator. */
  lunge?: number;
  /** Seconds since a monster hit the glass, once it has. */
  hit?: number | null;
}

export interface Figure {
  root: THREE.Group;
  /** Where the face is, so a lunge can put it right in front of the camera. */
  face: { height: number; depth: number };
  /** How far from the doors to stand while pounding on them, so nothing comes through. */
  glass: number;
  pose(pose: Pose): void;
  dispose(): void;
}

/** What makes one figure move differently from another. */
export interface Build {
  bones: Bones;
  scale?: number;
  face?: { height: number; depth: number };
  eyes?: THREE.Object3D[];
  mouth?: THREE.Object3D;
  /** Resting angle of each arm. Positive means weighed down: it hangs straight and barely swings. */
  carry?: [number, number];
  stoop?: number;
  /** 1 is a normal step. Less for legs under a long coat or skirt. */
  step?: number;
  /** Side-to-side roll with each step. */
  lurch?: number;
  /** Rocks from foot to foot, the way stiff hips do. In radians. */
  waddle?: number;
  /** Meters the body rises and falls with each step. */
  bob?: number;
  /** For clothes that move with the legs. `apart` is 0 with the feet together, 1 at full stride. */
  swish?: (apart: number, side: number) => void;
  /** How much the head jerks about. */
  twitch?: number;
  headTilt?: number;
  backward?: boolean;
  /** Partway down the hallway the head topples to one side, well past where a neck stops, and stays there. */
  loll?: boolean;
  /** Partway down the hallway the head starts turning, all the way around, over and over. */
  spins?: boolean;
  /** Grows as the head turns: all of the head but the neck, which would come through the collar. */
  swells?: THREE.Object3D;
  /** No bob in the walk, as if there were no feet. */
  glide?: boolean;
  /** Meters off the floor, feet dangling. */
  hover?: number;
  /** Moves in jerks, like a film missing frames. */
  stutter?: boolean;
  /** How far it straightens up as it lunges, 0–1. */
  rise?: number;
  /** How much an arm in a set position still swings. */
  reach?: number;
  onLunge?: (lunge: number) => void;
  /** Lifelike limbs bend; the simple ones don't. */
  knees?: THREE.Object3D[];
  elbows?: THREE.Object3D[];
  /** Takes over the limbs entirely, for something that doesn't walk on two legs. */
  gait?: (pose: Required<Pick<Pose, 'stride' | 'moving' | 'time' | 'lunge' | 'hit'>>) => void;
  openMaw?: (open: number) => void;
  /** How far the maw opens in a lunge, where 1 is as wide as a real one goes. */
  jaw?: number;
  /** How far the maw hangs open when not lunging. */
  gape?: number;
  /** The mouth is already open, and goes on opening the closer it gets. */
  unhinged?: boolean;
  /** Shut at first, then opens as it walks up the hallway. */
  gapes?: boolean;
  /** Widens a grin, from 0 to 1, the closer it gets. */
  spread?: (amount: number) => void;
  drift?: (time: number) => void;
  /** Something in one hand. Monsters drop it when they need both fists. */
  held?: THREE.Object3D;
  /** Shoulder to fingertip, in meters. Long arms have to be held steeper to stay outside the doors. */
  armSpan?: number;
  glass?: number;
}

/** How much bigger lifelike heads are on a tall, narrow screen. */
const PHONE_HEAD = 1.25;

export function createFigure(walker: Walker, role: Role, lifelike: boolean, tall = false): Figure {
  const build = lifelike
    ? buildLifelike(walker, role)
    : role.species ? buildMonster(walker, role) : buildGuest(walker, role);
  // Some flaws are hard to read from down the hallway: a child's small face, or the back of a head.
  // Those ones give themselves away by floating.
  if (role.flaw === 'head' || (role.flaw && role.costume === 'kid')) build.hover = 0.32;
  // The cartoon heads are big already. Lifelike ones are lost on a phone, and most of what's wrong with anyone is there.
  if (lifelike && tall) {
    build.bones.head.scale.setScalar(PHONE_HEAD);
    if (build.face) build.face = { height: build.face.height + 0.045, depth: build.face.depth + 0.045 };
    if (build.glass) build.glass += 0.05;
  }
  return animate(walker, build);
}

/** A guest, or a monster doing its best impression of one. */
function buildGuest({ look }: Walker, { costume, flaw }: Role): Build {
  const guest = dressGuest(costume, { look });
  const build: Build = { ...guest };
  if (!flaw) return build;

  const { head } = guest.bones;
  if (flaw !== 'jaw' && flaw !== 'grin') build.openMaw = maw(head, 0.16, 0.2, [0, FACE_Y - 0.06, 0.17], 7);
  build.lurch = 0.05;
  build.twitch = 0.1;
  switch (flaw) {
    case 'head':
      build.backward = true;
      break;
    case 'jaw':
      {
        // Hinged at the top lip, so it grows down over the chest and not up over the eyes.
        const hinge = new THREE.Group();
        head.add(hinge);
        const chasm = maw(hinge, 0.21, 0.17, [0, 0, 0], 8);
        // A red rim, so the hole stands out against dark clothes.
        const lips = add(hinge, 'ball', glow(0xd01222), [0.21, 0.17, 0.05], [0, 0, -0.012]);
        build.openMaw = (open) => {
          chasm(open);
          lips.scale.set(0.235 * (0.6 + 0.4 * open), 0.17 * open + 0.022, 0.05);
          hinge.position.set(0, FACE_Y - 0.035 - 0.17 * open, 0.2 + 0.04 * open);
        };
      }
      build.unhinged = true;
      build.jaw = 2.5;
      guest.mouth.visible = false;
      break;
    case 'neck':
      build.loll = true;
      build.twitch = 0;
      break;
    case 'grin':
      guest.mouth.visible = false;
      {
        // Cheek to cheek, with far too many teeth.
        const smile = crescent();
        smile.root.position.y = FACE_Y - 0.062;
        head.add(smile.root);
        const skull = guest.bones.skull!;
        const [tall, middle] = [skull.scale.y, skull.position.y];
        const scale = build.scale ?? 1;
        build.face = { height: 1.38 * scale, depth: 0.4 * scale };
        build.spread = (spread) => {
          // The head is drawn out downward, its top staying put, and the grin fills the new length.
          const long = 0.1 + 0.6 * spread;
          skull.scale.y = tall * (1 + long);
          skull.position.y = middle - tall * long;
          smile.lengthen(long);
          smile.root.scale.x = 1 + 0.2 * spread;
        };
      }
      break;
  }
  return build;
}

function buildMonster({ look }: Walker, { species, costume }: Role): Build {
  switch (species!) {
    case 'zombie': {
      const guest = dressGuest(costume, { look, skin: 0x7fa65a });
      const { head, torso } = guest.bones;
      // One eye has seen better days.
      add(guest.eyes[0]!, 'ball', glow(0xf4f2c8), [0.066, 0.07, 0.03], [-0.005, 0.01, 0.015]);
      add(guest.eyes[0]!, 'ball', glow(0xb01818), [0.02, 0.02, 0.012], [0.012, -0.012, 0.044]);
      const wound = paint(0x5a1622);
      add(torso, 'ball', wound, [0.07, 0.09, 0.03], [-0.11, 0.22, 0.155]);
      add(head, 'ball', wound, [0.05, 0.06, 0.03], [0.12, FACE_Y + 0.07, 0.12]);
      return {
        ...guest,
        carry: [-1.45, -1.25],
        stoop: 0.12,
        lurch: 0.2,
        twitch: 0.08,
        headTilt: 0.35,
        openMaw: maw(head, 0.13, 0.19, [0, FACE_Y - 0.08, 0.16], 5),
        gape: 0.35,
      };
    }
    case 'lanky': {
      const suit = paint(0x1d1a26);
      const pale = paint(0xcfc8dc);
      const b = human({ skin: pale, top: suit, bottom: suit, shoes: suit, armLength: 1 });
      b.root.scale.set(0.86, 1.22, 0.9);
      add(b.head, 'ball', pale, [0.15, 0.27, 0.16], [0, FACE_Y + 0.02, 0.02]);
      for (const s of [-1, 1]) {
        add(b.head, 'ball', glow(0x07050c), [0.055, 0.075, 0.03], [s * 0.065, FACE_Y + 0.07, 0.155]);
        add(b.head, 'ball', glow(0xfff2a8), [0.014, 0.012, 0.012], [s * 0.065, FACE_Y + 0.06, 0.186]);
        const hand = b.arms[s < 0 ? 0 : 1]!;
        for (let i = -1; i <= 1; i++) add(hand, 'cone', pale, [0.016, 0.22, 0.016], [i * 0.035, -1.15, 0.02], [Math.PI, 0, 0]);
      }
      for (let i = 0; i < 7; i++) {
        const a = (i / 6 - 0.5) * 2.6;
        add(b.head, 'cone', suit, [0.03, 0.34, 0.03], [Math.sin(a) * 0.14, FACE_Y + 0.12, -0.07 - Math.cos(a) * 0.06], [Math.PI, 0, Math.sin(a) * 0.25]);
      }
      return {
        bones: b,
        face: { height: 1.96, depth: 0.34 },
        armSpan: 1.25,
        glass: 0.88,
        carry: [-0.35, -0.35],
        stoop: 0.3,
        lurch: 0.1,
        twitch: 0.18,
        openMaw: maw(b.head, 0.1, 0.22, [0, FACE_Y - 0.12, 0.165], 5),
        gape: 0.25,
      };
    }
    case 'chomper': {
      const fur = paint(0x7a3fa8);
      const tuft = paint(0x9c5fd0);
      const b = bones(0.5, 0.17, 1.1, 0.36, 1.35);
      for (const leg of b.legs) {
        add(leg, 'tube', fur, [0.09, 0.44, 0.09], [0, -0.24, 0]);
        add(leg, 'ball', tuft, [0.13, 0.07, 0.18], [0, -0.44, 0.06]);
      }
      add(b.torso, 'ball', fur, [0.42, 0.5, 0.32], [0, 0.5, 0]);
      // A sunflower's worth of spikes, skipping the face.
      for (let i = 0; i < 70; i++) {
        const y = 1 - ((i + 0.5) / 70) * 2;
        const ring = Math.sqrt(1 - y * y);
        const a = i * 2.39996;
        const [x, z] = [Math.cos(a) * ring, Math.sin(a) * ring];
        if (z > 0.35 && Math.abs(x) < 0.85 && y < 0.7) continue;
        const spike = add(b.torso, 'cone', tuft, [0.05, 0.16, 0.05], [x * 0.43, 0.5 + y * 0.51, z * 0.33]);
        spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x, y, z).normalize());
      }
      for (const [i, arm] of b.arms.entries()) {
        add(arm, 'tube', fur, [0.055, 0.5, 0.055], [0, -0.25, 0]);
        add(arm, 'ball', tuft, [0.1, 0.1, 0.08], [0, -0.53, 0]);
        add(b.head, 'tube', fur, [0.03, 0.28, 0.03], [i ? 0.13 : -0.13, 0.1, 0.05]);
        add(b.head, 'ball', glow(0xfdf6dc), [0.1, 0.1, 0.1], [i ? 0.14 : -0.14, 0.27, 0.06]);
        add(b.head, 'ball', glow(0x120816), [0.035, 0.045, 0.03], [i ? 0.12 : -0.12, 0.26, 0.15]);
      }
      return {
        bones: b,
        face: { height: 1.33, depth: 0.42 },
        glass: 0.7,
        carry: [-0.5, -0.5],
        lurch: 0.16,
        twitch: 0.06,
        openMaw: maw(b.torso, 0.33, 0.27, [0, 0.46, 0.3], 9),
        gape: 0.6,
      };
    }
    default:
      throw new Error(`${species} only exists in the lifelike style`);
  }
}

/**
 * Every second or so, something that floats may skip about for a moment, like a bad film splice.
 * `ahead` is meters to the doors. The skips die away before the line, so they never mislead about who is past it.
 */
function skip(time: number, seed: number, ahead: number): { x: number; z: number } {
  const [EVERY, LASTS, FRAME] = [1.1, 0.42, 0.075];
  const moment = Math.floor(time / EVERY);
  const active = time - moment * EVERY < LASTS && noise(moment + seed * 91) < 0.65;
  const room = Math.min(1, Math.max(0, (ahead - 2.4) / 2.5));
  if (!active || room === 0) return { x: 0, z: 0 };
  const frame = Math.floor(time / FRAME) % 5000;
  return { x: (noise(frame + seed) - 0.5) * 0.55 * room, z: (noise(frame + seed + 7000) - 0.5) * 1.3 * room };
}

/** Where a face looks best through the windows in the doors, in meters. */
const EYE_LEVEL = 1.52;
/** How far a toppled head hangs over, in degrees. Each one lands somewhere in between. */
export const LOLL = { least: 75, most: 99 };
/** How a turning head goes: seconds for one time around, and seconds to get up to speed. It never stops. */
const SPIN = { turn: 1.83, start: 0.4 };
/** How much bigger a turning head gets, over its first time around. */
const SWELL = 0.3;
/** How far around a turning head is, in radians, this long after it started. Always the same way. */
export function spun(since: number): number {
  const { turn, start } = SPIN;
  const time = Math.max(0, since);
  return (time < start ? (time * time) / (2 * start) : time - start / 2) * ((Math.PI * 2) / turn);
}
/** How far a body tips forward to headbutt something, in radians. */
const BUTT = 0.26;

function animate(walker: Walker, build: Build): Figure {
  const { root, legs, torso, arms, head } = build.bones;
  const { scale = 1, carry = [0, 0], stoop = 0, step: legSwing = 1, lurch = 0, waddle = 0, bob = 0.03, twitch = 0, headTilt = 0, gape = 0, jaw = 1, hover = 0, rise = 0, reach = 0.35 } = build;
  root.scale.multiplyScalar(scale);
  const hip = torso.position.y;
  const mouthRest = build.mouth?.scale.clone();
  const phase = walker.look * 6;
  /** How far from the doors it was when first seen. */
  let start: number | undefined;
  const swellRest = build.swells && { scale: build.swells.scale.x, y: build.swells.position.y };
  /** When its head started turning. */
  let spinFrom: number | undefined;
  const hang = (walker.look < 0.5 ? -1 : 1) * THREE.MathUtils.degToRad(lerp(LOLL.least, LOLL.most, noise(walker.look * 53 + 5)));
  const face = build.face ?? { height: (HUMAN.face - 0.04) * scale, depth: 0.2 * scale };
  // Far enough back that a head swung at the glass stops against it.
  const glass = build.glass ?? 0.11 + face.depth + 0.8 * root.scale.y * Math.sin(stoop + 0.05 + BUTT);
  // The stage moves the outside; floating moves the inside.
  const stand = new THREE.Group();
  stand.add(root);

  return {
    root: stand,
    glass,
    face,
    pose({ stride: smoothStride, moving, time: smoothTime, plead = 0, lunge = 0, hit = null }) {
      const held = (value: number, every: number) => (build.stutter && !lunge ? Math.floor(value / every) * every : value);
      const stride = held(smoothStride, 0.2);
      const time = held(smoothTime, 0.13);
      // Head first, now and then.
      const knock = hit === null ? 0 : butt(hit);
      const banging = hit === null ? 0 : Math.min(1, hit / 0.05 + 0.4);
      // Something on all fours rears up to reach the windows, the way it does to lunge.
      const rear = Math.max(lunge, build.gait ? banging * 0.92 : 0);
      const lean = stoop * (1 - rise * rear) + lunge * 0.1 + (build.gait ? 0 : 0.05 * banging) + BUTT * knock;
      // One foot lands every PI of this; audio/cues.ts counts on the same number.
      const step = stride * 4.2 + phase;
      if (hover || build.glide) {
        const { x, z } = skip(smoothTime, walker.look, lunge ? 0 : -smoothStride);
        root.position.x = x;
        root.position.z = z;
      }
      const swing = hover ? 0 : Math.sin(step) * 0.5 * moving;
      root.position.y = hover * (1 - lunge) * (1 + 0.18 * Math.sin(smoothTime * 1.7));
      // At the doors, duck or stretch to look in through the window. The doors hide what the feet are doing.
      root.position.y += Math.min(0.4, Math.max(-0.7, EYE_LEVEL - face.height - root.position.y)) * banging;
      legs[0]!.rotation.x = swing * legSwing;
      legs[1]!.rotation.x = -swing * legSwing;
      if (hover) legs.forEach((leg, i) => (leg.rotation.x = (0.22 + 0.1 * Math.sin(smoothTime * 1.3 + i * 1.9)) * (1 - lunge)));
      torso.position.y = hip + (build.glide || hover ? 0 : Math.abs(Math.cos(step)) * bob * moving);
      torso.rotation.x = lean;
      // Over whichever foot is on the floor.
      const over = hover ? 0 : Math.cos(step) * waddle * moving;
      torso.rotation.z = Math.sin(step) * lurch * moving + over;
      if (waddle && !hover) root.position.x = -over * 0.35;
      build.swish?.(hover ? 0 : Math.abs(Math.sin(step)) * moving, over);

      arms.forEach((arm, i) => {
        const side = i === 0 ? -1 : 1;
        // An arm that's holding something swings less.
        const free = carry[i] ? reach : 1;
        let angle = carry[i]! * (carry[i]! > 0 ? 0 : 1) + side * swing * free;
        // Hands up on the glass, pounding out of time with each other.
        angle = lerp(angle, -2.95 + Math.sin(time * 11 + i * 2) * 0.2, plead);
        angle = lerp(angle, -1.75 + Math.sin(time * 26 + i) * 0.12, lunge);
        if (hit !== null) {
          // Fists on the glass, then drawn back overhead.
          const touching = -Math.PI + Math.asin(Math.min(0.95, Math.max(0.1, glass - 0.2 - 0.6 * Math.sin(stoop)) / (build.armSpan ?? 0.68)));
          angle = lerp(angle, lerp(-Math.PI - 0.12, touching, pound(hit, i === 0 ? 0 : 1)), banging);
        }
        arm.rotation.x = angle;
        arm.rotation.z = side * lerp(0.09, 0.22, Math.max(plead, lunge));
      });

      const jerk = Math.sign(Math.sin(time * 5 + phase)) * twitch;
      // Upright for the first fifth of the walk, then all the way over by halfway.
      start ??= -smoothStride;
      const walked = 1 + smoothStride / start;
      const loll = build.loll ? hang * smoothstep(walked, 0.2, 0.5) : 0;
      head.rotation.z = (headTilt + loll) * (1 - rear) + jerk + Math.sin(time * 6 + phase) * 0.12 * plead - over * 0.6;
      // Early enough in the walk to leave time to notice.
      const yawn = build.gapes ? smoothstep(walked, 0.05, 0.42) : 0;
      head.rotation.x = -lean - 0.16 * yawn + 0.45 * Math.max(0, knock);
      // A backward head comes around to look at you, once it's too late.
      const facing = 1 - Math.min(1, Math.max(lunge, banging) * 1.6);
      head.rotation.y = build.backward ? Math.PI * facing : 0;
      if (build.spins && walked > 0.15) {
        spinFrom ??= smoothTime;
        if (build.swells && swellRest) {
          const swell = SWELL * smoothstep(smoothTime - spinFrom, 0, SPIN.turn);
          build.swells.scale.setScalar(swellRest.scale * (1 + swell));
          // Up as well as out, to keep the chin off the chest.
          build.swells.position.y = swellRest.y + 0.1 * swell;
        }
        // The short way back, whichever that is.
        const around = spun(smoothTime - spinFrom) % (Math.PI * 2);
        head.rotation.y = Math.sign(hang) * (around > Math.PI ? around - Math.PI * 2 : around) * facing;
      }

      build.gait?.({ stride: smoothStride, moving, time: smoothTime, lunge: rear, hit });
      build.knees?.forEach((knee, i) => {
        // Bends as the leg comes forward.
        knee.rotation.x = hover ? 0.45 : moving * legSwing * (0.12 + 0.85 * Math.max(0, (i ? 1 : -1) * Math.cos(step)));
      });
      build.elbows?.forEach((elbow, i) => {
        const bend = carry[i]! > 0 ? 0.06 : 0.22 + 0.25 * Math.max(0, (i ? -1 : 1) * swing);
        elbow.rotation.x = -lerp(bend, 0.35, Math.max(plead, lunge));
      });

      // Stride is minus the distance to the doors, for anyone still in the hallway.
      const near = lunge ? 1 : 1 - Math.min(1, Math.max(0, (-smoothStride - 2) / 9));
      build.spread?.(near + 0.4 * lunge);
      const hanging = build.unhinged ? lerp(jaw * 0.65, jaw * 0.88, near) : Math.max(gape, yawn);
      build.openMaw?.(Math.max(lunge * jaw, banging * Math.min(jaw, 1.7) * 0.85, plead * (0.55 + 0.35 * Math.sin(time * 7 + phase)), hanging * (0.92 + 0.08 * Math.sin(time * 4 + phase))));
      if (build.mouth && mouthRest) {
        build.mouth.scale.set(lerp(mouthRest.x, 0.045, plead), lerp(mouthRest.y, 0.06, plead), mouthRest.z);
      }
      for (const eye of build.eyes ?? []) eye.scale.setScalar(1 + 0.35 * plead + 0.5 * lunge);
      if (build.held) build.held.visible = hit === null;
      build.drift?.(smoothTime);
      build.onLunge?.(Math.max(lunge, banging * 0.6));
    },
    dispose: () => disposeMaterials(root),
  };
}
