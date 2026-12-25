// The course: three stretches of real road, and the order the race runs them.
//   ring  Xiangshan > Shuishe > Wenwu Temple > ropeway > Ita Thao > Xuanzang > Xuanguang > Toushe
//   spur  Toushe > Wudeng > turnaround on Route 21 (run out and back)
//   home  Toushe > Shuishe tunnel > Xiangshan
// The 29K lake loop is ring + home; the full marathon adds the spur, out and back.
import { clamp, lerp, smooth } from './util.js';

export const HALF = 4.3; // paved half width of the lake road, metres
const FOUR = 3.3; // Route 21 has two lanes each way: this much more on either side

export class Road {
  constructor(id, r) {
    this.id = id;
    this.len = r.len;
    this.n = r.n;
    this.step = r.len / (r.n - 1);
    this.x = new Float32Array(r.n);
    this.y = new Float32Array(r.n);
    this.z = new Float32Array(r.n);
    for (let i = 0; i < r.n; i++) {
      this.x[i] = r.p[i * 3];
      this.z[i] = -r.p[i * 3 + 1];
      this.y[i] = r.p[i * 3 + 2];
    }
    this.dx = new Float32Array(r.n);
    this.dz = new Float32Array(r.n);
    for (let i = 0; i < r.n; i++) {
      const a = Math.max(i - 1, 0), b = Math.min(i + 1, r.n - 1);
      const x = this.x[b] - this.x[a], z = this.z[b] - this.z[a], l = Math.hypot(x, z) || 1;
      this.dx[i] = x / l;
      this.dz[i] = z / l;
    }
    this.wide = Float32Array.from({ length: r.n }, (_, i) => (id === 'ring' ? 0 : FOUR * smooth(0, 70, i * this.step) * (id === 'home' ? smooth(0, 90, r.len - i * this.step) : 1)));
    this.tunnels = r.tunnels;
    this.bridges = r.bridges;
  }
  /** Point at u metres, off metres to the right of the direction of increasing u. */
  at(u, off = 0, out = {}) {
    const f = clamp(u / this.step, 0, this.n - 1.001), i = Math.floor(f), t = f - i;
    let dx = lerp(this.dx[i], this.dx[i + 1], t), dz = lerp(this.dz[i], this.dz[i + 1], t);
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    out.x = lerp(this.x[i], this.x[i + 1], t) - dz * off;
    out.z = lerp(this.z[i], this.z[i + 1], t) + dx * off;
    out.y = lerp(this.y[i], this.y[i + 1], t);
    out.dx = dx; out.dz = dz;
    out.grade = (this.y[i + 1] - this.y[i]) / this.step;
    return out;
  }
  /** Extra half width here, 0 on the lake road. */
  extra(u) { return this.wide[Math.round(clamp(u / this.step, 0, this.n - 1))]; }
  inTunnel(u, pad = 0) {
    const i = u / this.step;
    return this.tunnels.some(([a, b]) => i >= a - pad / this.step && i <= b + pad / this.step);
  }
}

