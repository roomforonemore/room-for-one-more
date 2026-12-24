import * as THREE from 'three';
import type { Walker } from '../game/floor.ts';
import { add, bones, disposeMaterials, glow, human, HUMAN, maw, paint, SMILE_ARC, type Bones } from './body.ts';
import type { Role } from './cast.ts';
import { dressGuest } from './guests.ts';

const { lerp } = THREE.MathUtils;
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
}

export interface Figure {
  root: THREE.Group;
  /** Where the face is, so a lunge can put it right in front of the camera. */
  face: { height: number; depth: number };
  pose(pose: Pose): void;
  dispose(): void;
}

/** What makes one figure move differently from another. */
interface Build {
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
  /** How much the head jerks about. */
  twitch?: number;
  headTilt?: number;
  backward?: boolean;
  /** No bob in the walk, as if there were no feet. */
  glide?: boolean;
  /** Moves in jerks, like a film missing frames. */
  stutter?: boolean;
  /** How far it straightens up as it lunges, 0–1. */
  rise?: number;
  /** How much an arm in a set position still swings. */
  reach?: number;
  onLunge?: (lunge: number) => void;
  openMaw?: (open: number) => void;
  /** How far the maw hangs open when not lunging. */
  gape?: number;
  drift?: (time: number) => void;
}

export function createFigure(walker: Walker, role: Role, grim: boolean): Figure {
  return animate(walker, role.species ? buildMonster(walker, role) : buildGuest(walker, role, grim));
}

