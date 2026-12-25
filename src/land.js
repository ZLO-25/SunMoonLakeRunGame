// Ground heights: the 10 m elevation grid with the road bench, cut walls and fill cut into it.
import { clamp, lerp, smooth } from './util.js';
import { HALF } from './course.js';
import { TOP, zone } from './roadside.js';

const W = 1200, H = 1500, X0 = -6000, Z0 = -5500, CELL = 10;
export const SHOULDER = HALF + 0.75; // asphalt plus gutter
export const RIBBON = 15; // the road mesh carries the ground this far out
const HASH = 16;

function vhash(x, z) {
  let n = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
export function noise2(x, z) {
  const i = Math.floor(x), j = Math.floor(z);
  let u = x - i, v = z - j;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  return lerp(lerp(vhash(i, j), vhash(i + 1, j), u), lerp(vhash(i, j + 1), vhash(i + 1, j + 1), u), v);
}

export class Land {
  constructor(heights, cover, course, lake) {
    this.grid = heights; // Uint16, 5 cm units
    this.cover = cover; // RGBA bytes: tree, field, built
    this.course = course;
    this.lake = lake;
    this.roads = Object.values(course.roads);
    this.hash = new Map();
    this.pads = []; // levelled sites: {x, z, r, y}
    this.roads.forEach((r, k) => {
      for (let i = 0; i < r.n; i++) {
        const key = this.#key(Math.floor(r.x[i] / HASH), Math.floor(r.z[i] / HASH));
        if (!this.hash.has(key)) this.hash.set(key, []);
        this.hash.get(key).push(k * 100000 + i);
      }
    });
    this.roads.forEach((r) => this.#sides(r));
  }
  #key(i, j) { return (i + 2048) * 4096 + (j + 2048); }

  base(x, z) {
    const fx = clamp((x - X0) / CELL - 0.5, 1, W - 2.001), fz = clamp((z - Z0) / CELL - 0.5, 1, H - 2.001);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, g = this.grid;
    // Catmull-Rom so 10 m cells do not show as facets
    const cr = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    const row = (k) => { const q = k * W + i; return cr(g[q - 1], g[q], g[q + 1], g[q + 2], u); };
    return cr(row(j - 1), row(j), row(j + 1), row(j + 2), v) / 20;
  }
  coverAt(x, z, k) {
    const i = clamp(Math.floor((x - X0) / CELL), 0, W - 1), j = clamp(Math.floor((z - Z0) / CELL), 0, H - 1);
    return this.cover[(j * W + i) * 4 + k] / 255;
  }

  /** Open water or its wet edge: the cover map leaves lakes blank. */
  water(x, z) {
    const i = clamp(Math.floor((x - X0) / CELL), 0, W - 1), j = clamp(Math.floor((z - Z0) / CELL), 0, H - 1), q = (j * W + i) * 4, c = this.cover;
    return c[q] + c[q + 1] + c[q + 2] < 14 || Math.abs(this.base(x, z) - this.lake - 0.3) < 0.6;
  }

  /** How the hillside meets each edge of the road: cut wall height, or drop. */
  #sides(r) {
    const raw = [new Float32Array(r.n), new Float32Array(r.n)];
    r.wall = [new Float32Array(r.n), new Float32Array(r.n)];
    r.drop = [new Float32Array(r.n), new Float32Array(r.n)];
    r.clear = [new Uint8Array(r.n), new Uint8Array(r.n)]; // nothing may stand here
    const near = (i, runs, pad) => runs.some(([a, b]) => i >= a - pad && i <= b + pad);
    for (let s = 0; s < 2; s++) {
      const q = s ? 1 : -1;
      for (let i = 0; i < r.n; i++) {
        const at = (o) => this.base(r.x[i] - r.dz[i] * q * (o + r.wide[i]), r.z[i] + r.dx[i] * q * (o + r.wide[i])) - r.y[i];
        raw[s][i] = at(9);
        r.drop[s][i] = Math.max(0, -Math.min(at(9), at(16)));
      }
      for (let i = 0; i < r.n; i++) {
        let m = 0, c = 0;
        for (let k = -4; k <= 4; k++) if (i + k >= 0 && i + k < r.n) { m += raw[s][i + k]; c++; }
        let w = clamp((m / c - 1.1) * 0.75, 0, TOP[zone(r.id, i * r.step).face[s]]);
        if (w < 0.7) w = 0;
        if (near(i, r.bridges, 2)) w = 0;
        r.wall[s][i] = w;
      }
      // taper wall ends over a few metres instead of stopping dead
      for (let pass = 0; pass < 2; pass++) for (let i = 1; i < r.n; i++) {
        const j = pass ? r.n - 1 - i : i, p = pass ? j + 1 : j - 1;
        if (r.wall[s][j] > r.wall[s][p] + 0.8) r.wall[s][j] = r.wall[s][p] + 0.8;
      }
      // no wall where another strand of road, a junction or the start plaza is close
      for (let i = 0; i < r.n; i++) if (i < 20 || i > r.n - 12) r.wall[s][i] = 0;
    }
  }

  /** Level a lay-by beside the course for an aid station: no wall, no rail, ground at road height. */
  layby(s0, s1, lane) {
    for (let s = s0; s <= s1; s += 6) {
      const p = this.course.pose(s, lane), { road, u, dir } = p.loc, side = lane * dir > 0 ? 1 : 0, i = Math.round(u / road.step);
      this.pads.push({ x: p.x, z: p.z, r: 6.5, y: p.y - 0.12 });
      for (let k = Math.max(0, i - 3); k <= Math.min(road.n - 1, i + 3); k++) { road.wall[side][k] = 0; road.drop[side][k] = 0; road.clear[side][k] = 1; }
    }
  }

  /** Nearest point on every separate strand of road within 48 m. */
  strands(x, z) {
    const ci = Math.floor(x / HASH), cj = Math.floor(z / HASH), out = [];
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
      const list = this.hash.get(this.#key(ci + a, cj + b));
      if (!list) continue;
      for (const id of list) {
        const k = Math.floor(id / 100000), i = id % 100000, r = this.roads[k];
        const d = Math.hypot(x - r.x[i], z - r.z[i]);
        if (d > 48) continue;
        let hit = null;
        for (const o of out) if (o.k === k && Math.abs(o.i - i) < 24) { hit = o; break; }
        if (!hit) out.push({ k, i, d, r });
        else if (d < hit.d) { hit.i = i; hit.d = d; }
      }
    }
    for (const o of out) {
      const { r } = o, dx = x - r.x[o.i], dz = z - r.z[o.i];
      const along = clamp((dx * r.dx[o.i] + dz * r.dz[o.i]) / r.step, -1, 1);
      o.f = clamp(o.i + along, 0, r.n - 1.001);
      const i = Math.floor(o.f), t = o.f - i;
      const px = lerp(r.x[i], r.x[i + 1], t), pz = lerp(r.z[i], r.z[i + 1], t);
      o.d = Math.max(0, Math.hypot(x - px, z - pz) - lerp(r.wide[i], r.wide[i + 1], t)); // from here on a wide road is a narrow one with its kerbs moved
      o.side = (x - px) * -r.dz[i] + (z - pz) * r.dx[i] >= 0 ? 1 : 0;
      o.y = lerp(r.y[i], r.y[i + 1], t);
      o.wall = lerp(r.wall[o.side][i], r.wall[o.side][i + 1], t);
      o.tunnel = r.tunnels.some(([a, b]) => o.f > a + 0.5 && o.f < b - 0.5);
      o.bridge = r.bridges.some(([a, b]) => o.f > a && o.f < b);
    }
    return out;
  }

  /** Ground height. info.d receives the distance to the nearest road (99 if none), info.cut the same without bridges. */
  height(x, z, info) {
    let b = this.base(x, z);
    const list = this.strands(x, z);
    let near = 99, cut = 99, keep = 1, sum = 0, tot = 0;
    for (const o of list) {
      if (o.tunnel) continue;
      if (o.d < near) { near = o.d; if (info) { info.road = o.r; info.i = o.i; info.side = o.side; } }
      if (!o.bridge && o.d < cut) cut = o.d;
      if (o.bridge) { if (o.d < SHOULDER + 3) b = Math.min(b, o.y - 1.6); continue; }
      let target, t;
      if (o.d <= SHOULDER + 0.12) { target = o.y - 0.1; t = 0; }
      else {
        const edge = o.y - 0.1 + o.wall, reach = clamp(Math.abs(b - edge) * 1.25 + 3, 4, 24);
        target = edge;
        t = smooth(0, reach, o.d - SHOULDER);
      }
      const w = (1 - t) ** 2 / (o.d * o.d + 0.5);
      sum += target * w; tot += w;
      keep *= t;
    }
    if (info) { info.d = near; info.cut = cut; }
    const rough = smooth(6, 16, near) * (this.lanes ? smooth(2, 6, this.lanes.at(x, z, 0)) : 1);
    const n = rough ? (noise2(x * 0.13, z * 0.13) - 0.5) * 1.1 + (noise2(x * 0.41 + 9, z * 0.41) - 0.5) * 0.35 : 0;
    if (b > this.lake + 0.4 || b < this.lake - 25) b += n * rough;
    for (const p of this.pads) {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < p.r * 1.6) b = lerp(p.y, b, smooth(p.r, p.r * 1.6, d));
    }
    return tot > 0 ? b * keep + (sum / tot) * (1 - keep) : b;
  }
}
