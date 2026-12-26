import type { Walker } from '../game/floor.ts';
import type { Phase, Run } from '../game/run.ts';
import { TUNING as T } from '../game/tuning.ts';
import { TAKEN_AT, TONES, type Tone, type ToneName } from '../tones.ts';
import { bursting } from '../view/breach.ts';
import { roomDoor } from '../view/doorway.ts';
import { blows, isHeadbutt, shutOut } from '../view/shutout.ts';
import { footfalls, threat, walkingDistance } from './cues.ts';
import { CHORDS, frequency, MELODY, STEPS_PER_BAR } from './tune.ts';
import { hush, speak } from './voice.ts';

interface Note {
  freq: number;
  length: number;
  gain: number;
  type?: OscillatorType;
  at?: number;
  attack?: number;
  /** Slide to this frequency by the end. */
  to?: number;
  out?: AudioNode;
  /** Follows the tape speed, so it bends when the music sours. */
  warped?: boolean;
}

interface Hiss {
  length: number;
  gain: number;
  freq: number;
  to?: number;
  filter?: BiquadFilterType;
  q?: number;
  at?: number;
  attack?: number;
  out?: AudioNode;
}

/** How far ahead music is scheduled, in seconds. Covers a slow frame or two. */
const LOOKAHEAD = 0.2;

/** Everything you hear, synthesized. Call `unlock` from a click or key press, then `update` every frame. */
export class Sound {
  private mix: Mix | null = null;
  private muted: boolean;
  private tone: Tone = TONES.spooky;

  constructor(muted: boolean) {
    this.muted = muted;
  }

  /** Browsers only allow sound to start from a click, tap, or key press. */
  unlock(): void {
    this.mix ??= new Mix(this.muted, this.tone);
    void this.mix.ctx.resume();
  }

  /** Call between runs. */
  setTone(tone: ToneName): void {
    this.tone = TONES[tone];
    this.mix?.setTone(this.tone);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.mix?.setMuted(muted);
    if (muted) hush();
  }

  /** For when the tab is hidden, which also stops the game. */
  setPaused(paused: boolean): void {
    if (paused) hush();
    void (paused ? this.mix?.ctx.suspend() : this.mix?.ctx.resume());
  }

  update(run: Run | null): void {
    if (run) this.mix?.update(run);
  }

  /** One of them gets words. The rest just wail, or nobody could make anything out. */
  plead(lines: string[]): void {
    if (!this.mix || lines.length === 0) return;
    if (!this.muted) speak(lines[0]!, this.tone.lifelike);
    lines.forEach((_, i) => this.mix!.wail(i * 0.3));
  }

  /** The final output, for development checks. */
  get output(): AudioNode | undefined {
    return this.mix?.master;
  }
}

class Mix {
  readonly ctx = new AudioContext();
  readonly master = this.ctx.createGain();
  /** The old speaker in the car ceiling: dull and warm, with a little room around it. */
  private readonly music = this.ctx.createGain();
  private readonly car = this.ctx.createGain();
  /** Everything beyond the doors: echoing, and muffled when they're shut. */
  private readonly hall = this.ctx.createGain();
  private readonly muffle = this.ctx.createBiquadFilter();
  private readonly noise: AudioBuffer;
  /** Pitch bend in cents, shared by every note of the music. */
  private readonly warp = this.ctx.createConstantSource();
  private readonly wobble = this.ctx.createGain();
  private readonly dread = this.ctx.createGain();
  private readonly motor = this.ctx.createGain();

  private run: Run | null = null;
  private phase: Phase | null = null;
  private steps = new Map<Walker, number>();
  private growled = new Set<Walker>();
  private nextCreak = 0;
  private step = 0;
  private mood: Tone;
  private nextBeatAt = 0;
  private nextBreathAt = 0;
  private taken = false;
  /** Whether the doors have been heard shutting on a monster that's already in. */
  private trapped = false;
  /** Whether someone has been heard coming into the hallway partway down it. */
  private entranceHeard = false;
  /** Blows on the doors heard so far, by whoever is landing them. */
  private struck = new Map<Walker, number>();
  /** Air moving through the hallway, in tones that have no music to fill the quiet. */
  private readonly wind = this.ctx.createGain();
  private nextStepAt = 0;

