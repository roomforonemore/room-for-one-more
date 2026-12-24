import { LEVELS, type LevelName } from './game/tuning.ts';

export const SHIFT_LENGTHS = [5, 10, 20, Infinity];
const DEFAULT_LENGTH = 10;
const DEFAULT_LEVEL: LevelName = 'normal';

// Storage can be unavailable (private windows, blocked site data); the game works without it.
function read(key: string): string | null {
  try {
    return localStorage.getItem(`one-more:${key}`);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(`one-more:${key}`, value);
  } catch {
    // Not saved.
  }
}

export function loadShiftLength(): number {
  const saved = Number(read('shift-length'));
  return SHIFT_LENGTHS.includes(saved) ? saved : DEFAULT_LENGTH;
}

export function saveShiftLength(length: number): void {
  write('shift-length', String(length));
}

export function loadLevel(): LevelName {
  const saved = read('level');
  return saved !== null && Object.hasOwn(LEVELS, saved) ? (saved as LevelName) : DEFAULT_LEVEL;
}

export function saveLevel(level: LevelName): void {
  write('level', level);
}

export function loadMuted(): boolean {
  return read('muted') === 'true';
}

export function saveMuted(muted: boolean): void {
  write('muted', String(muted));
}

/** Each combination of level and length has its own best. */
export function loadBest(level: LevelName, length: number): number {
  return Number(read(`best:${level}:${length}`)) || 0;
}

export function saveBest(level: LevelName, length: number, score: number): void {
  write(`best:${level}:${length}`, String(score));
}
