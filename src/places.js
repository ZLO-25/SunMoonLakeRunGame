// Buildings, landmarks, piers, boats and the ropeway, at their mapped positions.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U, bytes, tex, wire } from './core.js';
import { clamp, lerp, rng } from './util.js';

// east, north, turn (degrees clockwise from facing south), level pad radius, keep-clear radius
// `face` 0 looks south, 90 west, 180 north, 270 east
export const SITES = {
  wenwu: { at: [1274, 2201], face: 60, pad: 0, clear: 0, scale: 0.85 },
  cien: { at: [590, -889], face: 0, pad: 17, clear: 21 },
  xuanzang: { at: [213, -298], face: 165, pad: 24, clear: 30 },
  xuanguang: { at: [-137, 231], face: 135, pad: 17, clear: 22 },
  xiangshan: { at: [-1302, 190], face: 270, pad: 46, clear: 52, scale: 0.72 },
  ropeway: { at: [2018, 250], face: 330, pad: 22, clear: 27 },
};
const REPLACED = /^(玄奘寺|玄光寺|慈恩塔|文廟|武廟|月老廟)$/;

export async function loadLandmarks() {
  const glb = await new GLTFLoader().parseAsync(await bytes('assets/landmarks.glb'), '');
  const roof = tex('tile.jpg'), roofN = tex('tile_n.jpg', { srgb: false }), wall = tex('wall.jpg'), turf = tex('grass.jpg');
  const v = { vertexColors: true, envMapIntensity: 0.8 };
  const mats = {
    plain: wire(new THREE.MeshStandardMaterial({ ...v, roughness: 0.62 }), null, 'lm'),
    tile: wire(new THREE.MeshStandardMaterial({ ...v, map: roof, normalMap: roofN, roughness: 0.38, side: THREE.DoubleSide }), null, 'lm-tile'),
    wall: wire(new THREE.MeshStandardMaterial({ ...v, map: wall, color: 0xffffff, roughness: 0.9 }), (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb*=1.9;'); }, 'lm-wall'),
    glass: wire(new THREE.MeshStandardMaterial({ ...v, roughness: 0.08, metalness: 0.35, envMapIntensity: 1.4 }), null, 'lm-glass'),
    turf: wire(new THREE.MeshStandardMaterial({ ...v, map: turf, roughness: 1 }), (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb*=2.6;'); }, 'lm-turf'),
  };
  const out = {};
  glb.scene.updateMatrixWorld(true);
  glb.scene.traverse((o) => {
    if (!o.isMesh) return;
    const name = (o.parent.parent ? o.parent.name : o.name).replace(/_\d+$/, '');
    const g = o.geometry;
    (out[name] ??= []).push([g, mats[o.material.name]]);
  });
  out.mats = mats;
  return out;
}
export function build(parts, far = true) {
  const g = new THREE.Group();
  for (const [geo, mat] of parts) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = m.receiveShadow = true;
    if (far) m.layers.enable(1);
    g.add(m);
  }
  return g;
}

export class Places {
  constructor(scene, land, data, models) {
    this.scene = scene; this.land = land; this.models = models;
    this.clear = [];
    for (const s of Object.values(SITES)) {
      const [x, n] = s.at;
      s.y = land.height(x, -n);
      if (s.pad) land.pads.push({ x, z: -n, r: s.pad, y: s.y });
      if (s.clear) this.clear.push([x, -n, s.clear]);
    }
    // the temple climbs a slope in three terraces
    const w = SITES.wenwu, a = (w.face * Math.PI) / 180, fx = Math.sin(a), fz = -Math.cos(a);
    for (const [d, y] of [[2, 0], [30, 0], [60, 0]]) {
      const x = w.at[0] + fx * d, z = -w.at[1] + fz * d;
      land.pads.push({ x, z, r: 28, y: w.y + y });
      this.clear.push([x, z, 34]);
    }
  }
  blocked(x, z) {
    for (const [a, b, r] of this.clear) if ((x - a) ** 2 + (z - b) ** 2 < r * r) return true;
    return this.foot?.has(Math.floor(x / 6) * 100003 + Math.floor(z / 6)) ?? false;
  }
  populate(data) {
    for (const [name, s] of Object.entries(SITES)) {
      const g = build(this.models[name]);
      g.position.set(s.at[0], s.y, -s.at[1]);
      g.rotation.y = (-s.face * Math.PI) / 180 + 0;
      if (s.scale) g.scale.setScalar(s.scale);
      this.scene.add(g);
      s.group = g;
    }
    const w = SITES.wenwu;
    for (const [n, x, z] of [['lion', -9, 14], ['lion', 9, 14], ['paifang', 0, 19]]) {
      const g = build(this.models[n]);
      const p = new THREE.Vector3(x, 0, z).applyEuler(w.group.rotation).add(w.group.position);
      g.position.set(p.x, this.land.height(p.x, p.z) - 0.1, p.z);
      g.rotation.copy(w.group.rotation);
      this.scene.add(g);
    }
    this.#buildings(data.places.buildings);
    this.#piers(data.places.piers);
    this.#ropeway(data.places);
  }

  #buildings(list) {
    this.foot = new Set();
    const mat = wire(new THREE.MeshStandardMaterial({ map: tex('facade.jpg', { repeat: false }), vertexColors: true, roughness: 0.75, envMapIntensity: 0.8 }), null, 'facade');
    const tiles = new Map(), roofs = [[0.42, 0.40, 0.37], [0.36, 0.10, 0.07], [0.10, 0.22, 0.17], [0.32, 0.33, 0.34], [0.16, 0.22, 0.30], [0.40, 0.38, 0.34]];
    const V = new THREE.Vector2();
    for (const [name, kind, floors, flat] of list) {
      if (REPLACED.test(name)) continue;
      const pts = [];
      for (let i = 0; i < flat.length; i += 2) pts.push(new THREE.Vector2(flat[i], flat[i + 1]));
      const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length, cn = pts.reduce((s, p) => s + p.y, 0) / pts.length;
      if (this.clear.some(([a, b, r]) => Math.hypot(cx - a, -cn - b) < r * 0.8)) continue;
      const area = Math.abs(THREE.ShapeUtils.area(pts));
      if (THREE.ShapeUtils.area(pts) < 0) pts.reverse();
      const r = rng(Math.round(cx * 13 + cn * 7)), big = area > 700;
      const n = floors || (kind === 'hotel' ? 6 : kind.startsWith('farm') || kind === 'industrial' ? 1 : big ? 2 : area < 45 ? 1 : 1 + Math.floor(r() * 3));
      const sheet = (n === 1 && r() < 0.55) || kind === 'industrial' || kind.startsWith('farm');
      let lo = 1e9, hi = -1e9;
      for (const p of pts) { const h = this.land.height(p.x, -p.y); lo = Math.min(lo, h); hi = Math.max(hi, h); }
      const y0 = Math.min(hi, lo + 2.5), H = 3.3, top = y0 + n * H + (sheet ? 0.5 : 0);
      for (let e = 0, m = Math.ceil(Math.sqrt(area) / 5) + 1; e < pts.length; e++) for (let t = 0; t < m; t++) { // no trees through houses
        V.lerpVectors(pts[e], pts[(e + 1) % pts.length], t / m);
        for (const k of [1, 0.55, 0.15]) this.foot.add(Math.floor((cx + (V.x - cx) * k) / 6) * 100003 + Math.floor(-(cn + (V.y - cn) * k) / 6));
      }
      const key = `${Math.floor(cx / 512)},${Math.floor(cn / 512)}`;
      if (!tiles.has(key)) tiles.set(key, { p: [], u: [], c: [], ix: [] });
      const T = tiles.get(key);
      const quad = (a, b, y1, y2, cell, col, uw = 1) => {
        const k = T.p.length / 3, u0 = (cell % 2) * 0.5 + 0.002, v0 = 1 - Math.floor(cell / 2) * 0.5 - 0.498;
        T.p.push(a.x, y1, -a.y, b.x, y1, -b.y, b.x, y2, -b.y, a.x, y2, -a.y);
        T.u.push(u0, v0, u0 + 0.496 * uw, v0, u0 + 0.496 * uw, v0 + 0.496, u0, v0 + 0.496);
        for (let q = 0; q < 4; q++) T.c.push(...col);
        T.ix.push(k, k + 1, k + 2, k, k + 2, k + 3);
      };
      const g0 = 0.72 + 0.4 * r(), tint = [g0 * (0.95 + 0.12 * r()), g0, g0 * (0.88 + 0.12 * r())], hotel = kind === 'hotel' || n > 4;
      pts.forEach((a, i) => {
        const b = pts[(i + 1) % pts.length], L = a.distanceTo(b), seg = Math.max(1, Math.round(L / 8));
        for (let s = 0; s < seg; s++) {
          const p = a.clone().lerp(b, s / seg), q = a.clone().lerp(b, (s + 1) / seg), uw = clamp(L / seg / 8, 0.5, 1) > 0.75 ? 1 : 0.5;
          quad(p, q, lo - 1.5, y0, 1, tint.map((v) => v * 0.6), 0.1);
          for (let f = 0; f < n; f++) quad(p, q, y0 + f * H, f === n - 1 ? top : y0 + (f + 1) * H, sheet ? 3 : f === 0 && !hotel && r() < 0.5 ? 0 : hotel ? 2 : 1, tint, uw);
          if (!sheet) { quad(p, q, top, top + 0.8, 1, tint.map((v) => v * 0.9), 0.08); quad(q, p, top, top + 0.8, 1, tint.map((v) => v * 0.7), 0.08); }
        }
      });
      const col = sheet ? roofs[1 + Math.floor(r() * 4)] : roofs[r() < 0.7 ? 0 : 5];
      const k = T.p.length / 3, c = new THREE.Vector2(cx, cn);
      const gable = sheet && pts.length === 4;
      if (gable) { // pitched sheet-metal roof along the long side
        const [a, b, d, e] = pts[0].distanceTo(pts[1]) > pts[1].distanceTo(pts[2]) ? pts : [pts[1], pts[2], pts[3], pts[0]];
        const out = (p) => p.clone().sub(c).multiplyScalar(1.06).add(c), A = out(a), B = out(b), D = out(d), E = out(e), rise = clamp(B.distanceTo(D) * 0.16, 0.6, 2.6);
        const m1 = E.clone().add(A).multiplyScalar(0.5), m2 = B.clone().add(D).multiplyScalar(0.5);
        const face = (q) => { const z = T.p.length / 3; q.forEach(([p, y]) => { T.p.push(p.x, y, -p.y); T.u.push(0.52 + (z % 7) * 0.001, 0.05); T.c.push(...col.map((v) => v * 1.7)); }); for (let i = 1; i < q.length - 1; i++) T.ix.push(z, z + i, z + i + 1); };
        face([[A, top], [B, top], [m2, top + rise], [m1, top + rise]]); face([[D, top], [E, top], [m1, top + rise], [m2, top + rise]]);
        face([[B, top], [D, top], [m2, top + rise]]); face([[E, top], [A, top], [m1, top + rise]]);
      } else {
        for (const p of pts) { T.p.push(p.x, top + 0.02, -p.y); T.u.push(0.52, 0.05); T.c.push(...col.map((v) => v * 1.7)); }
        for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) T.ix.push(k + t[0], k + t[1], k + t[2]);
        if (!sheet && area > 40 && area < 900) { // water tank and stair head, on every Taiwanese roof
          const s = Math.min(2.6, Math.sqrt(area) * 0.3), q = [[-s, -s], [s, -s], [s, s], [-s, s]].map(([x, y]) => new THREE.Vector2(c.x + x * 0.6, c.y + y * 0.6));
          q.forEach((p, i) => quad(p, q[(i + 1) % 4], top, top + 2.2, 1, tint, 0.1));
          const z = T.p.length / 3;
          for (const p of q) { T.p.push(p.x, top + 2.2, -p.y); T.u.push(0.52, 0.05); T.c.push(0.9, 0.95, 1); }
          T.ix.push(z, z + 1, z + 2, z, z + 2, z + 3);
        }
      }
    }
    for (const T of tiles.values()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(T.p, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(T.u, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(T.c, 3));
      g.setIndex(T.ix);
      const flat = g.toNonIndexed();
      flat.computeVertexNormals();
      const m = new THREE.Mesh(flat, mat);
      m.castShadow = m.receiveShadow = true;
      m.layers.enable(1);
      this.scene.add(m);
    }
  }

  #piers(list) {
    const y = this.land.lake + 0.55, geo = [], r = rng(5), spots = [];
    for (const f of list) for (let i = 0; i + 3 < f.length; i += 2) {
      const a = [f[i], -f[i + 1]], b = [f[i + 2], -f[i + 3]], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 1) continue;
      const g = new THREE.BoxGeometry(2.4, 0.22, L + 0.4), ang = Math.atan2(b[0] - a[0], b[1] - a[1]);
      g.rotateY(ang); g.translate((a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2);
      geo.push(g);
      const nx = Math.cos(ang), nz = -Math.sin(ang);
      for (let d = 2; d < L; d += 6) for (const s of [-1, 1]) {
        const p = new THREE.CylinderGeometry(0.1, 0.1, 3.4, 6);
        p.translate(lerp(a[0], b[0], d / L) + nx * s * 1.3, y - 0.6, lerp(a[1], b[1], d / L) + nz * s * 1.3);
        geo.push(p);
      }
      for (let d = 10; d < L - 4; d += 9) if (r() < 0.6) { const s = r() < 0.5 ? -1 : 1; spots.push([lerp(a[0], b[0], d / L) + nx * s * 4.3, lerp(a[1], b[1], d / L) + nz * s * 4.3, ang + (r() < 0.5 ? Math.PI : 0)]); }
    }
    const m = new THREE.Mesh(mergeGeometries(geo.map((g) => { g.deleteAttribute('uv'); return g.toNonIndexed(); })), wire(new THREE.MeshStandardMaterial({ color: 0x8d8374, roughness: 0.85 }), null, 'lm2'));
    m.castShadow = m.receiveShadow = true;
    m.layers.enable(1);
    this.scene.add(m);
    // moored cruise boats, and three under way
    this.boats = [];
    const parts = this.models.boat.map(([g, mat]) => { const q = new THREE.InstancedMesh(g, mat, spots.length); q.castShadow = true; q.layers.enable(1); q.frustumCulled = false; this.scene.add(q); return q; });
    const M = new THREE.Matrix4();
    const depth = (x, z) => this.land.lake - this.land.base(x, z);
    spots.forEach(([x, z, a], i) => {
      const s = depth(x, z) > 0.8 ? 0.8 : 0;
      M.makeRotationY(a).scale(new THREE.Vector3(s, s, s)).setPosition(x, this.land.lake + 0.1, z);
      for (const p of parts) p.setMatrixAt(i, M);
    });
    for (const loop of [[[-330, 1500], [300, 900], [-300, 420], [-500, 1000]], [[1350, 60], [700, 700], [-100, 500], [600, 250]], [[-100, 1450], [900, 1300], [1500, 700], [500, 900]]]) {
      const g = build(this.models.boat);
      this.scene.add(g);
      this.boats.push({ g, path: new THREE.CatmullRomCurve3(loop.map(([x, n]) => new THREE.Vector3(x, this.land.lake + 0.1, -n)), true) });
    }
  }

  #ropeway({ cable, pylons }) {
    const line = cable.map((c) => c.map(([x, n]) => [x, -n])).sort((a, b) => Math.hypot(a[0][0] - a.at(-1)[0], a[0][1] - a.at(-1)[1]) - Math.hypot(b[0][0] - b.at(-1)[0], b[0][1] - b.at(-1)[1])).at(-1);
    let a = line[0], b = line.at(-1);
    if (a[0] > b[0]) [a, b] = [b, a];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
    // support points: stations and towers, height above ground
    const sup = [{ d: 0, y: this.land.height(...a) + 9 }, { d: L, y: this.land.height(...b) + 9 }];
    for (const [x, n] of pylons) {
      const d = (x - a[0]) * dx + (-n - a[1]) * dz, off = Math.abs((x - a[0]) * -dz + (-n - a[1]) * dx);
      if (off > 20 || d < 40 || d > L - 40) continue;
      const g = build(this.models.pylon), y = this.land.height(x, -n);
      g.position.set(x, y, -n); g.rotation.y = Math.atan2(dx, dz); g.scale.y = 1.35;
      this.scene.add(g);
      sup.push({ d, y: y + 29.5 });
    }
    sup.sort((p, q) => p.d - q.d);
    this.cable = (d) => {
      let i = 0;
      while (i < sup.length - 2 && d > sup[i + 1].d) i++;
      const p = sup[i], q = sup[i + 1], t = clamp((d - p.d) / (q.d - p.d), 0, 1), span = q.d - p.d;
      return [a[0] + dx * d, lerp(p.y, q.y, t) - span * 0.075 * 4 * t * (1 - t) * 0.5, a[1] + dz * d];
    };
    this.cableLen = L;
    const wireMat = wire(new THREE.LineBasicMaterial({ color: 0x2a2d30 }), null, 'cable');
    for (const s of [-1, 1]) {
      const pts = [];
      for (let d = 0; d <= L; d += 12) { const p = this.cable(d); pts.push(new THREE.Vector3(p[0] - dz * s * 3.4, p[1], p[2] + dx * s * 3.4)); }
      this.scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireMat));
    }
    this.cabins = this.models.cabin.map(([g, mat]) => {
      const n = 44, m = new THREE.InstancedMesh(g, mat, n);
      for (let i = 0; i < n; i++) m.setColorAt(i, new THREE.Color([0xc8261e, 0xe0a81c, 0x1e58a8][i % 3])); // red, yellow and blue cabins
      m.frustumCulled = false; m.castShadow = true;
      this.scene.add(m);
      return m;
    });
    this.dir = [dx, dz];
  }

  update(time, running) {
    const M = new THREE.Matrix4(), [dx, dz] = this.dir, n = 44, L = this.cableLen;
    const ry = Math.atan2(dx, dz);
    for (let i = 0; i < n; i++) {
      const f = ((i / n) * 2 + (running ? time * 0.0035 : 0)) % 2, d = f < 1 ? f * L : (2 - f) * L, s = f < 1 ? 1 : -1, p = this.cable(d);
      M.makeRotationY(ry).setPosition(p[0] - dz * s * 3.4, p[1] - 0.1, p[2] + dx * s * 3.4);
      for (const c of this.cabins) c.setMatrixAt(i, M);
    }
    for (const c of this.cabins) c.instanceMatrix.needsUpdate = true;
    this.boats.forEach(({ g, path }, i) => {
      const L2 = path.getLength(), t = ((time * 3.6) / L2 + i * 0.3) % 1;
      path.getPointAt(t, g.position);
      const d = path.getTangentAt(t);
      g.rotation.y = Math.atan2(-d.x, -d.z) + Math.PI;
      g.rotation.z = Math.sin(U.uTime.value * 0.9 + i) * 0.012;
    });
  }
}
