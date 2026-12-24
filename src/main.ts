import { Sound } from './audio/sound.ts';
import { floorName } from './game/floor.ts';
import { Run } from './game/run.ts';
import { PleaDeck } from './game/pleas.ts';
import { LEVELS, TUNING as T, type LevelName } from './game/tuning.ts';
import {
  loadBest,
  loadLevel,
  loadMuted,
  loadShiftLength,
  saveBest,
  saveLevel,
  saveMuted,
  saveShiftLength,
} from './settings.ts';
import { Stage } from './view/stage.ts';

const STEP = 1 / 120;
/** Ignore input briefly when a run ends, so a late press doesn't start a new one. */
const MENU_LOCK_MS = 600;
/** More than this at once can't be read in time. */
const MAX_PLEAS = 3;

const byId = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const canvas = byId<HTMLCanvasElement>('view');
const hud = byId('hud');
const floorLabel = byId('floor');
const scoreLabel = byId('score');
const strikesLabel = byId('strikes');
const message = byId('message');
const pleas = byId('pleas');
const closeButton = byId<HTMLButtonElement>('close');
const menu = byId<HTMLFormElement>('menu');
const heading = byId('heading');
const summary = byId('summary');
const levelNote = byId('level-note');
const best = byId('best');
const muteButton = byId<HTMLButtonElement>('mute');
const startButton = byId<HTMLButtonElement>('start');

const stage = new Stage(canvas);
const LEVEL_NOTES: Record<LevelName, string> = {
  easy: 'Anyone past the glowing line gets in. Monsters hang back.',
  normal: 'Anyone past the glowing line gets in. Monsters follow close behind.',
  hard: 'Monsters follow close behind, and the line is hidden. Trust your gut.',
};
const pleaDeck = new PleaDeck();
let run: Run | null = null;
let shiftLength = loadShiftLength();
let level = loadLevel();
let muted = loadMuted();
const sound = new Sound(muted);

function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

function outOf(score: number, length: number): string {
  return length === Infinity ? `${score}` : `${score} of ${length}`;
}

/** What the current menu selection means, and the best score for it. */
function showChoice(): void {
  levelNote.textContent = LEVEL_NOTES[level];
  const score = loadBest(level, shiftLength);
  best.textContent = score > 0 ? `Best: ${outOf(score, shiftLength)} clean floors` : '';
}

function start(): void {
  if (startButton.disabled || !menu.checkVisibility()) return;
  sound.unlock();
  run = new Run(shiftLength, LEVELS[level]);
  startButton.blur();
  menu.hidden = true;
  hud.hidden = false;
  closeButton.hidden = false;
}

function finish(ended: Run): void {
  const { score, ending, floor } = ended;
  const record = score > loadBest(level, shiftLength);
  if (record) saveBest(level, shiftLength, score);

  const perfect = ending === 'finished' && score === shiftLength;
  heading.textContent = {
    caught: 'Something got in',
    fired: 'You’re fired',
    finished: perfect ? 'Perfect shift' : 'Shift complete',
  }[ending!];
  const result = `${outOf(score, shiftLength)} clean floors.`;
  summary.textContent = [
    ending === 'finished' ? result : `You made it down to ${floorName(floor.number, shiftLength).toLowerCase()}. ${result}`,
    record ? 'New best!' : '',
  ].join(' ').trim();
  startButton.textContent = 'Work another shift';
  showChoice();

  hud.hidden = true;
  closeButton.hidden = true;
  menu.hidden = false;
  startButton.disabled = true;
  setTimeout(() => {
    startButton.disabled = false;
  }, MENU_LOCK_MS);
}

/** People shut out make their feelings known through the closing doors. */
function updatePleas(current: Run): void {
  const { phase, leftBehind } = current;
  const pleading = (phase === 'closing' || phase === 'closed') && leftBehind > 0;
  if (pleading === pleas.hasChildNodes()) return;
  const lines = Array.from({ length: pleading ? Math.min(leftBehind, MAX_PLEAS) : 0 }, () => pleaDeck.draw());
  pleas.replaceChildren(
    ...lines.map((text) => {
      const line = document.createElement('p');
      line.textContent = text;
      return line;
    }),
  );
  sound.plead(lines);
}

function updateHud(current: Run): void {
  const { phase, floor, leftBehind } = current;
  setText(floorLabel, floorName(floor.number, shiftLength));
  setText(scoreLabel, `Clean: ${current.score}`);
  setText(strikesLabel, '✕'.repeat(current.strikes) + '·'.repeat(T.maxStrikes - current.strikes));
  strikesLabel.ariaLabel = `${current.strikes} of ${T.maxStrikes} strikes`;
  closeButton.classList.toggle('ready', phase === 'open');
  closeButton.classList.toggle('pressed', phase === 'closing');
  setText(
    message,
    phase === 'closed' && leftBehind > 0
      ? `Strike! You left ${leftBehind === 1 ? 'someone' : `${leftBehind} people`} behind.`
      : '',
  );
}

const pressClose = () => run?.pressClose();

// Press on contact, not release: timing is the whole game.
for (const target of [canvas, closeButton] as HTMLElement[]) {
  target.addEventListener('pointerdown', (e) => {
    if (e.button === 0) pressClose();
  });
}
// Reaches keyboard and assistive-technology activation; harmless after a pointerdown.
closeButton.addEventListener('click', pressClose);

function showMuted(): void {
  muteButton.textContent = muted ? 'Sound off' : 'Sound on';
  muteButton.ariaPressed = String(muted);
}

function toggleMute(): void {
  muted = !muted;
  sound.setMuted(muted);
  saveMuted(muted);
  showMuted();
}

muteButton.addEventListener('click', () => {
  toggleMute();
  muteButton.blur();
});
document.addEventListener('visibilitychange', () => sound.setPaused(document.hidden));

addEventListener('keydown', (e) => {
  if (e.code === 'KeyM' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) toggleMute();
  if (e.code !== 'Space') return;
  e.preventDefault();
  if (e.repeat) return;
  if (menu.hidden) pressClose();
  else start();
});

menu.addEventListener('submit', (e) => {
  e.preventDefault();
  start();
});
menu.addEventListener('change', () => {
  const choices = new FormData(menu);
  shiftLength = Number(choices.get('length'));
  level = choices.get('level') as LevelName;
  saveShiftLength(shiftLength);
  saveLevel(level);
  showChoice();
});

for (const value of [shiftLength, level]) {
  menu.querySelector<HTMLInputElement>(`input[value="${value}"]`)!.checked = true;
}
showChoice();
showMuted();

let last = performance.now();
let owed = 0;
function frame(now: number): void {
  // After a stall or a hidden tab, carry on from where we were instead of catching up.
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;

  if (run && run.phase !== 'over') {
    for (owed += dt; owed >= STEP; owed -= STEP) run.update(STEP);
    updateHud(run);
    updatePleas(run);
    if (run.ending && (run.phase as string) === 'over') finish(run);
  }
  sound.update(run);
  stage.render(run, now / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Lets browser checks see the current run during development.
if (import.meta.env.DEV) Object.assign(window, { currentRun: () => run, sound });
