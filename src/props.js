// Race furniture: start gate, aid stations, cones, distance boards, lamps and name signs.
import * as THREE from 'three';
import { wire } from './core.js';
import { look } from './crowd.js';
import { build } from './places.js';
import { SIGHTS, STATIONS } from './race.js';
import { ITEMS } from './sim.js';
import { rng } from './util.js';

const FONT = '"Noto Sans TC","PingFang TC","Microsoft JhengHei","Noto Sans CJK TC",sans-serif';

function board(w, h, draw, px = 128) {
  const c = document.createElement('canvas');
  c.width = w * px; c.height = h * px;
  const g = c.getContext('2d');
  g.scale(px, px);
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wire(new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, side: THREE.DoubleSide, envMapIntensity: 0.6 }), null, 'board'));
  m.castShadow = true;
  return m;
}
function text(g, s, x, y, size, col, weight = 700, align = 'center') {
  g.fillStyle = col; g.font = `${weight} ${size}px ${FONT}`; g.textAlign = align; g.textBaseline = 'middle';
  g.fillText(s, x, y);
}

export class Props {
  constructor(scene, land, course, models) {
    this.scene = scene; this.land = land; this.course = course; this.models = models;
    this.staff = [];
    this.#gate();
    for (const s of STATIONS) if (!s.back) this.#station(s);
    this.#boards();
    this.#cones();
  }
  /** Distance boards of one race only, where the two part ways. */
  show(race) { for (const [k, list] of Object.entries(this.boards)) for (const b of list) b.visible = k === race; }
  update(t) { this.startSign.visible = t < 900; this.finishSign.visible = t >= 900; }
  #put(obj, s, lane, turn = 0, dy = 0) {
    const p = this.course.pose(s, lane);
    obj.position.set(p.x, (Math.abs(lane) < 4.6 ? p.y : this.land.height(p.x, p.z)) + dy, p.z);
    obj.rotation.y = p.heading + turn;
    this.scene.add(obj);
    return p;
  }
  #gate() {
    const g = build(this.models.arch, false);
    const face = (label) => board(10.8, 1.7, (c, w, h) => {
      const k = c.createLinearGradient(0, 0, w, 0);
      k.addColorStop(0, '#0b4f6c'); k.addColorStop(1, '#11808a');
      c.fillStyle = k; c.fillRect(0, 0, w, h);
      c.fillStyle = '#f3c33c'; c.fillRect(0, h - 0.14, w, 0.14);
      text(c, '日月潭環湖路跑', w * 0.40, h * 0.47, 0.88, '#fff', 800);
      text(c, label, w * 0.84, h * 0.47, 0.72, '#f3c33c', 800);
    }, 96);
    // the race starts and finishes through the same gate in the same direction, so the sign changes over
    this.startSign = face('起點'); this.finishSign = face('終點');
    const back = face('加油');
    this.startSign.position.set(0, 5.75, 0.45); this.finishSign.position.copy(this.startSign.position);
    back.position.set(0, 5.75, -0.45); back.rotation.y = Math.PI;
    this.finishSign.visible = false;
    g.add(this.startSign, this.finishSign, back);
    this.#put(g, 6, 0);
    for (let i = 0; i < 6; i++) this.#put(build(this.models.tent, false), 16 + i * 4.2, 7.4, Math.PI / 2);
  }
  #station(st) {
    const s = st.km * 1000, side = 1, lane = 6.4;
    st.s = s;
    for (let i = 0; i < 3; i++) this.#put(build(this.models.tent, false), s + i * 3.4 - 3.4, lane + 0.4, Math.PI / 2);
    for (let i = 0; i < 2; i++) this.#put(build(this.models.toilet, false), s + 12 + i * 1.5, lane + 1.0, Math.PI / 2);
    const names = st.items.filter((i) => i !== 'water' && i !== 'sport').map((i) => ITEMS[i].name).join('　');
    const sign = board(1.5, 2.3, (c, w, h) => {
      c.fillStyle = '#0d5a7a'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#fff'; c.fillRect(0.06, 0.74, w - 0.12, h - 0.8);
      text(c, `補給站 ${st.no}`, w / 2, 0.38, 0.34, '#fff', 800);
      text(c, st.at, w / 2, 1.02, 0.25, '#0d3b4d', 700);
      text(c, '水　運動飲料', w / 2, 1.40, 0.19, '#22313a', 500);
      const words = names.split('　');
      text(c, words.slice(0, 2).join('　'), w / 2, 1.70, 0.19, '#22313a', 500);
      text(c, words.slice(2).join('　'), w / 2, 1.98, 0.19, '#22313a', 500);
    });
    this.#put(sign, s - 26, 5.2, 0, 1.35);
    const r = rng(st.no * 31);
    for (let i = 0; i < 6; i++) {
      const p = this.course.pose(s - 5 + i * 2.1, lane + (i % 2 ? 0.2 : 0.8));
      this.staff.push({ id: 20000 + st.no * 10 + i, x: p.x, y: this.land.height(p.x, p.z), z: p.z, heading: p.heading + Math.PI / 2 * side + (r() - 0.5) * 0.6, clip: ['offer', 'cheer', 'stand', 'offer', 'cheer', 'stand'][i], rate: 0.25 + r() * 0.2, ph: r(),
        look: { ...look(st.no * 10 + i), top: 0xf28c1e, trim: 0xf28c1e, cap: r() < 0.6 ? 0xf28c1e : null, glasses: false, bib: false } });
    }
  }
  #boards() {
    // both races share the first 25 boards; after the split each has its own
    const board1 = (k, name, race) => {
      const b = board(0.95, 1.25, (c, w, h) => {
        c.fillStyle = k % 5 ? '#ffffff' : '#f3c33c'; c.fillRect(0, 0, w, h);
        c.fillStyle = '#0b4f6c'; c.fillRect(0, 0, w, 0.24);
        text(c, name, w / 2, 0.125, 0.13, '#fff', 700);
        text(c, String(k), w / 2, 0.68, 0.62, '#0b2f3f', 800);
        text(c, 'KM', w / 2, 1.10, 0.18, '#0b2f3f', 700);
      });
      this.course.race = race;
      this.#put(b, k * 1000, 5.2, 0, 1.45);
      this.course.race = 'full';
      return b;
    };
    this.boards = { loop: [], full: [] };
    for (let k = 1; k <= 42; k++) {
      const shared = k * 1000 < this.course.split, b = board1(k, shared ? '日月潭環湖' : '全程馬拉松', 'full');
      if (!shared) this.boards.full.push(b);
      if (!shared && k * 1000 < this.course.total29) this.boards.loop.push(board1(k, '29K 環湖', 'loop'));
    }
    for (const v of SIGHTS.slice(1)) {
      const b = board(2.6, 0.75, (c, w, h) => { // brown scenic-area sign
        c.fillStyle = '#5b3a1e'; c.fillRect(0, 0, w, h);
        c.strokeStyle = '#fff'; c.lineWidth = 0.035; c.strokeRect(0.06, 0.06, w - 0.12, h - 0.12);
        text(c, v.name, w / 2, h * 0.52, Math.min(0.42, 2.2 / v.name.length), '#fff', 700);
      });
      this.#put(b, Math.max(20, v.km * 1000 - 45), -5.3, 0, 2.5);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6), new THREE.MeshStandardMaterial({ color: 0x888c8c }));
      this.#put(post, Math.max(20, v.km * 1000 - 45), -5.3, 0, 1.2);
    }
  }
  /** Cones and lamps are instanced once for the whole course. */
  #cones() {
    const spots = [], lamps = [], mirrors = [];
    const c = this.course, a = c.spans[1].s0, b = c.spans[2].s0;
    for (let s = a + 30; s < b - 20; s += 14) spots.push([s, -3.3]); // two-way stretch is split down the middle
    for (const st of STATIONS) for (let i = -4; i <= 4; i++) spots.push([st.km * 1000 + i * 3, 3.9]);
    for (let s = 60; s < 120; s += 5) spots.push([s, -4.6], [s, 4.6]);
    for (let s = 200; s < c.total; s += 46) {
      if ((s > b && s < c.spans[3].s0) || s < 60) continue;
      const p = c.pose(s, -5.0);
      if (!p.loc.road.inTunnel(p.loc.u, 12) && this.land.coverAt(p.x, p.z, 2) > 0.15) lamps.push([s, -5.0]);
    }
    for (let s = 300; s < c.total - 200; s += 25) {
      const h0 = c.pose(s - 18).heading, h1 = c.pose(s + 18).heading, d = Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0));
      if (Math.abs(d) > 1.15 && (!mirrors.length || s - mirrors.at(-1)[0] > 120)) mirrors.push([s, d > 0 ? 5.7 : -5.7]);
    }
    for (const [name, list] of [['cone', spots], ['lamp', lamps], ['mirror', mirrors]]) {
      const M = new THREE.Matrix4(), ms = this.models[name].map(([g, mat]) => { const m = new THREE.InstancedMesh(g, mat, list.length); m.castShadow = true; m.frustumCulled = false; this.scene.add(m); return m; });
      list.forEach(([s, lane], i) => {
        const p = c.pose(s, lane);
        M.makeRotationY(p.heading + (name === 'lamp' ? -Math.PI / 2 : 0)).setPosition(p.x, Math.abs(lane) < 4.4 ? p.y + 0.04 : this.land.height(p.x, p.z), p.z);
        for (const m of ms) m.setMatrixAt(i, M);
      });
    }
  }
}
