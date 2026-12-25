// What only race morning and the road crew bring: parked cars and coaches, painted words, crossings, cones.
// Taken from the notes on two runners' race videos (scenery-log.csv).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { wire } from './core.js';
import { HALF } from './course.js';
import { lerp, rng, smooth } from './util.js';

/** Stretches with vehicles standing in the far lane; everyone runs on what is left. */
const PARKED = [{ road: 'ring', a: 720, b: 1130, kind: 'car' }, { road: 'home', a: 1780, b: 2400, kind: 'coach' }];
const WORDS = [ // road, metres, text, lane
  ['ring', 1165, '慢'], ['ring', 5290, '慢'], ['ring', 9180, '慢'], ['ring', 10900, '纜車'], ['ring', 11340, '大客車'], ['ring', 14620, '慢'], ['ring', 17260, '慢'], ['ring', 21900, '慢'], ['home', 2760, '慢'],
];
const CROSS = [['ring', 2290, 0xe8e8e2, null], ['ring', 12290, 0xe8e8e2, 0x1c6b45], ['ring', 24700, 0xe8e8e2, null]];
const CONES = [['ring', 2020, 2420], ['ring', 11150, 12650], ['ring', 24250, 25400], ['home', 60, 2960]];

/** 0 on an open road, 1 beside parked vehicles, easing over 45 m. */
export function squeeze(road, u) {
  let k = road.id === 'home' && road.inTunnel(u, 60) ? 1 : 0; // the bore is narrower than the carriageway
  for (const p of PARKED) if (p.road === road.id && p.kind === 'car') k = Math.max(k, smooth(p.a - 50, p.a - 5, u) * (1 - smooth(p.b + 5, p.b + 50, u)));
  return k;
}
/** Where a runner in this lane goes when the left lane is taken. */
export const makeRoom = (lane, k) => (k ? lerp(lane, -0.75 + (lane + 3.7) * 0.6, k) : lane);

const tint = (g, c) => {
  const n = g.index ? g.toNonIndexed() : g, k = new THREE.Color(c), a = new Float32Array(n.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) a.set([k.r, k.g, k.b], i);
  n.setAttribute('color', new THREE.BufferAttribute(a, 3));
  n.deleteAttribute('uv');
  return n;
};
/** A side view pushed out to a width, with soft edges. x runs from tail to nose. */
function hull(points, width, round) {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(s, { depth: width - round * 2, bevelSize: round, bevelThickness: round, bevelSegments: 3, curveSegments: 4 }).translate(0, 0, -width / 2 + round);
}
const box = (x0, x1, y0, y1, z0, z1, c) => tint(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), c);
const wheel = (x, z, r, w) => [tint(new THREE.CylinderGeometry(r, r, w, 20).rotateX(Math.PI / 2).translate(x, r, z), 0x111214), tint(new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.03, 14).rotateX(Math.PI / 2).translate(x, r, z), 0x9a9ea1)];