  constructor(muted: boolean, tone: Tone) {
    this.mood = tone;
    const { ctx } = this;
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.connect(this.master).connect(ctx.destination);
    this.master.gain.value = muted ? 0 : 0.8;

    const speaker = ctx.createBiquadFilter();
    speaker.type = 'lowpass';
    speaker.frequency.value = 1300;
    speaker.Q.value = 0.3;
    this.music.gain.value = 0;
    this.music.connect(speaker).connect(limiter);
    this.car.connect(limiter);

    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 500;
    const echo = ctx.createConvolver();
    echo.buffer = this.hallEcho();
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    this.hall.connect(this.muffle).connect(limiter);
    const musicEcho = ctx.createGain();
    musicEcho.gain.value = 0.3;
    speaker.connect(musicEcho).connect(echo);
    this.muffle.connect(echo).connect(wet).connect(limiter);

    this.warp.offset.value = 0;
    this.warp.start();
    const flutter = ctx.createOscillator();
    flutter.frequency.value = 0.9;
    this.wobble.gain.value = 4;
    flutter.connect(this.wobble).connect(this.warp.offset);
    flutter.start();

    // Two low notes a semitone apart, which grind against each other.
    this.dread.gain.value = 0;
    this.dread.connect(limiter);
    for (const midi of [38, 39, 45]) this.drone(frequency(midi), 'sawtooth', 260, this.dread);
    this.wind.gain.value = 0;
    this.wind.connect(this.hall);
    const air = ctx.createBufferSource();
    air.buffer = this.noise;
    air.loop = true;
    const howl = ctx.createBiquadFilter();
    howl.type = 'bandpass';
    howl.frequency.value = 340;
    howl.Q.value = 2.5;
    const gusts = ctx.createOscillator();
    gusts.frequency.value = 0.11;
    const swell = ctx.createGain();
    swell.gain.value = 160;
    gusts.connect(swell).connect(howl.frequency);
    air.connect(howl).connect(this.wind);
    air.start();
    gusts.start();
    this.motor.gain.value = 0;
    this.motor.connect(limiter);
    this.drone(52, 'triangle', 200, this.motor);
    this.drone(78.5, 'sine', 200, this.motor);
  }

  setTone(tone: Tone): void {
    if (tone === this.mood) return;
    this.mood = tone;
    this.run = null;
    // No run means no updates, so fade out whatever was playing.
    for (const level of [this.music, this.dread, this.motor, this.wind]) this.ease(level.gain, 0, 0.2);
  }

  setMuted(muted: boolean): void {
    this.master.gain.setTargetAtTime(muted ? 0 : 0.8, this.ctx.currentTime, 0.02);
  }

