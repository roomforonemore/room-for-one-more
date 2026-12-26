import { LEVELS, type Level, type LevelName } from './game/tuning.ts';
import type { Flaw } from './view/cast.ts';

/** A tone changes how the game looks, sounds, and reads. It never changes the rules, and `levelFor` has all it changes about the timing. */

/** Two values: at the start of a shift, and at the end. */
type Range = readonly [start: number, end: number];

export interface Look {
  wood: number;
  brass: number;
  doors: number;
  marble: readonly [number, number];
  carCeiling: number;
  wallpaper: number;
  wallpaperInk: number;
  carpet: number;
  carpetInk: number;
  hallCeiling: number;
  /** Stains and streaks on the walls and carpet, 0–1. */
  grime: number;
  fog: number;
  fogDensity: Range;
  lampColor: number;
  lamps: Range;
  /** How badly the hallway lights are failing, 0–1. */
  flicker: number;
  carLightColor: number;
  carLight: number;
  ambientSky: number;
  ambientGround: number;
  ambient: number;
  exposure: number;
}

export interface Tone {
  look: Look;
  species: readonly Species[];
  /** What can be wrong with a monster dressed as a guest. */
  flaws: readonly Flaw[];
  /** How fast everyone walks on Hard, where 1 is normal. */
  hardPace: number;
  /** How often a floor starts out empty, until someone comes out of a room. */
  rooms: number;
  /** How often a monster breaks through the ceiling or the floor. */
  breaches: number;
  /** How far into a shift monsters start dressing as guests, 0–1. */
  disguiseFrom: number;
  /** Human proportions, sculpted faces, and real shadows, in place of the cartoon style. */
  lifelike: boolean;
  scare: {
    /** Seconds of darkness and silence before the lunge. */
    blackout: number;
    /** How far from the camera the face stops, in meters. */
    gap: number;
    shake: number;
  };
  /** Whether something drags away the people you leave behind. */
  taken: boolean;
  music: 'lounge' | 'dread';
  note: string;
  words: { caught: string; fired: string; finished: string; perfect: string };
  /** What people say when the doors shut in their faces. Keep them short: there's about two seconds to read. */
  pleas: readonly string[];
}

/** When `taken` applies: seconds after the doors shut. */
export const TAKEN_AT = 1.15;

export type Species = 'lanky' | 'zombie' | 'chomper' | 'faceless' | 'crawler' | 'widow';

