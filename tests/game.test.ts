/// <reference lib="dom" />
// The figures' code mentions browser types, though nothing here needs a browser to run.
import assert from 'node:assert/strict';
import type { BufferGeometry, Object3D } from 'three';
import { footfalls, threat, walkingDistance } from '../src/audio/cues.ts';
import { CHORDS, MELODY, STEPS_PER_BAR } from '../src/audio/tune.ts';
import { distanceAt, floorName, generateFloor, type Rng, type Walker } from '../src/game/floor.ts';
import { PleaDeck } from '../src/game/pleas.ts';
import { Run } from '../src/game/run.ts';
import { LEVELS, TUNING as T, type Level, type LevelName } from '../src/game/tuning.ts';
import { dimming, flicker, levelFor, TONES } from '../src/tones.ts';
import { between, close, closeness, EYE_HEIGHT, faceToFace, wide } from '../src/view/framing.ts';
import { gapingHead } from '../src/view/gape.ts';
import { grinningHead } from '../src/view/smile.ts';
import { boarding, intruding } from '../src/view/boarding.ts';
import { bursting, CEILING } from '../src/view/breach.ts';
import { emerging, roomDoor, WALL } from '../src/view/doorway.ts';
import { blows, shutOut } from '../src/view/shutout.ts';
import { castFloor, disguiseChance, type Flaw } from '../src/view/cast.ts';
import { createFigure, LOLL, spun } from '../src/view/figure.ts';

const STEP = 1 / 120;