  update(run: Run): void {
    if (this.ctx.state !== 'running') return;
    if (run !== this.run) {
      this.run = run;
      this.phase = null;
      this.trapped = false;
      this.step = 0;
    }
    if (run.phase !== this.phase) {
      this.phase = run.phase;
      this.onPhase(run);
    }

    const near = threat(run);
    const caught = run.ending === 'caught';
    const listening = run.phase === 'open' || run.phase === 'intruded' || run.phase === 'closing';
    const dreadful = this.mood.music === 'dread';
    this.ease(this.music.gain, caught ? 0 : listening ? 0.55 : 0.8, caught ? 0.02 : 0.3);
    this.ease(this.warp.offset, -40 * run.floor.darkness - 220 * near ** 2, 0.15);
    this.ease(this.wobble.gain, 4 + 14 * run.floor.darkness + 45 * near, 0.15);
    // With no tune to sour, the drone is always there, and it swells.
    const drone = dreadful ? 0.035 + 0.13 * near ** 2 : 0.11 * near ** 1.5;
    this.ease(this.dread.gain, caught ? 0 : drone, caught ? 0.01 : 0.1);
    this.ease(this.wind.gain, dreadful && !caught ? 0.5 : 0, caught ? 0.01 : 0.4);
    this.ease(this.motor.gain, run.phase === 'riding' ? 0.05 : 0, 0.2);
    this.ease(this.muffle.frequency, 450 * 25 ** run.doorOpen, 0.03);

    if (!caught) {
      this.playMusic(run.floor.darkness);
      if (dreadful) this.playNerves(near, run.phase);
    }
    if (this.mood.taken && !this.taken && run.phase === 'closed' && run.leftBehind > 0 && run.phaseTime > TAKEN_AT) {
      this.taken = true;
      this.take();
    }
    if (run.phase === 'intruded' && run.cutoff !== Infinity && !this.trapped) {
      this.trapped = true;
      this.shutting();
      this.thunk(T.closeTime);
    }
    const guest = run.floor.walkers.find((w) => w.entrance);
    if (guest && !this.entranceHeard && run.phase !== 'riding') {
      const { away, outAt } = guest.entrance!;
      const breaksIn = bursting(guest, run.clock) !== null;
      if (breaksIn ? run.clock >= outAt : roomDoor(guest, run.clock, run.cutoff) > 0) {
        this.entranceHeard = true;
        const out = this.beside(guest, away);
        if (breaksIn) this.crash(out);
        else this.unlatch(out);
      }
    }
    this.playWalkers(run);
    this.playBlows(run);
    if (run.phase === 'riding' && this.ctx.currentTime > this.nextCreak) {
      this.creak();
      this.nextCreak = this.ctx.currentTime + 0.7 + Math.random() * 2.5;
    }
  }

  private onPhase(run: Run): void {
    switch (run.phase) {
      case 'riding':
        this.taken = false;
        this.entranceHeard = false;
        this.struck.clear();
        this.steps.clear();
        this.growled.clear();
        break;
      case 'opening':
        hush();
        for (const [i, midi] of [88, 84].entries()) this.bell(frequency(midi), i * 0.22);
        this.rumble(T.openTime);
        break;
      case 'closing':
        this.shutting();
        break;
      case 'closed':
        this.thunk();
        if (run.leftBehind > 0) {
          for (const freq of [98, 104]) this.tone({ freq, length: 0.45, gain: 0.16, type: 'square', at: 0.1 });
        } else {
          this.bell(frequency(81), 0.12, 0.09);
        }
        break;
      case 'caught':
        hush();
        this.sting(this.mood.scare.blackout);
        break;
      case 'over':
        if (run.ending === 'fired') {
          [57, 56, 55, 54].forEach((midi, i) => {
            const last = i === 3;
            this.tone({
              freq: frequency(midi),
              to: last ? frequency(midi - 1) : undefined,
              length: last ? 1.3 : 0.38,
              gain: 0.2,
              type: 'sawtooth',
              at: i * 0.4,
              attack: 0.04,
              out: this.music,
            });
          });
        } else if (run.ending === 'finished' && this.mood.lifelike) {
          this.bell(frequency(57), 0.2, 0.25);
        } else if (run.ending === 'finished') {
          [69, 73, 76, 81].forEach((midi, i) => this.bell(frequency(midi), i * 0.13));
        }
        break;
    }
  }

  private playMusic(darkness: number): void {
    const now = this.ctx.currentTime;
    // After a pause, pick up from here instead of rushing to catch up.
    if (this.nextStepAt < now) this.nextStepAt = now + 0.05;
    const dreadful = this.mood.music === 'dread';
    const length = dreadful ? 1.05 : 30 / (72 - 20 * darkness);
    while (this.nextStepAt < now + LOOKAHEAD) {
      if (dreadful) this.dreadStep(this.step, this.nextStepAt - now);
      else this.musicStep(this.step, this.nextStepAt - now, length);
      this.step = (this.step + 1) % MELODY.length;
      this.nextStepAt += length;
    }
  }

