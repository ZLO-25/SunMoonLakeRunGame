// What a marathon does to a body: energy, water, salt, heat, legs. No rendering in here.
import { minetti } from './course.js';
import { clamp, lerp } from './util.js';

const MASS = 62; // kg
const COST = 4.1; // J per kg per flat metre, gross
export const GLYCOGEN = 440; // g usable at the start line after two days of carbohydrate loading
const WATER_FULL = 0.9; // litres the stomach holds comfortably

export const LEVELS = {
  first: { name: '新手', goal: 6 * 3600, loop: 4 * 3600, note: '邊跑邊看，離關門不遠' },
  city: { name: '市民', goal: 5 * 3600, loop: (10 / 3) * 3600, note: '最多人的速度' },
  club: { name: '進階', goal: 4 * 3600, loop: (8 / 3) * 3600, note: '已有長跑習慣' },
  elite: { name: '菁英', goal: 3 * 3600, loop: 2 * 3600, note: '丘陵賽道很硬' },
};

// ml water, g carbohydrate, mg sodium, seconds to take, cooling
export const ITEMS = {
  water: { name: '水', ml: 120, carb: 0, na: 0, sec: 4 },
  sport: { name: '運動飲料', ml: 120, carb: 8, na: 60, sec: 4 },
  gel: { name: '能量膠', ml: 0, carb: 25, na: 60, sec: 5 },
  banana: { name: '香蕉', ml: 20, carb: 23, na: 0, sec: 9 },
  salt: { name: '鹽', ml: 0, carb: 0, na: 390, sec: 4 },
  cookie: { name: '餅乾', ml: 0, carb: 16, na: 90, sec: 8 },
  sponge: { name: '海綿沖水', ml: 0, carb: 0, na: 0, sec: 5, cool: 0.35 },
  mochi: { name: '烤麻糬', ml: 0, carb: 24, na: 20, sec: 14 },
  egg: { name: '茶葉蛋', ml: 0, carb: 1, na: 160, sec: 16 },
  fish: { name: '炸魚', ml: 0, carb: 6, na: 210, sec: 16 },
  tofu: { name: '豆干', ml: 0, carb: 4, na: 180, sec: 10 },
  marsh: { name: '棉花糖', ml: 0, carb: 17, na: 10, sec: 6 },
  ice: { name: '冰棒', ml: 70, carb: 16, na: 0, sec: 20, cool: 0.45 },
  soup: { name: '熱湯', ml: 150, carb: 3, na: 480, sec: 14 },
};

/** Air temperature by clock hour, a typical early-November day at 750 m. */
export const airTemp = (h) => 15.5 + 9.5 * Math.sin((clamp(h - 6.2, 0, 8) / 8) * Math.PI * 0.5);

