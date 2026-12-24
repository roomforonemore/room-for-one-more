/**
 * The elevator's one tape: a slow lounge number over a bass line that keeps sinking and never gets home.
 * MIDI notes in eighths, 0 is a rest.
 */
export const MELODY = [
  76, 0, 0, 0, 72, 0, 71, 0,
  72, 0, 0, 0, 0, 0, 69, 0,
  72, 0, 71, 0, 67, 0, 0, 0,
  69, 0, 0, 0, 0, 0, 0, 0,
  72, 0, 0, 0, 69, 0, 68, 0,
  70, 0, 0, 0, 65, 0, 0, 0,
  68, 0, 0, 0, 0, 0, 65, 0,
  64, 0, 0, 0, 63, 0, 0, 0,
];

/** One chord per bar, bass note first. */
export const CHORDS = [
  [45, 57, 60, 64],
  [44, 57, 60, 64],
  [43, 57, 60, 64],
  [42, 57, 60, 64],
  [41, 57, 60, 65],
  [46, 58, 62, 65],
  [40, 56, 62, 65],
  [45, 57, 60, 63],
];

export const STEPS_PER_BAR = 8;

export const frequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