  private musicStep(step: number, at: number, length: number): void {
    const out = this.music;
    const beat = step % STEPS_PER_BAR;
    const [bass, ...chord] = CHORDS[Math.floor(step / STEPS_PER_BAR)]!;
    const note = MELODY[step]!;

    if (note) {
      const freq = frequency(note);
      this.tone({ freq, length: 2.6, gain: 0.26, at, out, attack: 0.02, warped: true });
      this.tone({ freq: freq * 2, length: 0.9, gain: 0.04, at, out, attack: 0.02, warped: true });
    }
    if (beat === 0 || beat === 5) {
      this.tone({ freq: frequency(bass!), length: length * 4, gain: beat === 0 ? 0.4 : 0.22, type: 'triangle', at, out, attack: 0.02, warped: true });
    }
    if (beat === 0) {
      for (const midi of chord) {
        this.tone({ freq: frequency(midi), length: length * 8.5, gain: 0.1, type: 'triangle', at, out, attack: 0.35, warped: true });
      }
    }
    // A brushed cymbal, barely there.
    if (beat === 2 || beat === 6) this.hiss({ length: 0.3, gain: 0.05, freq: 1500, at, out, attack: 0.06 });
  }

  /** The same tune, as if from a music box several floors away with half its teeth gone. */
  private dreadStep(step: number, at: number): void {
    const note = MELODY[step]!;
    if (note && step % 3 !== 1) {
      const freq = frequency(note + 12);
      this.tone({ freq, length: 3, gain: 0.07, at, out: this.hall, warped: true });
      this.tone({ freq: freq * 2.01, length: 1, gain: 0.02, at, out: this.hall, warped: true });
    }
    if (step % 16 === 5) {
      // Something large, settling.
      this.tone({ freq: 46, to: 33, length: 4, gain: 0.35, at, attack: 1.2 });
    }
  }

  /** Your own heart, and someone else's breath. */
  private playNerves(near: number, phase: Phase): void {
    const now = this.ctx.currentTime;
    if (near > 0.05 && now > this.nextBeatAt) {
      const gain = 0.25 + 0.5 * near;
      this.tone({ freq: 62, to: 38, length: 0.16, gain, attack: 0.012 });
      this.tone({ freq: 54, to: 34, length: 0.18, gain: gain * 0.7, at: 0.2, attack: 0.012 });
      this.nextBeatAt = now + 0.95 - 0.45 * near;
    }
    if (now > this.nextBreathAt) {
      // In the car with you, now and then, when the doors are shut.
      if (phase === 'riding' && Math.random() < 0.35) this.breathe(0.3, this.car);
      else if (near > 0.35) this.breathe(0.7 * near, this.hall);
      this.nextBreathAt = now + 1.7;
    }
  }

  private breathe(gain: number, out: AudioNode): void {
    this.hiss({ length: 0.75, gain: gain * 0.7, freq: 700, to: 1500, q: 3, attack: 0.45, out });
    this.hiss({ length: 0.9, gain, freq: 1100, to: 420, q: 3, at: 0.8, attack: 0.15, out });
  }

  /** The people you left, dragged away from the glass. */
  private take(): void {
    hush();
    this.tone({ freq: 90, to: 32, length: 0.4, gain: 0.9, out: this.hall });
    this.tone({ freq: 720, to: 260, length: 0.5, gain: 0.3, type: 'sawtooth', attack: 0.02, out: this.hall });
    this.hiss({ length: 0.7, gain: 0.9, freq: 900, to: 200, attack: 0.02, out: this.hall });
    this.growl(0.7, this.hall);
  }

  private playWalkers(run: Run): void {
    for (const w of run.floor.walkers) {
      const distance = run.phase === 'riding' ? null : walkingDistance(run, w);
      if (distance === null) continue;
      const strange = w.kind === 'monster' ? 1 - run.floor.disguise * 0.75 : 0;

      const count = footfalls(distance, w.look);
      const last = this.steps.get(w);
      this.steps.set(w, count);
      if (last !== undefined && count !== last) this.footstep(distance, w, strange);

      if (w.kind === 'monster' && distance < 6 && !this.growled.has(w)) {
        this.growled.add(w);
        this.growl(0.25 + 0.3 * strange, this.beside(w, distance));
      }
    }
  }

