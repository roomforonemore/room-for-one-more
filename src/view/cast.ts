import type { Floor, Walker } from '../game/floor.ts';
import { only } from '../testing.ts';
import type { Species, Tone } from '../tones.ts';

export const COSTUMES = ['bellhop', 'socialite', 'businessman', 'kid', 'tourist', 'granny'] as const;
export type Costume = (typeof COSTUMES)[number];

/** The one thing wrong with a monster dressed as a guest. */
export const FLAWS = ['head', 'grin', 'neck', 'jaw', 'spin'] as const;
export type Flaw = (typeof FLAWS)[number];

/** Who a walker appears to be. People have neither a species nor a flaw; monsters have exactly one. */
export interface Role {
  costume: Costume;
  species: Species | null;
  flaw: Flaw | null;
}

const MOST_DISGUISED = 0.85;

/** How likely a monster is to be dressed as a guest. Never at first, so early floors teach what a monster is. */
export function disguiseChance(disguise: number, from: number): number {
  if (disguise < from) return 0;
  return 0.35 + ((MOST_DISGUISED - 0.35) * (disguise - from)) / (1 - from);
}

/** A repeatable 0–1 value from a walker's look, different for each salt. */
function roll(w: Walker, salt: number): number {
  const x = Math.sin((w.look + 1) * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

const pick = <T>(from: readonly T[], at: number) => from[Math.floor(at * from.length)]!;

/** Casts everyone on a floor. No two wear the same costume, so a disguise never has its double nearby. */
export function castFloor({ walkers, disguise, disguised: always }: Floor, { species, flaws, disguiseFrom }: Pick<Tone, 'species' | 'flaws' | 'disguiseFrom'>): Role[] {
  const offset = Math.floor(roll(walkers[0]!, 0) * COSTUMES.length);
  return walkers.map((w, i) => {
    const costume = COSTUMES[(offset + i) % COSTUMES.length]!;
    if (w.kind === 'person') return { costume, species: null, flaw: null };
    const flaw = flaws.find((name) => name === only);
    if (flaw) return { costume, species: null, flaw };
    const chosen = species.find((name) => name === only);
    if (chosen) return { costume, species: chosen, flaw: null };
    // Whatever sprints out of the dark or comes through the ceiling isn't pretending to be anybody.
    // Whatever comes out of a room always is, however early in the shift.
    const by = w.entrance?.by;
    const disguised = by ? by === 'room' : !w.lurker && roll(w, 1) < (always ?? disguiseChance(disguise, disguiseFrom));
    return disguised
      ? { costume, species: null, flaw: pick(flaws, roll(w, 2)) }
      : { costume, species: pick(species, roll(w, 2)), flaw: null };
  });
}
