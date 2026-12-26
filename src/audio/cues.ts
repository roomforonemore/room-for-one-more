import { distanceAt, type Walker } from '../game/floor.ts';
import type { Run } from '../game/run.ts';
import { TUNING as T } from '../game/tuning.ts';
import { intruding, toDoorway } from '../view/boarding.ts';
import { emerging } from '../view/doorway.ts';

/** Monsters closer to the line than this sour the music. Meters. */
const THREAT_RANGE = 7;
/** Must match the leg swing in figure.ts: one foot lands every PI of this. */
const STRIDE = 4.2;

/** 0 = nothing near, 1 = a monster is at the line. */
export function threat(run: Run): number {
  if (run.phase !== 'open' && run.phase !== 'intruded' && run.phase !== 'closing') return 0;
  const nearest = Math.min(
    ...run.floor.walkers.filter((w) => w.kind === 'monster' && !run.isInRoom(w)).map((w) => Math.max(0, distanceAt(w, run.clock))),
  );
  return Math.max(0, 1 - nearest / THREAT_RANGE);
}

/** Meters from the doors while a figure is walking; null once it has stopped, or before it's in sight. */
export function walkingDistance(run: Run, w: Walker): number | null {
  if (run.isInRoom(w)) return null;
  const toLine = run.distanceTo(w);
  if (toLine > T.hallLength) return null;
  if (toLine > 0) return toLine + T.lineDistance + Math.abs(emerging(w, run.clock).aside);
  const since = run.clock - w.arriveAt;
  if (run.caughtBy === w) return run.phase === 'intruded' ? intruding(w, run.clock).ahead : null;
  if (!run.isAboard(w) || since >= T.boardTime) return null;
  return toDoorway(w, since);
}

/** Changes by one each time a foot lands. */
export function footfalls(distance: number, look: number): number {
  return Math.floor((-distance * STRIDE + look * 6) / Math.PI);
}
