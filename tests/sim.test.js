import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Course } from '../src/course.js';
import { Field, STATIONS, makeRace } from '../src/race.js';
import { Body, ITEMS, LEVELS, airTemp, clock, wallClock } from '../src/sim.js';
import { rng } from '../src/util.js';

const course = new Course(JSON.parse(readFileSync(new URL('../public/data/route.json', import.meta.url))));

function run(level, plan, seed = 1, id = 'full') {
  course.race = id;
  const race = makeRace(course, id), b = new Body(level, rng(seed), id), left = [...race.stations];
  while (b.s < course.total && b.t < 9 * 3600) {
    const km = b.s / 1000;
    if (left.length && km >= left[0].km) plan.eat?.(b, left.shift(), km);
    b.step(2, plan.effort(b, km), course.grade(b.s), airTemp(race.start + b.t / 3600));
  }
  course.race = 'full';
  return b;
}
const sensible = {
  effort: (b, km) => (km < 5 ? 0.82 : 0.85),
  eat: (b, st) => {
    b.take('sport');
    if (b.level.goal > 4.5 * 3600 || st.no % 2) b.take('water'); // faster runners pass a table every ten minutes
    if (b.gut.carb < 35) { if (st.items.includes('gel')) b.take('gel'); else if (st.items.includes('banana')) b.take('banana'); }
    if (st.items.includes('salt') && st.no % 2 === 0) b.take('salt');
  },
};

test('the course is a full marathon with the published shape', () => {
  assert.equal(course.total, 42195);
  const y = (km) => course.pose(km * 1000).y;
  let top = 0, low = 0;
  for (let k = 0; k < 42.1; k += 0.05) { if (y(k) > y(top)) top = k; if (y(k) < y(low)) low = k; }
  assert.ok(Math.abs(top - 15.8) < 0.8, `high point near Xuanzang Temple, got ${top}`);
  assert.ok(Math.abs(low - 32.3) < 0.8, `low point at the turnaround, got ${low}`);
  assert.ok(Math.abs(course.split / 1000 - 25.5) < 0.6, `29K split, got ${course.split}`);
  assert.ok(Math.abs(course.total29 - 29000) < 900, `29K length, got ${course.total29}`);
});

test('heights match the watches in the race films and the climbing the organiser states', () => {
  course.race = 'loop';
  const seen = [[0.5, 763], [1.4, 756], [6.6, 814], [11.7, 773], [13.7, 763], [15.5, 827], [16.2, 859], [17.9, 782], [20.65, 770], [23.15, 736], [24.7, 651], [26.1, 661], [28.65, 775]];
  for (const [km, y] of seen) { const h = course.pose(km * 987).y; assert.ok(Math.abs(h - y) < 5, `${km} km on the watch: ${h} against ${y}`); }
  assert.ok(Math.abs(course.relief.gain / 615 - 1) < 0.05, `loop climbs ${course.relief.gain}`);
  course.race = 'full';
  assert.ok(Math.abs(course.relief.gain / 948 - 1) < 0.07, `marathon climbs ${course.relief.gain}`);
  for (const id of ['loop', 'full']) { course.race = id; for (let s = 0; s < course.total; s += 20) assert.ok(Math.abs(course.grade(s)) < 0.105, `${id} ${s}: ${course.grade(s)}`); }
  course.race = 'full';
});

test('cheats: a set pace is held on any slope and nobody tires', () => {
  const b = new Body('city');
  b.cheat = { pace: 30, tireless: true };
  for (let i = 0; i < 600; i++) b.step(0.5, 0.85, 0.09, 20);
  assert.ok(Math.abs(b.v - 1000 / 30) < 0.1);
  assert.ok(b.gly > 390 && b.legs === 0 && b.cramp === 0);
});

