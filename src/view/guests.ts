import * as THREE from 'three';
import { add, faded, glow, human, HUMAN, paint as fresh, type Bones } from './body.ts';
import type { Costume } from './cast.ts';

const R = HUMAN.headRadius;
/** Center of the head, measured from the neck joint. */
const FACE_Y = 0.2;

const SKIN = [0xf2c9a5, 0xe0a97c, 0xb97d50, 0x8a5636, 0x5f3a25];
const HAIR = [0x241a16, 0x4a2c1a, 0x8a4b22, 0xc99a4b, 0x111318];

export interface Guest {
  bones: Bones;
  scale: number;
  eyes: THREE.Object3D[];
  mouth: THREE.Object3D;
  /** How each arm hangs; see `Build` in figure.ts. */
  carry: [number, number];
  /** How far the legs swing, from 0 to 1. */
  step?: number;
  /** Moves things that aren't part of the body, like a balloon. */
  drift?: (time: number) => void;
}

export interface GuestOptions {
  /** 0–1, picks skin and hair. */
  look: number;
  armLength?: number;
  /** Overrides the skin color. */
  skin?: number;
  /** Drab clothes and small, dull eyes. */
  grim?: boolean;
}

export function dressGuest(costume: Costume, { look, armLength, skin: skinColor, grim = false }: GuestOptions): Guest {
  const paint = grim ? faded : fresh;
  const skin = paint(skinColor ?? SKIN[Math.floor(look * 997) % SKIN.length]!);
  const hair = paint(HAIR[Math.floor(look * 613) % HAIR.length]!);
  const dark = paint(0x1c1a20);
  const gold = paint(0xe8b84a);

  const build = (top: THREE.Material, bottom: THREE.Material, shoes: THREE.Material = dark) =>
    human({ skin, top, bottom, shoes, armLength });

  /** Eyes, nose, and mouth, added to a body to finish it. */
  const finish = (b: Bones, extra: Partial<Guest> = {}, lips = 0x6b2a2a): Guest => {
    const eyes = [-1, 1].map((s) => {
      const eye = new THREE.Group();
      eye.position.set(s * 0.068, FACE_Y + 0.035, R * 0.84);
      if (grim) {
        add(eye, 'ball', fresh(0x5a3f38), [0.038, 0.032, 0.015], [0, 0, 0]);
        add(eye, 'ball', fresh(0xd8d2c4), [0.026, 0.017, 0.012], [0, 0, 0.009]);
        add(eye, 'ball', glow(0x0c0908), [0.012, 0.014, 0.008], [0, 0, 0.018]);
      } else {
        add(eye, 'ball', glow(0xe9e6df), [0.036, 0.043, 0.02], [0, 0, 0]);
        add(eye, 'ball', glow(0x15110f), [0.018, 0.022, 0.012], [0, 0, 0.016]);
      }
      b.head.add(eye);
      return eye;
    });
    add(b.head, 'ball', skin, [0.028, 0.035, 0.04], [0, FACE_Y - 0.025, R * 0.95]);
    const mouth = add(b.head, 'ball', paint(lips), [0.05, 0.012, 0.015], [0, FACE_Y - 0.095, R * 0.84]);
    return { bones: b, scale: 1, eyes, mouth, carry: [0, 0], ...extra };
  };
  const shortHair = (b: Bones, material = hair) => {
    add(b.head, 'ball', material, [R * 0.98, R * 0.95, R * 0.95], [0, FACE_Y + 0.045, -0.04]);
  };

  switch (costume) {
    case 'bellhop': {
      const red = paint(0xb3202c);
      const b = build(red, paint(0x22243a));
      shortHair(b);
      for (const s of [-1, 1]) {
        for (let i = 0; i < 4; i++) add(b.torso, 'ball', gold, [0.02, 0.02, 0.015], [s * 0.075, 0.18 + i * 0.1, 0.165]);
        add(b.torso, 'box', gold, [0.11, 0.03, 0.15], [s * 0.2, 0.61, 0]);
        add(b.arms[s < 0 ? 0 : 1]!, 'tube', gold, [0.067, 0.03, 0.067], [0, -(armLength ?? 0.58) + 0.03, 0]);
      }
      add(b.head, 'tube', red, [0.13, 0.11, 0.13], [0.03, FACE_Y + 0.23, 0], [0, 0, -0.16]);
      add(b.head, 'tube', gold, [0.134, 0.025, 0.134], [0.022, FACE_Y + 0.185, 0], [0, 0, -0.16]);
      return finish(b);
    }
    case 'socialite': {
      const fur = paint(0xd9cdbb);
      const b = build(fur, paint(0x5b1f4a), paint(0x5b1f4a));
      add(b.torso, 'taper', fur, [0.33, 0.95, 0.27], [0, 0.02, 0]);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        add(b.torso, 'ball', fur, [0.1, 0.08, 0.09], [Math.sin(a) * 0.19, 0.57, Math.cos(a) * 0.14]);
        add(b.torso, 'ball', fur, [0.12, 0.08, 0.1], [Math.sin(a) * 0.3, -0.44, Math.cos(a) * 0.24]);
      }
      for (let i = -2; i <= 2; i++) add(b.torso, 'ball', paint(0xfffbf0), [0.022, 0.022, 0.022], [i * 0.04, 0.6 - 0.012 * (4 - i * i), 0.21]);
      shortHair(b);
      add(b.head, 'ball', hair, [0.13, 0.13, 0.12], [0, FACE_Y + 0.25, -0.05]);
      for (const s of [-1, 1]) add(b.head, 'ball', gold, [0.02, 0.04, 0.02], [s * R * 0.95, FACE_Y - 0.08, 0]);
      return finish(b, { step: 0.4 }, 0xc2183c);
    }
    case 'businessman': {
      const suit = paint(0x3d4a5e);
      const b = build(suit, suit);
      add(b.torso, 'cone', paint(0xf4f1ea), [0.09, 0.32, 0.03], [0, 0.44, 0.15], [Math.PI, 0, 0]);
      add(b.torso, 'box', paint(0xc98a1b), [0.04, 0.27, 0.02], [0, 0.42, 0.175]);
      shortHair(b);
      const felt = paint(0x2b3340);
      add(b.head, 'tube', felt, [0.29, 0.02, 0.29], [0, FACE_Y + 0.13, 0]);
      add(b.head, 'taper', felt, [0.18, 0.16, 0.18], [0, FACE_Y + 0.21, 0]);
      add(b.head, 'box', hair, [0.13, 0.03, 0.03], [0, FACE_Y - 0.068, R * 0.92]);
      const hand = -(armLength ?? 0.58) - 0.05;
      add(b.arms[1]!, 'box', paint(0x7a4a22), [0.09, 0.24, 0.36], [0.02, hand - 0.14, 0]);
      add(b.arms[1]!, 'box', gold, [0.095, 0.03, 0.05], [0.02, hand - 0.06, 0.1]);
      return finish(b, { carry: [0, 0.6] });
    }
    case 'kid': {
      const stripe = paint(0xf1efe4);
      const b = build(paint(0x2f8f7a), paint(0x35518c), paint(0xd8443a));
      for (let i = 0; i < 3; i++) add(b.torso, 'tube', stripe, [0.236, 0.05, 0.166], [0, 0.17 + i * 0.14, 0]);
      shortHair(b);
      const cap = paint(0xe0b030);
      add(b.head, 'ball', cap, [R * 1.02, R * 0.75, R * 1.02], [0, FACE_Y + 0.1, -0.01]);
      add(b.head, 'box', cap, [0.2, 0.02, 0.14], [0, FACE_Y + 0.1, R * 1.1]);
      const balloon = new THREE.Group();
      balloon.position.set(0.42, 1, 0.1);
      add(balloon, 'tube', glow(0xb8b2a6), [0.005, 1, 0.005], [0, 0.5, 0]);
      add(balloon, 'ball', paint(0xe8465a), [0.21, 0.25, 0.21], [0, 1.24, 0]);
      add(balloon, 'cone', paint(0xe8465a), [0.04, 0.06, 0.04], [0, 0.99, 0]);
      b.root.add(balloon);
      return finish(b, {
        scale: 0.74,
        carry: [0, -0.7],
        // Leans in over the kid's head, so it doesn't cover the face of whatever is behind.
        drift: (time) => balloon.rotation.set(Math.sin(time * 1.3 + 1) * 0.07, 0, 0.25 + Math.sin(time * 1.7) * 0.06),
      });
    }
    case 'tourist': {
      const b = build(paint(0x1f9ac2), paint(0xcbb587), paint(0x8a5a33));
      const petals = [paint(0xffd34d), paint(0xff7e5f)];
      for (let i = 0; i < 11; i++) {
        const a = i * 2.4;
        add(b.torso, 'ball', petals[i % 2]!, [0.05, 0.05, 0.03], [Math.sin(a) * 0.215, 0.12 + ((i * 5) % 11) * 0.042, Math.cos(a) * 0.15]);
      }
      add(b.torso, 'box', dark, [0.16, 0.11, 0.07], [0, 0.3, 0.2]);
      add(b.torso, 'tube', paint(0x8b98a5), [0.04, 0.06, 0.04], [0, 0.3, 0.25], [Math.PI / 2, 0, 0]);
      for (const s of [-1, 1]) add(b.torso, 'box', dark, [0.018, 0.3, 0.012], [s * 0.1, 0.45, 0.165], [0, 0, -s * 0.2]);
      shortHair(b);
      const straw = paint(0xe6cf8f);
      add(b.head, 'tube', straw, [0.34, 0.02, 0.34], [0, FACE_Y + 0.12, 0]);
      add(b.head, 'ball', straw, [0.19, 0.15, 0.19], [0, FACE_Y + 0.13, 0]);
      add(b.head, 'tube', petals[1]!, [0.193, 0.04, 0.193], [0, FACE_Y + 0.15, 0]);
      return finish(b);
    }
    case 'granny': {
      const cardigan = paint(0x9a7bb5);
      const silver = paint(0xd7d8dc);
      const b = build(cardigan, paint(0x6c5a7d));
      add(b.torso, 'taper', paint(0x6c5a7d), [0.27, 0.6, 0.22], [0, -0.22, 0]);
      add(b.torso, 'box', paint(0xf3e9ea), [0.1, 0.42, 0.02], [0, 0.34, 0.16]);
      shortHair(b, silver);
      add(b.head, 'ball', silver, [0.1, 0.1, 0.1], [0, FACE_Y + 0.23, -0.07]);
      for (const s of [-1, 1]) {
        add(b.head, 'ball', silver, [0.07, 0.07, 0.07], [s * 0.15, FACE_Y + 0.12, 0.05]);
        add(b.head, 'ring', gold, [0.055, 0.055, 0.05], [s * 0.068, FACE_Y + 0.03, R * 0.98]);
      }
      const hand = -(armLength ?? 0.58) - 0.04;
      add(b.arms[1]!, 'box', paint(0x3e2a52), [0.09, 0.17, 0.26], [0.03, hand - 0.13, 0]);
      add(b.arms[1]!, 'ring', gold, [0.06, 0.07, 0.06], [0.03, hand - 0.03, 0], [0, Math.PI / 2, 0]);
      return finish(b, { scale: 0.9, step: 0.45, carry: [0, 0.7] });
    }
  }
}
