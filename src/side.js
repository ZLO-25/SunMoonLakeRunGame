// Lanes and yards: how far every spot is from a side road and from a house, as a picture the ground shader can read.
import * as THREE from 'three';
import { MAP } from './core.js';
import { clamp, lerp } from './util.js';

const CELL = 4, W = MAP.w / CELL, H = MAP.h / CELL, FAR = 12;
export const LANE = 1.9; // half width of a village lane, metres
export const SIDE_FAR = FAR;

export class Side {
  constructor(lanes, houses) {
    this.data = new Uint8Array(W * H * 2).fill(255); // red: metres to a lane, green: metres to a house, 0 to 12
    for (const f of lanes) for (let i = 0; i + 3 < f.length; i += 2) this.#stamp([f[i], f[i + 1], f[i + 2], f[i + 3]], 0);
    for (const f of houses) this.house(f);
    const t = (this.tex = new THREE.DataTexture(this.data, W, H, THREE.RGFormat, THREE.UnsignedByteType));
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
  }
  house(f) { this.#stamp([...f, f[0], f[1]], 1, true); }
  /** Lower the distance around a line or outline given as east, north, east, north. */
  #stamp(f, ch, solid = false) {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < f.length; i += 2) { x0 = Math.min(x0, f[i]); x1 = Math.max(x1, f[i]); z0 = Math.min(z0, -f[i + 1]); z1 = Math.max(z1, -f[i + 1]); }
    const cell = (v, o, n) => clamp(Math.floor((v - o) / CELL), 0, n - 1);
    for (let j = cell(z0 - FAR, MAP.z0, H); j <= cell(z1 + FAR, MAP.z0, H); j++) for (let i = cell(x0 - FAR, MAP.x0, W); i <= cell(x1 + FAR, MAP.x0, W); i++) {
      const x = MAP.x0 + (i + 0.5) * CELL, z = MAP.z0 + (j + 0.5) * CELL;
      let d = 1e9, inside = false;
      for (let k = 0; k + 3 < f.length; k += 2) {
        const ax = f[k], az = -f[k + 1], bx = f[k + 2], bz = -f[k + 3], ex = bx - ax, ez = bz - az;
        const t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1), 0, 1);
        d = Math.min(d, Math.hypot(x - ax - ex * t, z - az - ez * t));
        if (solid && az > z !== bz > z && x < ax + (ex * (z - az)) / ez) inside = !inside;
      }
      const q = (j * W + i) * 2 + ch, v = inside ? 0 : Math.min(255, Math.round((d / FAR) * 255));
      if (v < this.data[q]) this.data[q] = v;
    }
  }
  /** Metres to the nearest lane (ch 0) or house (ch 1), at most 12. */
  at(x, z, ch) {
    const fx = clamp((x - MAP.x0) / CELL - 0.5, 0, W - 1.001), fz = clamp((z - MAP.z0) / CELL - 0.5, 0, H - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, d = this.data, q = (j * W + i) * 2 + ch;
    return lerp(lerp(d[q], d[q + 2], u), lerp(d[q + W * 2], d[q + W * 2 + 2], u), fz - j) * (FAR / 255);
  }
}
