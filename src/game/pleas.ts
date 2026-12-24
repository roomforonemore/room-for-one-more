import type { Rng } from './floor.ts';

/** Deals lines in random order, using every one before any repeats. */
export class PleaDeck {
  private left: string[] = [];
  private readonly lines: readonly string[];
  private readonly rng: Rng;

  constructor(lines: readonly string[], rng: Rng = Math.random) {
    this.lines = lines;
    this.rng = rng;
  }

  draw(): string {
    if (this.left.length === 0) this.left = [...this.lines];
    return this.left.splice(Math.floor(this.rng() * this.left.length), 1)[0]!;
  }
}
