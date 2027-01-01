// One race: input, the clock, the body, the tables, the camera.
import * as THREE from 'three';
import { Field, makeRace } from './race.js';
import { makeRoom, squeeze } from './raceday.js';
import { Coach } from './coach.js';
import { touch } from './hud.js';
import { Body, ITEMS, airTemp, clock, pace, wallClock } from './sim.js';
import { clamp, lerp, smooth } from './util.js';

const KIT = { top: 0x0f8f96, trim: 0xf4f4f0, shoe: 0xff5a1f, cap: 0xf4f4f0, glasses: false, bib: true, no: 2026, tall: 1, wide: 1 };
const ME = { m: { ...KIT, who: 0, skin: 0xffeedd, bottom: 0x14171c, hair: 0x1a1512 }, f: { ...KIT, who: 4, skin: 0xfff2e6, bottom: 0x17233d, hair: 0x1a1512, cap: null } };
const stride = (v) => (v < 0.4 ? 'stand' : v < 1.9 ? 'walk' : v < 2.9 ? 'jog' : 'run');

/** What the cheat panel can change. `hour` null follows the race clock; `sky` null follows the real morning. */
const HONEST = () => ({ on: false, pace: 0, tireless: false, open: false, hour: null, sky: null, used: false });
const SKIES = { clear: { mist: 0, cloud: 0.05 }, cloudy: { mist: 0.25, cloud: 1 }, fog: { mist: 1.35, cloud: 0.6 } };