  /** The button, and the doors starting to move. */
  private shutting(): void {
    this.hiss({ length: 0.03, gain: 0.5, freq: 2500 });
    this.rumble(T.closeTime);
  }

  private thunk(at = 0): void {
    this.tone({ freq: 95, to: 45, length: 0.25, gain: 0.7, at });
    this.hiss({ length: 0.12, gain: 0.35, freq: 500, at });
  }

  private playBlows(run: Run): void {
    // The car is pulling away.
    if (run.cutoff === Infinity || run.phase === 'riding') return;
    for (const w of run.floor.walkers) {
      if (w.kind !== 'monster' || run.isAboard(w)) continue;
      const { hit, x } = shutOut(run, w, this.mood.taken);
      if (hit === null) continue;
      const count = blows(hit);
      const heard = this.struck.get(w) ?? 0;
      if (count <= heard) continue;
      this.struck.set(w, count);
      this.blow(heard === 0 ? 1 : 0.6 + Math.random() * 0.25, x, isHeadbutt(count));
      if (heard === 0) this.growl(0.7, this.beside(w, 0));
    }
  }

  /** A body or a fist against metal doors, from the inside. A head is duller, with a crack in it. */
  private blow(force: number, x: number, head: boolean): void {
    const out = this.ctx.createStereoPanner();
    out.pan.value = x;
    out.connect(this.car);
    this.tone({ freq: head ? 88 : 120, to: head ? 34 : 42, length: head ? 0.4 : 0.3, gain: 0.75 * force, attack: 0.002, out });
    if (head) {
      this.hiss({ length: 0.03, gain: 0.8 * force, freq: 1500, q: 1.5, out });
      this.tone({ freq: 410, to: 180, length: 0.05, gain: 0.3 * force, type: 'triangle', out });
    }
    this.tone({ freq: 236, to: 190, length: 0.16, gain: 0.2 * force, type: 'triangle', out });
    this.hiss({ length: 0.09, gain: 0.5 * force, freq: 700, out });
    // The panes and the track, rattling after it.
    for (const [at, freq] of [[0.03, 2900], [0.075, 2500], [0.13, 3200]] as const) {
      this.hiss({ length: 0.05, gain: 0.14 * force, freq, q: 5, at, out });
    }
  }

  private footstep(distance: number, w: Walker, strange: number): void {
    const loudness = 1 / (1 + distance * 0.25);
    const out = this.beside(w, distance);
    this.tone({ freq: 130 - 60 * strange + w.look * 30, to: 50, length: 0.09 + 0.08 * strange, gain: (0.35 + 0.4 * strange) * loudness, out });
    this.hiss({ length: 0.04, gain: 0.3 * loudness, freq: 1300 + w.look * 1200, out });
    // Something drags.
    if (strange > 0) this.hiss({ length: 0.22, gain: 0.3 * strange * loudness, freq: 900, to: 400, q: 2, at: 0.06, attack: 0.08, out });
  }

  /** An output placed left or right in the hallway to match where a figure is. */
  private beside(w: Walker, distance: number): AudioNode {
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = Math.sign(w.lane) * (0.25 + Math.abs(w.lane)) * Math.min(1, Math.max(0.3, distance / 6)) * 0.7;
    pan.connect(this.hall);
    return pan;
  }

