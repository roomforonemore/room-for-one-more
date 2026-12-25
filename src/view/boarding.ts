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

/** How far into the car a monster gets before the doors shut behind it, and how long it takes once they start to. */
const INSIDE = 0.6;
const SLIP_TIME = 0.65;

/**
 * Where a monster is once it's past the line: `ahead` is meters to the doorway, negative inside the car. It keeps its
 * own pace, slowing only if it would come through the doors before it's time to strike, and veers toward you.
 * If the button is pressed, at `cutoff`, it slips in through the closing doors.
 */
export function intruding(w: Walker, clock: number, cutoff: number): { x: number; ahead: number } {
  const t = clamp((Math.min(clock, cutoff) - w.arriveAt) / T.intrudeTime, 0, 1);
  const covered = Math.min(T.lineDistance, w.speed * T.intrudeTime);
  const slowing = clamp((w.speed * T.intrudeTime) / covered, 1, 3);
  const x = w.lane * (1 - 0.7 * ease(t));
  const ahead = T.lineDistance - covered * (1 - (1 - t) ** slowing);
  if (clock <= cutoff) return { x, ahead };
  const slip = 1 - (1 - clamp((clock - cutoff) / SLIP_TIME, 0, 1)) ** 1.6;
  return { x: x + (w.lane * 0.1 - x) * slip, ahead: ahead - (ahead + INSIDE) * slip };
}