function seeded(seed: number): Rng {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Every difficulty in every mood. */
const EVERY_LEVEL = Object.values(TONES).flatMap((tone) => (Object.keys(LEVELS) as LevelName[]).map((name) => levelFor(tone, name)));

function eachFloor(check: (floor: ReturnType<typeof generateFloor>, level: Level) => void) {
  for (const level of EVERY_LEVEL) {
    for (const length of [10, 20, Infinity]) {
      for (let seed = 0; seed < 150; seed++) {
        const rng = seeded(seed);
        const last = Math.min(length, 60);
        for (let n = 1; n <= last; n++) check(generateFloor(n, length, level, rng), level);
      }
    }
  }
}

/** Plays until the run ends, pressing whenever `shouldPress` says so. */
function play(run: Run, shouldPress: (run: Run) => boolean, maxSeconds = 3000): Run {
  for (let t = 0; t < maxSeconds && run.phase !== 'over'; t += STEP) {
    if (run.phase === 'open' && shouldPress(run)) run.pressClose();
    run.update(STEP);
  }
  return run;
}

/** Presses as soon as everyone still outside is a monster. */
const perfect = (run: Run) => {
  const people = run.floor.walkers.filter((w) => w.kind === 'person');
  return people.every((w) => w.arriveAt <= run.clock);
};

Deno.test('each floor has 0-4 waiting, people first, and something that ends the wait', () => {
  eachFloor(({ walkers }) => {
    const waiting = walkers.filter((w) => !w.lurker);
    assert.ok(waiting.length <= 4);
    const kinds = walkers.map((w) => w.kind);
    assert.ok(kinds.includes('monster'));
    assert.ok(kinds.lastIndexOf('person') < kinds.indexOf('monster'));
  });
});

Deno.test('the first floor is two people well apart, with a monster behind them half the time', () => {
  let monsters = 0;
  const FLOORS = 2000;
  for (let seed = 0; seed < FLOORS; seed++) {
    const waiting = generateFloor(1, 5, LEVELS.normal, seeded(seed)).walkers.filter((w) => !w.lurker);
    const [first, second, monster] = waiting;
    assert.deepEqual([first!.kind, second!.kind], ['person', 'person']);
    assert.ok(second!.arriveAt - first!.arriveAt >= T.firstSpacing[0]);
    assert.ok(waiting.length <= 3);
    if (monster) monsters++;
  }
  assert.ok(Math.abs(monsters / FLOORS - T.firstMonsterChance) < 0.04);
});

Deno.test('the second floor can be anything', () => {
  const lines = new Set<string>();
  for (let seed = 0; seed < 500; seed++) {
    const { walkers } = generateFloor(2, 5, LEVELS.normal, seeded(seed));
    lines.add(walkers.filter((w) => !w.lurker).map((w) => w.kind[0]).join(''));
  }
  assert.ok(lines.size > 8, [...lines].join());
});

Deno.test('every floor leaves a fair window to press in', () => {
  eachFloor(({ walkers }, level) => {
    const monster = walkers.find((w) => w.kind === 'monster')!;
    const lastPerson = walkers.findLast((w) => w.kind === 'person');
    if (lastPerson) assert.ok(monster.arriveAt - lastPerson.arriveAt >= level.gapMin / level.pace! - 1e-9);
    assert.ok(monster.arriveAt >= T.minReaction - 1e-9);
  });
});

Deno.test('on Hard in truly scary, everyone sets out from the same place and walks 10% faster', () => {
  assert.equal(levelFor(TONES.scary, 'normal').pace, 1);
  assert.equal(levelFor(TONES.spooky, 'hard').pace, 1);
  for (let seed = 0; seed < 200; seed++) {
    const usual = generateFloor(5, 5, LEVELS.hard, seeded(seed)).walkers;
    generateFloor(5, 5, { ...levelFor(TONES.scary, 'hard'), rooms: 0, breaches: 0 }, seeded(seed)).walkers.forEach((w, i) => {
      if (w.lurker) return;
      assert.ok(Math.abs(w.speed / usual[i]!.speed - 1.1) < 1e-9);
      assert.ok(Math.abs(distanceAt(w, -T.openTime) - distanceAt(usual[i]!, -T.openTime)) < 1e-9);
    });
  }
});

/** Runs on a floor where someone comes out of a room, one for each seed. */
function* roomRuns(count: number): Generator<Run> {
  const level = levelFor(TONES.scary, 'hard');
  for (let seed = 0, found = 0; found < count; seed++) {
    const rng = seeded(seed);
    const floor = generateFloor(4, 5, level, rng);
    if (floor.walkers[0]!.entrance?.by !== 'room') continue;
    found++;
    const run = new Run(5, level, rng);
    run.floor = floor;
    yield run;
  }
}

Deno.test('in truly scary, some floors start out empty until a person or a monster comes out of a room', () => {
  const tally = { person: 0, monster: 0 };
  const FLOORS = 4000;
  const level = levelFor(TONES.scary, 'normal');
  for (let seed = 0; seed < FLOORS; seed++) {
    assert.ok(!generateFloor(1, 5, level, seeded(seed)).walkers.some((w) => w.entrance?.by === 'room'));
    assert.ok(!generateFloor(3, 5, levelFor(TONES.spooky, 'normal'), seeded(seed)).walkers.some((w) => w.entrance?.by === 'room'));
    const { walkers } = generateFloor(3, 5, level, seeded(seed));
    if (walkers[0]?.entrance?.by !== 'room') continue;
    assert.equal(walkers.filter((w) => !w.lurker).length, 1);
    tally[walkers[0]!.kind]++;
  }
  const all = tally.person + tally.monster;
  assert.ok(Math.abs(all / FLOORS - TONES.scary.rooms) < 0.02);
  assert.ok(Math.abs(tally.person / all - 0.5) < 0.08);
});

Deno.test('shutting the doors before someone comes out of their room costs nothing, and after that it does', () => {
  for (const early of [true, false]) {
    for (const run of roomRuns(40)) {
      const [w] = run.floor.walkers;
      while (run.phase !== 'closed') {
        if (run.phase === 'open' && run.clock > w!.entrance!.outAt + (early ? -0.05 : 0.05)) run.pressClose();
        run.update(STEP);
        if (early && run.cutoff !== Infinity) assert.ok(run.isHidden(w!));
      }
      assert.equal(run.stayedIn(w!), early);
      assert.equal(run.strikes, !early && w!.kind === 'person' ? 1 : 0);
      if (early) assert.equal(roomDoor(w!, run.clock, run.cutoff), 0);
    }
  }
});

Deno.test('someone from a room comes through an open door, and walks to the line without jumping', () => {
  for (const wait of [Infinity, 0.02, 0.4, 1.2]) {
    for (const run of roomRuns(40)) {
      const w = run.floor.walkers[0]!;
      let last: { x: number; ahead: number } | null = null;
      for (let t = 0; t < 14 && run.phase !== 'riding' || run.clock < 0; t += STEP) {
        if (run.phase === 'open' && run.clock >= w.entrance!.outAt + wait) run.pressClose();
        run.update(STEP);
        if (run.phase === 'intruded' || run.isAboard(w)) break;
        if (run.isHidden(w)) continue;
        const spot = shutOut(run, w, false);
        const now = { x: spot.x + emerging(w, run.clock).aside, ahead: spot.ahead };
        if (!last) assert.ok(Math.abs(now.x) > WALL + 0.3 && roomDoor(w, run.clock, run.cutoff) > 0.85);
        // Clear of the wall before getting far from the door.
        if (Math.abs(now.x) > WALL - 0.3) assert.ok(Math.abs(now.ahead - T.lineDistance - w.entrance!.away) < 0.45);
        if (last && spot.hit === null) assert.ok(Math.hypot(now.x - last.x, now.ahead - last.ahead) < (w.kind === 'person' ? 0.09 : 0.14));
        last = now;
      }
      assert.ok(last);
    }
  }
});

Deno.test('a monster that breaks in is behind the people, ahead of other monsters, and leaves time to shut the doors', () => {
  const seen = { ceiling: 0, floor: 0, empty: 0, followed: 0 };
  let floors = 0;
  eachFloor((floor, level) => {
    if (!level.breaches) return assert.ok(!floor.walkers.some((w) => w.entrance && w.entrance.by !== 'room'));
    if (floor.number > 1) floors++;
    const at = floor.walkers.findIndex((w) => w.entrance && w.entrance.by !== 'room');
    if (at < 0) return;
    assert.ok(floor.number > 1);
    const w = floor.walkers[at]!;
    const { by, away, outAt, clearAt } = w.entrance!;
    if (by !== 'room') seen[by]++;
    assert.ok(outAt >= 0.4);
    // In sight for well over a second before it's too late.
    assert.ok(w.arriveAt - outAt > 1.5, `${w.arriveAt - outAt}`);
    const ahead = floor.walkers.slice(0, at);
    const behind = floor.walkers.slice(at + 1);
    if (ahead.length === 0) seen.empty++;
    if (behind.length > 0) seen.followed++;
    for (const person of ahead) {
      assert.equal(person.kind, 'person');
      assert.ok(distanceAt(person, outAt) <= away - T.breachRoom + 1e-9);
      assert.ok(w.arriveAt - person.arriveAt >= level.gapMin / level.pace! - 1e-9);
    }
    for (const other of behind) {
      assert.equal(other.kind, 'monster');
      for (let time = outAt; time < w.arriveAt; time += 0.05) {
        assert.ok(distanceAt(other, time) - distanceAt(w, time) > (time < clearAt ? T.breachRoom : 1) - 0.05, `${distanceAt(other, time)} ${distanceAt(w, time)}`);
      }
    }
  });
  const all = seen.ceiling + seen.floor;
  // Most levels at the usual rate, and one well above it.
  assert.ok(all / floors > 0.12 && all / floors < 0.18, `${all / floors}`);
  for (const count of Object.values(seen)) assert.ok(count > all * 0.05);
});

Deno.test('a monster that breaks in starts out of sight, and ends up standing on the floor', () => {
  for (const by of ['ceiling', 'floor'] as const) {
    const w: Walker = { id: 0, kind: 'monster', arriveAt: 4, speed: 4, lane: 0.7, look: 0, lurker: false, entrance: { by, away: 6.65, opensAt: 1, outAt: 1, clearAt: 1 + T.breachTime } };
    const first = bursting(w, 1)!;
    assert.ok(by === 'ceiling' ? first.up >= CEILING : first.up < -2.4);
    let last = first;
    for (let clock = 1; clock < 2.2; clock += STEP) {
      const now = bursting(w, clock)!;
      assert.ok(Math.abs(now.up - last.up) < 0.15 && Math.abs(now.back - last.back) < 0.05);
      last = now;
    }
    for (const left of [last.up, last.back, last.moving - 1, last.crouch]) assert.ok(Math.abs(left) < 1e-9);
  }
});

Deno.test('the lurker stays out of sight until everyone has crossed the line', () => {
  eachFloor(({ walkers }) => {
    const lurker = walkers.find((w) => w.lurker);
    if (!lurker) return;
    const lastPerson = walkers.findLast((w) => w.kind === 'person');
    assert.ok(distanceAt(lurker, lastPerson?.arriveAt ?? 0) > T.hallLength);
  });
});

Deno.test('pleas do not repeat until all have been used', () => {
  for (const { pleas } of Object.values(TONES)) {
    const deck = new PleaDeck(pleas, seeded(1));
    assert.equal(new Set(pleas.map(() => deck.draw())).size, pleas.length);
    assert.ok((pleas as readonly string[]).includes(deck.draw()));
  }
});

Deno.test('failing lights dip, but never go out', () => {
  let lowest = 1;
  for (let time = 0; time < 300; time += 0.05) {
    for (let lamp = 0; lamp < 4; lamp++) lowest = Math.min(lowest, flicker(time, lamp, 1));
  }
  assert.ok(lowest >= 0.25 && lowest < 0.5);
});

Deno.test('the lights drop to half for a third of a second at a time, sometimes, and never strobe', () => {
  const FRAME = 1 / 240;
  const drops: number[] = [];
  let dark = 0;
  let last = 1;
  for (let time = 0; time < 600; time += FRAME) {
    const now = dimming(time);
    assert.ok(now >= 0.5 && now <= 1);
    if (now < 1 && last === 1) drops.push(time);
    if (now < 1) dark += FRAME;
    last = now;
  }
  assert.ok(Math.abs(dark / drops.length - 1 / 3) < 0.02);
  assert.ok(drops.length > 100 && drops.length < 220);
  drops.forEach((time, i) => assert.ok(i === 0 || time - drops[i - 1]! > 1));
});

Deno.test('Impossible ends at the first strike, disguises nearly everyone from the start, and has more surprises', () => {
  for (const tone of Object.values(TONES)) {
    const level = levelFor(tone, 'impossible');
    assert.equal(play(new Run(10, level, seeded(1)), () => true).strikes, 1);
    let [disguised, monsters, surprises, gaps] = [0, 0, 0, Infinity];
    const FLOORS = 3000;
    for (let seed = 0; seed < FLOORS; seed++) {
      if (generateFloor(5, 10, level, seeded(seed)).walkers.some((w) => w.entrance?.by === 'room')) surprises++;
      const floor = generateFloor(1, 10, level, seeded(seed));
      const [first, monster] = [floor.walkers.findIndex((w) => w.kind === 'monster'), floor.walkers.find((w) => w.kind === 'monster')!];
      if (monster.lurker) continue;
      monsters++;
      if (castFloor(floor, tone)[first]!.flaw) disguised++;
      gaps = Math.min(gaps, monster.arriveAt - floor.walkers[first - 1]!.arriveAt);
    }
    assert.ok(Math.abs(disguised / monsters - 0.95) < 0.03);
    assert.ok(gaps >= 0.6 - 1e-9 && gaps < 0.63);
    assert.ok(Math.abs(surprises / FLOORS - (tone.rooms ? 0.25 : 0)) < 0.03);
  }
});

Deno.test('nobody overtakes anyone or starts beyond the hallway', () => {
  eachFloor(({ walkers }) => {
    walkers.forEach((w, i) => {
      assert.ok(w.lurker || distanceAt(w, -T.openTime) <= T.hallLength + 1e-9);
      const next = walkers[i + 1];
      if (!next) return;
      // Only once they're both in the hallway.
      const from = Math.max(w.entrance?.outAt ?? -T.openTime, next.entrance?.outAt ?? -T.openTime);
      for (let t = from; t < w.arriveAt; t += 0.1) {
        assert.ok(distanceAt(next, t) > distanceAt(w, t), `overtaken at ${t}`);
      }
    });
  });
});

Deno.test('perfect play finishes every shift with a clean record', () => {
  for (const length of [10, 20]) {
    for (let seed = 0; seed < 40; seed++) {
      const run = play(new Run(length, LEVELS.normal, seeded(seed)), perfect);
      assert.equal(run.ending, 'finished');
      assert.equal(run.score, length);
      assert.equal(run.floor.number, length);
      assert.equal(run.strikes, 0);
    }
  }
});

Deno.test('perfect play works in every mood and difficulty', () => {
  for (const level of EVERY_LEVEL) {
    for (let seed = 0; seed < 40; seed++) assert.equal(play(new Run(10, level, seeded(seed)), perfect).score, 10);
  }
});

Deno.test('endless shifts keep going', () => {
  const run = play(new Run(Infinity, LEVELS.normal, seeded(1)), perfect, 600);
  assert.equal(run.ending, null);
  assert.ok(run.floor.number > 40);
});

Deno.test('never pressing gets you caught', () => {
  const run = play(new Run(10, LEVELS.normal, seeded(1)), () => false);
  assert.equal(run.ending, 'caught');
  assert.equal(run.floor.number, 1);
});

Deno.test('slamming the door every time gets you fired', () => {
  const run = play(new Run(20, LEVELS.normal, seeded(3)), () => true);
  assert.equal(run.ending, 'fired');
  assert.equal(run.strikes, T.maxStrikes);
});

Deno.test('a floor costs one strike however many are left behind', () => {
  const run = new Run(10, LEVELS.normal, seeded(1));
  while (run.phase !== 'closed') {
    run.pressClose();
    run.update(STEP);
  }
  assert.equal(run.leftBehind, 2);
  assert.equal(run.strikes, 1);
  assert.equal(run.score, 0);
});

Deno.test('the button only works while the doors are open', () => {
  const run = new Run(10, LEVELS.normal, seeded(1));
  assert.equal(run.pressClose(), false);
  while (run.phase !== 'open') run.update(STEP);
  assert.equal(run.pressClose(), true);
  assert.equal(run.pressClose(), false);
});

Deno.test('threat builds to its peak as a monster reaches the line, and only then', () => {
  const run = new Run(10, LEVELS.normal, seeded(1));
  let last = 0;
  assert.equal(threat(run), 0);
  while (run.phase !== 'caught') {
    if (run.phase === 'open' || run.phase === 'intruded') {
      assert.ok(threat(run) >= last);
      last = threat(run);
    }
    run.update(STEP);
  }
  assert.ok(last > 0.95);
  assert.equal(threat(run), 0);
});

Deno.test('people are heard walking all the way in, then stop', () => {
  const run = new Run(10, LEVELS.normal, seeded(1));
  const [person] = run.floor.walkers;
  const heard = new Set<number>();
  while (run.phase !== 'closed') {
    const distance = walkingDistance(run, person!);
    if (distance !== null) heard.add(footfalls(distance, person!.look));
    if (perfect(run)) run.pressClose();
    run.update(STEP);
  }
  assert.ok(heard.size > 4);
  assert.equal(walkingDistance(run, person!), null);
});

Deno.test('the tune has a chord for every bar', () => {
  assert.equal(MELODY.length, CHORDS.length * STEPS_PER_BAR);
});

Deno.test('floor names count down to 1, or ever deeper on an endless shift', () => {
  assert.equal(floorName(1, 10), 'Floor 10');
  assert.equal(floorName(10, 10), 'Floor 1');
  assert.equal(floorName(3, Infinity), 'Basement 3');
});

Deno.test('people look like people, and every monster has exactly one thing wrong', () => {
  for (const tone of Object.values(TONES)) {
    eachFloor((floor) => {
      const roles = castFloor(floor, tone);
      roles.forEach((role, i) => {
        const wrong = [role.species, role.flaw].filter(Boolean).length;
        assert.equal(wrong, floor.walkers[i]!.kind === 'monster' ? 1 : 0);
        if (role.species) assert.ok((tone.species as readonly string[]).includes(role.species));
        const by = floor.walkers[i]!.entrance?.by;
        if (by === 'room') assert.equal(role.species, null);
        else if (by) assert.equal(role.flaw, null);
        if (role.flaw) assert.ok((tone.flaws as readonly string[]).includes(role.flaw));
      });
      assert.equal(new Set(roles.map((r) => r.costume)).size, roles.length);
    });
  }
});

Deno.test('disguises start partway down and become common', () => {
  for (const tone of Object.values(TONES)) {
    assert.equal(disguiseChance(0, tone.disguiseFrom), 0);
    let disguised = 0;
    let monsters = 0;
    for (let seed = 0; seed < 400; seed++) {
      const floor = generateFloor(10, 10, LEVELS.normal, seeded(seed));
      castFloor(floor, tone).forEach((role, i) => {
        const w = floor.walkers[i]!;
        if (w.kind === 'person' || w.lurker) return;
        monsters++;
        if (role.flaw) disguised++;
      });
    }
    assert.ok(Math.abs(disguised / monsters - disguiseChance(1, tone.disguiseFrom)) < 0.08);
  }
});

/** How much of a figure can be seen past the ones in front, 0–1, from where the operator stands. */
function visible(walkers: Walker[], target: Walker, time: number): number {
  const EYE = 1.7;
  const HALF_WIDTH = 0.3;
  const span = (w: Walker) => {
    const depth = distanceAt(w, time) + T.lineDistance + EYE;
    return [(w.lane - HALF_WIDTH) / depth, (w.lane + HALF_WIDTH) / depth] as const;
  };
  const [left, right] = span(target);
  const inFront = walkers.filter((w) => w.id < target.id && w.arriveAt >= time).map(span);
  const SAMPLES = 40;
  let clear = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const x = left + ((i + 0.5) / SAMPLES) * (right - left);
    if (!inFront.some(([a, b]) => x > a && x < b)) clear++;
  }
  return clear / SAMPLES;
}