export const TONES = {
  spooky: {
    look: {
      wood: 0x5a3420,
      brass: 0xd9a441,
      doors: 0x8f6a3c,
      marble: [0xe8dcc0, 0x23323a],
      carCeiling: 0xc9b48c,
      wallpaper: 0x1f5a5c,
      wallpaperInk: 0xc99a45,
      carpet: 0x7a1f3a,
      carpetInk: 0xd6a552,
      hallCeiling: 0x5c5470,
      grime: 0,
      fog: 0x0d0a18,
      fogDensity: [0.022, 0.07],
      lampColor: 0xffc67a,
      lamps: [15, 5.5],
      flicker: 0.12,
      carLightColor: 0xffd9a0,
      carLight: 7,
      ambientSky: 0x9a86d8,
      ambientGround: 0x3f6b5a,
      ambient: 1.1,
      exposure: 1.15,
    },
    species: ['lanky', 'zombie', 'chomper'],
    flaws: ['head', 'grin', 'neck', 'jaw'],
    hardPace: 1,
    rooms: 0,
    breaches: 0,
    disguiseFrom: 0.3,
    lifelike: false,
    scare: { blackout: 0, gap: 0.5, shake: 0.03 },
    taken: false,
    music: 'lounge',
    note: 'Ghouls, bad manners, and a jump scare or two.',
    words: { caught: 'Something got in', fired: 'You’re fired', finished: 'Shift complete', perfect: 'Perfect shift' },
    pleas: [
      'Noooooooo!',
      'Don’t leave meeeee!',
      'But… I said “hold the door!”',
      'We made eye contact!',
      'I have a family!',
      'I was RIGHT HERE!',
      'What’s that behind me?',
      'Tell my cat I love her!',
      'I thought we were friends!',
      'There was room for one more!',
      'Please! It’s so dark out here!',
      'You’re a monster!',
      'I only wanted the lobby…',
      'It’s my birthday!',
      'Why? WHYYYYY?',
      'I’ll remember your face!',
    ],
  },
  scary: {
    look: {
      wood: 0x2c211c,
      brass: 0x6f5f41,
      doors: 0x4a453e,
      marble: [0x8d877a, 0x1b1d1e],
      carCeiling: 0x5e574b,
      wallpaper: 0x4b4f42,
      wallpaperInk: 0x2f3128,
      carpet: 0x3a1a1a,
      carpetInk: 0x57402f,
      hallCeiling: 0x35352f,
      grime: 1,
      fog: 0x030404,
      fogDensity: [0.035, 0.065],
      lampColor: 0xd9dcae,
      lamps: [13, 7],
      flicker: 1,
      carLightColor: 0xcfd2b0,
      carLight: 3.8,
      ambientSky: 0x5a6670,
      ambientGround: 0x1c1a16,
      ambient: 1.1,
      exposure: 1.25,
    },
    species: ['faceless', 'crawler', 'widow'],
    flaws: ['head', 'grin', 'neck', 'jaw', 'spin'],
    hardPace: 1.1,
    rooms: 0.15,
    breaches: 0.15,
    disguiseFrom: 0.15,
    lifelike: true,
    scare: { blackout: 0.07, gap: 0.3, shake: 0.06 },
    taken: true,
    music: 'dread',
    note: 'Genuinely frightening, with loud, sudden jump scares. Best in the dark, with headphones.',
    words: { caught: 'It got in', fired: 'You left them', finished: 'You made it out', perfect: 'Everyone made it out' },
    pleas: [
      'Nooooooo!',
      'Don’t leave me!',
      'Please. It’s right behind me.',
      'You saw it. You SAW it!',
      'Open the door. Open the door!',
      'Don’t let it take me!',
      'I can hear it breathing.',
      'Come back! COME BACK!',
      'It knows my name.',
      'Why would you do this?',
      'It looks like my sister.',
      'Not the dark. Please, not the dark.',
      'I can’t feel my hands.',
      'It’s smiling.',
      'You’re next.',
      'Tell them what you did.',
    ],
  },
} as const satisfies Record<string, Tone>;

export type ToneName = keyof typeof TONES;

/** A difficulty level, as it plays in this tone. */
export function levelFor(tone: Tone, level: LevelName): Level {
  const rules: Level = LEVELS[level];
  const { pace = level === 'hard' ? tone.hardPace : 1, surprises = 1 } = rules;
  return { ...rules, pace, rooms: tone.rooms * surprises, breaches: tone.breaches * surprises };
}

/** When the lights drop, where that happens: how often it might, how likely that is, how long for, and how bright it stays. */
const DIM = { every: 1.8, chance: 0.5, lasts: 1 / 3, to: 0.5, fade: 0.03 };
/** Brightness of everything, 0–1. Never twice within a second, to stay well clear of strobing. */
export function dimming(time: number): number {
  const slot = Math.floor(time / DIM.every);
  const roll = (salt: number) => {
    const x = Math.sin((slot % 9973) * 78.233 + salt * 37.7) * 43758.5453;
    return x - Math.floor(x);
  };
  if (roll(1) > DIM.chance) return 1;
  // Anywhere early enough to leave a second before the next slot can start.
  const into = time - slot * DIM.every - roll(2) * (DIM.every - DIM.lasts - 1);
  const edge = Math.min(into, DIM.lasts - into);
  return 1 - (1 - DIM.to) * Math.min(1, Math.max(0, edge / DIM.fade));
}

/** Brightness of one failing lamp, 0–1. Slow dips instead of strobing, and never fully dark. */
export function flicker(time: number, lamp: number, amount: number): number {
  const wander = Math.sin(time * 0.9 + lamp * 5.1) + Math.sin(time * 2.3 + lamp * 11.7) + Math.sin(time * 5.9 + lamp * 3.3) * 0.5;
  const dip = Math.min(1, Math.max(0, (wander - 0.9) / 0.7));
  return 1 - dip * 0.75 * amount;
}