/** A guest, or a monster doing its best impression of one. */
function buildGuest({ look }: Walker, { costume, flaw }: Role, grim: boolean): Build {
  const guest = dressGuest(costume, { look, armLength: flaw === 'arms' ? 1.08 : undefined, grim });
  const build: Build = { ...guest };
  if (!flaw) return build;

  const { head } = guest.bones;
  build.openMaw = maw(head, 0.16, 0.2, [0, FACE_Y - 0.06, 0.17], 7);
  build.lurch = 0.05;
  build.twitch = 0.1;
  switch (flaw) {
    case 'arms':
      // Anything carried would drag on the floor.
      build.carry = [-0.15, -0.15];
      break;
    case 'head':
      build.backward = true;
      break;
    case 'grin':
      guest.mouth.visible = false;
      // Ear to ear, with far too many teeth.
      add(head, 'smile', glow(grim ? 0x1a0608 : 0xa3122c), [0.15, 0.13, 0.1], [0, FACE_Y + 0.045, 0.15]);
      add(head, 'smile', glow(grim ? 0xa89a78 : 0xfff6d8), [0.15, 0.13, 0.06], [0, FACE_Y + 0.045, 0.17]).scale.multiplyScalar(0.98);
      for (let i = 1; i < 12; i++) {
        const a = -Math.PI / 2 + (i / 12 - 0.5) * SMILE_ARC;
        add(head, 'box', glow(0x4a0a16), [0.005, 0.045, 0.005], [Math.cos(a) * 0.147, FACE_Y + 0.045 + Math.sin(a) * 0.127, 0.182], [0, 0, a + Math.PI / 2]);
      }
      break;
    case 'eyes':
      for (const eye of guest.eyes) {
        // Hollow, and running down the cheeks.
        add(eye, 'ball', glow(0x050308), [0.052, 0.075, 0.03], [0, 0.005, 0.02]);
        for (const [x, length] of [[-0.02, 0.13], [0.018, 0.19]] as const) {
          add(eye, 'box', glow(0x050308), [0.014, length, 0.012], [x, -0.04 - length / 2, 0.02]);
        }
        if (!grim) add(eye, 'ball', glow(0xffffff), [0.01, 0.01, 0.012], [0, 0, 0.045]);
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
        carry: [-0.5, -0.5],
        lurch: 0.16,
        twitch: 0.06,
        openMaw: maw(b.torso, 0.33, 0.27, [0, 0.46, 0.3], 9),
        gape: 0.6,
      };
    }
    case 'faceless': {
      // Too tall, too thin, and nothing where the face should be, until there's a mouth.
      const suit = paint(0x0d0c0f);
      const pale = paint(0xa9a196);
      const b = human({ skin: pale, top: suit, bottom: suit, shoes: suit, armLength: 1.12 });
      b.root.scale.set(0.78, 1.24, 0.82);
      add(b.head, 'ball', pale, [0.145, 0.24, 0.16], [0, FACE_Y + 0.01, 0.02]);
      const hollow = paint(0x7d756b);
      for (const s of [-1, 1]) {
        add(b.head, 'ball', hollow, [0.04, 0.03, 0.02], [s * 0.062, FACE_Y + 0.06, 0.148]);
        const hand = b.arms[s < 0 ? 0 : 1]!;
        for (let i = -1; i <= 1; i++) add(hand, 'cone', pale, [0.013, 0.26, 0.013], [i * 0.032, -1.28, 0.01], [Math.PI, 0, 0]);
      }
      return {
        bones: b,
        face: { height: 2, depth: 0.3 },
        stoop: 0.08,
        headTilt: 0.3,
        twitch: 0.05,
        stutter: true,
        openMaw: maw(b.head, 0.115, 0.27, [0, FACE_Y - 0.05, 0.165], 6),
      };
    }
    case 'widow': {
      const gown = paint(0x9b9a8f);
      const hair = paint(0x0a090b);
      const skin = paint(0x8f958f);
      const b = human({ skin, top: gown, bottom: gown, shoes: gown, armLength: 0.66 });
      add(b.torso, 'taper', gown, [0.36, 1.3, 0.3], [0, -0.14, 0]);
      add(b.head, 'ball', hair, [0.2, 0.22, 0.2], [0, FACE_Y + 0.03, -0.02]);
      for (let i = 0; i < 17; i++) {
        const a = (i / 17) * Math.PI * 2;
        const length = 0.62 + 0.16 * ((i * 5) % 4) / 3;
        add(b.head, 'cone', hair, [0.055, length, 0.04], [Math.sin(a) * 0.15, FACE_Y + 0.12 - length / 2, Math.cos(a) * 0.15], [Math.PI, 0, 0]);
      }
      const eyes = [-1, 1].map((s) => add(b.head, 'ball', glow(0xf2f4ea), [0.032, 0.036, 0.02], [s * 0.066, FACE_Y + 0.06, 0.2]));
      return {
        bones: b,
        face: { height: 1.62, depth: 0.45 },
        step: 0,
        glide: true,
        carry: [-0.12, -0.12],
        headTilt: 0.42,
        openMaw: maw(b.head, 0.14, 0.23, [0, FACE_Y - 0.1, 0.205], 8),
        onLunge: (lunge) => {
          for (const eye of eyes) eye.visible = lunge > 0;
        },
      };
    }
    case 'crawler': {
      const flesh = paint(0x8d7f78);
      const hair = paint(0x0d0a0a);
      // Hung from the back of the shoulders, so the head doesn't poke through closed doors.
      const b = bones(0.55, 0.14, 1.1, 0.17, 1.14);
      for (const part of [...b.legs, b.torso]) part.position.z = -0.6;
      add(b.torso, 'taper', flesh, [0.14, 0.62, 0.1], [0, 0.28, 0], [Math.PI, 0, 0]);
      for (let i = 0; i < 6; i++) add(b.torso, 'cone', flesh, [0.035, 0.09, 0.035], [0, 0.05 + i * 0.09, -0.12], [-Math.PI / 2, 0, 0]);
      /** Up and out to a joint, then down to the floor. */
      const bent = (limb: THREE.Object3D, side: number, drop: number) => {
        const joint = new THREE.Vector3(side * 0.3, 0.26, 0);
        const foot = new THREE.Vector3(side * 0.42, -drop, 0);
        for (const [from, to, thick] of [[new THREE.Vector3(), joint, 0.045], [joint, foot, 0.034]] as const) {
          const length = from.distanceTo(to);
          const middle = from.clone().add(to).multiplyScalar(0.5);
          const bone = add(limb, 'tube', flesh, [thick, length, thick], [middle.x, middle.y, middle.z]);
          bone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
        }
        add(limb, 'ball', flesh, [0.055, 0.055, 0.055], [joint.x, joint.y, joint.z]);
        for (let i = -1; i <= 1; i++) add(limb, 'cone', flesh, [0.014, 0.16, 0.014], [foot.x + i * 0.03, foot.y, 0.07], [Math.PI / 2, 0, 0]);
      };
      b.legs.forEach((leg, i) => bent(leg, i ? 1 : -1, 0.53));
      b.arms.forEach((arm, i) => bent(arm, i ? 1 : -1, 0.6));
      add(b.head, 'ball', flesh, [0.15, 0.2, 0.16], [0, 0.12, 0.06]);
      add(b.head, 'ball', hair, [0.157, 0.17, 0.15], [0, 0.18, 0.015]);
      for (let i = 0; i < 9; i++) {
        const a = Math.PI * (0.35 + (i / 8) * 1.3);
        add(b.head, 'cone', hair, [0.035, 0.42, 0.03], [Math.sin(a) * 0.13, 0.36, 0.03 + Math.cos(a) * 0.1]);
      }
      for (const s of [-1, 1]) {
        add(b.head, 'ball', glow(0x050304), [0.044, 0.05, 0.02], [s * 0.06, 0.14, 0.205]);
        add(b.head, 'ball', glow(0xe8e4d0), [0.013, 0.013, 0.01], [s * 0.06, 0.14, 0.226]);
      }
      return {
        bones: b,
        face: { height: 1.2, depth: -0.05 },
        carry: [-1.35, -1.35],
        reach: 1,
        stoop: 1.35,
        rise: 0.85,
        twitch: 0.16,
        // Upside down, until it isn't.
        headTilt: Math.PI,
        stutter: true,
        openMaw: maw(b.head, 0.11, 0.2, [0, 0.02, 0.2], 6),
        gape: 0.3,
      };
    }
  }
}