Deno.test('the front of the line does not hide the first monster', () => {
  eachFloor(({ walkers }) => {
    const monster = walkers.find((w) => w.kind === 'monster')!;
    const people = walkers.filter((w) => w.kind === 'person');
    if (monster.lurker || people.length === 0) return;
    // From the doors opening until the last person reaches the line.
    const until = people.at(-1)!.arriveAt;
    let seen = 0;
    let steps = 0;
    for (let time = Math.max(0, monster.entrance?.outAt ?? 0); time <= until; time += 0.05) {
      seen += visible(walkers, monster, time);
      steps++;
    }
    // Something that breaks in after the last person is across has nobody in front of it.
    if (steps === 0) return;
    assert.ok(seen / steps > 0.7, `only ${(seen / steps).toFixed(2)} visible on average`);
    assert.ok(visible(walkers, monster, until) > 0.95, `hidden at the moment that matters`);
  });
});

/** Walks a disguised monster up the hallway and calls back at every frame. */
function approach(flaw: Flaw, look: number, each: (ahead: number, inner: Object3D) => void) {
  const walker: Walker = { id: 0, kind: 'monster', arriveAt: 5, speed: 2, lane: 0.7, look, lurker: false };
  const figure = createFigure(walker, { costume: 'bellhop', species: null, flaw }, false);
  for (let time = 0; time < 5; time += 1 / 60) {
    const ahead = 10 - time * 2 + T.lineDistance;
    figure.pose({ stride: -ahead, moving: 1, time });
    each(ahead, figure.root.children[0]!);
  }
}

