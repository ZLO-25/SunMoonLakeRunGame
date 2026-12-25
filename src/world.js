// Everything you can see, wired together. The game tells it where the runner is and what time it is.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BASE, MAP, U, bytes, read } from './core.js';
import { Course } from './course.js';
import { Crowd, loadRunner } from './crowd.js';
import { Eye, Print } from './eye.js';
import { Forest, loadTrees } from './forest.js';
import { Land } from './land.js';
import { Places, loadLandmarks } from './places.js';
import { Props } from './props.js';
import { STATIONS } from './race.js';
import { RaceDay } from './raceday.js';
import { RoadWorks } from './road.js';
import { Side } from './side.js';
import { Sky } from './sky.js';
import { HillShadow, Terrain } from './terrain.js';
import { clamp, lerp, rng, smooth } from './util.js';
import { Lake } from './water.js';

export const LEVEL = {
  low: { px: 0.8, mirror: 0, reach: 420, near: 46, card: 256, low: 18, shadow: 1024, msaa: 0, crowd: [2, 16, 60], bloom: false },
  mid: { px: 1, mirror: 512, reach: 800, near: 60, card: 384, low: 28, shadow: 2048, msaa: 4, crowd: [14, 50, 120], bloom: true },
  high: { px: 1.5, mirror: 1024, reach: 1150, near: 84, card: 512, low: 40, shadow: 4096, msaa: 4, crowd: [16, 56, 180], bloom: true },
};

export async function loadData(progress) {
  let got = 0;
  const TOTAL = 5.0e6, tick = (n) => { got += n; progress(Math.min(0.6, (got / TOTAL) * 0.6), '讀取地形與路線'); };
  const json = async (n) => JSON.parse(new TextDecoder().decode(await read(`data/${n}`, tick)));
  const image = (n) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = `${BASE}data/${n}`; });
  const [h, far, route, places, colour, cover] = await Promise.all([bytes('data/height.bin', tick), bytes('data/far.bin', tick), json('route.json'), json('places.json'), image('colour.jpg'), image('cover.png')]);
  const c = document.createElement('canvas');
  c.width = cover.width; c.height = cover.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(cover, 0, 0);
  const T = (img, srgb) => { const t = new THREE.Texture(img); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; t.needsUpdate = true; return t; };
  const heights = new Uint16Array(h), hf = new Float32Array(heights.length);
  for (let i = 0; i < hf.length; i++) hf[i] = heights[i] / 20;
  const half = new Uint16Array(hf.length);
  for (let i = 0; i < hf.length; i++) half[i] = THREE.DataUtils.toHalfFloat(hf[i]);
  const heightTex = new THREE.DataTexture(half, 1200, 1500, THREE.RedFormat, THREE.HalfFloatType);
  heightTex.minFilter = heightTex.magFilter = THREE.LinearFilter;
  heightTex.needsUpdate = true;
  return { heights, heightTex, far: new Uint16Array(far), farN: 400, route, places, lake: route.lake, pond: route.pond, coverBytes: g.getImageData(0, 0, c.width, c.height).data, colour: T(colour, true), coverTex: T(cover, false) };
}

