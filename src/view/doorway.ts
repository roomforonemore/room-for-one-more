import type { Walker } from '../game/floor.ts';
import { TUNING as T } from '../game/tuning.ts';

/** Half the width of the hallway: where the doors to the rooms are. */
export const WALL = 1.8;
/** How far beyond the wall someone waits, so that no part of them shows. */
const INSIDE = 0.4;

const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
const ease = (t: number) => t * t * (3 - 2 * t);

/**
 * How someone from a room is getting on with coming out of it. `aside` is meters still to go sideways to their lane,
 * and `turn` is which way they face: 0 is toward the elevator. Both are 0 for anyone who was in the hallway all along.
 */
export function emerging(w: Walker, clock: number): { aside: number; turn: number } {
  if (w.entrance?.by !== 'room') return { aside: 0, turn: 0 };
  const side = Math.sign(w.lane);
  const t = clamp((clock - w.entrance.outAt) / T.stepOutTime, 0, 1);
  return {
    aside: (side * (WALL + INSIDE) - w.lane) * (1 - t) ** 1.6,
    turn: (-side * Math.PI) / 2 * (1 - ease(clamp((t - 0.3) / 0.7, 0, 1))),
  };
}

/** How far open the door to someone's room is, 0–1. If the elevator shuts before they're out, it closes again. */
export function roomDoor(w: Walker, clock: number, cutoff: number): number {
  if (w.entrance?.by !== 'room') return 0;
  const { opensAt, outAt } = w.entrance;
  const swing = (time: number) => clamp((time - opensAt) / T.roomDoorTime, 0, 1);
  if (cutoff >= outAt || clock < cutoff) return ease(swing(clock));
  return ease(clamp(swing(cutoff) - (clock - cutoff) / T.roomDoorTime, 0, 1));
}