Deno.test('floating monsters skip about, but never near the line', () => {
  let skipped = 0;
  for (let look = 0; look < 1; look += 0.05) {
    approach('head', look, (ahead, { position }) => {
      assert.ok(position.y > 0.2);
      const jump = Math.hypot(position.x, position.z);
      if (jump > 0.05) skipped++;
      if (ahead < T.lineDistance + 0.8) assert.equal(jump, 0);
      // Never so far forward that it seems to be over the line already.
      assert.ok(ahead - position.z > T.lineDistance);
    });
  }
  assert.ok(skipped > 500);
  approach('grin', 0.5, (_, { position }) => assert.equal(Math.hypot(position.x, position.z), 0));
});

Deno.test('a lolling neck starts straight, goes over once, and stays there', () => {
  const angles: number[] = [];
  for (let look = 0.01; look < 1; look += 0.02) {
    let last = 0;
    approach('neck', look, (ahead, inner) => {
      let head = 0;
      inner.traverse((o) => (head = Math.max(head, Math.abs(o.rotation.z) > 0.5 && o.type === 'Group' ? Math.abs(o.rotation.z) : 0)));
      if (ahead > 10) assert.equal(head, 0);
      assert.ok(head >= last - 1e-9);
      last = head;
    });
    angles.push((last * 180) / Math.PI);
  }
  // Spread over the whole range, and never outside it.
  const [least, most] = [Math.min(...angles), Math.max(...angles)];
  assert.ok(least >= LOLL.least - 0.1 && least < LOLL.least + 4, `least ${least}`);
  assert.ok(most <= LOLL.most + 0.1 && most > LOLL.most - 4, `most ${most}`);
});