  private growl(gain: number, out: AudioNode): void {
    const { ctx } = this;
    const now = ctx.currentTime;
    const throat = ctx.createGain();
    throat.gain.value = 0.6;
    throat.connect(out);
    // A fast, uneven tremble is what makes it an animal and not a buzz.
    const tremble = ctx.createOscillator();
    tremble.frequency.setValueAtTime(19, now);
    tremble.frequency.linearRampToValueAtTime(31, now + 1.2);
    const depth = ctx.createGain();
    depth.gain.value = 0.4;
    tremble.connect(depth).connect(throat.gain);
    tremble.start(now);
    tremble.stop(now + 1.3);
    const mouth = ctx.createBiquadFilter();
    mouth.type = 'lowpass';
    mouth.Q.value = 5;
    mouth.frequency.setValueAtTime(250, now);
    mouth.frequency.linearRampToValueAtTime(750, now + 0.5);
    mouth.frequency.linearRampToValueAtTime(220, now + 1.2);
    mouth.connect(throat);
    for (const freq of [62, 66.5]) this.tone({ freq, to: freq * 0.7, length: 1.2, gain, type: 'sawtooth', attack: 0.2, out: mouth });
    this.hiss({ length: 1, gain: gain * 0.5, freq: 500, attack: 0.3, out: mouth });
  }

  /** A long "nooo" from the far side of the doors. */
  wail(at: number): void {
    const { ctx } = this;
    const start = ctx.currentTime + at;
    const length = 1.2 + Math.random() * 0.5;
    const pitch = 190 + Math.random() * 230;
    const voice = ctx.createOscillator();
    voice.type = 'sawtooth';
    voice.frequency.setValueAtTime(pitch, start);
    voice.frequency.linearRampToValueAtTime(pitch * 1.35, start + length * 0.25);
    voice.frequency.linearRampToValueAtTime(pitch * 0.7, start + length);
    const vibrato = ctx.createOscillator();
    vibrato.frequency.value = 6;
    const depth = ctx.createGain();
    depth.gain.value = 45;
    vibrato.connect(depth).connect(voice.detune);
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(0.55, start + 0.12);
    envelope.gain.setValueAtTime(0.55, start + length * 0.6);
    envelope.gain.linearRampToValueAtTime(0, start + length);
    // The two resonances of an "oh".
    for (const [freq, q] of [[480, 6], [880, 9]] as const) {
      const formant = ctx.createBiquadFilter();
      formant.type = 'bandpass';
      formant.frequency.value = freq;
      formant.Q.value = q;
      voice.connect(formant).connect(envelope);
    }
    envelope.connect(this.hall);
    for (const osc of [voice, vibrato]) {
      osc.start(start);
      osc.stop(start + length);
    }
  }

  private sting(at: number): void {
    for (const midi of [44, 50, 56, 57, 63, 68, 69]) {
      const freq = frequency(midi);
      this.tone({ freq, to: freq * 1.12, length: 1.5, gain: 0.11, type: 'sawtooth', attack: 0.015, at });
    }
    this.tone({ freq: 110, to: 28, length: 0.9, gain: 0.55, attack: 0.01, at });
    this.tone({ freq: 700, to: 1900, length: 0.8, gain: 0.14, type: 'sawtooth', attack: 0.05, at });
    this.hiss({ length: 0.9, gain: 0.4, freq: 2600, to: 500, q: 0.7, attack: 0.01, at });
    this.growl(0.4, this.car);
    if (this.mood.lifelike) {
      // A scream with nothing human left in it.
      for (const freq of [880, 933, 1245]) {
        this.tone({ freq, to: freq * 0.55, length: 1.1, gain: 0.13, type: 'sawtooth', attack: 0.01, at });
      }
    }
  }

  private bell(freq: number, at: number, gain = 0.2): void {
    this.tone({ freq, length: 1.6, gain, at });
    this.tone({ freq: freq * 2.76, length: 0.7, gain: gain * 0.3, at });
  }

  private rumble(length: number): void {
    this.hiss({ length, gain: 0.5, freq: 160, filter: 'lowpass', attack: 0.08 });
    this.hiss({ length, gain: 0.05, freq: 1800, to: 1300, q: 4, attack: 0.1 });
  }

