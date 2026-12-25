import type { Walker } from '../game/floor.ts';
import { TUNING as T } from '../game/tuning.ts';

/** The doorway is at z = 0, the car toward +z, the hallway toward -z. Meters. */
export const DOOR = { width: 1.6, height: 2.25, z: -0.06 };

/** Where riders stand: along the sides, so the doorway stays in view. */
const SPOTS = [{ x: 1.08, z: 0.3 }, { x: 1.22, z: 0.8 }];
/** From the doorway to their spot. */
const SETTLE_TIME = 0.75;
/** How fast people are going as they pass through the doorway, in meters per second. */
const DOORWAY_SPEED = 1.9;
/** Half the width of a person, plus a little. */
const ELBOW_ROOM = 0.28;

const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
const ease = (t: number) => t * t * (3 - 2 * t);

/** Goes from a to b in `time`, starting and ending at the given speeds, so joined moves don't jerk. */
function glide(a: number, b: number, speedA: number, speedB: number, time: number, t: number): number {
  const [t2, t3] = [t * t, t * t * t];
  return (2 * t3 - 3 * t2 + 1) * a + (t3 - 2 * t2 + t) * time * speedA + (3 * t2 - 2 * t3) * b + (t3 - t2) * time * speedB;
}

/** Meters still to go to the doorway, `since` seconds after crossing the line. */
export function toDoorway(w: Walker, since: number): number {
  return -glide(-T.lineDistance, 0, w.speed, DOORWAY_SPEED, T.boardTime, clamp(since / T.boardTime, 0, 1));
}

/**
 * Where someone who made it is, from the line to their spot in the car. `cutoff` is when the button was pressed:
 * people keep to their lane, and squeeze toward the middle as the doors close on them.
 */
export function boarding(w: Walker, clock: number, cutoff: number): { x: number; z: number; stride: number; turn: number; moving: number } {
  const since = clock - w.arriveAt;
  const passing = Math.min(clock, w.arriveAt + T.boardTime);
  const open = 1 - clamp((passing - cutoff) / T.closeTime, 0, 1);
  const room = Math.max(0, (open * DOOR.width) / 2 - ELBOW_ROOM);
  const inDoorway = clamp(w.lane, -room, room);

  if (since < T.boardTime) {
    const z = -toDoorway(w, since);
    return { x: w.lane + (inDoorway - w.lane) * ease(clamp(since / T.boardTime, 0, 1)), z, stride: z, turn: 0, moving: 1 };
  }
  const spot = SPOTS[Math.floor(w.id / 2) % SPOTS.length]!;
  const t = clamp((since - T.boardTime) / SETTLE_TIME, 0, 1);
  const x = inDoorway + (Math.sign(w.lane) * spot.x - inDoorway) * ease(t);
  const z = glide(0, spot.z, DOORWAY_SPEED, 0, SETTLE_TIME, t);
  return {
    x,
    z,
    stride: Math.hypot(x - inDoorway, z),
    turn: Math.PI * ease(clamp((t - 0.25) / 0.75, 0, 1)),
    moving: 1 - ease(clamp((t - 0.6) / 0.4, 0, 1)),
  };
}

/**
 * Where a monster is once it's past the line: `ahead` is meters to the doorway. It speeds up from its own pace and
 * veers toward you, reaching the doorway just as it strikes. Closing doors make no difference: it's through before
 * the gap gets too narrow.
 */
export function intruding(w: Walker, clock: number): { x: number; ahead: number } {
  const t = clamp((clock - w.arriveAt) / T.intrudeTime, 0, 1);
  // The share of the way it would cover without speeding up.
  const steady = Math.min(1, (w.speed * T.intrudeTime) / T.lineDistance);
  return { x: w.lane * (1 - 0.7 * ease(t)), ahead: T.lineDistance * (1 - steady * t - (1 - steady) * t * t) };
}
