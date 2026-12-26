import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Coach, LESSONS, demo } from '../src/coach.js';
import { Course } from '../src/course.js';
import { makeRace } from '../src/race.js';
import { Body, airTemp } from '../src/sim.js';
import { rng } from '../src/util.js';

const course = new Course(JSON.parse(readFileSync(new URL('../public/data/route.json', import.meta.url))));

/** A whole 29K at a steady effort with the coach beside it; `feed` runs at every table. */
function run(feed, effort = 0.84, speed = 12) {
  course.race = 'loop';
  const race = makeRace(course, 'loop'), b = new Body('city', rng(3), 'loop'), coach = new Coach(), left = [...race.stations], said = [], see = () => ({
    b, km: b.s / 1000, grade: course.grade(b.s), effort, temp: airTemp(race.start + b.t / 3600), pace: '7:00', cadence: 165, step: 0.9, gels: 4, trace: coach.trace, fake: false });
  while (b.s < course.total - 5) {
    if (left.length && b.s / 1000 >= left[0].km) feed(b, left.shift());
    b.step(1, effort, course.grade(b.s), airTemp(race.start + b.t / 3600));
    coach.log(b);
    for (const e of b.events.splice(0)) coach.event(e);
    const q = coach.next(see(), 1 / speed, false);
    if (q) said.push([q.id, b.s / 1000]);
  }
  course.race = 'full';
  return { said, g: see(), coach };
}
const steady = run((b) => { b.take('sport'); b.take('water'); });

test('every lesson is complete, cites its sources and stays short', () => {
  assert.equal(new Set(LESSONS.map((q) => q.id)).size, LESSONS.length);
  for (const q of LESSONS) {
    assert.ok(q.title && q.teach && q.why.length && q.todo.length === 3, q.id);
    assert.ok(q.src.length && q.src.every(([name, url]) => name && url.startsWith('https://')), q.id);
    assert.equal(!!q.when, !!q.tip, q.id);
    if (q.tip) assert.ok(q.tip.length <= 32, `${q.id}: ${q.tip.length}`);
  }
});

test('pictures and live numbers make sense before, during and after a race', () => {
  const words = (v) => JSON.stringify(v);
  for (const q of LESSONS) for (const g of [null, steady.g]) {
    assert.ok(!/NaN|undefined|null|Infinity/.test(words(q.pic(g)).replace('"mark":null', '')), `${q.id} ${words(q.pic(g)).slice(0, 200)}`);
    if (g && q.now) assert.ok(!/NaN|undefined|Infinity/.test(words(q.now(g))), `${q.id} ${words(q.now(g))}`);
  }
});

test('on the 29K each lesson comes up once, one at a time, spread along the course', () => {
  const ids = steady.said.map(([id]) => id);
  assert.deepEqual([...ids].sort(), LESSONS.filter((q) => q.when).map((q) => q.id).sort());
  for (let i = 1; i < steady.said.length; i++) assert.ok(steady.said[i][1] - steady.said[i - 1][1] > 0.4, steady.said[i].join());
  assert.ok(ids.indexOf('uphill') < ids.indexOf('downhill'));
});

test('trouble brings its own lesson forward', () => {
  const thirsty = run(() => {}), at = (r) => r.said.find(([id]) => id === 'drink')[1];
  assert.ok(at(thirsty) < at(steady), `${at(thirsty)} against ${at(steady)}`);
  const c = new Coach(); c.event('cramp');
  assert.equal(c.next(steady.g, 0.1, true), null);
  assert.equal(c.next(steady.g, 0.1, false).id, 'cramp');
});

test('the example runs show what the lessons say', () => {
  const end = (k) => demo(k).at(-1);
  assert.ok(end('fed').gly > 200 && end('water').gly < 20);
  assert.ok(end('dry').hr > end('fed').hr + 8);
});
