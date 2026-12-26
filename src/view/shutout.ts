import type { Walker } from '../game/floor.ts';
import type { Run } from '../game/run.ts';
import { TUNING as T } from '../game/tuning.ts';
import { TAKEN_AT } from '../tones.ts';
import { DOOR } from './boarding.ts';

/** How close people and waiting monsters get to the doors, and how far apart the rows behind them are. */
const FRONT_ROW = 0.62;
const ROW = 0.5;
/** How sharply people are dragged off, in tones where that happens. */
const PULL = 26;
/** What lands on the doors, and when, in seconds after a monster first gets there. Arms are 0 and 1. */
const BLOWS = [
  { at: 0, with: 'body' },
  { at: 0.27, with: 1 },
  { at: 0.58, with: 'head' },
  { at: 0.84, with: 0 },
  { at: 1.02, with: 1 },
  { at: 1.36, with: 'head' },
  { at: 1.62, with: 0 },
  { at: 1.95, with: 'head' },
] as const;

const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
const ease = (t: number) => t * t * (3 - 2 * t);

export interface ShutOut {
  x: number;
  /** Meters to the doors. */
  ahead: number;
  /** Off the floor, partway through a leap. */
  up: number;
  /** 1 = walking, 0 = stopped. */
  moving: number;
  /** Seconds since a monster hit the glass, or null if it hasn't. */
  hit: number | null;
}

/**
 * The clock stops when the car moves off, but whoever is at the glass carries on until they're out of sight.
 * Only on the floor being left: the next one comes into view before its clock starts, and has to hold still.
 */
export function now(run: Run): number {
  const leaving = run.phase === 'riding' && run.cutoff !== Infinity;
  return run.clock + (leaving ? run.phaseTime : 0);
}

/** Walking up and stopping in front of the doors. */
function waiting(run: Run, w: Walker, clock: number): { x: number; ahead: number; moving: number } {
  const distance = run.distanceTo(w) + w.speed * (run.clock - clock);
  if (distance >= 0) return { x: w.lane, ahead: distance + T.lineDistance, moving: 1 };
  const place = w.id - run.floor.walkers.filter((other) => run.isAboard(other)).length;
  const stop = FRONT_ROW + Math.floor(place / 2) * ROW;
  const room = T.lineDistance - stop;
  const moving = Math.exp(distance / room);
  const window = (Math.sign(w.lane) * DOOR.width) / 4;
  return { x: window + (w.lane - window) * moving ** 3, ahead: stop + room * moving, moving };
}

/**
 * Which window a monster gets to pound on, and when it goes for it. One to a window: those with someone pleading
 * in them are taken, though in some tones not for long.
 */
function charge(run: Run, w: Walker, taken: boolean): { side: number; from: number; hits: number } | null {
  const shut = run.cutoff + T.closeTime;
  const free = new Map([-1, 1].map((side) => [side, run.cutoff]));
  const left = run.floor.walkers.filter((p) => p.kind === 'person' && p.arriveAt > run.cutoff && !run.stayedIn(p));
  for (const p of left.slice(0, 2)) {
    if (taken) free.set(Math.sign(p.lane), shut + TAKEN_AT + 0.15);
    else free.delete(Math.sign(p.lane));
  }
  for (const monster of run.floor.walkers) {
    if (!run.willPound(monster)) continue;
    const own = Math.sign(monster.lane);
    const side = free.has(own) ? own : free.has(-own) ? -own : 0;
    if (!side) return null;
    const from = free.get(side)!;
    free.delete(side);
    // Never before the doors are all but shut, or it would look as if it should have got in.
    if (monster === w) return { side, from, hits: Math.max(shut - 0.04, from + 0.32) };
  }
  return null;
}

/** Where anyone still in the hallway is. `glass` is how close to the doors this one stands to pound on them. */
export function shutOut(run: Run, w: Walker, taken: boolean, glass = FRONT_ROW): ShutOut {
  const clock = now(run);
  if (w.kind === 'person' || run.cutoff === Infinity) {
    const spot = waiting(run, w, clock);
    let { ahead } = spot;
    const since = clock - run.cutoff - T.closeTime - TAKEN_AT;
    // Something has them.
    if (taken && spot.ahead < T.lineDistance && since > 0) ahead += PULL * since ** 2;
    return { ...spot, ahead, up: 0, hit: null };
  }
  const plan = charge(run, w, taken);
  if (!plan || clock < plan.from) return { ...waiting(run, w, clock), up: 0, hit: null };

  const start = waiting(run, w, plan.from);
  const window = (plan.side * DOOR.width) / 4;
  const takes = plan.hits - plan.from;
  const t = clamp((clock - plan.from) / takes, 0, 1);
  if (t < 1) {
    // Starts at the pace it was going, and is at full tilt when it hits.
    const pace = t + (1 - t) * t * clamp((w.speed * start.moving * takes) / (start.ahead - glass) - 1, -0.6, 0.5);
    const leap = clamp((t - 0.5) / 0.5, 0, 1);
    return {
      x: start.x + (window - start.x) * ease(t),
      ahead: start.ahead + (glass - start.ahead) * pace,
      up: 0.32 * Math.sin(leap * Math.PI),
      moving: 1,
      hit: null,
    };
  }
  return { x: window, ahead: glass, up: 0, moving: 0, hit: clock - plan.hits };
}

/** How many blows have landed so far. */
export function blows(hit: number): number {
  return BLOWS.filter(({ at }) => hit >= at).length;
}

/** Whether the nth blow, counting from 1, was a head. */
export function isHeadbutt(n: number): boolean {
  return BLOWS[n - 1]?.with === 'head';
}

/** 1 at the moment of a blow, dying away until the next. */
export function impact(hit: number): number {
  const last = BLOWS.filter(({ at }) => hit >= at).at(-1);
  return last ? Math.exp(-(hit - last.at) / 0.075) : 0;
}

/** Seconds since the last blow with this part of the body, and until the next. */
function around(hit: number, part: 0 | 1 | 'head'): { since: number; until: number } {
  const mine = BLOWS.filter((blow) => blow.with === part || blow.with === 'body');
  return {
    since: hit - (mine.filter(({ at }) => at <= hit).at(-1)?.at ?? -Infinity),
    until: (mine.find(({ at }) => at > hit)?.at ?? Infinity) - hit,
  };
}

/** 0 = arm drawn back, 1 = fist on the glass. */
export function pound(hit: number, arm: 0 | 1): number {
  const { since, until } = around(hit, arm);
  return Math.max(1 - ease(clamp(since / 0.18, 0, 1)), clamp(1 - until / 0.08, 0, 1));
}

/** 1 = face against the glass, 0 = upright, and below that, rearing back for the next one. */
export function butt(hit: number): number {
  const { since, until } = around(hit, 'head');
  if (until < 0.07) return -0.7 + 1.7 * (1 - until / 0.07);
  if (until < 0.24) return -0.7 * ease((0.24 - until) / 0.17);
  return 1 - ease(clamp(since / 0.26, 0, 1));
}
