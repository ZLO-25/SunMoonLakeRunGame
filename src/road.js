// The road and everything fixed to it, built in 120 m pieces near the runner.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { tex, wire } from './core.js';
import { HALF } from './course.js';
import { RIBBON, SHOULDER } from './land.js';
import { groundMaterial } from './terrain.js';
import { must, zone } from './roadside.js';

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
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 edge; varying vec2 vRoad; varying vec3 vEdge;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n vRoad=uv*vec2(4.,4.); vEdge=edge;');
      s.uniforms.tLeaves = { value: tex('litter.jpg') };
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRoad; varying vec3 vEdge; uniform sampler2D tLeaves;')
        .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
          { // vRoad: metres across (0 = centre) and along
            float x=vRoad.x, y=vRoad.y, aa=fwidth(x)*.8+.004, W=vEdge.z, far=abs(x)-W; // W: extra half width of Route 21
            float big=fbm(vec2(x*.35,y*.03));
            diffuseColor.rgb=mix(vec3(dot(diffuseColor.rgb,vec3(.33))),diffuseColor.rgb,.5)*mix(1.75,2.5,big)*vec3(1.09,1.02,.93); // sun-bleached grey
            float mid=W>1.6&&abs(x)>3.7?5.5:1.9, track=exp(-pow((abs(abs(x)-mid)-.85)/.32,2.));
            diffuseColor.rgb*=1.-.12*track;
            float cell=floor(y/23.); float ph=hash12(vec2(cell,3.)); // resurfaced patches
            if(ph>.72){ vec2 q=vec2(x-(hash12(vec2(cell,5.))-.5)*4.,mod(y,23.)-11.); vec2 r=vec2(.9+ph,2.+5.*hash12(vec2(cell,9.)));
              float e=max(abs(q.x)-r.x,abs(q.y)-r.y); diffuseColor.rgb*=mix(1.,.72,1.-smoothstep(-.02,.03,e)); }
            { // long cracks, sealed here and there with bitumen
              float cl=floor(y/61.), on=step(.45,hash12(vec2(cl,21.))), cx=(hash12(vec2(cl,22.))-.5)*6.+(vnoise(vec2(y*.22,cl))-.5)*1.1+(vnoise(vec2(y*2.1,cl))-.5)*.16;
              float w=.010+.014*vnoise(vec2(y*.7,4.)); float gap=smoothstep(.32,.45,vnoise(vec2(y*.13,cl+9.)));
              diffuseColor.rgb*=1.-.62*on*gap*smoothstep(w+aa,w*.4,abs(x-cx));
              float cy=(vnoise(vec2(x*.9,floor(y/37.)))-.5)*.9, yy=mod(y,37.)-18.;
              diffuseColor.rgb*=1.-.5*step(.6,hash12(vec2(floor(y/37.),31.)))*smoothstep(.016+fwidth(y),.006,abs(yy-cy));
            }
            float wear=smoothstep(.20,.55,fbm(vRoad*vec2(5.,2.6)))*.9;
            float yel=smoothstep(.055+aa,.055-aa,abs(abs(x)-.12));
            float whi=smoothstep(.065+aa,.065-aa,abs(far-3.45));
            if(W>1.6){ float dash=vEdge.x>6.?1.:smoothstep(4.05,3.95,mod(y,10.)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.62,.59),smoothstep(.055+aa,.055-aa,abs(abs(x)-3.72))*dash*wear); }
            float kind=mod(x<0.?vEdge.x:vEdge.y,8.); // 8 is added inside tunnels
            vec3 line=kind<.5?vec3(.62,.62,.59):kind<1.5?vec3(.50,.065,.06):kind<2.5?vec3(.62,.38,.045):vec3(.62,.62,.59);
            if(kind>2.5) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.03,.16,.42),smoothstep(.065+aa,.065-aa,abs(far-3.31))*wear);
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.62,.36,.035),yel*wear);
            diffuseColor.rgb=mix(diffuseColor.rgb,line,whi*wear);
            // dust, then dry leaves drifted against the edges
            float rim=smoothstep(3.5,4.3,far);
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.20,.165,.115),rim*.55*fbm(vRoad*1.3));
            vec3 lv=texture2D(tLeaves,vRoad*.5).rgb; float drift=fbm(vRoad*vec2(.9,.22))+.35*fbm(vRoad*vec2(6.,5.));
            float pile=smoothstep(.62,.80,drift+rim*.34-.10)*smoothstep(2.9,4.1,far);
            diffuseColor.rgb=mix(diffuseColor.rgb,lv*vec3(1.75,1.35,.95),pile*smoothstep(.05,.11,lv.r));
          }`)
        .replace('#include <emissivemap_fragment>', 'if(vEdge.x>6.) totalEmissiveRadiance+=vec3(1.,.56,.21)*diffuseColor.rgb*(.55+.9*pow(max(0.,1.-abs(fract(vRoad.y/12.)-.5)*2.),2.));');
    }, 'asphalt');
    this.verge = groundMaterial(data, true);
    const face = (name, tint, key) => wire(new THREE.MeshStandardMaterial({ map: tex(`${name}.jpg`), normalMap: tex(`${name}_n.jpg`, { srgb: false }), color: tint, roughness: 0.95, envMapIntensity: 0.6, side: THREE.DoubleSide }), (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        { float a=fbm(vWP.xz*.21+vWP.y*.3), g=vMapUv.y*2.; // damp foot, uneven weathering
          diffuseColor.rgb*=mix(.72,1.2,a)*mix(.62,1.,smoothstep(0.,.5,g)); }`);
    }, key);
    this.face = { stain: face('wall', 0xffffff, 'wall'), rubble: face('rubble', 0xffffff, 'wall'), moss: face('mosswall', 0xffffff, 'wall') };
    this.wall = this.face.stain;
    this.rail = wire(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15, side: THREE.DoubleSide }), null, 'rail');
    this.inner = [0, 1].map((weave) => wire(new THREE.MeshStandardMaterial({ map: tex('wall.jpg'), color: 0x9a958a, roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffa040, emissiveIntensity: 0 }), (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', // sodium lamps every 12 m along the crown
        `float lamp=pow(max(0.,1.-abs(fract(vMapUv.y*.333)-.5)*2.),2.);
        if(${weave}>0){ // the band of Thao diamonds that runs along both walls of the Toushe tunnel
          float c=vMapUv.x/.35, h=c<7.?c*2.6:(14.-c)*2.6, m=vMapUv.y*4.;
          if(h>1.05&&h<1.85){ float v=(h-1.45)/.40; vec2 q=vec2(abs(fract(m/.8)-.5)*2.,abs(v)); float k=q.x+q.y;
            vec3 b=k<.28?vec3(.05,.05,.05):k<.55?vec3(.62,.55,.42):k<.86?vec3(.40,.05,.04):k<1.12?vec3(.62,.55,.42):vec3(.05,.05,.05);
            if(abs(v)>.88) b=vec3(.05,.05,.05);
            diffuseColor.rgb=b*.6; } }
        totalEmissiveRadiance+=vec3(1.,.58,.22)*diffuseColor.rgb*(.30+1.7*lamp);`);
    }, `tunnel${weave}`));
  }

  /** Four metres of guard rail, wall or fence. */
  #guard(kind, { r, i, q, P, metal, stone }) {
    const o = q * (HALF + 0.42), y = (m) => r.y[m] - 0.06, turn = Math.atan2(-r.dz[i], r.dx[i]);
    const paint = (g, c) => {
      const n = g.toNonIndexed(), k = new THREE.Color(c), a = new Float32Array(n.attributes.position.count * 3);
      for (let j = 0; j < a.length; j += 3) a.set([k.r, k.g, k.b], j);
      n.setAttribute('color', new THREE.BufferAttribute(a, 3));
      metal.push(n);
    };
    // a pipe or cable from this post to the next
    const line = (off, h, rad, c, sides = 6, sag = 0) => {
      const ring = (m, d) => Array.from({ length: sides + 1 }, (_, k) => { const t = k / sides * Math.PI * 2; return P(m, off + Math.cos(t) * rad, y(m) + h - d + Math.sin(t) * rad); });
      paint(strip([ring(i, 0), ring(i + 1, sag)], () => [0, 0]), c);
    };
    const post = (off, h, w, d, c, at = 0, round = 0) => {
      const g = round ? new THREE.CylinderGeometry(w / 2, w / 2, h, round) : new THREE.BoxGeometry(w, h, d);
      g.rotateY(-turn);
      const A = P(i, off, y(i)), B = P(i + 1, off, y(i + 1));
      g.translate(A[0] + (B[0] - A[0]) * at, A[1] + (B[1] - A[1]) * at + h / 2 - 0.1, A[2] + (B[2] - A[2]) * at);
      paint(g, c);
    };
    // a low solid wall from this post to the next: near face, top, far face
    const solid = (list, h, thick, from = 0, to = 1, off = o) => {
      const at = (t, d, e) => { const A = P(i, off + q * d, y(i) + e), B = P(i + 1, off + q * d, y(i + 1) + e); return A.map((v, k) => v + (B[k] - v) * t); };
      const prof = [[0, -0.3], [0, h - 0.04], [0.04, h], [thick - 0.04, h], [thick, h - 0.04], [thick, -2.2]];
      const len = [0, h, h + 0.06, h + thick, h + thick + 0.06, 2 * h + 2];
      const g = strip([from, to].map((t) => prof.map(([d, e]) => at(t, d, e))), (j, c) => [(i + (j ? to : from)) * r.step / 2.4, len[c] / 2.4 + 0.12]);
      list.push(g);
      if (to - from < 1) for (const t of [from, to]) list.push(strip([[at(t, 0, -0.3), at(t, 0, h)], [at(t, thick, -0.3), at(t, thick, h)]], (j, c) => [j * 0.12, c * 0.3 + 0.12]));
    };
    const dot = (off, h) => { const g = new THREE.BoxGeometry(0.09, 0.09, 0.03).rotateY(-turn + Math.PI / 2); const A = P(i, off - q * 0.1, y(i) + h); g.translate(...A); paint(g, 0xe8820c); };
    if (kind === 'cable' || kind === 'post') {
      const brown = kind === 'post';
      for (const h of [0.34, 0.5, 0.66, 0.82, 0.98]) line(o, h, 0.013, 0x9aa09c, 3, 0);
      post(o + q * 0.08, 1.15, brown ? 0.2 : 0.13, 0.13, brown ? 0x5e4431 : 0x7d8480, 0, 8);
      if (i % 3 === 0) dot(o, 0.98);
    } else if (kind === 'pipe') {
      solid(stone.stain, 0.32, 0.36);
      const c = r.id === 'ring' && i * r.step > 12800 && i * r.step < 13900 ? 0x7f9a78 : 0x8e9ba3;
      for (const h of [0.55, 0.79, 1.05]) line(o + q * 0.12, h, h > 1 ? 0.06 : 0.045, c, 7);
      post(o + q * 0.2, 1.1, 0.07, 0.16, c);
      if (i % 4 === 0) dot(o + q * 0.02, 0.9);
    } else if (kind === 'parapet') solid(stone.moss, 0.72, 0.34);
    else if (kind === 'blocks') {
      solid(stone.stain, 0.72, 0.34, 0.04, 0.94);
      for (const h of [0.45, 0.75, 1.05]) line(o + q * 0.95, h, 0.022, 0x2c2a27, 4);
      for (const at of [0, 0.5]) post(o + q * 0.95, 1.2, 0.06, 0.06, 0x2c2a27, at);
    } else if (kind === 'railing') {
      solid(stone.stain, 0.14, 0.3);
      for (const h of [0.4, 0.62, 0.84, 1.1]) line(o + q * 0.5, h, h > 1 ? 0.045 : 0.022, 0x3a3029, 5);
      for (const at of [0, 0.5]) post(o + q * 0.5, 1.2, 0.09, 0.09, 0x3a3029, at);
    } else if (kind === 'red') {
      for (const h of [0.16, 1.08]) line(o, h, h > 1 ? 0.05 : 0.03, 0x9c1b16, 6);
      for (let k = 0; k < 20; k++) post(o, k % 10 ? 1.06 : 1.16, k % 10 ? 0.022 : 0.1, k % 10 ? 0.022 : 0.1, 0x9c1b16, k / 20);
    } else if (kind === 'blue') {
      line(o, 0.72, 0.09, 0x7fb4c8, 9);
      if (i % 2 === 0) { const g = new THREE.BoxGeometry(1.1, 0.75, 0.42).rotateY(-turn); g.translate(...P(i, o + q * 0.12, y(i) + 0.22)); stone.stain.push(g); }
    } else if (kind === 'hedge') solid(stone.stain, 0.16, 0.28);
    else if (kind === 'beam') {
      const prof = [[0, 0.42], [0.05, 0.48], [0.05, 0.54], [0, 0.58], [0.05, 0.62], [0.05, 0.68], [0, 0.74]];
      paint(strip([i, i + 1].map((m) => prof.map(([d, h]) => P(m, o - q * d, r.y[m] + h))), () => [0, 0]), 0xa9adab);
      post(o + q * 0.09, 0.85, 0.11, 0.11, 0x9b9f9c);
    }
  }
  /** Chevron boards round the outside of sharp bends; power poles where the road leaves the lake for Toushe. */
  #furniture(r, idx, side, P, metal) {
    const q = side ? 1 : -1, tunnel = (i) => r.tunnels.some(([a, b]) => i > a - 8 && i < b + 8);
    const paint = (g, c) => {
      const n = g.index ? g.toNonIndexed() : g, k = new THREE.Color(c), a = new Float32Array(n.attributes.position.count * 3);
      for (let j = 0; j < a.length; j += 3) a.set([k.r, k.g, k.b], j);
      n.setAttribute('color', new THREE.BufferAttribute(a, 3));
      metal.push(n);
    };
    const bend = (i) => { const a = Math.max(0, i - 4), b = Math.min(r.n - 1, i + 4); return r.dx[a] * r.dz[b] - r.dz[a] * r.dx[b]; }; // sine of the turn over 32 m, + to the right
    for (const i of idx.slice(0, -1)) {
      if (i % 3 === 0 && i > 20 && !tunnel(i) && bend(i) * q < -0.42 && !r.clear?.[side][i]) {
        const w = r.wall[side][i], o = q * (HALF + (w > 0.3 ? 0.55 : 0.95)), turn = Math.atan2(r.dx[i], r.dz[i]) + Math.PI, at = P(i, o, r.y[i]);
        const put = (g, c) => paint(g.rotateY(turn - q * 0.25).translate(...at), c);
        put(new THREE.CylinderGeometry(0.035, 0.035, 1.9, 6).translate(0, 0.9, -0.03), 0x8d9290);
        put(new THREE.BoxGeometry(0.5, 0.66, 0.02).translate(0, 1.55, 0), 0x0d0d0d);
        const s = new THREE.Shape(), d = -q; // yellow arrow pointing round the bend
        for (const [k, [x, y]] of [[-0.18, 0.28], [0.02, 0.28], [0.2, 0], [0.02, -0.28], [-0.18, -0.28], [0, 0]].entries()) s[k ? 'lineTo' : 'moveTo'](x * d, y);
        put(new THREE.ShapeGeometry(s).translate(0, 1.55, 0.016), 0xf0b400);
      }
      const u = i * r.step, poles = (r.id === 'ring' && (u > 21000 || (u > 1960 && u < 3460) || (u > 11900 && u < 12480))) || (r.id === 'home' && u < 1500);
      if (side === 0 && poles && i % 11 === 0 && i + 11 < r.n && !tunnel(i) && !tunnel(i + 11)) {
        const off = -(SHOULDER + (u < 13000 && r.id === 'ring' ? 0.45 : 1.3)), foot = (m) => { const [x, , z] = P(m, off, 0); return [x, this.land.height(x, z), z]; }, A = foot(i), B = foot(i + 11), turn = Math.atan2(-r.dz[i], r.dx[i]);
        paint(new THREE.CylinderGeometry(0.11, 0.17, 10, 9).translate(A[0], A[1] + 4.6, A[2]), 0x8f8c84);
        paint(new THREE.BoxGeometry(0.1, 0.1, 1.9).rotateY(-turn * -1).translate(A[0], A[1] + 9.1, A[2]), 0x6d6f6d);
        for (const [d, h] of [[-0.8, 9.25], [0, 9.7], [0.8, 9.25], [0.1, 7.2]]) {
          const n = 8, rows = [];
          for (let k = 0; k <= n; k++) {
            const t = k / n, sag = 0.9 * 4 * t * (1 - t), x = A[0] + (B[0] - A[0]) * t - r.dz[i] * d, y = A[1] + (B[1] - A[1]) * t + h - sag, z = A[2] + (B[2] - A[2]) * t + r.dx[i] * d;
            rows.push([[x, y - 0.014, z], [x, y + 0.014, z], [x + 0.014, y, z + 0.014], [x, y - 0.014, z]]);
          }
          paint(strip(rows, () => [0, 0]), 0x1c1c1c);
        }
      }
    }
  }
  #piece(r, a) {
    const land = this.land, g = new THREE.Group(), b = Math.min(a + PIECE, r.n - 1);
    const W = (i, o) => o + Math.sign(o) * r.wide[i] * Math.min(1, Math.abs(o) / HALF); // everything from the kerb outward moves out on Route 21
    const P = (i, o, y) => { o = W(i, o); return [r.x[i] - r.dz[i] * o, y, r.z[i] + r.dx[i] * o]; };
    const idx = Array.from({ length: b - a + 1 }, (_, k) => a + k);
    const inRun = (runs, i) => runs.some(([p, q]) => i >= p && i <= q);
    const add = (geo, mat, cast = false) => { const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.castShadow = cast; g.add(m); return m; };

    const cols = [-HALF, -2.2, 0, 2.2, HALF];
    add(strip(idx.map((i) => cols.map((o) => P(i, o, r.y[i] + 0.05 * (1 - Math.abs(o) / HALF)))), (j, i) => [W(a + j, cols[i]) / 4, ((a + j) * r.step) / 4]), this.road)
      .geometry.setAttribute('edge', new THREE.Float32BufferAttribute(idx.flatMap((i) => { const l = zone(r.id, i * r.step).lines; const t = inRun(r.tunnels, i) ? 8 : 0; return cols.flatMap(() => [...[...l].map((c) => 'wryb'.indexOf(c) + t), r.wide[i]]); }), 3));

    for (const side of [0, 1]) {
      const q = side ? 1 : -1;
      // ground from the asphalt edge out to RIBBON, exactly on the land surface
      const off = [HALF - 0.05, HALF + 0.2, SHOULDER, SHOULDER + 0.14, 6.2, 7.6, 9.4, 11.6, 13.6, RIBBON];
      const rows = [], rd = [], info = {};
      for (const i of idx) {
        const row = [], hidden = inRun(r.tunnels, i);
        off.forEach((o, k) => {
          if (k === 3) o += 0.17 * r.wall[side][i]; // walls lean into the hill
          const x = r.x[i] - r.dz[i] * q * (o + r.wide[i]), z = r.z[i] + r.dx[i] * q * (o + r.wide[i]);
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

      // retaining walls, by kind of face
      const seg = {};
      for (let k = 0; k < idx.length - 1; k++) {
        const i = idx[k], h0 = r.wall[side][i], h1 = r.wall[side][i + 1];
        if (h0 < 0.05 && h1 < 0.05 || inRun(r.tunnels, i)) continue;
        const kind = zone(r.id, i * r.step).face[side], cap = kind === 'moss' ? 0.05 : 0.14, m = kind === 'rubble' ? 3 : 2.4;
        const o = q * (SHOULDER - 0.03), u0 = i * r.step / m, u1 = (i + 1) * r.step / m;
        const row = (n, h) => { const y = r.y[n] - 0.12, t = o + q * 0.17 * h; return [P(n, o, y), P(n, t, y + h + cap), P(n, t + q * 0.32, y + h + cap)]; };
        (seg[kind] ??= []).push(strip([row(i, h0), row(i + 1, h1)], (j, c) => { const h = j ? h1 : h0; return [j ? u1 : u0, c === 0 ? 0 : (c === 1 ? h : h + 0.3) / m]; }));
      }
      for (const [kind, list] of Object.entries(seg)) add(mergeGeometries(list), this.face[kind] ?? this.wall, true);

      // whatever stands between the road and the drop
      const metal = [], stone = { stain: [], moss: [] };
      for (let k = 0; k < idx.length - 1; k++) {
        const i = idx[k], w = zone(r.id, i * r.step);
        const bridge = inRun(r.bridges, i), open = r.wall[side][i] < 0.3 && r.wall[side][i + 1] < 0.3;
        if (inRun(r.tunnels, i) || r.clear?.[side][i] || !(bridge || (open && (must(w, side) || (r.drop[side][i] > 1.4 && r.drop[side][i + 1] > 1.2))))) continue;
        this.#guard(bridge && !['pipe', 'blue', 'red'].includes(w.guard[side]) ? 'pipe' : w.guard[side], { r, i, q, P, metal, stone });
      }
      this.#furniture(r, idx, side, P, metal);
      if (metal.length) add(mergeGeometries(metal), this.rail, true);
      for (const [kind, list] of Object.entries(stone)) if (list.length) add(mergeGeometries(list), this.face[kind], true);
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
      const twin = r.wide[p] > 1, w = twin ? 4.25 : SHOULDER + 0.35, bores = twin ? [-4.5, 4.5] : [0]; // Route 21 has a bore for each direction
      arc.push([-w + 1.08, -0.15], [-w + 1.04, 0.17], [-w, 0.17], [-w, 2.4]); // raised walkway, then the wall
      for (let k = 1; k < 12; k++) { const t = Math.PI * (1 - k / 12); arc.push([Math.cos(t) * w, 2.4 + Math.sin(t) * 3.6]); }
      arc.push([w, 2.4], [w, 0.17], [w - 1.04, 0.17], [w - 1.08, -0.15]);
      if (run.length > 1) for (const c0 of bores) {
        const Q = (i, o, y) => [r.x[i] - r.dz[i] * o, y, r.z[i] + r.dx[i] * o];
        const m = add(strip(run.map((i) => arc.map(([o, y]) => Q(i, c0 + (twin && o * c0 < 0 && Math.abs(o) < w - 0.5 ? Math.sign(o) * (w - 0.45) : o), r.y[i] + y))), (j, c) => [(c - 2) * 0.35, (run[j] * r.step) / 4]), this.inner[r.id === 'ring' ? 1 : 0]);
        m.receiveShadow = false;
      }
      for (const [i, out] of [[p, -1], [q, 1]]) if (i >= a && i < b) {
        const sh = new THREE.Shape();
        const e = twin ? 15 : 10;
        sh.moveTo(-e, -1.5); sh.lineTo(-e, 8.2); sh.lineTo(e, 8.2); sh.lineTo(e, -1.5);
        for (const c0 of [...bores].reverse()) {
          sh.lineTo(c0 + w, -1.5);
          for (let k = 0; k <= 14; k++) { const t = Math.PI * k / 14; sh.lineTo(c0 + Math.cos(t) * w, 2.4 + Math.sin(t) * 3.6); }
          sh.lineTo(c0 - w, -1.5);
        }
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
