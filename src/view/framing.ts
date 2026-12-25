import type { Run } from '../game/run.ts';
import { TUNING as T } from '../game/tuning.ts';
import { DOOR } from './boarding.ts';

/** How the camera sees the world. Sizes are the tangent of half the angle of view, which add and compare simply. */
export interface Frame {
  /** Meters back from the doors. */
  eyeZ: number;
  halfHeight: number;
  /** How far down the screen eye level is, from 0 at the top to 1. */
  horizon: number;
}

export const EYE_HEIGHT = 1.5;
/** The operator stands close to the doors, backing up only when the screen is too narrow to show them. */
const NEAR = 1.7;
const FAR = 2.7;
const tan = (degrees: number) => Math.tan((degrees * Math.PI) / 180);
const NORMAL = tan(65 / 2);
const WIDEST = tan(78 / 2);
/** Half the width of the hallway that has to stay in view at the line: the outer lane, plus a person. */
const LANE_EDGE = 1.1;
/** Pixels at the bottom of a tall screen that the button covers, and a little more. The line has to stay above it. */
const BUTTON_ROOM = 150;

const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
const ease = (t: number) => t * t * (3 - 2 * t);

/** Shows the whole doorway. On tall screens, steps back and then widens until it fits. */
export function wide(width: number, height: number): Frame {
  const aspect = width / height;
  const halfDoor = DOOR.width / 2 + 0.15;
  const eyeZ = clamp(halfDoor / (WIDEST * aspect), NEAR, FAR);
  return { eyeZ, halfHeight: Math.max(NORMAL, halfDoor / eyeZ / aspect), horizon: 0.5 };
}

/** Tall screens spend most of their height on floor and ceiling, which leaves everyone in the hallway tiny. */
export function isTall(width: number, height: number): boolean {
  return width < height;
}

/** Fills a tall screen with just the hallway. Standing back with a longer lens enlarges whoever is far away the most. */
export function close(width: number, height: number): Frame {
  const usual = wide(width, height);
  if (!isTall(width, height)) return usual;
  const toLine = T.lineDistance + FAR;
  const halfHeight = Math.min(usual.halfHeight, LANE_EDGE / toLine / (width / height));
  const lowest = 1 - BUTTON_ROOM / height;
  return { eyeZ: FAR, halfHeight, horizon: clamp(lowest - EYE_HEIGHT / toLine / halfHeight / 2, 0.3, 0.5) };
}

/** Goes from one frame to another, `t` from 0 to 1. */
export function between(a: Frame, b: Frame, t: number): Frame {
  const mix = (x: number, y: number) => x + (y - x) * t;
  return { eyeZ: mix(a.eyeZ, b.eyeZ), halfHeight: mix(a.halfHeight, b.halfHeight), horizon: mix(a.horizon, b.horizon) };
}

/**
 * 0 = wide, 1 = close: in as the doors open, and out as they shut. Once a monster is in, it holds, even if the doors
 * are closing. Pulling back while something rushes in would cancel it out, and it would seem to hesitate.
 */
export function closeness({ phase, phaseTime, clock, cutoff, ending }: Pick<Run, 'phase' | 'phaseTime' | 'clock' | 'cutoff' | 'ending'>): number {
  switch (phase) {
    case 'opening':
      return ease(clamp(phaseTime / T.openTime, 0, 1));
    case 'open':
    case 'closing':
      return 1 - ease(clamp((clock - cutoff) / T.closeTime, 0, 1));
    case 'intruded':
    case 'caught':
      return 1;
    case 'over':
      return ending === 'caught' ? 1 : 0;
    default:
      return 0;
  }
}

/** How far from the camera, and how high, a face has to be to fill this frame the way it would the wide one at `distance`. */
export function faceToFace(frame: Frame, usual: Frame, distance: number): { distance: number; height: number } {
  const away = (distance * usual.halfHeight) / frame.halfHeight;
  // Eye level isn't always halfway down the screen, but the face should be.
  return { distance: away, height: EYE_HEIGHT - (1 - 2 * frame.horizon) * frame.halfHeight * away };
}
