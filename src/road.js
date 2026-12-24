// The road and everything fixed to it, built in 120 m pieces near the runner.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { tex, wire } from './core.js';
import { HALF } from './course.js';
import { RIBBON, SHOULDER } from './land.js';
import { groundMaterial } from './terrain.js';
import { clamp, rng } from './util.js';

const PIECE = 30; // road samples per piece

function strip(rows, uv, extra) {
  // rows: array of arrays of [x,y,z]; every row has the same length
  const n = rows[0].length, p = [], t = [], ix = [];
  rows.forEach((r, j) => r.forEach((q, i) => { p.push(...q); t.push(...uv(j, i)); }));
  for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i;
    ix.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(t, 2));
  if (extra) g.setAttribute('rd', new THREE.Float32BufferAttribute(extra, 1));
  g.setIndex(ix);
  g.computeVertexNormals();
  return g;
}

export class RoadWorks {
  constructor(land, data) {
    this.land = land;
    this.group = new THREE.Group();
    this.live = new Map();
    const asphalt = new THREE.MeshStandardMaterial({ map: tex('asphalt.jpg'), normalMap: tex('asphalt_n.jpg', { srgb: false }), normalScale: new THREE.Vector2(0.45, 0.45), roughness: 0.93, envMapIntensity: 0.55 });
    this.road = wire(asphalt, (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vRoad;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n vRoad=uv*vec2(4.,4.);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRoad;')
        .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
          { // vRoad: metres across (0 = centre) and along
            float x=vRoad.x, y=vRoad.y, aa=fwidth(x)*.8+.004;
            diffuseColor.rgb*=mix(.92,1.22,fbm(vec2(x*.5,y*.05)))*vec3(1.42,1.36,1.27);
            float track=exp(-pow((abs(x)-1.05)/.32,2.))+exp(-pow((abs(x)-2.75)/.32,2.));
            diffuseColor.rgb*=1.-.13*track;
            float cell=floor(y/23.); float ph=hash12(vec2(cell,3.)); // resurfaced patches
            if(ph>.72){ vec2 q=vec2(x-(hash12(vec2(cell,5.))-.5)*4.,mod(y,23.)-11.); vec2 r=vec2(.9+ph,2.+5.*hash12(vec2(cell,9.)));
              float e=max(abs(q.x)-r.x,abs(q.y)-r.y); diffuseColor.rgb*=mix(1.,.74,1.-smoothstep(-.02,.03,e)); }
            float wear=smoothstep(.22,.6,fbm(vRoad*vec2(5.,2.6)))*.88;
            float yel=smoothstep(.055+aa,.055-aa,abs(abs(x)-.12));
            float whi=smoothstep(.075+aa,.075-aa,abs(abs(x)-3.45));
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.66,.43,.05),yel*wear);
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.66,.66,.63),whi*wear);
            diffuseColor.rgb*=1.-.35*smoothstep(3.7,4.3,abs(x))*fbm(vRoad*1.7);
          }`);
    }, 'asphalt');
    this.verge = groundMaterial(data, true);
    this.wall = wire(new THREE.MeshStandardMaterial({ map: tex('wall.jpg'), normalMap: tex('wall_n.jpg', { srgb: false }), roughness: 0.95, envMapIntensity: 0.6, side: THREE.DoubleSide }), null, 'wall');
    this.rail = wire(new THREE.MeshStandardMaterial({ color: 0xb8bdbd, roughness: 0.42, metalness: 0.75, side: THREE.DoubleSide }), null, 'rail');
    this.inner = wire(new THREE.MeshStandardMaterial({ map: tex('wall.jpg'), color: 0x9a958a, roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffa040, emissiveIntensity: 0 }), (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', // sodium lamps every 12 m along the crown
        'float lamp=pow(max(0.,1.-abs(fract(vMapUv.y*.333)-.5)*2.),2.); totalEmissiveRadiance+=vec3(1.,.62,.26)*diffuseColor.rgb*(.22+1.5*lamp);');
    }, 'tunnel');
  }

  #piece(r, a) {
    const land = this.land, g = new THREE.Group(), b = Math.min(a + PIECE, r.n - 1);
    const P = (i, o, y) => [r.x[i] - r.dz[i] * o, y, r.z[i] + r.dx[i] * o];
    const idx = Array.from({ length: b - a + 1 }, (_, k) => a + k);
    const inRun = (runs, i) => runs.some(([p, q]) => i >= p && i <= q);
    const add = (geo, mat, cast = false) => { const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.castShadow = cast; g.add(m); return m; };

    const cols = [-HALF, -2.2, 0, 2.2, HALF];
    add(strip(idx.map((i) => cols.map((o) => P(i, o, r.y[i] + 0.05 * (1 - Math.abs(o) / HALF)))), (j, i) => [cols[i] / 4, ((a + j) * r.step) / 4]), this.road);

    for (const side of [0, 1]) {
      const q = side ? 1 : -1;
      // ground from the asphalt edge out to RIBBON, exactly on the land surface
      const off = [HALF - 0.05, HALF + 0.2, SHOULDER, SHOULDER + 0.14, 6.2, 7.6, 9.4, 11.6, 13.6, RIBBON];
      const rows = [], rd = [], info = {};
      for (const i of idx) {
        const row = [], hidden = inRun(r.tunnels, i);
        off.forEach((o, k) => {
          const x = r.x[i] - r.dz[i] * q * o, z = r.z[i] + r.dx[i] * q * o;
          let y;
          if (k < 3) y = r.y[i] - (k ? 0.1 : 0.02);
          else if (k === 3) y = r.y[i] - 0.1 + r.wall[side][i];
          else { y = land.height(x, z, info); if (k > 7) y -= 0.05; }
          const other = k > 3 && info.cut < o - 0.7; // a neighbouring strand owns this ground
          rd.push(hidden || inRun(r.bridges, i) ? -5 : other ? -2 : o);
          row.push([x, y, z]);
        });
        rows.push(side ? row : row.reverse());
        if (!side) { const t = rd.splice(-off.length).reverse(); rd.push(...t); }
      }
      add(strip(rows, () => [0, 0], rd), this.verge);

      // retaining wall with a coping
      const seg = [];
      for (let k = 0; k < idx.length - 1; k++) {
        const i = idx[k], h0 = r.wall[side][i], h1 = r.wall[side][i + 1];
        if (h0 < 0.05 && h1 < 0.05 || inRun(r.tunnels, i)) continue;
        const o = q * (SHOULDER - 0.03), y0 = r.y[i] - 0.12, y1 = r.y[i + 1] - 0.12, u0 = i * r.step / 4, u1 = (i + 1) * r.step / 4;
        seg.push(strip([[P(i, o, y0), P(i, o, y0 + h0 + 0.22), P(i, o + q * 0.3, y0 + h0 + 0.22)], [P(i + 1, o, y1), P(i + 1, o, y1 + h1 + 0.22), P(i + 1, o + q * 0.3, y1 + h1 + 0.22)]],
          (j, c) => [j ? u1 : u0, c === 0 ? 0 : (c === 1 ? h0 : h0 + 0.3) / 4]));
      }
      if (seg.length) add(mergeGeometries(seg), this.wall, true);

      // W-beam guardrail wherever the ground falls away
      const rail = [];
      for (let k = 0; k < idx.length - 1; k++) {
        const i = idx[k];
        const bridge = inRun(r.bridges, i), open = r.wall[side][i] < 0.3 && r.wall[side][i + 1] < 0.3;
        if (inRun(r.tunnels, i) || !(bridge || (open && r.drop[side][i] > 1.4 && r.drop[side][i + 1] > 1.2))) continue;
        const o = q * (HALF + 0.42), prof = [[0, 0.42], [0.05, 0.48], [0.05, 0.54], [0, 0.58], [0.05, 0.62], [0.05, 0.68], [0, 0.74]];
        rail.push(strip([i, i + 1].map((m) => prof.map(([d, y]) => P(m, o - q * d, r.y[m] + y))), (j, c) => [j, c / 6]));
        const post = new THREE.BoxGeometry(0.11, 0.85, 0.11);
        const [x, , z] = P(i, o + q * 0.09, 0);
        post.translate(x, r.y[i] + 0.28, z);
        rail.push(post);
      }
      if (rail.length) add(mergeGeometries(rail.map((m) => m.toNonIndexed())), this.rail, true);
    }

    // bridges: deck sides and piers
    for (const [p, q] of r.bridges) {
      const run = idx.filter((i) => i >= p && i <= q);
      if (run.length < 2) continue;
      const s = SHOULDER + 0.3;
      add(strip(run.map((i) => [P(i, HALF, r.y[i] + 0.02), P(i, s, r.y[i] + 0.12), P(i, s, r.y[i] - 1.2), P(i, -s, r.y[i] - 1.2), P(i, -s, r.y[i] + 0.12), P(i, -HALF, r.y[i] + 0.02)]), (j, c) => [run[j] * r.step / 4, c * 0.4]), this.wall, true);
      for (const i of run) if (i % 6 === 0) {
        const gy = land.base(r.x[i], r.z[i]);
        if (r.y[i] - gy < 2.5) continue;
        const c = new THREE.BoxGeometry(1.4, r.y[i] - gy + 2, 6);
        c.rotateY(Math.atan2(-r.dz[i], r.dx[i]));
        c.translate(r.x[i], (r.y[i] + gy) / 2 - 1.8, r.z[i]);
        add(c, this.wall, true);
      }
    }

    // tunnels: lining plus portals
    for (const [p, q] of r.tunnels) {
      const run = idx.filter((i) => i >= p && i <= q);
      const arc = []; // half ellipse on short side walls
      const w = SHOULDER + 0.35;
      arc.push([-w, -0.2], [-w, 2.4]);
      for (let k = 1; k < 12; k++) { const t = Math.PI * (1 - k / 12); arc.push([Math.cos(t) * w, 2.4 + Math.sin(t) * 3.6]); }
      arc.push([w, 2.4], [w, -0.2]);
      if (run.length > 1) {
        const m = add(strip(run.map((i) => arc.map(([o, y]) => P(i, o, r.y[i] + y))), (j, c) => [c * 0.35, (run[j] * r.step) / 4]), this.inner);
        m.receiveShadow = false;
      }
      for (const [i, out] of [[p, -1], [q, 1]]) if (i >= a && i < b) {
        const sh = new THREE.Shape();
        sh.moveTo(-10, -1.5); sh.lineTo(-10, 8.2); sh.lineTo(10, 8.2); sh.lineTo(10, -1.5); sh.lineTo(w, -1.5);
        for (let k = 0; k <= 14; k++) { const t = Math.PI * k / 14; sh.lineTo(Math.cos(t) * w, 2.4 + Math.sin(t) * 3.6); }
        sh.lineTo(-w, -1.5);
        const face = new THREE.ExtrudeGeometry(sh, { depth: 1.2, bevelEnabled: false });
        const uv = face.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) / 4, uv.getY(k) / 4);
        const m = add(face, this.wall, true);
        m.position.set(r.x[i], r.y[i], r.z[i]);
        m.rotation.y = Math.atan2(r.dx[i] * out, r.dz[i] * out);
      }
    }
    this.group.add(g);
    return g;
  }

  update(cx, cz, reach = 420, limit = 1) {
    let made = 0;
    const want = new Set();
    for (const r of this.land.roads) for (let a = 0; a < r.n - 1; a += PIECE) {
      const m = Math.min(a + PIECE / 2, r.n - 1);
      const d = Math.hypot(r.x[m] - cx, r.z[m] - cz);
      const key = r.id + a;
      if (d < reach + 60 && this.live.has(key)) want.add(key);
      else if (d < reach && made < limit) { this.live.set(key, this.#piece(r, a)); want.add(key); made++; }
    }
    for (const [k, g] of this.live) if (!want.has(k)) {
      this.group.remove(g);
      g.traverse((o) => o.geometry?.dispose());
      this.live.delete(k);
    }
    return made;
  }
}