Deno.test('a turning head goes all the way around, one way only, and never stops', () => {
  assert.equal(spun(-1), 0);
  let last = 0;
  for (let time = 0; time < 6; time += 1 / 60) {
    const now = spun(time);
    assert.ok(now >= last && now - last < 0.15);
    // Steady once it's up to speed.
    if (time > 0.5) assert.ok(now - last > 0.05);
    last = now;
  }
  assert.ok(last > Math.PI * 4);
});

Deno.test('people walk from the hallway to their spot without jumping, whenever the button is pressed', () => {
  const FRAME = 1 / 240;
  for (const speed of [1.3, 2.5, 2.75, 3]) {
    for (const lane of [0.72, -0.72, 0.36, -0.36]) {
      // Pressed just as they cross, partway in, or not until they're settled.
      for (const cutoff of [5, 5.2, 5.5, 9]) {
        const w: Walker = { id: 1, kind: 'person', arriveAt: 5, speed, lane, look: 0, lurker: false };
        let last = { x: lane, z: -T.lineDistance - speed * FRAME };
        let pace = speed;
        for (let clock = 5; clock < 7; clock += FRAME) {
          const now = boarding(w, clock, clock < cutoff ? Infinity : cutoff);
          assert.ok(Math.abs(now.x - last.x) / FRAME < 3, `sideways at ${clock.toFixed(2)}: ${(now.x - last.x) / FRAME}`);
          const forward = (now.z - last.z) / FRAME;
          // No sudden stops, starts, or steps backward.
          assert.ok(Math.abs(forward - pace) < 0.12, `lurches at ${clock.toFixed(2)}: ${pace} to ${forward}`);
          assert.ok(forward > -0.35);
          pace = forward;
          last = now;
        }
        assert.equal(Math.sign(last.x), Math.sign(lane));
        assert.ok(Math.abs(last.x) > 1);
      }
    }
  }
});