function animate(walker: Walker, build: Build): Figure {
  const { root, legs, torso, arms, head } = build.bones;
  const { scale = 1, carry = [0, 0], stoop = 0, step: legSwing = 1, lurch = 0, twitch = 0, headTilt = 0, gape = 0, rise = 0, reach = 0.35 } = build;
  root.scale.multiplyScalar(scale);
  const hip = torso.position.y;
  const mouthRest = build.mouth?.scale.clone();
  const phase = walker.look * 6;

  return {
    root,
    face: build.face ?? { height: (HUMAN.face - 0.04) * scale, depth: 0.2 * scale },
    pose({ stride: smoothStride, moving, time: smoothTime, plead = 0, lunge = 0 }) {
      const held = (value: number, every: number) => (build.stutter && !lunge ? Math.floor(value / every) * every : value);
      const stride = held(smoothStride, 0.2);
      const time = held(smoothTime, 0.13);
      const lean = stoop * (1 - rise * lunge) + lunge * 0.1;
      // One foot lands every PI of this; audio/cues.ts counts on the same number.
      const step = stride * 4.2 + phase;
      const swing = Math.sin(step) * 0.5 * moving;
      legs[0]!.rotation.x = swing * legSwing;
      legs[1]!.rotation.x = -swing * legSwing;
      torso.position.y = hip + (build.glide ? 0 : Math.abs(Math.cos(step)) * 0.03 * moving);
      torso.rotation.x = lean;
      torso.rotation.z = Math.sin(step) * lurch * moving;

      arms.forEach((arm, i) => {
        const side = i === 0 ? -1 : 1;
        // An arm that's holding something swings less.
        const free = carry[i] ? reach : 1;
        let angle = carry[i]! * (carry[i]! > 0 ? 0 : 1) + side * swing * free;
        // Hands up on the glass, pounding out of time with each other.
        angle = lerp(angle, -2.95 + Math.sin(time * 11 + i * 2) * 0.2, plead);
        angle = lerp(angle, -1.75 + Math.sin(time * 26 + i) * 0.12, lunge);
        arm.rotation.x = angle;
        arm.rotation.z = side * lerp(0.09, 0.22, Math.max(plead, lunge));
      });

      const jerk = Math.sign(Math.sin(time * 5 + phase)) * twitch;
      head.rotation.z = headTilt * (1 - lunge) + jerk + Math.sin(time * 6 + phase) * 0.12 * plead;
      head.rotation.x = -lean;
      // A backward head comes around to look at you, once it's too late.
      head.rotation.y = build.backward ? Math.PI * (1 - Math.min(1, lunge * 1.6)) : 0;

      build.openMaw?.(Math.max(lunge, gape * (0.8 + 0.2 * Math.sin(time * 4 + phase))));
      if (build.mouth && mouthRest) {
        build.mouth.scale.set(lerp(mouthRest.x, 0.045, plead), lerp(mouthRest.y, 0.06, plead), mouthRest.z);
      }
      for (const eye of build.eyes ?? []) eye.scale.setScalar(1 + 0.35 * plead + 0.5 * lunge);
      build.drift?.(smoothTime);
      build.onLunge?.(lunge);
    },
    dispose: () => disposeMaterials(root),
  };
}
