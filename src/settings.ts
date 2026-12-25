import { LEVELS, type LevelName } from './game/tuning.ts';
import { TONES, type ToneName } from './tones.ts';

export const SHIFT_LENGTHS = [5, 10, 20, Infinity];
const DEFAULT_LENGTH = 5;
const DEFAULT_LEVEL: LevelName = 'normal';
const DEFAULT_TONE: ToneName = 'scary';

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

export function loadTone(): ToneName {
  const saved = read('tone');
  return saved !== null && Object.hasOwn(TONES, saved) ? (saved as ToneName) : DEFAULT_TONE;
}

export function saveTone(tone: ToneName): void {
  write('tone', tone);
}

/** Less flashing and shaking. Follows the system setting until the player chooses. */
export function loadCalm(): boolean {
  const saved = read('calm');
  return saved === null ? matchMedia('(prefers-reduced-motion: reduce)').matches : saved === 'true';
}

export function saveCalm(calm: boolean): void {
  write('calm', String(calm));
}

/** What a best score is for. */
export interface Shift {
  tone: ToneName;
  level: LevelName;
  length: number;
}

// Spooky scores have no mood in their key because they were first saved before there were moods.
const bestKey = ({ tone, level, length }: Shift) =>
  `best:${tone === 'spooky' ? '' : `${tone}:`}${level}:${length}`;

export function loadBest(shift: Shift): number {
  return Number(read(bestKey(shift))) || 0;
}

export function saveBest(shift: Shift, score: number): void {
  write(bestKey(shift), String(score));
}
