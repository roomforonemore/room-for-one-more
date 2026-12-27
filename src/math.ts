/** Small helpers shared by everything that moves or varies. */

export const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

/** Eases from 0 to 1, starting and ending gently. */
export const ease = (t: number) => t * t * (3 - 2 * t);

/** Repeatable noise, 0–1: the same seed always gives the same value. */
export function noise(seed: number): number {
  const x = Math.sin(seed * 127.1 + 11.3) * 43758.5453;
  return x - Math.floor(x);
}
