/** Joke voices that ship with macOS, which would drown the joke we're making. */
const NOVELTY = /albert|bad news|bahh|bells|boing|bubbles|cellos|fred|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox/i;

/** Speaks a plea with the browser's own voices. Silent where there are none. */
export function speak(line: string, grim: boolean): void {
  if (!('speechSynthesis' in window)) return;
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en') && !NOVELTY.test(v.name));
  // Long runs of a letter get spelled out by some voices.
  const said = new SpeechSynthesisUtterance(line.replace(/([a-z])\1{2,}/gi, '$1$1'));
  said.lang = 'en-US';
  const voice = voices[Math.floor(Math.random() * voices.length)];
  if (voice) said.voice = voice;
  said.pitch = grim ? 0.8 + Math.random() * 0.5 : 1.2 + Math.random() * 0.7;
  said.rate = grim ? 1.25 : 1.1;
  said.volume = 0.8;
  speechSynthesis.cancel();
  speechSynthesis.speak(said);
}

export function hush(): void {
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}