export class Game {
  constructor(world, hud, sound) {
    this.world = world; this.hud = hud; this.sound = sound; this.course = world.course;
    this.mode = 'menu'; this.beat = 0; this.scenic = true; this.first = true; this.paused = false;
    this.bob = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.2 : 0.75; this.yaw = 0; this.pitch = 0; this.real = 0; this.phase = 0; this.lane = this.wantLane = 1.6;
    this.keys = new Set(); this.cheat = HONEST(); this.coaching = true; this.stowed = true;
    this.pos = new THREE.Vector3();
    this.choose('loop');
    this.#input();
    addEventListener('resize', () => world.resize());
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.mode === 'race') this.pause(true); });
  }
  dirSign() { return 1; }

  /** Switch to the 29K loop or the full marathon before the start. */
  choose(id) {
    if (this.race?.id === id) return;
    this.course.race = id;
    this.race = makeRace(this.course, id);
    this.field = new Field(this.course, id);
    this.world.props.show(id);
  }
  start(level, speed, race = 'loop', runner = 'm') {
    this.choose(race); this.runner = runner; this.cheat = { ...this.cheat, used: this.cheat.on };
    this.body = new Body(level, Math.random, race); this.setup = { level, race }; this.held = null; this.coach = new Coach(); this.shown = null;
    this.speed = speed; this.effort = 0.84; this.gels = 4; this.mode = 'race'; this.count = 3.6;
    this.paused = false; this.head = undefined; this.lane = this.wantLane = 1.6; this.beat = 0; this.stirred = this.real; this.skipping = false;
    this.#rules();
    this.splits = []; this.seen = new Set(); this.passed = new Set(); this.table = null; this.here = {}; this.yaw = this.pitch = 0; this.rank = 1;
    this.sound.start();
    document.body.classList.remove('bare');
    this.hud.race(this.course, this.race); this.stow(true);
    this.hud.sight(this.race.sights[0]);
    this.seen.add(this.race.sights[0].name);
    this.draw(true);
  }
  setSpeed(v) { this.speed = v; }
  /** A pause always shows its way out at once. */
  pause(v) { this.paused = v; this.hud.n.resume.hidden = !v; }

  // ---------- leaving and coming back ----------
  /** Back to the title. The race stays where it is until a new one starts. */
  home() {
    if (this.mode === 'race') this.held = { body: this.body, table: this.table };
    else this.held = null;
    this.mode = 'menu'; this.paused = false; this.keys.clear();
    document.body.classList.remove('calm', 'bare');
    this.world.lens(false); this.world.force(null);
    this.sound.hush();
    this.hud.leave();
    this.preview();
  }
  resume() {
    if (!this.held) return;
    this.mode = 'race'; this.held = null; this.paused = false; this.stirred = this.real;
    this.hud.race(this.course, this.race); this.stow(true);
    this.#rules();
    this.draw(true);
  }
  again() { const { level, race } = this.setup; this.start(level, this.speed, race, this.runner); }

  // ---------- panels on a phone ----------
  /** Put the panels away or bring them back. On a phone only the button or a tap does this: never time, a drag, a pause or a change of view. */
  stow(v) {
    this.stowed = v;
    if (!touch) return;
    this.hud.stowed(v); this.#calm();
  }
  /** A tap on the picture closes whatever is on top of it, the nearest thing first. */
  #tapped() {
    const h = this.hud;
    if (h.panel) h.cheats();
    else if (this.stowed && h.carded()) { h.hushSight(); h.hushCoach(); }
    else if (this.stowed && performance.now() - (h.cardGone ?? -1e9) < 700) return; // meant for the card that has just faded
    else { if (!this.stowed) { h.hushSight(); h.hushCoach(); } this.stow(!this.stowed); }
  }
  #calm() {
    const quiet = touch ? this.stowed : this.first && !this.paused && !this.table && this.real - (this.stirred ?? 0) > 5;
    document.body.classList.toggle('calm', this.mode === 'race' && quiet);
  }

  // ---------- the running school ----------
  /** The player's body in the words the lessons use; null when no race has been run. */
  self() {
    const b = this.body;
    if (!b || (this.mode === 'menu' && !this.held)) return null;
    const c = this.cadence(b.v) * 120;
    return { b, km: b.s / 1000, grade: this.course.grade(Math.min(b.s, this.course.total - 1)), effort: this.effort, temp: airTemp(this.race.start + b.t / 3600), pace: pace(b.v), cadence: c, step: c ? (b.v * 60) / c : 0, gels: this.gels, trace: this.coach.trace, fake: !!b.cheat.pace };
  }
  /** The coach's sentence if it is still fresh, otherwise the whole list. */
  learn() { if (this.mode === 'race' && this.shown && this.real - this.shown.at < 60) this.hud.lesson(this.shown.id); else this.hud.school(); }
  #advise(real) {
    if (!this.coaching) return;
    const h = this.hud, q = this.coach.next(this.self(), real, this.table || this.count > 0 || this.skipping || performance.now() < h.sightUntil);
    if (q) { this.shown = { id: q.id, at: this.real }; h.coach(q); }
  }

  // ---------- cheats ----------
  setCheat(change) {
    Object.assign(this.cheat, change);
    if (!('on' in change)) this.cheat.on = true;
    if (this.cheat.on && this.mode === 'race') this.cheat.used = true;
    this.#rules();
  }
  #rules() {
    const c = this.cheat;
    if (this.body) this.body.cheat = c.on ? { pace: c.pace, tireless: c.tireless } : { pace: 0, tireless: false };
    this.world.force(c.on && c.sky ? SKIES[c.sky] : null);
  }
  /** Be somewhere else on the course at once. The clock moves to when a steady runner would be there. */
  jump(to) {
    if (this.mode !== 'race') return;
    const b = this.body, eq = this.course.eq, s = clamp(to, 0, this.course.total - 60), km = s / 1000;
    this.setCheat({});
    b.t = b.goal * eq[Math.min(eq.length - 1, Math.round(s / 20))] / eq.at(-1); b.s = s; b.pause = 0; b.events.length = 0;
    this.splits = this.splits.filter((q) => q.km <= km);
    for (let k = (this.splits.length + 1) * 5; k <= km && k < this.race.total / 1000 - 0.2; k += 5) this.splits.push({ km: k, t: b.goal * eq[Math.round(k * 50)] / eq.at(-1), v: this.course.total / b.goal, gly: b.gly });
    this.passed = new Set(this.race.cutoffs.filter((c) => c.km <= km).map((c) => c.km));
    this.seen = new Set(this.race.sights.filter((v) => v.km < km - 0.2).map((v) => v.name));
    this.count = 0; this.table = this.left = null; this.head = undefined; this.yaw = this.pitch = 0; this.lane = this.wantLane = 1.6;
    this.hud.hushSight();
    this.draw(true);
  }
  setEffort(v) { this.effort = clamp(v, 0.3, 1.15); }

  #input() {
    const view = this.world.renderer.domElement;
    addEventListener('keydown', (e) => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (k === 'Escape') { if (this.hud.close() || this.mode !== 'race') return; this.hud.pauseMenu(); return; }
      if (k === '?' || k === '/' || k === 'i') { e.preventDefault(); this.hud.help(); return; }
      if (k === 'k') { if (this.hud.open) this.hud.close(); else this.learn(); return; }
      if (this.mode !== 'race' || this.hud.open) return;
      if (k === 'b') { this.hud.cheats(); return; }
      if (e.target.closest?.('input, select') && e.key.startsWith('Arrow')) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(k)) e.preventDefault();
      this.keys.add(k); this.stirred = this.real;
      if (e.repeat) return;
      if (k === ' ') this.pause(!this.paused);
      if (k === 'c') this.first = !this.first;
      if (k === 'n') this.skip();
      if (k === 'v') { this.bob = this.bob > 0.5 ? 0.2 : 0.75; this.hud.say(this.bob > 0.5 ? '頭部晃動：像真的在跑' : '頭部晃動：少，比較不會暈'); }
      if (k === 'h') document.body.classList.toggle('bare');
      if (k === 'g') this.gel();
      if (k === 'm') this.sound.on = !this.sound.on;
      if (k === 'z' || k === 'x') { const o = [1, 5, 12, 30], i = o.indexOf(this.speed); this.speed = o[clamp(i + (k === 'x' ? 1 : -1), 0, 3)]; }
      if (this.table && /^[1-9]$/.test(k)) { const id = this.table.items[k - 1]; if (id) this.take(id); }
      if (k === 'Enter' && this.table) { e.preventDefault(); this.leave(); }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key));
    addEventListener('blur', () => this.keys.clear());
    let drag = null, tap = null;
    view.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; tap = { x: e.clientX, y: e.clientY, at: e.timeStamp, calm: document.body.classList.contains('calm') }; view.setPointerCapture(e.pointerId); });
    addEventListener('pointermove', () => (this.stirred = this.real));
    view.addEventListener('pointermove', (e) => {
      if (!drag) return;
      this.yaw += (drag[0] - e.clientX) * 0.005; this.pitch = clamp(this.pitch + (drag[1] - e.clientY) * 0.003, -0.7, 0.9);
      drag = [e.clientX, e.clientY]; this.looked = this.real;
    });
    view.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'mouse' || !tap || this.mode !== 'race' || e.timeStamp - tap.at > 500 || Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 14) return;
      if (touch) this.#tapped(); else this.stirred = tap.calm ? this.real : -99;
    });
    for (const n of ['pointerup', 'pointercancel']) view.addEventListener(n, () => (drag = tap = null));
  }

  // ---------- food ----------
  take(id) {
    if (!this.table || this.mode !== 'race') return;
    this.body.take(id);
    this.here[id] = (this.here[id] ?? 0) + 1;
    this.sound.cup();
  }
  gel() {
    if (!this.gels) return;
    this.gels--; this.body.take('gel'); this.sound.cup();
    this.hud.say('吃下一包能量膠，大約 20 分鐘內慢慢吸收');
  }
  leave() { this.left = this.table; this.table = null; this.body.pause = Math.min(this.body.pause, 6); }
  /** Run on to just before the next sight. The body still pays for every metre, and eats at the tables on the way. */
  skip() {
    if (this.mode !== 'race' || this.skipping) return;
    const km = this.body.s / 1000, v = this.race.sights.find((q) => q.km * 1000 - 240 > this.body.s + 150), end = this.race.total;
    if (!v && end - this.body.s < 700) return;
    this.skipping = true;
    this.hud.blink(`跑向${v ? v.name : '終點'}，還有 ${((v ? v.km : end / 1000) - km).toFixed(1)} 公里`, () => { this.#fastForward(v ? v.km * 1000 - 240 : end - 500); this.skipping = false; });
  }
  #fastForward(to) {
    const b = this.body;
    this.count = 0; this.paused = false;
    let fed = null, over = false;
    while (b.s < to && !over) {
      b.step(0.5, this.effort, this.course.grade(b.s), airTemp(this.race.start + b.t / 3600));
      this.coach.log(b);
      over = this.#marks();
      if (this.table && this.table !== fed) {
        fed = this.table;
        const want = this.advice(), good = { water: (f) => f.ml > 60, carb: (f) => f.carb > 12, na: (f) => f.na > 150, cool: (f) => f.cool };
        for (const id of new Set(['water', ...want.map((w) => fed.items.find((i) => good[w](ITEMS[i]))).filter(Boolean)])) { b.take(id); this.here[id] = 1; }
        b.pause = Math.min(b.pause, 25);
      }
      if (this.gels && b.gly < 190 && b.gut.carb < 6) { this.gels--; b.take('gel'); }
    }
    b.events.length = 0;
    if (over) return;
    this.head = undefined; this.yaw = this.pitch = 0; this.lane = this.wantLane = 1.6;
    this.hud.hushSight();
    this.draw(true);
  }
  advice() {
    const b = this.body, out = [];
    if (b.dry > 0.012 && b.gut.ml < 450) out.push('water');
    if (b.gut.carb < 28 && b.gly < 400) out.push('carb');
    if (b.na > 1.1) out.push('na');
    if (b.heat > 1.5) out.push('cool');
    return out;
  }

  // ---------- step ----------
  /** Time multiplier right now: slows by itself for tables and sights when asked to. */
  rate() {
    if (this.speed <= 3) return this.speed;
    if (this.body.cheat.pace) return Math.max(1, Math.min(this.speed, 160 / this.body.v)); // the scenery can be laid out at 160 m a second, no faster
    if (this.table) return Math.min(this.speed, 3);
    let r = this.speed;
    if (this.scenic) {
      const km = this.body.s / 1000;
      for (const st of this.race.stations) { const d = (st.km - km) * 1000; if (d > 0 && d < 160) r = Math.min(r, lerp(3, this.speed, d / 160)); }
      for (const v of this.race.sights) { const d = Math.abs(v.km - km) * 1000; if (v.km > 0 && d < 260) r = Math.min(r, lerp(4, this.speed, smooth(90, 260, d))); }
    }
    return Math.max(1, r);
  }

  advance(real) {
    const b = this.body, h = this.hud;
    const push = (this.keys.has('ArrowUp') || this.keys.has('w') ? 1 : 0) - (this.keys.has('ArrowDown') || this.keys.has('s') ? 1 : 0);
    if (push && b.cheat.pace) this.setCheat({ pace: clamp(this.cheat.pace * Math.exp(-push * real * 0.9), 10, 600) });
    else if (push) this.setEffort(this.effort + push * real * 0.16);
    const side = (this.keys.has('ArrowRight') || this.keys.has('d') ? 1 : 0) - (this.keys.has('ArrowLeft') || this.keys.has('a') ? 1 : 0);
    this.wantLane += side * real * 2.4;
    if (this.count > 0) {
      const n = Math.ceil(this.count - 0.6);
      this.count -= real;
      const m = Math.ceil(this.count - 0.6);
      if (m !== n) { h.say(m > 0 ? String(m) : touch ? '起跑！調強度按「打開面板」' : '起跑！'); this.sound.chime(m <= 0); }
      if (this.count > 0.6) return;
      if (this.count > 0) this.count = 0;
    }
    let left = real * this.rate();
    while (left > 0) {
      const dt = Math.min(left, 0.5);
      left -= dt;
      b.step(dt, this.effort, this.course.grade(b.s), airTemp(this.race.start + b.t / 3600));
      this.coach.log(b);
      if (this.#marks()) return;
    }
    for (const e of b.events.splice(0)) {
      const t = { cramp: '抽筋了！先放慢，把肌肉慢慢拉長', wall: '撞牆了：肝醣快用完，趕快補醣並降低強度', dry: '脫水超過 2.5%，下一站多喝水', blown: '氣力放盡，強度太高撐不住了' }[e];
      h.say(t, true); this.sound.chime(false); this.coach.event(e);
    }
    this.#advise(real);
  }
  /** Split times, tables, sights, cut-offs. Returns true when the race is over. */
  #marks() {
    const b = this.body, km = b.s / 1000, spur = [1, 2].includes(this.course.locate(b.s).span), end = this.race.total / 1000;
    const at = this.course.locate(b.s);
    this.wantLane = clamp(this.wantLane, spur ? 0.6 : lerp(-3.7, -0.75, squeeze(at.road, at.u)), 3.7);
    const next = (this.splits.length + 1) * 5;
    if (km >= next && next < end - 0.2) this.#split(next);
    for (const v of this.race.sights) if (!this.seen.has(v.name) && km > v.km - 0.12) { this.seen.add(v.name); this.hud.sight(v); }
    const st = this.race.stations.find((q) => km > q.km - 0.03 && km < q.km + 0.045);
    if (st && st !== this.table && st !== this.left && !b.cheat.pace) { this.table = st; this.here = {}; this.wantLane = 2.9; }
    if (!st) { if (this.table && !Object.keys(this.here).length) this.hud.say(`沒拿東西就離開了補給站 ${this.table.no}`); this.table = this.left = null; }
    for (const c of this.race.cutoffs) if (!this.passed.has(c.km)) {
      if (b.t > c.limit && !(this.cheat.on && this.cheat.open)) { this.#end(false, `在「${c.at}」被關門`, `${c.label} 的關門時間到了，你在 ${km.toFixed(1)} 公里處，收容車來接你。`); return true; }
      if (km >= c.km) { this.passed.add(c.km); if (c.km < end) this.hud.say(`通過${c.at}關門點，提早 ${clock(c.limit - b.t)}`); }
    }
    if (b.s >= this.course.total) { b.s = this.course.total; this.#split(end); this.#end(true); return true; }
    return false;
  }
  /** Metres on the level that would have cost as much as the course up to here. */
  #even(km) { const eq = this.course.eq; return eq[Math.min(eq.length - 1, Math.round(km * 50))]; }
  #split(km) {
    const p = this.splits.at(-1) ?? { km: 0, t: 0 }, b = this.body;
    this.splits.push({ km, t: b.t, v: ((km - p.km) * 1000) / (b.t - p.t), flat: (this.#even(km) - this.#even(p.km)) / (b.t - p.t), gly: b.gly });
  }
  #end(ok, title = '', line = '') {
    const b = this.body, tips = [], tip = (text, id) => tips.push([text, id]);
    this.mode = 'done'; this.table = null;
    this.field.update(b.t);
    const first = this.splits[0]?.flat, rest = this.splits.slice(1, 6).reduce((s, q, _, a) => s + q.flat / a.length, 0); // hills taken out
    if (first && rest && first > rest * 1.07) tip('把坡度算進去，前 5 公里的力氣還是明顯比後面重。起跑刻意壓低一點，後段會省下更多時間。', 'pace');
    if (b.gly < 60) tip(`肝醣幾乎見底。這場燒掉約 ${Math.round(b.kcal)} 大卡，身體只存得下一部分，每 20 到 30 分鐘要補一包能量膠或一根香蕉，約 25 克醣。`, 'wall');
    if (b.dry > 0.025) tip('脫水超過體重 2.5%，心率會上升、配速會掉。每一站渴了就喝幾口，比忍到最後再灌有用。', 'drink');
    if (b.na > 2.4) tip('流失的鈉補得不多。流很多汗的長距離，可以用運動飲料、鹽或熱湯補一點。', 'salt');
    if (b.legs > 0.85) tip(this.race.id === 'loop' ? '雙腿耗損很重。玄奘寺到頭社的長下坡如果衝太快，最後 3 公里的爬坡就要還。' : '雙腿耗損很重。30 公里前的長下坡如果衝太快，最後 9 公里的爬坡就要還。', 'downhill');
    if (!ok) tip((this.race.id === 'loop' ? '頭社到隧道還要爬升約 150 公尺' : '最後 10 公里幾乎都在爬坡') + '，前段要替它留時間。把強度往上調 3% 到 5%，或在補給站少停幾秒，都能多換幾分鐘。', 'uphill');
    if (this.cheat.used) tips.splice(0, 9, ['這場用過外掛，成績和名次只供參考。想知道自己真正的實力，到首頁把外掛關掉再跑一次。']);
    if (!tips.length) tip(this.race.id === 'loop' ? '配速和補給都很穩。想更快，可以把玄奘寺之後的下坡放輕鬆，把力氣留給頭社之後的最後一段爬坡。' : '配速和補給都很穩。想更快，可以把 26 到 32 公里的下坡放輕鬆，把力氣留給回程爬坡。', 'downhill');
    const goal = b.goal, loop = this.race.id === 'loop', at = wallClock(b.t, this.race.start);
    if (ok) line = b.t <= goal ? `達成 ${clock(goal)} 的目標，在 ${at} 回到向山。` : `在 ${at} 回到向山，比目標慢 ${clock(b.t - goal)}。`;
    this.sound.chime(ok);
    this.hud.finish({ ok, cheated: this.cheat.used, title, line, t: b.t, s: b.s, rank: this.field.rank(b.s), size: this.field.size, kcal: b.kcal, splits: this.splits, taken: b.taken, tips, met: this.coach.seen });
  }

  // ---------- picture ----------
  people() {
    const c = this.course, out = [], me = this.pos, t = this.body?.t ?? -30, q = {}, eye = this.world.camera.position;
    this.field.update(t);
    for (const p of this.field.people) {
      if (p.s >= (p.half ? c.total29 : c.full) - 1) continue;
      let s = p.s;
      if (t < p.start) s = Math.max(0, 2 - p.start * 0.28 % 60); // queueing behind the line
      const loc = p.half ? c.locate29(s) : c.locate42(s), r = loc.road, i = Math.min(r.n - 1, Math.round(loc.u / r.step));
      if (Math.abs(r.x[i] - me.x) > 210 || Math.abs(r.z[i] - me.z) > 210) continue;
      const spur = loc.span === 1 || loc.span === 2;
      let lane = spur ? p.lane : (p.lane - 0.6) * 2.35 - 3.3;
      if (!spur) lane = makeRoom(lane, squeeze(r, loc.u));
      c.pose(s, lane, q, loc);
      let d = Math.hypot(q.x - me.x, q.z - me.z);
      if (d < 1.3) { lane += (lane >= this.lane ? 1 : -1) * (1.3 - d); c.pose(s, lane, q, loc); }
      if (Math.hypot(q.x - eye.x, q.z - eye.z) < (this.first ? 0.8 : 3.1)) continue; // never fill the lens
      const slow = p.T > (p.half ? 4.2 : 6.1) * 3600 && q.grade > 0.03;
      out.push({ id: p.id, x: q.x, y: q.y + 0.03, z: q.z, heading: q.heading, clip: t < p.start ? 'stand' : slow ? 'walk' : stride(p.v ?? 2.8), phase: p.ph + this.beat * (slow ? 0.8 : p.cad / 2.8), d });
    }
    for (const w of this.world.props.staff) {
      const d = Math.hypot(w.x - me.x, w.z - me.z);
      if (d < 160) out.push({ ...w, d, phase: w.ph + this.real * w.rate });
    }
    out.sort((a, b) => a.d - b.d);
    this.mates = out.findIndex((p) => p.d > 7);
    return out;
  }
  place() { // put runner and camera
    const w = this.world, cam = w.camera, s = this.body?.s ?? 2, p = this.course.pose(s, this.lane);
    this.pos.set(p.x, p.y, p.z);
    this.grade = p.grade;
    const run = this.mode === 'race' && this.body.v > 0.3, clip = stride(this.body?.v ?? 0), phase = run ? this.beat : this.real * 0.3;
    this.stance = { clip, phase };
    w.lens(this.first, run ? this.body.v * this.rate() : 0);
    cam.rotation.order = 'YXZ';
    if (this.first) {
      const a = this.course.pose(Math.min(s + 9, this.course.total), this.lane);
      this.head = turn(this.head ?? p.heading, Math.atan2(-(a.x - p.x) || -p.dx, -(a.z - p.z) || -p.dz), 0.12);
      // the head moves as it did in the motion capture; the neck holds the gaze steady, all but a trace
      const e = w.crowd.eyes(ME[this.runner ?? 'm'].who, clip, phase, this.e ??= [0, 0, 0]), hx = Math.cos(this.head), hz = -Math.sin(this.head), k = this.bob;
      const side = e[0] * k, up = 1.6 + (e[1] - 1.6) * (0.35 + 0.65 * k), out = 0.1 + (e[2] - 0.1) * 0.5;
      cam.position.set(p.x + hx * side + hz * out, p.y + 0.03 + up, p.z + hz * side - hx * out);
      const step = Math.sin(phase * Math.PI * 4), sway = Math.sin(phase * Math.PI * 2), a1 = run ? k * clamp(this.body.v / 3, 0.4, 1.2) : 0;
      cam.rotation.set(this.pitch - 0.075 + Math.atan(p.grade) * 0.75 + step * 0.0045 * a1, this.head + this.yaw + sway * 0.004 * a1, sway * 0.0075 * a1);
    } else {
      // trail along the course itself, so the camera never cuts through a hillside
      const back = this.course.pose(Math.max(0, s - 5.2), this.lane * 0.75 - 0.7), k = s < 5.2 ? 5.2 - s : 0;
      let x = back.x - back.dx * k, z = back.z - back.dz * k, y = Math.max(back.y, p.y - 0.4) + 2.35;
      if (Math.abs(this.yaw) > 0.01) { // orbit when looking round, staying above the ground
        const dx = x - p.x, dz = z - p.z, c = Math.cos(this.yaw), n = Math.sin(this.yaw);
        x = p.x + dx * c + dz * n; z = p.z - dx * n + dz * c;
        y = Math.max(y, w.land.height(x, z) + 1.2);
      }
      y += Math.max(0, -this.pitch) * 6;
      const at = new THREE.Vector3(p.x, p.y + 1.45 + Math.max(0, this.pitch) * 6, p.z);
      const f = this.course.pose(Math.min(s + 12, this.course.total), this.lane);
      if (Math.abs(this.yaw) < 0.4) at.lerp(new THREE.Vector3(f.x, f.y + 1.5, f.z), 0.35);
      cam.position.set(x, y, z);
      cam.up.set(0, 1, 0);
      cam.lookAt(at);
    }
  }
  draw(settle = false) {
    const w = this.world, t = this.body?.t ?? -30;
    this.place();
    if (settle) w.settle(this.pos.x, this.pos.z); else w.stream(this.pos.x, this.pos.z, this.mode === 'race' && !this.paused ? (this.body?.v ?? 0) * this.rate() : 0);
    const crowd = this.people();
    if (this.mode !== 'done') {
      const p = this.course.pose(this.body?.s ?? 2, this.lane), v = this.body?.v ?? 0;
      crowd.unshift({ id: 'me', look: ME[this.runner ?? 'm'], x: p.x, y: p.y + 0.03, z: p.z, heading: p.heading, ...this.stance, d: 0, eyes: this.first });
    }
    w.ring.visible = this.mode === 'race' && !this.first;
    w.ring.position.set(this.pos.x, this.pos.y + 0.09, this.pos.z);
    w.camera.updateMatrixWorld();
    w.crowd.draw(crowd, w.camera);
    w.places.update(t + 3000, true);
    w.props.update(t);
    w.render(this.cheat.on && this.cheat.hour != null ? this.cheat.hour : this.race.start + t / 3600, this.pos, this.real);
  }
  /** The title picture: sunrise over the lake from the shore road. */
  preview(settle = true) {
    const w = this.world, p = this.course.pose(1500, -3), cam = w.camera;
    this.beat ??= 0;
    this.pos.set(p.x, p.y, p.z);
    cam.position.set(p.x, p.y + 7.5, p.z); cam.rotation.order = 'YXZ';
    cam.rotation.set(-0.05, p.heading - 0.9 + Math.sin(this.real * 0.05) * 0.18, 0);
    if (settle) w.settle(p.x, p.z);
    w.ring.visible = false;
    w.crowd.draw([]);
    w.places.update(this.real + 60, true);
    w.render(7.05, this.pos, this.real);
  }

  /** Strides a second (two steps each). */
  cadence(v) { return v > 0.3 ? clamp(1.05 + v * 0.13, 1, 2.4) * (v < 2 ? 0.8 : 1) : 0; }
  frame(real) {
    this.real += real;
    if (this.mode === 'race' && !this.paused && !this.hud.open) {
      this.advance(real);
      this.lane += clamp(this.wantLane - this.lane, -real * 2.2, real * 2.2);
      // feet keep a human rhythm even when the clock is fast
      const v = this.body.v, cad = this.cadence(v), before = this.beat;
      this.beat += real * cad;
      const off = this.world.crowd.footfall(ME[this.runner].who, stride(v)), k = Math.floor((this.beat - off) * 2);
      if (Math.floor((before - off) * 2) !== k) {
        this.sound.step(clamp(v / 3.2, 0.4, 1), k % 2 ? 1 : -1);
        if (k % 2 === 0) this.sound.breath(clamp((this.effort - 0.45) * 2 + this.grade * 4, 0.25, 1.3), k % 4 === 0); // two steps in, two steps out
      }
      if (!this.drag && this.real - (this.looked ?? -9) > 2.5) { this.yaw *= Math.exp(-real * 1.8); this.pitch *= Math.exp(-real * 1.8); }
    } else if (this.mode === 'menu') { this.preview(false); return; }
    this.draw();
    this.#calm();
    if (this.mode === 'race') this.#show(real);
  }
  #show(real) {
    this.tick = (this.tick ?? 0) - real;
    if (this.tick > 0) return;
    this.tick = 0.12;
    const b = this.body, km = b.s / 1000;
    this.rank = this.field.rank(b.s);
    const avg = b.t > 30 ? b.s / b.t : b.vth * 0.85, eq = this.course.eq, done = eq[Math.min(eq.length - 1, Math.floor(b.s / 20))];
    this.hud.update({ body: b, effort: this.effort, grade: this.grade, gels: this.gels, speed: this.speed, scenic: this.scenic, sound: this.sound.on, paused: this.paused, rank: this.rank, avg,
      eta: b.s > 300 ? b.t + (eq.at(-1) - done) / (done / b.t) : b.goal, cut: this.race.cutoffs.find((c) => c.km > km), cheat: this.cheat, y: this.pos.y, x: this.pos.x, z: this.pos.z });
    this.hud.station(this.table, this.table ? this.advice() : [], this.here);
    this.sound.ambient(this.world.land.coverAt(this.pos.x, this.pos.z, 0) * 0.6 + 0.4, this.table || b.s < 200 || b.s > this.race.total - 300 ? 1 : 0.12, b.v / 4, { near: this.mates, tunnel: this.course.locate(b.s).road.inTunnel(this.course.locate(b.s).u, 0) });
  }
  loop() {
    let last = performance.now(), slow = 0;
    const go = (now) => {
      requestAnimationFrame(go);
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      this.frame(dt);
      // lighten the picture, a step at a time, if the machine cannot keep up
      slow = lerp(slow, dt, 0.03);
      const w = this.world, busy = this.mode === 'race' && !this.paused && !document.hidden, since = this.real - (this.scaled ?? 0);
      if (!busy || document.hidden) { slow = 0.0167; this.scaled = this.real; } // a tab in the background is throttled, which says nothing about the machine
      else if (slow > 0.034 && (w.scale ?? 1) > 0.56 && since > 4) { w.ease(-1); this.limit = w.scale; this.scaled = this.real; }
      else if (slow < 0.019 && (w.scale ?? 1) < 0.99 && since > 9 && !(this.limit <= w.scale)) { w.ease(1); this.scaled = this.real; }
    };
    requestAnimationFrame(go);
  }
}
function turn(a, b, k) { return a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k; }