export class Body {
  constructor(level = 'city', rand = Math.random, race = 'full') {
    this.level = LEVELS[level];
    this.goal = race === 'loop' ? this.level.loop : this.level.goal;
    this.rand = rand;
    // threshold speed: a well-paced marathon sits near 85% of it; the course costs about 5% extra
    this.vth = (42195 * 1.05) / this.level.goal / 0.85;
    this.pth = this.vth * COST;
    this.t = 0; this.s = 0; this.v = 0;
    this.gly = GLYCOGEN;
    this.gut = { carb: 0, ml: 0 };
    this.loss = 0; // litres of water down
    this.na = 0; // grams of sodium down
    this.legs = 0; // 0 fresh .. 1 wrecked
    this.heat = 0; // degrees above resting core temperature
    this.reserve = 1; // short bursts above threshold
    this.cramp = 0; // seconds left
    this.hr = 72;
    this.pause = 0; // seconds still spent at a table
    this.kcal = 0;
    this.taken = {};
    this.rate = { watt: 0, share: 0, carb: 0, sweat: 0 }; // what is being spent right now: watts, part of it from carbohydrate, g an hour, litres an hour
    this.events = [];
    this.cheat = { pace: 0, tireless: false }; // seconds per kilometre (0 = run honestly), and a body that never tires
  }
  #refresh() {
    this.gly = Math.max(this.gly, GLYCOGEN * 0.9); this.loss = Math.min(this.loss, 0); this.na = Math.min(this.na, 0);
    this.legs = 0; this.heat = Math.min(this.heat, 0.6); this.reserve = 1; this.cramp = 0; this.pause = 0; this.blown = false;
  }
  /** Fraction of fresh speed the body can give right now. */
  get capacity() {
    const wall = lerp(0.62, 1, clamp(this.gly / 55, 0, 1));
    const dry = 1 - clamp(this.dry - 0.02, 0, 0.06) * 3.2;
    const salt = 1 - clamp(this.na - 3, 0, 3) * 0.02;
    const legs = 1 - clamp(this.legs - 0.55, 0, 0.6) * 0.6;
    const hot = 1 - clamp(this.heat - 1.7, 0, 1.6) * 0.16;
    const belly = 1 - clamp(this.gut.ml / 1000 - WATER_FULL, 0, 0.8) * 0.3 - clamp(this.gut.carb - 60, 0, 60) * 0.003;
    return wall * dry * salt * legs * hot * belly;
  }
  get dry() { return this.loss / MASS; }

  speedFor(effort, grade) {
    const flat = effort * this.vth * this.capacity;
    const v = (effort * this.pth * this.capacity) / ((COST * minetti(clamp(grade, -0.1, 0.1))) / 3.6);
    return Math.min(v, flat * 1.18); // legs, not lungs, set the limit downhill
  }

  take(id) {
    const f = ITEMS[id];
    this.gut.ml += f.ml; this.gut.carb += f.carb;
    this.na = Math.max(-0.6, this.na - f.na / 1000);
    this.heat = Math.max(0, this.heat - (f.cool ?? 0));
    this.pause += f.sec;
    this.taken[id] = (this.taken[id] ?? 0) + 1;
  }

  step(dt, effort, grade, temp) {
    this.t += dt;
    if (this.cheat.tireless || this.cheat.pace) this.#refresh();
    if (this.cheat.pace) {
      this.v += (1000 / this.cheat.pace - this.v) * (1 - Math.exp(-dt / 0.8));
      this.s += this.v * dt;
      this.hr += (150 - this.hr) * (1 - Math.exp(-dt / 25));
      this.kcal += (this.v * dt * COST * MASS) / 4184;
      return;
    }
    let e = clamp(effort, 0, 1.2);
    if (e > 0.93) this.reserve = Math.max(0, this.reserve - 0.04 * (e - 0.93) ** 1.8 * dt); // an hour at threshold, minutes above
    else this.reserve = Math.min(1, this.reserve + ((0.93 - e) * dt) / 700);
    if (this.reserve <= 0 && !this.blown) { this.blown = true; this.events.push('blown'); }
    if (this.reserve > 0.3) this.blown = false;
    if (this.blown) e = Math.min(e, 0.76);
    if (this.cramp > 0) { this.cramp -= dt; e = Math.min(e, 0.42); }
    if (this.pause > 0) { this.pause -= dt; e = Math.min(e, 0.3); } // shuffle past the tables
    const cap = this.capacity;
    const goal = this.speedFor(e, grade);
    this.v += (goal - this.v) * (1 - Math.exp(-dt / 3));
    const ds = this.v * dt;
    this.s += ds;

    const watt = e * this.pth * cap * MASS; // metabolic
    this.kcal += (watt * dt) / 4184;
    const share = clamp(0.36 + (e - 0.5) * 1.12, 0.3, 1);
    const need = (watt * dt * share) / 16700; // g carbohydrate
    const absorb = Math.min(this.gut.carb, dt / 60); // about 1 g a minute gets through
    this.rate = { watt, share, carb: (need / dt) * 3600, sweat: 0 };
    this.gut.carb -= absorb;
    this.gly = clamp(this.gly + absorb - need, 0, GLYCOGEN);
    const sip = Math.min(this.gut.ml, (850 / 3600) * dt);
    this.gut.ml -= sip;
    const sweat = ((0.16 + 0.78 * e * cap * (0.62 + clamp(temp - 10, 0, 20) * 0.045)) * dt * Math.sqrt(this.vth / 3.2)) / 3600;
    this.rate.sweat = (sweat / dt) * 3600;
    this.loss = Math.max(-0.4, this.loss + sweat - sip / 1000);
    this.na += sweat * 0.85;
    const target = clamp((e - 0.35) * 1.75 * cap + clamp(temp - 16, 0, 14) * 0.055 + Math.max(0, this.dry - 0.015) * 14, 0, 3.6);
    this.heat += (target - this.heat) * (1 - Math.exp(-dt / 1500));
    const down = clamp(-grade, 0, 0.1);
    this.legs = clamp(this.legs + (ds / 42195) * 0.66 * (0.52 + 1.05 * e ** 6) * (1 + down * 5.5 * (this.v / this.vth)), 0, 1.2);

    if (this.cramp <= 0 && this.legs > 0.42) {
      // tired nerves and muscles first, salt a distant second (Miller 2022)
      const risk = clamp(this.legs - 0.42, 0, 1) * clamp(e - 0.6, 0, 1) * (0.28 + 0.1 * clamp(this.na - 1.7, 0, 3)) * 0.0045;
      if (this.rand() < risk * dt) { this.cramp = 45 + this.rand() * 50; this.events.push('cramp'); }
    }
    const beat = 62 + 122 * clamp(e * 0.93, 0, 1.05) + this.heat * 4 + Math.max(0, this.dry) * 190;
    this.hr += (clamp(beat, 60, 196) - this.hr) * (1 - Math.exp(-dt / 25));
    if (!this.warned && this.gly < 55) { this.warned = true; this.events.push('wall'); }
    if (!this.thirst && this.dry > 0.025) { this.thirst = true; this.events.push('dry'); }
    if (this.dry < 0.018) this.thirst = false;
    if (this.gly > 90) this.warned = false;
  }
}

export const clock = (t) => { const s = Math.max(0, Math.floor(t)); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
export const wallClock = (t, start = 6.5) => { const s = Math.round(start * 3600) + t; return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`; };
export const pace = (v) => { if (v < 0.4) return '--:--'; const p = 1000 / v; return `${Math.floor(p / 60)}:${String(Math.floor(p % 60)).padStart(2, '0')}`; };
