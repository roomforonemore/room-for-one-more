import type { Rng } from './floor.ts';

/** What people say when the doors shut in their faces. Keep them short: there's about two seconds to read. */
export const PLEAS = [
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
];

/** Deals lines in random order, using every one before any repeats. */
export class PleaDeck {
  private left: string[] = [];
  private readonly rng: Rng;

  constructor(rng: Rng = Math.random) {
    this.rng = rng;
  }

  draw(): string {
    if (this.left.length === 0) this.left = [...PLEAS];
    return this.left.splice(Math.floor(this.rng() * this.left.length), 1)[0]!;
  }
}
