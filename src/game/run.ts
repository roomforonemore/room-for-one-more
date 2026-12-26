import { distanceAt, generateFloor, type Floor, type Rng, type Walker } from './floor.ts';
import { TUNING as T, type Level } from './tuning.ts';

export type Phase =
  | 'riding'
  | 'opening'
  | 'open'
  | 'closing'
  | 'closed'
  | 'intruded'
  | 'caught'
  | 'over';

export type Ending = 'caught' | 'fired' | 'finished';

/** One playthrough. Knows nothing about rendering: call `update` and read the fields. */
export class Run {
  phase: Phase = 'riding';
  /** Time since the current phase began. */
  phaseTime = 0;
  /** Time since the doors were fully open; negative while they are opening. */
  clock: number = -T.openTime;
  floor: Floor;
  score = 0;
  strikes = 0;
  /** When the button was pressed: anyone crossing the line later is shut out. Infinite until then. */
  cutoff = Infinity;
  ending: Ending | null = null;
  caughtBy: Walker | null = null;

  readonly shiftLength: number;
  readonly level: Level;
  private readonly rng: Rng;
  private floorDone = false;

  /** `shiftLength` is the number of floors to work; Infinity never ends. */
  constructor(shiftLength: number, level: Level, rng: Rng = Math.random) {
    this.shiftLength = shiftLength;
    this.level = level;
    this.rng = rng;
    this.floor = generateFloor(1, shiftLength, level, rng);
  }

  /** How many strikes end the shift. */
  get maxStrikes(): number {
    return this.level.strikes ?? T.maxStrikes;
  }

  /** The game's only control. Returns whether the press did anything. */
  pressClose(): boolean {
    // Too late to keep out a monster that's past the line, but the doors still work.
    if (this.phase === 'intruded' && this.cutoff === Infinity) {
      this.cutoff = this.clock;
      return true;
    }
    if (this.phase !== 'open') return false;
    this.cutoff = this.clock;
    this.enter('closing');
    return true;
  }

  /** 0 = shut, 1 = fully open. */
  get doorOpen(): number {
    switch (this.phase) {
      case 'opening':
        return Math.min(1, this.phaseTime / T.openTime);
      case 'open':
        return 1;
      case 'closing':
      case 'intruded':
      case 'caught':
        return this.openness;
      case 'over':
        return this.ending === 'caught' ? this.openness : 0;
      default:
        return 0;
    }
  }

  /** How open the doors are, going by when the button was pressed. */
  private get openness(): number {
    return Math.min(1, Math.max(0, 1 - (this.clock - this.cutoff) / T.closeTime));
  }

  /** People shut out on this floor: 0 until the button is pressed. */
  get leftBehind(): number {
    if (this.clock <= this.cutoff) return 0;
    return this.floor.walkers.filter((w) => w.kind === 'person' && w.arriveAt > this.cutoff && !this.stayedIn(w)).length;
  }

  /** The elevator was shut before they came out of their room, so they never do. */
  stayedIn(w: Walker): boolean {
    return w.entrance?.by === 'room' && this.cutoff < w.entrance.outAt;
  }

  /** Not in the hallway yet, if they ever will be. */
  isHidden(w: Walker, clock = this.clock): boolean {
    return w.entrance !== undefined && (clock < w.entrance.outAt || this.stayedIn(w));
  }

  /** Meters from the line for anyone on foot in the hallway; negative past it. Decides nothing, only what's seen and heard. */
  distanceTo(w: Walker): number {
    // Nobody can run for it until they're out of the door.
    const from = Math.max(this.cutoff, w.entrance?.clearAt ?? 0);
    const rushing = w.kind === 'person' && w.arriveAt > this.cutoff ? Math.max(0, this.clock - from) : 0;
    return distanceAt(w, this.clock) - rushing * T.rushSpeed;
  }

  /** Whether a monster goes for the doors once the button is pressed: if this floor's do, and it's near enough to make it. */
  willPound(w: Walker): boolean {
    if (w.entrance && this.cutoff < w.entrance.clearAt) return false;
    return this.floor.pounding && w.kind === 'monster' && distanceAt(w, this.cutoff) < T.chargeRange;
  }

  /** Past the line in time, so in the car or hurrying into it. */
  isAboard(w: Walker): boolean {
    return w.arriveAt <= this.clock && w.arriveAt <= this.cutoff;
  }

  /** Call with small steps (the game uses 1/120 s). */
  update(dt: number): void {
    if (this.phase === 'over') return;
    this.phaseTime += dt;
    if (this.phase !== 'riding') this.clock += dt;

    switch (this.phase) {
      case 'riding':
        // Passengers get off mid-ride, while the view has the lights out.
        if (this.floorDone && this.phaseTime >= T.rideTime / 2) this.nextFloor();
        if (this.phaseTime >= T.rideTime) {
          this.clock = -T.openTime;
          this.enter('opening');
        }
        break;
      case 'opening':
        if (this.phaseTime >= T.openTime) {
          this.clock = 0;
          this.enter('open');
        }
        break;
      case 'open': {
        const intruder = this.floor.walkers.find((w) => w.kind === 'monster' && this.isAboard(w));
        if (intruder) {
          this.caughtBy = intruder;
          this.enter('intruded');
        }
        break;
      }
      case 'intruded':
        if (this.phaseTime >= T.intrudeTime) {
          this.ending = 'caught';
          this.enter('caught');
        }
        break;
      case 'closing':
        if (this.phaseTime >= T.closeTime) this.settleFloor();
        break;
      case 'closed':
        if (this.phaseTime >= this.pause) {
          if (this.strikes >= this.maxStrikes) {
            this.ending = 'fired';
            this.enter('over');
          } else if (this.floor.number >= this.shiftLength) {
            this.ending = 'finished';
            this.enter('over');
          } else {
            this.enter('riding');
          }
        }
        break;
      case 'caught':
        if (this.phaseTime >= T.caughtTime) this.enter('over');
        break;
    }
  }

  /** How long the car waits after the doors shut. */
  private get pause(): number {
    if (this.leftBehind > 0) return T.strikePause;
    return this.floor.walkers.some((w) => this.willPound(w)) ? T.closeCall : T.cleanPause;
  }

  private nextFloor(): void {
    this.floorDone = false;
    this.floor = generateFloor(this.floor.number + 1, this.shiftLength, this.level, this.rng);
    this.clock = -T.openTime;
    this.cutoff = Infinity;
  }

  private settleFloor(): void {
    this.floorDone = true;
    if (this.leftBehind > 0) this.strikes++;
    else this.score++;
    this.enter('closed');
  }

  private enter(phase: Phase): void {
    this.phase = phase;
    this.phaseTime = 0;
  }
}
