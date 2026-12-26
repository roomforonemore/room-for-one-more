/**
 * For trying out one monster: add ?only=jaw to the address and every floor has that monster and no other.
 * Takes any flaw or species name from cast.ts and tones.ts. Does nothing without it.
 * And ?only=room is for the ones who come out of a room: people or monsters, on every floor.
 */
export const only: string | null = new URLSearchParams(globalThis.location?.search ?? '').get('only');