  /** Something coming through plaster or floorboards, then landing among the pieces. */
  private crash(out: AudioNode): void {
    this.tone({ freq: 130, to: 30, length: 0.7, gain: 1, attack: 0.002, out });
    this.hiss({ length: 0.4, gain: 1.1, freq: 1700, to: 350, q: 0.5, out });
    // Splitting wood.
    for (const [at, freq] of [[0, 900], [0.035, 1400], [0.08, 700], [0.14, 1150]] as const) {
      this.hiss({ length: 0.045, gain: 1, freq, q: 3, at, out });
    }
    this.tone({ freq: 85, to: 34, length: 0.35, gain: 0.9, at: 0.46, out });
    for (let i = 0; i < 14; i++) {
      const at = 0.35 + Math.random() ** 1.5 * 1.2;
      this.hiss({ length: 0.03 + Math.random() * 0.04, gain: 0.35 * (1.7 - at), freq: 900 + Math.random() * 2200, q: 4, at, out });
    }
  }

  /** The latch of a room's door, then its hinges. */
  private unlatch(out: AudioNode): void {
    this.hiss({ length: 0.05, gain: 0.7, freq: 2100, q: 2, out });
    this.tone({ freq: 210, to: 120, length: 0.08, gain: 0.5, type: 'triangle', out });
    const hinge = this.ctx.createBiquadFilter();
    hinge.type = 'bandpass';
    hinge.frequency.value = 1150;
    hinge.Q.value = 6;
    hinge.connect(out);
    this.tone({ freq: 58, to: 105, length: 0.75, gain: 1, type: 'sawtooth', at: 0.08, attack: 0.2, out: hinge });
  }

  private creak(): void {
    const { ctx } = this;
    const body = ctx.createBiquadFilter();
    body.type = 'bandpass';
    body.frequency.value = 500 + Math.random() * 700;
    body.Q.value = 7;
    body.connect(this.car);
    const freq = 35 + Math.random() * 30;
    this.tone({ freq, to: freq * (1.3 + Math.random()), length: 0.5 + Math.random() * 0.5, gain: 0.35, type: 'sawtooth', attack: 0.15, out: body });
  }

  private tone({ freq, length, gain, type = 'sine', at = 0, attack = 0.004, to, out = this.car, warped }: Note): void {
    const start = this.ctx.currentTime + at;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, start + length);
    if (warped) {
      this.warp.connect(osc.detune);
      osc.onended = () => this.warp.disconnect(osc.detune);
    }
    osc.connect(this.envelope(start, length, gain, attack)).connect(out);
    osc.start(start);
    osc.stop(start + length);
  }

  private hiss({ length, gain, freq, to, filter = 'bandpass', q = 0.8, at = 0, attack = 0.002, out = this.car }: Hiss): void {
    const start = this.ctx.currentTime + at;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const shape = this.ctx.createBiquadFilter();
    shape.type = filter;
    shape.Q.value = q;
    shape.frequency.setValueAtTime(freq, start);
    if (to) shape.frequency.exponentialRampToValueAtTime(to, start + length);
    source.connect(shape).connect(this.envelope(start, length, gain, attack)).connect(out);
    source.start(start, Math.random());
    source.stop(start + length);
  }

  private envelope(start: number, length: number, gain: number, attack: number): GainNode {
    const node = this.ctx.createGain();
    node.gain.setValueAtTime(0, start);
    node.gain.linearRampToValueAtTime(gain, start + attack);
    node.gain.exponentialRampToValueAtTime(0.0005, start + length);
    return node;
  }

  private drone(freq: number, type: OscillatorType, cutoff: number, out: AudioNode): void {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const soften = this.ctx.createBiquadFilter();
    soften.frequency.value = cutoff;
    osc.connect(soften).connect(out);
    osc.start();
  }

  private hallEcho(): AudioBuffer {
    const { sampleRate } = this.ctx;
    const buffer = this.ctx.createBuffer(2, sampleRate * 1.6, sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
    }
    return buffer;
  }

  private ease(param: AudioParam, target: number, time: number): void {
    param.setTargetAtTime(target, this.ctx.currentTime, time);
  }
}
