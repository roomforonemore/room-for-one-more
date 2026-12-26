import type { Walker } from '../game/floor.ts';
import { TUNING as T } from '../game/tuning.ts';

/** Height of the hallway ceiling. */
export const CEILING = 2.9;
/** Far enough down to be out of sight under the floor. */
const UNDER = 2.45;
/** How far a leap out of the floor carries, so it doesn't land back in the hole. */
export const LEAP = 0.8;

const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
const ease = (t: number) => t * t * (3 - 2 * t);

/**
 * How a monster that breaks into the hallway is getting on with it. `up` is meters off the floor, `back` is meters
 * short of where it lands, and `crouch` is how far it folds up as it does, in radians. Null for everyone else.
 */
export function bursting(w: Walker, clock: number): { up: number; back: number; crouch: number; moving: number } | null {
  const { entrance } = w;
  if (!entrance || entrance.by === 'room') return null;
  const t = clamp((clock - entrance.outAt) / T.breachTime, 0, 1);
  const LANDS = 0.62;
  const s = clamp(t / LANDS, 0, 1);
  const crouch = 0.5 * Math.sin(Math.PI * clamp((t - LANDS) / (1 - LANDS), 0, 1));
  const moving = clamp((t - 0.9) / 0.1, 0, 1);
  if (entrance.by === 'ceiling') return { up: CEILING * (1 - s * s), back: 0, crouch, moving };
  const TOP = 0.7;
  const up = s < TOP ? (UNDER + 0.3) * (1 - (1 - s / TOP) ** 2) - UNDER : 0.3 * (1 - ((s - TOP) / (1 - TOP)) ** 2);
  return { up, back: LEAP * (1 - ease(clamp((s - 0.35) / 0.65, 0, 1))), crouch, moving };
}