Deno.test('monsters shut out charge the doors, never come through them, and leave the pleading alone', () => {
  let charged = 0;
  for (const taken of [false, true]) {
    for (const early of [false, true]) {
      for (let seed = 0; seed < 60; seed++) {
        const run = new Run(10, LEVELS.normal, seeded(seed));
        const last = new Map<number, number>();
        for (let t = 0; t < 60 && run.phase !== 'over'; t += STEP) {
          if (run.phase === 'open' && (early ? run.clock > 1 : perfect(run))) run.pressClose();
          run.update(STEP);
          if (run.cutoff === Infinity || run.phase === 'caught') {
            last.clear();
            continue;
          }
          const out = run.floor.walkers.filter((w) => !run.isAboard(w));
          const places = out.map((w) => ({ w, ...shutOut(run, w, taken) }));
          for (const { w, ahead, hit } of places) {
            assert.ok(ahead >= 0.62 - 1e-6, `${w.kind} at ${ahead}`);
            const before = last.get(w.id);
            // Dragging people off is meant to be sudden. Nothing else jumps.
            if (before !== undefined && w.kind === 'monster') assert.ok(Math.abs(ahead - before) < 0.14, `jumped ${before} to ${ahead}`);
            last.set(w.id, ahead);
            if (hit === null) continue;
            charged++;
            assert.ok(run.doorOpen < 0.06, 'hits while the doors are open');
          }
          const pounding = places.filter((p) => p.hit !== null);
          assert.equal(new Set(pounding.map((p) => Math.sign(p.x))).size, pounding.length);
          const pleading = places.filter((p) => p.w.kind === 'person' && p.ahead < 0.8);
          for (const p of pleading) assert.ok(pounding.every((m) => Math.abs(m.x - p.x) > 0.3));
        }
      }
    }
  }
  assert.ok(charged > 1000);
  assert.equal(blows(0), 1);
});

