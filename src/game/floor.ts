import { only } from '../testing.ts';
import { TUNING as T, type Level } from './tuning.ts';

export type Rng = () => number;
export type Kind = 'person' | 'monster';

export interface Walker {
  id: number;
  kind: Kind;
  /** When they cross the line on the floor, counted from the moment the doors are fully open. */
  arriveAt: number;
  speed: number;
  /** Where they walk, in meters from the middle of the hallway; negative is left. */
  lane: number;
  /** 0–1 value the view uses to vary appearance. */
  look: number;
  /** Not part of the visible line: only comes if the doors stay open too long. */
  lurker: boolean;
  /** For someone who comes out of a room partway down the hallway: when its door starts to open, and when they come through it. */
  room?: { away: number; opensAt: number; outAt: number };
}

export interface Floor {
  number: number;
  /** In order of arrival. Always ends with at least one monster, if only a lurker. */
  walkers: Walker[];
  /** 0 = monsters are obvious, 1 = as human-looking as they get. */
  disguise: number;
  /** 0 = well lit, 1 = darkest. */
  darkness: number;
  /** Whether its monsters charge the doors when they're shut out. */
  pounding: boolean;
}

/**
 * 0 on the first floor. A fixed shift reaches 1 on its last floor, however long it is;
 * an endless one (`shiftLength` of Infinity) only approaches 1.
 */
export function progress(floor: number, shiftLength: number): number {
  if (shiftLength === Infinity) return 1 - Math.exp(-(floor - 1) / T.endlessRamp);
  return Math.min(1, (floor - 1) / Math.max(1, shiftLength - 1));
}

/**
 * What the sign says at the nth stop. The car is going down: a fixed shift ends on floor 1,
 * and an endless one starts in the basement and keeps sinking.
 */
export function floorName(stop: number, shiftLength: number): string {
  return shiftLength === Infinity ? `Basement ${stop}` : `Floor ${shiftLength - stop + 1}`;
}

/** Least time between the last person and the first monster. */
export function monsterGap(level: Level, hard: number): number {
  return level.gapStart + (level.gapMin - level.gapStart) * hard;
}

/**
 * Each figure takes the opposite side from the one ahead, and the second pair walks inside the first.
 * That way the front of the line never hides what's behind it.
 */
const LANES = [0.72, -0.72, 0.36, -0.36];

/** Meters from the line at a given time; negative once they are past it. */
export function distanceAt(w: Walker, time: number): number {
  const straight = w.speed * (w.arriveAt - time);
  if (!w.room) return straight;
  // Waits level with the door, then gets up to speed over about half a second.
  const SOFT = 0.12;
  const late = (straight - w.room.away) / w.speed / SOFT;
  return w.room.away - w.speed * SOFT * Math.log1p(Math.exp(-late));
}

/** How many people and monsters are waiting. The first floor is an easy start: always two people. */
function pickLine(floor: number, rng: Rng): { people: number; monsters: number } {
  if (only && only !== 'room') return { people: 1 + Math.floor(rng() * 2), monsters: 1 };
  if (floor === 1) return { people: 2, monsters: rng() < T.firstMonsterChance ? 1 : 0 };

  const roll = rng();
  if (roll < 0.08) return { people: 0, monsters: 0 };
  if (roll < 0.18) return { people: 0, monsters: 1 + Math.floor(rng() * 2) };
  if (roll < 0.33) return { people: 1 + Math.floor(rng() * 4), monsters: 0 };
  const total = 2 + Math.floor(rng() * 3);
  const monsters = 1 + Math.floor(rng() * Math.min(2, total - 1));
  return { people: total - monsters, monsters };
}

/** A hallway with nobody in it, until one of the rooms opens. */
function generateRoom(number: number, hard: number, { pace = 1 }: Level, rng: Rng): Floor {
  const between = (min: number, max: number) => min + rng() * (max - min);
  const kind = rng() < 0.5 ? 'person' : 'monster';
  const away = T.roomsAt[Math.floor(rng() * T.roomsAt.length)]!;
  const opensAt = between(...T.roomOpens);
  const outAt = opensAt + T.roomPause;
  const speed = pace * (kind === 'person' ? between(1.3, 1.7 + hard * 0.8) : between(1.4, 1.9 + hard * 1.2));
  // Sets off down the hallway partway through stepping out into it.
  const arriveAt = outAt + T.stepOutTime * 0.65 + away / speed;
  const side = rng() < 0.5 ? -1 : 1;
  const walkers: Walker[] = [{ id: 0, kind, arriveAt, speed, lane: side * LANES[0]!, look: rng(), lurker: false, room: { away, opensAt, outAt } }];
  if (kind === 'person') {
    const lurks = (arriveAt + T.dawdleTime) * between(1, 1.15);
    walkers.push({ id: 1, kind: 'monster', arriveAt: lurks, speed: T.lurkerSpeed, lane: side * LANES[1]!, look: rng(), lurker: true });
  }
  return { number, walkers, disguise: hard, darkness: hard, pounding: rng() < T.poundChance };
}

export function generateFloor(number: number, shiftLength: number, level: Level, rng: Rng): Floor {
  const hard = progress(number, shiftLength);
  const between = (min: number, max: number) => min + rng() * (max - min);
  if (only === 'room' || (number > 1 && level.rooms && rng() < level.rooms)) return generateRoom(number, hard, level, rng);
  const { people, monsters } = pickLine(number, rng);
  const walkers: Walker[] = [];
  const side = rng() < 0.5 ? -1 : 1;
  const { pace = 1 } = level;
  /** When someone gets there if they set out from the same place, but walk at this level's pace. */
  const paced = (time: number) => (time + T.openTime) / pace - T.openTime;

  const add = (kind: Kind, arriveAt: number, speed: number, lurker = false) => {
    // Lines are straight in time, so if each figure starts behind the previous one
    // and arrives after it, nobody ever overtakes. Speed up as needed to guarantee that.
    const prev = walkers.at(-1);
    const minStart = prev ? distanceAt(prev, -T.openTime) + T.minSpacing : 0;
    const walkTime = arriveAt + T.openTime;
    const farthest = lurker ? Infinity : T.hallLength;
    const start = Math.min(Math.max(speed * walkTime, minStart), farthest);
    walkers.push({
      id: walkers.length,
      kind,
      arriveAt,
      speed: start / walkTime,
      lane: side * LANES[walkers.length % LANES.length]! + between(-0.05, 0.05),
      look: rng(),
      lurker,
    });
  };

  const [closest, widest] = number === 1 ? T.firstSpacing : [0.55, 1.2 - hard * 0.3];
  let time = between(2.2, 3.4) - hard * 0.7;
  for (let i = 0; i < people; i++) {
    if (i > 0) time += between(closest, widest);
    add('person', paced(time), pace * between(1.3, 1.7 + hard * 0.8));
  }

  if (monsters > 0) {
    if (people > 0) time += monsterGap(level, hard) * between(1, 1.3);
    time = Math.max(time, T.minReaction);
    for (let i = 0; i < monsters; i++) {
      if (i > 0) time += between(0.5, 1);
      add('monster', paced(time), pace * between(1.4, 1.9 + hard * 1.2));
    }
  } else {
    const wait = people > 0 ? paced(time) + T.dawdleTime : T.emptyDawdleTime;
    add('monster', wait * between(1, 1.15), T.lurkerSpeed, true);
  }

  return { number, walkers, disguise: hard, darkness: hard, pounding: rng() < T.poundChance };
}
