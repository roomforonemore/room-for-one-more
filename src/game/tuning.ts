/** What the player picks on the menu. */
export interface Level {
  /** Whether the line on the hallway floor is visible. It decides who gets in either way. */
  showLine: boolean;
  /** Time between the last person and the first monster: starts wide, shrinks to the minimum by the end. */
  gapStart: number;
  gapMin: number;
  /** How fast everyone walks, where 1 is normal. Faster walking also closes the gaps between them. */
  pace?: number;
  /** How often a floor starts out empty, until someone comes out of a room. */
  rooms?: number;
  /** How often a monster breaks through the ceiling or the floor. */
  breaches?: number;
  /** Multiplies how often this tone has those two. */
  surprises?: number;
  /** How many strikes end the shift, if not the usual number. */
  strikes?: number;
  /** Seconds the doors can stay open after the last person, and with nobody waiting, if not the usual. */
  dawdleTime?: number;
  emptyDawdleTime?: number;
  /** How likely a monster in line is to be dressed as a guest, on every floor. Otherwise it builds up over the shift. */
  disguised?: number;
  /** Now and then the lights drop to half for a moment. */
  dims?: boolean;
}

export const LEVELS = {
  easy: { showLine: true, gapStart: 1.7, gapMin: 0.7 },
  normal: { showLine: true, gapStart: 1.5, gapMin: 0.4 },
  hard: { showLine: false, gapStart: 1.5, gapMin: 0.4 },
  // The faster pace brings the gaps down to 0.6 and 0.3.
  impossible: {
    showLine: false,
    gapStart: 0.72,
    gapMin: 0.36,
    pace: 1.2,
    surprises: 5 / 3,
    strikes: 1,
    dawdleTime: 1.5,
    emptyDawdleTime: 2.4,
    disguised: 0.95,
    dims: true,
  },
} as const satisfies Record<string, Level>;

export type LevelName = keyof typeof LEVELS;

/** Every other number that affects how the game plays. Times in seconds, distances in meters. */
export const TUNING = {
  rideTime: 2.0,
  openTime: 0.7,
  closeTime: 1.0,
  /** The line on the hallway floor, in meters from the doors. Whoever is past it at the press gets in. */
  lineDistance: 1.6,
  /** How long people take to hurry from the line through the doors. Must be well under closeTime. */
  boardTime: 0.65,
  /** Extra speed for people who see the doors closing on them. Too late to help, but they try. */
  rushSpeed: 4,
  cleanPause: 0.5,
  /** Longer when a monster is right behind the doors, to let it have its say. */
  closeCall: 1.1,
  /** How often the monsters on a floor go for the doors at all. Otherwise they walk up and stare. */
  poundChance: 0.33,
  /** How near the line a monster has to be at the press to reach the doors. Meters. */
  chargeRange: 6,
  /** Long enough to read what the people left behind have to say. */
  strikePause: 2.0,
  /** From a monster crossing the line to the jump scare, whether or not the doors are closing. It speeds up all the way. */
  intrudeTime: 0.45,
  caughtTime: 1.1,
  maxStrikes: 3,

  /** How often a monster follows the two people on the first floor. */
  firstMonsterChance: 0.5,
  /** Least and most time between those two people. Wider than on any other floor. */
  firstSpacing: [1.6, 2.2],

  /** How far past the line someone can turn up partway down the hallway, in meters. Both are level with a pair of doors. */
  entrances: [4.15, 6.65],
  /** Earliest and latest that a room's door starts to open. */
  roomOpens: [0.2, 1],
  roomDoorTime: 0.7,
  /** From a room's door starting to open to someone coming through it. Shut the elevator before that, and they stay in. */
  roomPause: 0.55,
  /** From coming through the door to being on their way down the hallway. */
  stepOutTime: 0.9,

  /** From a monster breaking through the ceiling or the floor to it setting off at a run. */
  breachTime: 0.75,
  /** However fast the pace, it runs no faster than this, so it's in sight for at least 1.5 seconds. Meters per second. */
  breachSpeed: 5.5,
  /** The least room between a monster that breaks in and the people ahead of it, or the monsters behind it. Meters. */
  breachRoom: 1.2,

  /** Endless shifts only: floors for the difficulty to cover about 63% of its range. */
  endlessRamp: 12,

  /** The least time the player gets between the doors opening and the last safe press. */
  minReaction: 1.2,
  /** How long the doors can stay open after the last person before something comes. */
  dawdleTime: 2.6,
  /** The same, for a floor where nobody is waiting. */
  emptyDawdleTime: 3.6,

  /** The one that comes if you dawdle sprints, so it's only in sight for the last couple of seconds. */
  lurkerSpeed: 10,

  /** Nobody in line can start farther from the line than this. */
  hallLength: 22,
  /** Least distance between two figures when they first appear. */
  minSpacing: 0.9,
} as const;