Deno.test('the car waits a little longer when something is at the doors', () => {
  const wait = (pounding: boolean, press: (run: Run) => boolean) => {
    const run = new Run(10, LEVELS.normal, seeded(1));
    run.floor.pounding = pounding;
    while (run.phase !== 'closed') {
      if (run.phase === 'open' && press(run)) run.pressClose();
      run.update(STEP);
    }
    let time = 0;
    for (; run.phase === 'closed'; time += STEP) run.update(STEP);
    return time;
  };
  // With this seed, the first floor has nobody behind the people unless you dawdle.
  assert.ok(Math.abs(wait(true, perfect) - T.cleanPause) < 0.05);
  const dawdle = (run: Run) => run.floor.walkers.at(-1)!.arriveAt - run.clock < 0.3;
  assert.ok(Math.abs(wait(true, dawdle) - T.closeCall) < 0.05);
  assert.ok(Math.abs(wait(false, dawdle) - T.cleanPause) < 0.05);
});

Deno.test('monsters go for the doors as often as intended', () => {
  let floors = 0;
  let pounding = 0;
  eachFloor((floor) => {
    floors++;
    if (floor.pounding) pounding++;
  });
  assert.ok(Math.abs(pounding / floors - T.poundChance) < 0.03);
});

Deno.test('the next floor holds still until its doors start to open', () => {
  for (let seed = 0; seed < 20; seed++) {
    const run = new Run(10, LEVELS.normal, seeded(seed));
    let first: number[] | null = null;
    for (let t = 0; t < 40 && run.phase !== 'over'; t += STEP) {
      if (run.phase === 'open' && perfect(run)) run.pressClose();
      run.update(STEP);
      const coming = run.cutoff === Infinity && (run.phase === 'riding' || (run.phase === 'opening' && run.phaseTime === 0));
      if (!coming) {
        first = null;
        continue;
      }
      const places = run.floor.walkers.map((w) => shutOut(run, w, false).ahead);
      first ??= places;
      assert.deepEqual(places, first);
    }
  }
});

Deno.test('phones get a much closer view, with the line, the lanes, and the button all clear', () => {
  // In a browser and full screen, from small to large.
  for (const [width, height] of [[320, 500], [375, 553], [390, 664], [390, 844], [412, 760], [430, 932]] as const) {
    const [far, near] = [wide(width, height), close(width, height)];
    // How big someone 8 meters past the line looks.
    const size = (f: typeof far) => 1 / (f.halfHeight * (8 + T.lineDistance + f.eyeZ));
    assert.ok(size(near) / size(far) > 1.4, `${width}x${height}: only ${size(near) / size(far)}`);
    const toLine = T.lineDistance + near.eyeZ;
    assert.ok((near.halfHeight * width) / height * toLine >= 1.09);
    const line = (near.horizon + EYE_HEIGHT / toLine / near.halfHeight / 2) * height;
    assert.ok(line <= height - 112, `${width}x${height}: line at ${line}`);
  }
  // Wide screens are left alone.
  assert.deepEqual(close(1440, 900), wide(1440, 900));
});