function car() {
  const paint = hull([[-2.2, 0.34], [2.15, 0.30], [2.24, 0.55], [2.12, 0.78], [1.15, 0.94], [-1.75, 0.98], [-2.2, 0.90], [-2.28, 0.6]], 1.78, 0.09);
  const roof = hull([[-1.45, 1.40], [0.25, 1.42], [0.38, 1.47], [-1.4, 1.48]], 1.36, 0.04);
  const glass = hull([[1.05, 0.92], [0.28, 1.42], [-1.42, 1.42], [-2.02, 0.95]], 1.50, 0.06);
  const trim = [];
  for (const x of [-1.38, 1.36]) for (const z of [-0.80, 0.80]) trim.push(...wheel(x, z, 0.33, 0.21));
  for (const q of [-1, 1]) {
    trim.push(box(2.10, 2.27, 0.62, 0.76, q * 0.62 - 0.2, q * 0.62 + 0.2, 0xe9eef0), box(-2.33, -2.2, 0.66, 0.82, q * 0.68 - 0.17, q * 0.68 + 0.17, 0x8a1210), box(0.72, 0.9, 0.95, 1.08, q * 1.0 - 0.09, q * 1.0 + 0.09, 0x1b1c1e));
    for (const x of [-0.52]) trim.push(box(x - 0.05, x + 0.05, 0.93, 1.42, q * 0.765 - 0.015, q * 0.765 + 0.015, 0x141516));
    trim.push(box(-1.0, 1.0, 0.30, 0.40, q * 0.9 - 0.02, q * 0.9 + 0.02, 0x1b1c1e));
  }
  trim.push(box(-2.2, 2.15, 0.01, 0.03, -0.86, 0.86, 0x08080a)); // the dark underneath
  trim.push(box(2.14, 2.34, 0.36, 0.54, -0.55, 0.55, 0x17181a), box(2.30, 2.36, 0.42, 0.55, -0.16, 0.16, 0xe6e6e2), box(-2.38, -2.3, 0.52, 0.65, -0.16, 0.16, 0xe6e6e2));
  return { paint: mergeGeometries([paint, roof].map((g) => tint(g, 0xffffff))), glass: tint(glass, 0xffffff), trim: mergeGeometries(trim), length: 4.6 };
}
function coach() {
  const paint = hull([[-5.9, 0.42], [5.75, 0.38], [5.95, 0.8], [5.9, 1.5], [5.62, 3.35], [5.3, 3.5], [-5.7, 3.5], [-5.92, 3.3]], 2.46, 0.12);
  const glass = [];
  for (const q of [-1, 1]) for (let k = 0; k < 6; k++) glass.push(box(-5.4 + k * 1.72, -3.76 + k * 1.72, 1.72, 2.92, q * 1.235 - 0.012, q * 1.235 + 0.012, 0xffffff));
  glass.push(tint(new THREE.BoxGeometry(0.05, 1.9, 2.14).rotateZ(0.148).translate(5.82, 2.22, 0), 0xffffff));
  const trim = [];
  for (const [x, w] of [[3.7, 0.3], [-3.2, 0.5]]) for (const z of [-1.06, 1.06]) trim.push(...wheel(x, z, 0.5, w));
  for (const q of [-1, 1]) {
    trim.push(box(5.86, 6.02, 0.72, 0.96, q * 0.86 - 0.2, q * 0.86 + 0.2, 0xeef2f4), box(5.7, 6.0, 1.9, 2.35, q * 1.42 - 0.1, q * 1.42 + 0.1, 0x17181a), box(-6.02, -5.9, 0.8, 1.2, q * 1.0 - 0.1, q * 1.0 + 0.1, 0x8a1210));
    for (let k = 0; k < 3; k++) trim.push(box(-1.9 + k * 1.55, -0.45 + k * 1.55, 0.55, 1.22, q * 1.235 - 0.004, q * 1.235 + 0.004, 0x9ea3a6)); // luggage doors
    trim.push(box(-5.7, 5.5, 1.40, 1.52, q * 1.236 - 0.01, q * 1.236 + 0.01, 0xd8b23a));
  }
  trim.push(box(-5.9, 5.8, 0.01, 0.03, -1.2, 1.2, 0x08080a));
  trim.push(box(5.92, 6.04, 0.42, 0.66, -1.1, 1.1, 0x1a1b1d), box(6.0, 6.06, 0.5, 0.66, -0.2, 0.2, 0xd9d9d2), box(5.6, 5.74, 3.06, 3.34, -0.8, 0.8, 0x101010));
  return { paint: tint(paint, 0xffffff), glass: mergeGeometries(glass), trim: mergeGeometries(trim), length: 12 };
}

const CARS = [0xe9ebec, 0xe9ebec, 0x1b1d20, 0x8f959b, 0x5b6066, 0x29456b, 0x7c1f1c, 0xc9ccce], COACHES = [0xeceff0, 0x2c6ea8, 0xb33a26, 0x2f8f6a, 0xe8c23a, 0x6d4a9a, 0xeceff0];