export class Course {
  constructor(data) {
    this.full = data.total;
    this.race = 'full'; // which race `total`, `locate`, `pose`, `grade` and `eq` describe
    this.turn = data.turn;
    this.roads = Object.fromEntries(Object.entries(data.roads).map(([k, v]) => [k, new Road(k, v)]));
    let s = 0;
    this.spans = data.spans.map(([id, a, b]) => {
      const span = { road: this.roads[id], a, b, s0: s, dir: Math.sign(b - a), len: Math.abs(b - a) };
      s += span.len;
      return span;
    });
    this.scale = this.full / s; // a rounding-sized correction so the finish is exactly 42.195 km
    const { ring, home } = this.roads;
    this.split = ring.len * this.scale; // where the 29K leaves the marathon
    this.total29 = (ring.len + home.len) * this.scale;
    // metabolic length: flat-equivalent metres run by each 20 m mark
    this.eqStep = 20;
    this.eq42 = this.#equivalent((d) => this.locate42(d), this.full);
    this.eq29 = this.#equivalent((d) => this.locate29(d), this.total29);
  }
  get loop() { return this.race === 'loop'; }
  get total() { return this.loop ? this.total29 : this.full; }
  /** Height, slope and climbing of the chosen race, every 20 m: what the chart draws. */
  get relief() {
    const key = this.loop ? 'relief29' : 'relief42';
    if (this[key]) return this[key];
    const n = Math.floor(this.total / 20) + 1, y = new Float32Array(n), up = new Float32Array(n);
    for (let i = 0; i < n; i++) { y[i] = this.pose(i * 20).y; if (i) up[i] = up[i - 1] + Math.max(0, y[i] - y[i - 1]); }
    let hi = 0, lo = 0;
    y.forEach((v, i) => { if (v > y[hi]) hi = i; if (v < y[lo]) lo = i; });
    return (this[key] = { step: 20, n, y, up, hi, lo, gain: up[n - 1] });
  }
  /** Average slope between two distances. */
  slope(a, b) { a = Math.max(0, a); b = Math.min(this.total, b); return b > a ? (this.pose(b).y - this.pose(a).y) / (b - a) : 0; }
  get eq() { return this.loop ? this.eq29 : this.eq42; }
  locate(s) { return this.loop ? this.locate29(s) : this.locate42(s); }
  locate42(s) {
    const d = clamp(s, 0, this.full) / this.scale;
    let k = this.spans.findIndex((p) => d < p.s0 + p.len);
    if (k < 0) k = this.spans.length - 1;
    const p = this.spans[k];
    return { road: p.road, u: p.a + p.dir * (d - p.s0), dir: p.dir, span: k };
  }
  locate29(s) {
    const d = clamp(s, 0, this.total29) / this.scale, { ring, home } = this.roads;
    return d < ring.len ? { road: ring, u: d, dir: 1, span: 0 } : { road: home, u: d - ring.len, dir: 1, span: 3 };
  }
  /** World pose on the course; lane is metres to the runner's right of the centre line. On Route 21 the race has the
      right-hand carriageway to itself, so lanes shift over to it, and what stands beside the road moves out with the kerb. */
  pose(s, lane = 0, out = {}, loc = this.locate(s)) {
    const w = loc.road.extra(loc.u);
    loc.road.at(loc.u, (lane >= -4.05 ? lane + w : lane - w) * loc.dir, out);
    out.dx *= loc.dir; out.dz *= loc.dir; out.grade *= loc.dir;
    out.heading = Math.atan2(-out.dx, -out.dz);
    out.loc = loc;
    return out;
  }
  grade(s) {
    const a = this.pose(Math.max(s - 12, 0)).y, b = this.pose(Math.min(s + 12, this.total)).y;
    return (b - a) / (Math.min(s + 12, this.total) - Math.max(s - 12, 0));
  }
  #equivalent(locate, total) {
    const n = Math.ceil(total / this.eqStep) + 1, out = new Float32Array(n), a = {}, b = {};
    for (let i = 1; i < n; i++) {
      const s = i * this.eqStep;
      this.pose(s - this.eqStep, 0, a, locate(s - this.eqStep));
      this.pose(s, 0, b, locate(s));
      out[i] = out[i - 1] + this.eqStep * (minetti(clamp((b.y - a.y) / this.eqStep, -0.1, 0.1)) / 3.6);
    }
    return out;
  }
  /** Distance reached after running e flat-equivalent metres. */
  fromEq(e, table = this.eq) {
    let lo = 0, hi = table.length - 1;
    if (e >= table[hi]) return hi * this.eqStep + (e - table[hi]);
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (table[m] <= e) lo = m; else hi = m; }
    return (lo + (e - table[lo]) / (table[hi] - table[lo])) * this.eqStep;
  }
}

/** Energy cost of running on a slope, J per kg per metre (Minetti et al. 2002). */
export function minetti(i) {
  return 155.4 * i ** 5 - 30.4 * i ** 4 - 43.3 * i ** 3 + 46.3 * i ** 2 + 19.5 * i + 3.6;
}