Deno.test('a gaping face starts out shut, opens most of a head deep, and keeps its teeth small', () => {
  const box = (g: BufferGeometry, open: boolean) => {
    const [p, m] = [g.getAttribute('position'), g.morphAttributes.position![0]!];
    const ys = Array.from({ length: p.count }, (_, i) => p.getY(i) + (open ? m.getY(i) : 0));
    return Math.max(...ys) - Math.min(...ys);
  };
  for (const kind of ['plain', 'gaunt', 'old', 'child'] as const) {
    const { face, gullet, teeth } = gapingHead(kind);
    assert.ok(box(gullet, false) < 0.002);
    assert.ok(box(gullet, true) > 0.15);
    assert.ok(box(face, true) > box(face, false) + 0.15);
    // Each tooth on its own, all built from the same number of points.
    const [p, m] = [teeth.getAttribute('position'), teeth.morphAttributes.position![0]!];
    const each = p.count / 28;
    for (let t = 0; t < 28; t++) {
      const ys = Array.from({ length: each }, (_, i) => p.getY(t * each + i) + m.getY(t * each + i));
      assert.ok(Math.max(...ys) - Math.min(...ys) < 0.012);
    }
  }
});

Deno.test('a monster that crosses the line speeds up into the scare, with no wait, even if the doors are closing', () => {
  for (let seed = 0; seed < 30; seed++) {
    for (const press of [Infinity, 0, 0.2, 0.4]) {
      const run = new Run(10, LEVELS.normal, seeded(seed));
      while (run.phase !== 'intruded') run.update(STEP);
      const monster = run.caughtBy!;
      let time = 0;
      let last: number = T.lineDistance;
      let pace = 0;
      for (; run.phase === 'intruded'; time += STEP) {
        if (run.phaseTime >= press && run.cutoff === Infinity) {
          assert.equal(run.pressClose(), true);
          assert.equal(run.pressClose(), false);
        }
        const { x, ahead } = intruding(monster, run.clock);
        // Never slows down.
        assert.ok(last - ahead >= pace - 1e-3 && last - ahead < 0.1);
        [pace, last] = [last - ahead, ahead];
        if (ahead < 0.15) assert.ok(Math.abs(x) + 0.2 < run.doorOpen * 0.8, `gap ${run.doorOpen}, at ${x}`);
        run.update(STEP);
      }
      assert.equal(run.ending as string | null, 'caught');
      assert.equal(run.strikes, 0);
      // The same whenever the button was pressed, or if it wasn't.
      assert.ok(Math.abs(time - T.intrudeTime) < 0.03);
      assert.ok(last < 0.15);
    }
  }
});

Deno.test('a big grin is part of the face: it stretches the jaw, and the teeth stay inside the skin', () => {
  for (const kind of ['plain', 'gaunt', 'old', 'child'] as const) {
    const { face, teeth } = grinningHead(kind);
    for (const amount of [0, 1, 1.4]) {
      const points = (g: BufferGeometry) => {
        const [p, m] = [g.getAttribute('position'), g.morphAttributes.position![0]!];
        return Array.from({ length: p.count }, (_, i) => [p.getX(i) + amount * m.getX(i), p.getY(i) + amount * m.getY(i), p.getZ(i) + amount * m.getZ(i)] as const);
      };
      const [skin, enamel] = [points(face), points(teeth)];
      const widest = Math.max(...skin.map(([x]) => x));
      assert.ok(Math.max(...enamel.map(([x]) => x)) < widest);
      const chin = Math.min(...skin.map(([, y]) => y));
      assert.ok(Math.min(...enamel.map(([, y]) => y)) > chin + 0.02);
      if (amount === 1) assert.ok(chin < -0.2, `chin at ${chin}`);
    }
  }
});

Deno.test('a monster that gets in only ever looks bigger, on phones too, whether or not the button is pressed', () => {
  for (const [width, height] of [[390, 664], [390, 844], [1440, 900]] as const) {
    const [far, near] = [wide(width, height), close(width, height)];
    for (const press of [Infinity, 0, 0.2]) {
      const run = new Run(10, LEVELS.normal, seeded(2));
      while (run.phase !== 'intruded') run.update(STEP);
      let last = 0;
      for (; run.phase === 'intruded'; run.update(STEP)) {
        if (run.phaseTime >= press) run.pressClose();
        const { halfHeight, eyeZ } = between(far, near, closeness(run));
        const size = 1 / (halfHeight * (intruding(run.caughtBy!, run.clock).ahead + eyeZ));
        assert.ok(size >= last);
        last = size;
      }
      const frame = between(far, near, closeness(run));
      assert.ok(1 / (frame.halfHeight * faceToFace(frame, far, 0.5).distance) > last);
    }
  }
});