export class World {
  static async create(canvas, level, progress) {
    const data = await loadData(progress);
    progress(0.65, '讀取 Blender 模型');
    const [trees, models, lods] = await Promise.all([loadTrees(), loadLandmarks(), loadRunner()]);
    progress(0.8, '種樹、蓋房子、擺補給站');
    await new Promise((r) => setTimeout(r, 30));
    return new World(canvas, level, data, trees, models, lods);
  }
  constructor(canvas, level, data, trees, models, lods) {
    const q = (this.q = { ...LEVEL[level] });
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NoToneMapping; // eye.js does it, last
    r.info.autoReset = false;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.25, 40000);
    this.camera.layers.enable(1);
    this.course = new Course(data.route);
    // tunnel mouths, pointing into the hill
    data.portals = Object.values(this.course.roads).flatMap((road) => road.tunnels.flatMap(([a, b]) => [[a, 1], [b, -1]].map(([i, d]) => ({ x: road.x[i], y: road.y[i], z: road.z[i], dx: road.dx[i] * d, dz: road.dz[i] * d, w: 5.3 + road.wide[i] }))));
    this.land = new Land(data.heights, data.coverBytes, this.course, data.lake);
    for (const st of STATIONS) if (!st.back) this.land.layby(st.km * 1000 - 8, st.km * 1000 + 20, 8);
    this.land.layby(8, 46, 8);
    data.course = this.course;
    data.side = this.land.lanes = new Side(data.places.paths, data.places.buildings.map((b) => b[3]));
    this.places = new Places(this.scene, this.land, data, models);
    this.sky = new Sky(this.scene, r);
    this.sky.light.shadow.mapSize.setScalar(q.shadow);
    this.hill = new HillShadow(r, data.heightTex);
    for (const st of STATIONS) for (let k = -7; k <= 19; k += 5) { const p = this.course.pose(st.km * 1000 + k, 7.6); this.places.clear.push([p.x, p.z, 4]); }
    for (let s = 8; s < 46; s += 6) { const p = this.course.pose(s, 7.6); this.places.clear.push([p.x, p.z, 4]); }
    this.places.populate(data);
    this.terrain = new Terrain(this.land, data);
    this.road = new RoadWorks(this.land, data);
    this.forest = new Forest(r, this.scene, this.land, data, trees, q);
    this.forest.blocked = (x, z) => this.places.blocked(x, z);
    this.forest.extra = (tx, tz, size) => this.#avenue(tx, tz, size);
    this.scene.add(this.terrain.group, this.road.group);
    this.lake = new Lake(this.scene, r, this.sky, data, q.mirror);
    this.props = new Props(this.scene, this.land, this.course, models);
    this.raceday = new RaceDay(this.scene, this.course, models);
    this.crowd = new Crowd(this.scene, lods, q.crowd);
    // a thin ring marks the player in the crowd
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.54, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffc62e, transparent: true, opacity: 0.85, depthWrite: false }));
    this.scene.add(this.ring);
    this.data = data;
    this.resize();
  }
  /** Bald cypresses by the lake at Xiangshan and Shuishe, orange in November. */
  #avenue(tx, tz, size) {
    if (!this.avenue) {
      this.avenue = [];
      const r = rng(77), info = {};
      for (const [a, b] of [[120, 900], [2300, 3500], [24000, 24500]]) for (let s = a; s < b; s += 8.5) for (const q of [-1, 1]) {
        const lane = q * (6.6 + r() * 2.2), p = this.course.pose(s, lane);
        if (r() < 0.35 || p.loc.road.inTunnel(p.loc.u, 20)) continue;
        const y = this.land.height(p.x, p.z, info);
        if (info.d < 6 || this.land.water(p.x, p.z) || this.places.blocked(p.x, p.z) || STATION_GAP(s)) continue;
        this.avenue.push({ x: p.x, y: y - 0.1, z: p.z, sp: 7, s: 0.62 + r() * 0.35, rot: r() * 6.28, tone: r() * 0.8, seed: r() });
      }
    }
    return this.avenue.filter((t) => Math.floor(t.x / size) === tx && Math.floor(t.z / size) === tz);
  }
  /** One step lighter (-1) or richer (1): pixels, tree meshes and runners in full detail go up and down together. */
  ease(way) {
    this.step = clamp((this.step ?? 0) - way, 0, 4);
    this.scale = Math.max(0.55, 0.84 ** this.step);
    this.forest.ease(0.86 ** this.step);
    this.crowd.caps = this.q.crowd.map((n) => Math.ceil(n * 0.85 ** this.step));
    this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight, px = Math.min(devicePixelRatio * this.q.px, 2, Math.sqrt(4.4e6 / (w * h))) * // a big window needs no extra pixels on top of its own
      (this.scale ?? 1);
    this.renderer.setPixelRatio(px);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = this.fov = w < h ? 78 : this.first ? 68 : 60;
    this.camera.near = this.first ? 0.12 : 0.25;
    this.camera.setViewOffset(w, h, 0, Math.round(h * 0.085), w, h); // keep the runner clear of the dashboard
    this.composer?.dispose();
    const rt = new THREE.WebGLRenderTarget(w * px, h * px, { type: THREE.HalfFloatType, samples: this.q.msaa });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    if (this.q.bloom) this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.07, 0.6, 1.6));
    this.eye = Object.assign(new Eye(this.renderer), { value: this.eye?.value ?? 1, goal: this.eye?.goal ?? 1 });
    this.print = new Print();
    this.composer.addPass(this.eye);
    this.composer.addPass(this.print);
  }
  /** Seen through the runner's own eyes, or from behind; the view widens at speeds no runner reaches. */
  lens(first, speed = 0) {
    if (this.first !== first) { this.first = first; this.resize(); }
    const wide = this.fov + 20 * smooth(8, 70, speed);
    if (Math.abs(wide - this.camera.fov) > 0.02) { this.camera.fov = lerp(this.camera.fov, wide, 0.06); this.camera.updateProjectionMatrix(); }
  }
  /** Weather picked by hand, or null for the usual morning. */
  force(sky) { this.sky_ = sky; }
  /** Morning mist burns off between 06:30 and 09:30. */
  weather(hours) { return this.sky_ ?? { mist: 1 - smooth(6.6, 9.6, hours), cloud: 0.25 + 0.45 * smooth(9, 13, hours) }; }
  settle(x, z) { // finish all streaming around a point, for loading and for tests
    while (this.terrain.update(x, z, 1e4));
    while (this.road.update(x, z, 420, 50));
    while (this.forest.update(x, z, 1e4));
  }
  stream(x, z, speed = 0) { // more time for laying out scenery the faster it goes by
    const k = 1 + smooth(8, 60, speed) * 2;
    this.terrain.update(x, z, 5 * k);
    this.road.update(x, z, 420, k > 1.8 ? 2 : 1);
    this.forest.update(x, z, 3 * k);
  }
  render(hours, focus, real) {
    if (!this.baked && this.forest.leaf.map.image && this.forest.bark.map.image) { this.baked = true; this.forest.bakeNow(); }
    U.uTime.value = real;
    const w = this.weather(hours);
    if (this.sky.set(hours, w.mist, w.cloud) || !this.hillDone) { this.hill.update(U.uSunDir.value); this.hillDone = true; }
    this.camera.updateMatrixWorld();
    U.uCam.value.copy(this.camera.position);
    U.uMist.value.x = Math.min(747, this.camera.position.y - 4); // valleys below the lake hold their own mist
    this.sky.follow(this.camera.position, focus);
    this.eye.sync = this.still || !this.seen;
    this.print.u.exposure.value = this.eye.step(Math.min(0.1, Math.max(0, real - (this.seen ?? real)))) * 1.0;
    this.print.u.time.value = real;
    this.seen = real;
    this.renderer.info.reset();
    if (this.camera.position.y - this.data.lake < 260 && this.nearLake()) this.lake.reflect(this.camera);
    this.composer.render();
    if (this.eye.sync) { this.print.u.exposure.value = this.eye.value; this.composer.render(); }
  }
  nearLake() {
    const p = this.camera.position;
    return p.x > -2300 && p.x < 3600 && p.z > -3200 && p.z < 2700;
  }
}
function STATION_GAP(s) { return STATIONS.some((t) => Math.abs(s - t.km * 1000) < 32) || s < 60; }
