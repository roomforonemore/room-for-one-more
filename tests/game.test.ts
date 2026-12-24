import assert from 'node:assert/strict';
import { footfalls, threat, walkingDistance } from '../src/audio/cues.ts';
import { CHORDS, MELODY, STEPS_PER_BAR } from '../src/audio/tune.ts';
import { distanceAt, floorName, generateFloor, type Rng } from '../src/game/floor.ts';
import { PleaDeck } from '../src/game/pleas.ts';
import { Run } from '../src/game/run.ts';
import { LEVELS, TUNING as T, type Level } from '../src/game/tuning.ts';
import { flicker, TONES } from '../src/tones.ts';
import { castFloor, disguiseChance } from '../src/view/cast.ts';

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

function eachFloor(check: (floor: ReturnType<typeof generateFloor>, level: Level) => void) {
  for (const level of Object.values(LEVELS)) {
    for (const length of [5, 10, 20, Infinity]) {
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

Deno.test('every floor leaves a fair window to press in', () => {
  eachFloor(({ walkers }, level) => {
    const monster = walkers.find((w) => w.kind === 'monster')!;
    const lastPerson = walkers.findLast((w) => w.kind === 'person');
    if (lastPerson) assert.ok(monster.arriveAt - lastPerson.arriveAt >= level.gapMin - 1e-9);
    assert.ok(monster.arriveAt >= T.minReaction - 1e-9);
  });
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

Deno.test('nobody overtakes anyone or starts beyond the hallway', () => {
  eachFloor(({ walkers }) => {
    walkers.forEach((w, i) => {
      assert.ok(w.lurker || distanceAt(w, -T.openTime) <= T.hallLength + 1e-9);
      const next = walkers[i + 1];
      if (!next) return;
      for (let t = -T.openTime; t < w.arriveAt; t += 0.1) {
        assert.ok(distanceAt(next, t) > distanceAt(w, t), `overtaken at ${t}`);
      }
    });
  });
});

Deno.test('perfect play finishes every shift with a clean record', () => {
  for (const length of [5, 10, 20]) {
    for (let seed = 0; seed < 40; seed++) {
      const run = play(new Run(length, LEVELS.normal, seeded(seed)), perfect);
      assert.equal(run.ending, 'finished');
      assert.equal(run.score, length);
      assert.equal(run.floor.number, length);
      assert.equal(run.strikes, 0);
    }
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
    if (run.phase === 'open') {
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
