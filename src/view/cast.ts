import type { Floor, Walker } from '../game/floor.ts';

export const COSTUMES = ['bellhop', 'socialite', 'businessman', 'kid', 'tourist', 'granny'] as const;
export type Costume = (typeof COSTUMES)[number];

export const SPECIES = ['lanky', 'zombie', 'chomper'] as const;
export type Species = (typeof SPECIES)[number];

/** The one thing wrong with a monster dressed as a guest. */
export const FLAWS = ['arms', 'head', 'grin', 'eyes'] as const;
export type Flaw = (typeof FLAWS)[number];

/** Who a walker appears to be. People have neither a species nor a flaw; monsters have exactly one. */
export interface Role {
  costume: Costume;
  species: Species | null;
  flaw: Flaw | null;
}

/** Monsters are never disguised below this, so early floors teach what a monster is. */
const DISGUISE_FROM = 0.3;
const MOST_DISGUISED = 0.85;

/** How likely a monster is to be dressed as a guest. */
export function disguiseChance(disguise: number): number {
  if (disguise < DISGUISE_FROM) return 0;
  return 0.35 + ((MOST_DISGUISED - 0.35) * (disguise - DISGUISE_FROM)) / (1 - DISGUISE_FROM);
}

/** A repeatable 0–1 value from a walker's look, different for each salt. */
function roll(w: Walker, salt: number): number {
  const x = Math.sin((w.look + 1) * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

const pick = <T>(from: readonly T[], at: number) => from[Math.floor(at * from.length)]!;

/** Casts everyone on a floor. No two wear the same costume, so a disguise never has its double nearby. */
export function castFloor({ walkers, disguise }: Floor): Role[] {
  const offset = Math.floor(roll(walkers[0]!, 0) * COSTUMES.length);
  return walkers.map((w, i) => {
    const costume = COSTUMES[(offset + i) % COSTUMES.length]!;
    if (w.kind === 'person') return { costume, species: null, flaw: null };
    // The one that comes sprinting out of the dark isn't pretending to be anybody.
    const disguised = !w.lurker && roll(w, 1) < disguiseChance(disguise);
    return disguised
      ? { costume, species: null, flaw: pick(FLAWS, roll(w, 2)) }
      : { costume, species: pick(SPECIES, roll(w, 2)), flaw: null };
  });
}