test('the 29K loop uses stations 1 to 10 and 14, starts five minutes later and skips the spur', () => {
  const r = makeRace(course, 'loop');
  assert.deepEqual(r.stations.map((q) => q.no), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 14]);
  assert.equal(r.start * 60, 6 * 60 + 35);
  for (const c of r.cutoffs) assert.equal(wallClock(c.limit, r.start), c.label);
  assert.ok(!r.sights.some((v) => v.name === '折返點'));
  // the last station and the tunnel sit at the same places as in the marathon
  for (const [a, b] of [[r.stations.at(-1), STATIONS.at(-1)]]) {
    course.race = 'loop'; const p = course.pose(a.km * 1000);
    course.race = 'full'; const q = course.pose(b.km * 1000);
    assert.ok(Math.hypot(p.x - q.x, p.z - q.z) < 0.5);
  }
});

for (const id of ['loop', 'full']) test(`${id}: the runner never teleports between stretches of road`, () => {
  course.race = id;
  let a = course.pose(0);
  a = { x: a.x, z: a.z };
  for (let s = 5; s < course.total; s += 5) {
    const p = course.pose(s);
    assert.ok(Math.hypot(p.x - a.x, p.z - a.z) < 9, `jump at ${s}`);
    a = { x: p.x, z: p.z };
  }
  course.race = 'full';
});

for (const id of ['loop', 'full']) for (const k of Object.keys(LEVELS)) test(`${id}, ${k}: good pacing and fuelling lands near the goal`, () => {
  const b = run(k, sensible, 1, id);
  assert.ok(Math.abs(b.t / b.goal - 1) < 0.07, `${clock(b.t)} for a goal of ${clock(b.goal)}`);
  assert.ok(b.gly > 30, `glycogen left ${b.gly}`);
});

test('no food means the wall, after 28 km', () => {
  const b = run('city', { effort: sensible.effort, eat: (x) => x.take('water') });
  const good = run('city', sensible);
  assert.ok(b.gly < 30);
  assert.ok(b.t > good.t + 480, `${clock(b.t)} against ${clock(good.t)}`);
});

test('starting too fast costs time overall', () => {
  const b = run('city', { effort: (x, km) => (km < 14 ? 1.0 : 0.85), eat: sensible.eat });
  assert.ok(b.t > run('city', sensible).t, clock(b.t));
});

test('skipping water is worse than drinking, and drowning yourself is no better', () => {
  const none = run('city', { effort: sensible.effort, eat: (x) => x.take('gel') });
  assert.ok(none.dry > 0.03, `dry ${none.dry}`);
  const b = new Body('city');
  for (let i = 0; i < 12; i++) b.take('water');
  assert.ok(b.capacity < 0.85);
});

test('stations are in order, every item exists, cut-offs match the brochure', () => {
  assert.equal(new Set(STATIONS.map((s) => s.no)).size, 14);
  STATIONS.reduce((a, s) => { assert.ok(s.km > a); return s.km; }, 0);
  for (const s of STATIONS) for (const i of s.items) assert.ok(ITEMS[i], i);
  assert.deepEqual(makeRace(course, 'full').cutoffs.map((c) => c.label), ['09:00', '11:30', '13:00']);
});

test('the field spreads out and mostly finishes inside the limit', () => {
  const f = new Field(course);
  f.update(3600);
  const s = f.people.filter((p) => !p.half).map((p) => p.s).sort((a, b) => a - b);
  assert.ok(s[500] > 7000 && s[500] < 10500, `median after an hour ${s[500]}`);
  f.update(6.5 * 3600);
  const done = f.people.filter((p) => !p.half && p.s >= course.total - 1).length;
  assert.ok(done > 850 && done < 1000, `${done} finished`);
  const g = new Field(course, 'loop');
  g.update(4.5 * 3600);
  const loop = g.people.filter((p) => p.half), home = loop.filter((p) => p.s >= course.total29 - 1).length;
  assert.equal(loop.length, 4000);
  assert.ok(home > 3400 && home < 4000, `${home} finished the loop`);
  assert.ok(g.rank(course.total29) > 3400, 'everyone already home counts as ahead');
});