export class RaceDay {
  constructor(scene, course, models) {
    this.scene = scene; this.course = course;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.#vehicles();
    this.#paint();
    this.#cones(models.cone);
  }
  #vehicles() {
    const mats = {
      paint: wire(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.1, envMapIntensity: 1.1 }), null, 'car'),
      glass: wire(new THREE.MeshStandardMaterial({ color: 0x0c1114, roughness: 0.06, metalness: 0.2, envMapIntensity: 1.5 }), null, 'car-glass'),
      trim: wire(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.1 }), null, 'car'),
    };
    const M = new THREE.Matrix4(), c = new THREE.Color(), o = {}, r = rng(913);
    for (const p of PARKED) {
      const model = p.kind === 'car' ? car() : coach(), road = this.course.roads[p.road], spots = [];
      for (let u = p.a; u < p.b; u += model.length + 0.9 + r() * (r() < 0.2 ? 14 : 1.4)) if (!road.inTunnel(u, 16)) spots.push(u);
      const sets = ['paint', 'glass', 'trim'].map((k) => {
        const m = new THREE.InstancedMesh(model[k], mats[k], spots.length);
        m.castShadow = k !== 'trim'; m.receiveShadow = true;
        this.group.add(m);
        return m;
      });
      spots.forEach((u, i) => {
        road.at(u, -HALF - road.extra(u) + (p.kind === 'car' ? 0.95 : 1.18) + r() * 0.12, o); // nose towards the runners, as the far lane drives
        M.makeRotationFromEuler(new THREE.Euler(0, Math.atan2(o.dz, -o.dx) + (r() - 0.5) * 0.02, -Math.atan(o.grade), 'YZX')).setPosition(o.x, o.y + 0.03, o.z);
        for (const m of sets) m.setMatrixAt(i, M);
        sets[0].setColorAt(i, c.set((p.kind === 'car' ? CARS : COACHES)[Math.floor(r() * (p.kind === 'car' ? CARS : COACHES).length)]));
      });
      for (const m of sets) m.computeBoundingSphere();
    }
  }
  /** A sheet of paint that follows the road: u along, o0..o1 across, picture bottom nearest the runner. */
  #sheet(road, u0, u1, o0, o1, mat) {
    const n = Math.max(2, Math.ceil(u1 - u0)), pos = [], uv = [], ix = [], q = {};
    for (let j = 0; j <= n; j++) for (let i = 0; i <= 2; i++) {
      const o = o0 + (o1 - o0) * i / 2;
      const u = u0 + (u1 - u0) * j / n, w = road.extra(u);
      road.at(u, o + w, q);
      pos.push(q.x, q.y + 0.05 * (1 - Math.abs(o + w) / (HALF + w)) + 0.012, q.z); uv.push(i / 2, j / n);
      if (j < n && i < 2) { const a = j * 3 + i; ix.push(a, a + 1, a + 3, a + 1, a + 4, a + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(ix); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true; m.renderOrder = 1;
    this.group.add(m);
  }
  #paint() {
    const ink = (w, h, draw) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      return wire(new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: 0.8, envMapIntensity: 0.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: THREE.DoubleSide }), (s) => {
        s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb*=.72; diffuseColor.a*=smoothstep(.16,.46,fbm(vWP.xz*vec2(4.,3.1)))*.92;'); // worn by tyres
      }, 'roadpaint');
    };
    const roads = this.course.roads, seen = {};
    for (const [id, u, text] of WORDS) {
      const n = text.length;
      seen[text] ??= ink(256, 460 * n, (g, w, h) => { // each character is stretched so that it reads at a low angle; the first is met first
        g.fillStyle = '#eceae2'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 230px "Noto Sans TC","PingFang TC","Microsoft JhengHei","Noto Sans CJK TC",sans-serif';
        [...text].forEach((c, i) => { g.save(); g.translate(w / 2, h - 230 - i * 460); g.scale(1, 1.85); g.fillText(c, 0, 0); g.restore(); });
      });
      this.#sheet(roads[id], u, u + 3.9 * n + (n - 1) * 1.2, 0.85, 3.0, seen[text]);
    }
    // yellow keep-clear grid in front of Wenwu temple
    this.#sheet(roads.ring, 6432, 6466, 0.3, 3.3, ink(256, 2048, (g, w, h) => {
      g.strokeStyle = '#e0a514'; g.lineWidth = 14; g.strokeRect(8, 8, w - 16, h - 16);
      g.lineWidth = 9;
      for (let y = -w; y < h + w; y += 128) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + w); g.moveTo(w, y); g.lineTo(0, y + w); g.stroke(); }
    }));
    for (const [id, u, bar, ground] of CROSS) this.#sheet(roads[id], u, u + 3.4, -3.4, 3.4, ink(1024, 256, (g, w, h) => {
      if (ground) { g.fillStyle = `#${ground.toString(16).padStart(6, '0')}`; g.fillRect(0, 0, w, h); }
      g.fillStyle = `#${bar.toString(16)}`;
      for (let i = 0; i < 9; i++) g.fillRect(14 + i * (w / 9), 12, w / 18, h - 24);
    }));
  }
  #cones(model) {
    const M = new THREE.Matrix4(), o = {}, spots = [];
    for (const [id, a, b] of CONES) for (let u = a; u < b; u += 11) if (!this.course.roads[id].inTunnel(u, 4)) spots.push([this.course.roads[id], u]);
    for (const [g, mat] of model) {
      const m = new THREE.InstancedMesh(g, mat, spots.length);
      m.castShadow = true; m.frustumCulled = false;
      spots.forEach(([road, u], i) => { road.at(u, road.extra(u) > 1 ? 0.42 : -3.95, o); M.makeRotationY(i * 1.7).setPosition(o.x, o.y + 0.02, o.z); m.setMatrixAt(i, M); });
      this.group.add(m);
    }
  }
}
