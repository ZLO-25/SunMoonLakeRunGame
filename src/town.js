// Taiwanese small-town houses on the mapped footprints: arcades, roller shutters, barred windows, balconies,
// signboards, air conditioners, water tanks and the sheet-metal room on the roof.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { wire } from './core.js';
import { clamp, rng } from './util.js';

const H = 3.3; // storey height, metres
const KIND = { plaster: 0, tile: 1, corr: 2, window: 3, sign: 4, shutter: 5, shop: 6, bars: 7, ac: 8, plain: 9, door: 10 };
const FONT = '"Noto Sans TC","PingFang TC","Microsoft JhengHei","Noto Sans CJK TC",sans-serif';
// everyday words only, no real shop is named
const ACROSS = ['日月潭紅茶', '民宿', '小吃', '伴手禮', '早餐店', '自行車出租', '咖啡', '冰品', '阿婆茶葉蛋', '山產', '雜貨', '麵店', '邵族手工藝', '水果行', '機車行', '農特產'];
const DOWN = ['民宿', '紅茶', '茶葉', '小吃', '旅館', '停車', '咖啡', '客房', '香菇', '租車', '簡餐', '名產', '冰品', '飲料', '檳榔', '卡拉OK'];
const INKS = [['#b3261e', '#fff6e0'], ['#f3ead6', '#8c1d18'], ['#1d5a3a', '#fbf3d2'], ['#f2c231', '#7a1712'], ['#1f3f74', '#ffffff'], ['#ffffff', '#1f6b3a'], ['#5a2f1c', '#f6e6c4'], ['#e8e4da', '#22313a']];

/** Signboards: 16 across (4 : 1) on the left half, 16 down (1 : 4) on the right half. */
function signs() {
  const S = 2048, c = document.createElement('canvas'), g = c.getContext('2d'), r = rng(404);
  c.width = c.height = S;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const paint = (x, y, w, h, i) => {
    const [bg, ink] = INKS[(i * 5 + Math.floor(i / 8)) % INKS.length];
    g.fillStyle = bg; g.fillRect(x, y, w, h);
    g.strokeStyle = ink; g.globalAlpha = 0.5; g.lineWidth = 5; g.strokeRect(x + 9, y + 9, w - 18, h - 18); g.globalAlpha = 1;
    g.fillStyle = ink;
  };
  ACROSS.forEach((s, i) => {
    const x = (i % 2) * 512, y = Math.floor(i / 2) * 128;
    paint(x, y, 512, 128, i);
    const px = Math.min(88, 430 / s.length);
    g.font = `900 ${px}px ${FONT}`; g.fillText(s, x + 256, y + 66);
  });
  DOWN.forEach((s, i) => {
    const x = 1024 + (i % 8) * 128, y = Math.floor(i / 8) * 512;
    paint(x, y, 128, 512, i + 3);
    const px = Math.min(100, 440 / s.length);
    g.font = `900 ${px}px ${FONT}`;
    [...s].forEach((ch, k) => g.fillText(ch, x + 64, y + 256 + (k - (s.length - 1) / 2) * px * 1.12));
  });
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(40,34,26,${0.03 + r() * 0.05})`; g.fillRect(r() * S, r() * 1024, 3 + r() * 9, 30 + r() * 120); } // rain streaks
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const across = (i) => [(i % 2) * 0.25, 1 - (Math.floor(i / 2) + 1) / 16, 0.25, 1 / 16];
const down = (i) => [0.5 + (i % 8) / 16, 1 - (Math.floor(i / 8) + 1) / 4, 1 / 16, 0.25];

function material() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, envMapIntensity: 0.8 });
  const sign = signs();
  return wire(m, (s) => {
    s.uniforms.tSign = { value: sign };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 face; varying vec4 vF; varying float vH;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vF=face; vH=position.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec4 vF; varying float vH; uniform sampler2D tSign; float gGlass=0.; vec2 gBump=vec2(0.); float gGlow=0.;
        float ln(float x,float w,float px){ return 1.-smoothstep(w-px,w+px,abs(x)); }`)
      .replace('#include <map_fragment>', /* glsl */ `
        { float k=floor(vF.z+.5); vec2 q=vF.xy; float sd=vF.w; vec2 px=max(fwidth(q),vec2(1e-4)); vec3 c=diffuseColor.rgb;
          float stain=fbm(vec2((vWP.x+vWP.z)*.9,vWP.y*.16)), grime=fbm(vWP.xz*.35+vWP.y*.4);
          if(k<.5){ c*=mix(.62,1.08,smoothstep(.25,.62,stain))*(.86+.22*grime); }
          else if(k<1.5){ // small wall tiles, 23 by 6 cm, with pale joints
            vec2 t=q/vec2(.235,.068); t.x+=.5*mod(floor(t.y),2.); vec2 f=fract(t),w=px/vec2(.235,.068);
            float far=smoothstep(.25,.8,max(w.x,w.y));
            float joint=max(1.-smoothstep(.0,.05+w.x,min(f.x,1.-f.x)),1.-smoothstep(.0,.10+w.y,min(f.y,1.-f.y)));
            c*=mix(.86+.24*hash12(floor(t)),.98,far); c=mix(c,vec3(.52,.51,.48)*(.4+.6*dot(c,vec3(.33))*1.6),joint*.55*(1.-far));
            c*=mix(.76,1.06,smoothstep(.2,.65,stain)); }
          else if(k<2.5){ float w=q.x*6.2832/.19, a=1.-smoothstep(.02,.09,px.x); gBump=vec2(cos(w)*.75*a,0.); c*=1.-.22*a*(.5+.5*sin(w+1.57)); c*=mix(.74,1.05,smoothstep(.3,.6,stain));
            c=mix(c,vec3(.27,.12,.05),smoothstep(.66,.8,fbm(vWP.xz*.8+vWP.y*.35))*.55); }
          else if(k<3.5){ // sliding aluminium window with curtain behind
            float fr=max(max(ln(q.x,.035,px.x),ln(q.x-1.,.035,px.x)),max(ln(q.y,.04,px.y),ln(q.y-1.,.04,px.y))); fr=max(fr,ln(q.x-.5,.022,px.x));
            float curtain=step(.35,sd)*smoothstep(.0,.03,(sd>.7?q.x:1.-q.x)-.42+.2*hash12(vec2(sd,3.)));
            vec3 inside=mix(vec3(.016,.02,.022),mix(vec3(.30,.26,.20),vec3(.20,.24,.26),hash12(vec2(sd,9.)))*(.62+.25*sin(q.x*70.)),curtain);
            c=mix(inside,mix(vec3(.42),vec3(.05),step(.8,hash12(vec2(sd,5.)))),fr); gGlass=1.-fr; }
          else if(k<4.5){ c=texture2D(tSign,q).rgb*c*.9; gGlow=.12; }
          else if(k<5.5){ float w=q.y*6.2832/.085, a=1.-smoothstep(.01,.045,px.y); gBump=vec2(0.,cos(w)*.7*a); c*=(.88+.12*sin(w)*a)*mix(.7,1.05,smoothstep(.3,.62,stain)); }
          else if(k<6.5){ // open shop: shelves and goods in the dark, doors and posters in front
            vec2 g2=vec2(q.x*7.,q.y*6.5); float cx=g2.x*5., item=hash12(floor(vec2(cx,g2.y))+floor(sd*90.)), tall=.35+.5*hash12(floor(vec2(cx,g2.y))+7.); float shelf=ln(fract(g2.y)-.04,.05,px.y*6.5);
            vec3 goods=mix(vec3(.55,.5,.4),.5+.5*cos(6.2832*(item*3.+vec3(0.,.33,.6))),.45)*(.6+.4*ln(fract(cx)-.5,.42,px.x*35.)); float deep=smoothstep(.95,.35,abs(q.x-.5)*2.)*smoothstep(1.02,.7,q.y);
            c=mix(vec3(.03,.026,.02),goods*vec3(.15,.125,.095)*step(.12,item)*step(fract(g2.y),tall),deep*.85)+vec3(.14,.12,.09)*shelf*.5+vec3(.55,.5,.4)*ln(q.y-.93,.012,px.y)*step(.2,q.x)*step(q.x,.8);
            float fr=max(max(ln(q.x,.02,px.x),ln(q.x-1.,.02,px.x)),max(ln(fract(q.x*4.)-.5,.03,px.x*4.),max(ln(q.y,.025,px.y),ln(q.y-.8,.018,px.y))));
            c=mix(c,vec3(.33,.33,.32),fr); gGlass=(1.-fr)*.8; gGlow=.25*(1.-fr); }
          else if(k<7.5){ float b=max(ln(fract(q.x/.12)-.5,.075,px.x/.12),ln(fract(q.y/.48)-.5,.03,px.y/.48)); float far=smoothstep(.3,.9,px.x/.12); if(mix(b,.35+step(.65,hash12(gl_FragCoord.xy)),far)<.5) discard; }
          else if(k<8.5){ vec2 f=(q-vec2(.36,.5))*vec2(1.5,1.); float r=length(f); c*=mix(1.,.28,1.-smoothstep(.40,.42,r)); c=mix(c,vec3(.45),(1.-smoothstep(.40,.42,r))*(ln(fract(r*13.)-.5,.12,.1)*.4)); c*=1.-.25*ln(fract(q.y*14.)-.5,.12,.12)*step(.75,q.x); c*=mix(.75,1.,stain); }
          else if(k<9.5){ c*=mix(.8,1.05,smoothstep(.3,.65,stain)); }
          else { float p=max(ln(fract(q.x*2.)-.5,.40,px.x*2.)*ln(fract(q.y*2.2)-.5,.40,px.y*2.2),0.); c*=mix(.62,1.,p); c=mix(c,vec3(.5,.45,.3),ln(q.x-.88,.02,px.x)*ln(q.y-.45,.05,px.y)); }
          if(k<2.5) c*=mix(.62,1.,smoothstep(-.1,1.1,vH-floor(sd))); // splashed foot of the wall
          diffuseColor.rgb=c; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor=mix(roughnessFactor,.07,gGlass);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if(dot(gBump,gBump)>0.){ vec3 up=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz), sd2=normalize(cross(up,normal)); normal=normalize(normal+sd2*gBump.x+up*gBump.y); }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance+=diffuseColor.rgb*gGlow;');
  }, 'town');
}

/** Collects quads; every wall is drawn in its own frame: u along, y up, o out. */
class Mason {
  constructor() { this.p = []; this.n = []; this.c = []; this.f = []; this.ix = []; }
  quad(a, b, c, d, kind, col, uv, seed = 0) {
    const k = this.p.length / 3, ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2], gx = d[0] - a[0], gy = d[1] - a[1], gz = d[2] - a[2];
    let nx = ey * gz - ez * gy, ny = ez * gx - ex * gz, nz = ex * gy - ey * gx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    [a, b, c, d].forEach((v, i) => { this.p.push(v[0], v[1], v[2]); this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]); this.f.push(uv[i * 2], uv[i * 2 + 1], KIND[kind], seed); });
    this.ix.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  tri(a, b, c, kind, col) { this.quad(a, b, c, c, kind, col, [0, 0, 1, 0, 1, 1, 1, 1]); }
  wall(a, b) { return new Wall(this, a, b); }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('face', new THREE.Float32BufferAttribute(this.f, 4));
    g.setIndex(this.ix);
    const m = new THREE.Mesh(g, mat);
    m.castShadow = m.receiveShadow = true;
    m.layers.enable(1);
    return m;
  }
}
class Wall {
  constructor(mason, a, b) {
    this.m = mason; this.a = a; this.L = a.distanceTo(b);
    this.tx = (b.x - a.x) / this.L; this.tn = (b.y - a.y) / this.L;
  }
  at(u, y, o) { return [this.a.x + this.tx * u + this.tn * o, y, -(this.a.y + this.tn * u - this.tx * o)]; }
  /** Upright rectangle facing out, o metres in front of the wall line. */
  flat(u0, u1, y0, y1, o, kind, col, seed = 0, unit = false) {
    if (u1 - u0 < 0.01 || y1 - y0 < 0.01) return;
    this.m.quad(this.at(u0, y0, o), this.at(u1, y0, o), this.at(u1, y1, o), this.at(u0, y1, o), kind, col, unit ? [0, 0, 1, 0, 1, 1, 0, 1] : [u0, y0, u1, y0, u1, y1, u0, y1], seed);
  }
  sign(u0, u1, y0, y1, o, [x, y, w, h]) { this.m.quad(this.at(u0, y0, o), this.at(u1, y0, o), this.at(u1, y1, o), this.at(u0, y1, o), 'sign', [1, 1, 1], [x, y, x + w, y, x + w, y + h, x, y + h]); }
  /** Level surface: up or down. */
  level(u0, u1, y, o0, o1, kind, col, up = true, seed = 0) {
    const q = [this.at(u0, y, o1), this.at(u1, y, o1), this.at(u1, y, o0), this.at(u0, y, o0)], uv = [u0, o1, u1, o1, u1, o0, u0, o0];
    if (up) this.m.quad(...q, kind, col, uv, seed); else this.m.quad(q[3], q[2], q[1], q[0], kind, col, [u0, o0, u1, o0, u1, o1, u0, o1], seed);
  }
  /** Upright surface across the wall: facing back along u (dir -1) or on (dir 1). */
  cheek(u, y0, y1, o0, o1, dir, kind, col, seed = 0) {
    const [p, q] = dir > 0 ? [o1, o0] : [o0, o1];
    this.m.quad(this.at(u, y0, p), this.at(u, y0, q), this.at(u, y1, q), this.at(u, y1, p), kind, col, [p, y0, q, y0, q, y1, p, y1], seed);
  }
  box(u0, u1, y0, y1, o0, o1, kind, col, face = kind, unit = false, seed = 0) {
    this.flat(u0, u1, y0, y1, o1, face, col, seed, unit);
    this.cheek(u0, y0, y1, o0, o1, -1, kind, col, seed); this.cheek(u1, y0, y1, o0, o1, 1, kind, col, seed);
    this.level(u0, u1, y1, o0, o1, kind, col, true, seed); this.level(u0, u1, y0, o0, o1, kind, col, false, seed);
  }
  /** Wall panel with an opening: the pieces round it, its reveals, and what fills it. */
  opening(u0, u1, y0, y1, a, b, c, d, deep, kind, col, fill, seed, fillCol = [1, 1, 1]) {
    this.flat(u0, a, y0, y1, 0, kind, col, seed); this.flat(b, u1, y0, y1, 0, kind, col, seed);
    this.flat(a, b, y0, c, 0, kind, col, seed); this.flat(a, b, d, y1, 0, kind, col, seed);
    const edge = col.map((v) => v * 0.86);
    this.cheek(a, c, d, -deep, 0, 1, 'plain', edge); this.cheek(b, c, d, -deep, 0, -1, 'plain', edge);
    this.level(a, b, c, -deep, 0, 'plain', edge, true); this.level(a, b, d, -deep, 0, 'plain', edge, false);
    this.flat(a, b, c, d, -deep, fill, fillCol, seed, fill !== 'shutter');
  }
}

const TILES = [[0.66, 0.63, 0.57], [0.60, 0.52, 0.42], [0.62, 0.50, 0.46], [0.50, 0.53, 0.48], [0.36, 0.19, 0.13], [0.70, 0.69, 0.66], [0.55, 0.44, 0.32]];
const PAINTS = [[0.70, 0.67, 0.58], [0.72, 0.70, 0.66], [0.66, 0.60, 0.42], [0.50, 0.58, 0.60], [0.66, 0.52, 0.47], [0.60, 0.64, 0.54]];
const SHEETS = [[0.40, 0.44, 0.46], [0.13, 0.27, 0.22], [0.34, 0.11, 0.08], [0.16, 0.24, 0.34], [0.44, 0.42, 0.37]];
const BARE = [0.36, 0.35, 0.325], STEEL = [0.55, 0.57, 0.58], WHITE = [0.54, 0.54, 0.52];
const pick = (r, a) => a[Math.floor(r() * a.length)];

/** One house. `near` says how close the course comes, `street(x, n)` how far a spot is from any road. */
function house(M, { pts, kind, floors, y0, lo, near, street, shops }) {
  const area = Math.abs(THREE.ShapeUtils.area(pts)), c = pts.reduce((s, p) => s.add(p), new THREE.Vector2()).divideScalar(pts.length);
  const r = rng(Math.round(c.x * 13 + c.y * 7)), farm = kind.startsWith('farm') || kind === 'industrial', big = area > 700;
  const n = floors || (kind === 'hotel' ? 6 : farm ? 1 : big ? 2 : area < 45 ? 1 : shops ? 2 + Math.floor(r() * 2.4) : 1 + Math.floor(r() * 3));
  const sheet = farm || (n === 1 && r() < 0.5), hotel = !sheet && (kind === 'hotel' || n > 4), fine = near < 170;
  const skin = sheet ? 'corr' : r() < (hotel ? 0.7 : 0.55) ? 'tile' : 'plaster';
  const front = sheet ? pick(r, SHEETS) : skin === 'tile' ? pick(r, TILES) : pick(r, PAINTS), t = 0.86 + 0.26 * r(), col = front.map((v, k, a) => (v * 0.72 + ((a[0] + a[1] + a[2]) / 3) * 0.1 - 0.06) * t);
  const plainSides = !hotel && !sheet && r() < 0.5, base = Math.floor(y0) + 0.5; // the splash line is measured from here
  const top = y0 + n * H + (sheet ? 0.4 : 0), style = r(), bars = r() < 0.5, trim = r() < 0.5 ? WHITE : col.map((v) => v * 0.75);
  const back = (a, b) => { const m = a.clone().lerp(b, 0.5), L = a.distanceTo(b), nx = (b.y - a.y) / L, nn = -(b.x - a.x) / L; return [street(m.x + nx * 2, m.y + nn * 2), street(m.x - nx * 2, m.y - nn * 2)]; };
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length];
    if (a.distanceTo(b) < 0.3) return;
    const W = M.wall(a, b), L = W.L, [out, inn] = back(a, b), face = out < inn - 1 && out < 13 && L > 3.2;
    const kindW = plainSides && !face ? 'plaster' : skin, cw = plainSides && !face ? BARE.map((v) => v * 0.8 * t) : col;
    W.flat(0, L, lo - 1.5, y0, 0, 'plaster', BARE, base);
    const nb = Math.max(1, Math.round(L / (hotel ? 4.2 : 4.6))), w = L / nb;
    for (let f = 0; f < n; f++) {
      const ya = y0 + f * H, yb = f === n - 1 ? top : ya + H;
      if (sheet) {
        if (face && L > 4 && f === 0) {
          const o = Math.min(w * 0.36, 1.9), m = w / 2;
          for (let k = 0; k < nb; k++) { const roll = k % 2 === 0; W.opening(k * w, (k + 1) * w, ya, yb, k * w + m - o * (roll ? 1 : 0.5), k * w + m + o * (roll ? 1 : 0.5), ya + (roll ? 0.02 : 1.1), ya + 2.6, 0.1, 'corr', cw, roll ? 'shutter' : 'window', base + r() * 0.99, roll ? STEEL : [1, 1, 1]); }
        } else if (fine && L > 5) for (let k = 0; k < nb; k++) { const m = (k + 0.5) * w; if (r() < 0.5) W.opening(k * w, (k + 1) * w, ya, yb, m - 0.6, m + 0.6, ya + 1.2, ya + 2.2, 0.08, 'corr', cw, 'window', base + r() * 0.99); else W.flat(k * w, (k + 1) * w, ya, yb, 0, 'corr', cw, base); }
        else W.flat(0, L, ya, yb, 0, 'corr', cw, base);
        continue;
      }
      if (f === 0 && face && !hotel && n > 1 && w > 3) { arcade(W, r, { L, nb, w, ya, yb, kindW, cw, base, shops, trim, skin: col }); continue; }
      for (let k = 0; k < nb; k++) {
        const u0 = k * w, u1 = u0 + w, m = u0 + w / 2, s = base + r() * 0.99;
        if (hotel) {
          const h = Math.min(w / 2 - 0.3, 1.8);
          if (f === 0 && face) { W.opening(u0, u1, ya, yb, m - h, m + h, ya + 0.05, ya + 2.8, 0.25, kindW, cw, 'shop', s); continue; }
          if (!fine || L < 3.4) { W.opening(u0, u1, ya, yb, m - h * 0.8, m + h * 0.8, ya + 0.9, ya + 2.6, 0.12, kindW, cw, 'window', s); continue; }
          W.opening(u0, u1, ya, yb, m - h, m + h, ya + 0.02, ya + 2.75, 1.1, kindW, cw, 'window', s);
          W.flat(m - h, m + h, ya + 0.02, ya + 1.05, 0.03, 'plain', style < 0.5 ? [0.16, 0.22, 0.24] : cw.map((v) => v * 0.8)); // balcony front
          W.box(m - h - 0.05, m + h + 0.05, ya + 1.03, ya + 1.1, -0.04, 0.06, 'plain', WHITE);
          continue;
        }
        const wide = face ? Math.min(w / 2 - 0.45, style < 0.35 ? 1.5 : 1.15) : 0.62;
        if (L < 2.4 || (!face && r() < 0.45)) W.flat(u0, u1, ya, yb, 0, kindW, cw, base);
        else if (!fine) W.opening(u0, u1, ya, yb, m - wide, m + wide, ya + 1, ya + 2.4, 0.1, kindW, cw, 'window', s);
        else if (face && f > 0 && style < 0.45 && w > 3) { // balcony with a tiled parapet
          W.opening(u0, u1, ya, yb, u0 + 0.35, u1 - 0.35, ya + 0.02, ya + 2.75, 1.15, kindW, cw, 'window', s);
          W.box(u0 + 0.12, u1 - 0.12, ya - 0.12, ya + 0.95, 0, 0.55, skin, trim, skin, false, base);
          if (r() < 0.45) for (let q = 0, z = u0 + 0.5; q < 4 && z < u1 - 0.8; q++, z += 0.5 + r() * 0.5) plant(W, z, ya + 0.95, 0.3, r);
          if (bars) W.flat(u0 + 0.35, u1 - 0.35, ya + 0.95, ya + 2.75, 0.02, 'bars', [0.5, 0.5, 0.49]);
        } else {
          const a1 = ya + (f === 0 ? 1.0 : 0.95), b1 = ya + 2.4;
          W.opening(u0, u1, ya, yb, m - wide, m + wide, a1, b1, 0.12, kindW, cw, 'window', s);
          W.box(m - wide - 0.08, m + wide + 0.08, a1 - 0.1, a1, 0, 0.1, 'plain', WHITE);
          if (bars && (face || r() < 0.6)) { // the caged window
            const o = f ? 0.42 : 0.1;
            W.flat(m - wide - 0.05, m + wide + 0.05, a1 - 0.05, b1 + 0.05, o, 'bars', [0.52, 0.53, 0.53]);
            if (f) { W.cheek(m - wide - 0.05, a1 - 0.05, b1 + 0.05, 0, o, -1, 'bars', STEEL); W.cheek(m + wide + 0.05, a1 - 0.05, b1 + 0.05, 0, o, 1, 'bars', STEEL); W.level(m - wide - 0.1, m + wide + 0.1, b1 + 0.06, 0, o + 0.08, 'plain', pick(r, SHEETS), true); if (r() < 0.6) plant(W, m - wide * 0.4, a1 - 0.05, 0.2, r); }
          } else if (r() < 0.4) awning(W, m - wide - 0.15, m + wide + 0.15, b1 + 0.3, 0.7, pick(r, SHEETS));
        }
        if (fine && f > 0 && r() < 0.42) { const x = u0 + 0.12 + r() * 0.2; W.box(x, x + 0.8, ya + 0.35, ya + 0.92, 0.03, 0.36, 'plain', WHITE, 'ac', true); }
      }
      if (face && fine && f > 0 && !hotel) W.box(0, L, ya - 0.14, ya + 0.06, 0, 0.07, 'plain', trim);
    }
    if (fine && !sheet) W.box(0.12, 0.2, y0, top, 0.02, 0.1, 'plain', [0.5, 0.5, 0.47]); // downpipe
    if (!sheet) { // parapet
      W.flat(0, L, top, top + 0.95, 0, kindW, cw, base);
      W.level(0, L, top + 0.95, -0.16, 0, 'plain', trim);
      M.quad(W.at(L, top, -0.16), W.at(0, top, -0.16), W.at(0, top + 0.95, -0.16), W.at(L, top + 0.95, -0.16), 'plaster', BARE, [0, 0, L, 0, L, 1, 0, 1], base);
    }
    if (face && fine && !hotel && shops && n > 1) for (let k = 0; k <= nb; k++) if (r() < 0.36) { // signs standing out over the street
      const u = clamp(k * w, 0.2, L - 0.2), h = 2.2 + r() * 1.2, y = y0 + H + 0.35 + r() * Math.max(0, (n - 1) * H - h - 0.3), o0 = 0.22, o1 = o0 + 0.7, [sx, sy, sw, sh] = down(Math.floor(r() * 16));
      for (const q of [-1, 1]) { const [p, e] = q > 0 ? [o1, o0] : [o0, o1], x = u + q * 0.07; M.quad(W.at(x, y, p), W.at(x, y, e), W.at(x, y + h, e), W.at(x, y + h, p), 'sign', [1, 1, 1], [sx, sy, sx + sw, sy, sx + sw, sy + sh, sx, sy + sh]); }
      W.flat(u - 0.07, u + 0.07, y, y + h, o1, 'plain', STEEL);
      for (const q of [0.3, h - 0.3]) W.box(u - 0.025, u + 0.025, y + q, y + q + 0.05, 0, o0, 'plain', STEEL);
    }
  });
  roof(M, r, { pts, c, area, n, sheet, hotel, fine, top, col, gable: sheet && pts.length === 4 });
}
function plant(W, u, y, o, r) { // a pot with a tuft of narrow leaves
  const g = 0.7 + 0.5 * r(), n = 9;
  W.box(u - 0.11, u + 0.11, y, y + 0.2, o - 0.11, o + 0.11, 'plain', r() < 0.6 ? [0.27, 0.13, 0.08] : [0.32, 0.32, 0.31]);
  for (let k = 0; k < n; k++) {
    const a = k * 2.4 + r(), s = 0.12 + r() * 0.2, h = 0.22 + r() * 0.34, c = Math.cos(a), d = Math.sin(a), e = 0.028;
    const p = W.at(u - d * e, y + 0.18, o + c * e), q = W.at(u + d * e, y + 0.18, o - c * e), t = W.at(u + c * s, y + 0.18 + h, o + d * s), k1 = [0.055 * g, 0.105 * g, 0.03 * g];
    W.m.tri(p, q, t, 'plain', k1); W.m.tri(q, p, t, 'plain', k1);
  }
}
function awning(W, u0, u1, y, out, col) {
  const y1 = y - out * 0.32, a = W.at(u0, y1, out), b = W.at(u1, y1, out), c = W.at(u1, y, 0), d = W.at(u0, y, 0), uv = [u0, 0, u1, 0, u1, out, u0, out];
  W.m.quad(a, b, c, d, 'corr', col, uv); W.m.quad(d, c, b, a, 'corr', col.map((v) => v * 0.6), [u0, out, u1, out, u1, 0, u0, 0]);
  W.flat(u0, u1, y1 - 0.07, y1, out, 'plain', col.map((v) => v * 0.8));
}
/** The covered walk along the street with whatever is behind it. */
function arcade(W, r, { L, nb, w, ya, yb, kindW, cw, base, shops, trim, skin }) {
  const deep = 2.1, head = ya + 2.75, dark = [0.50, 0.49, 0.46];
  W.flat(0, L, head, yb, 0, kindW, cw, base);
  W.level(0, L, head, -deep, 0, 'plain', dark, false); W.level(0, L, ya + 0.02, -deep, 0, 'plain', [0.33, 0.31, 0.29]);
  W.cheek(0, ya, head, -deep, 0, 1, 'plaster', dark, base); W.cheek(L, ya, head, -deep, 0, -1, 'plaster', dark, base);
  const board = shops && r() < 0.8;
  for (let k = 0; k <= nb; k++) { const u = clamp(k * w, 0.2, L - 0.2); W.box(u - 0.2, u + 0.2, ya, head, -0.42, 0, kindW, cw, kindW, false, base); }
  for (let k = 0; k < nb; k++) {
    const u0 = k * w, u1 = u0 + w, what = r(), s = r(), y1 = ya + 0.02, d = -deep;
    if (shops ? what < 0.5 : what < 0.12) W.flat(u0, u1, y1, head, d, 'shop', [1, 1, 1], s, true);
    else if (what < (shops ? 0.82 : 0.6)) { W.flat(u0, u1, y1, head, d, 'plaster', dark, base); W.flat(u0 + 0.3, u1 - 0.3, y1, head - 0.2, d + 0.05, 'shutter', r() < 0.7 ? STEEL : [0.46, 0.50, 0.44], s); }
    else {
      W.flat(u0, u1, y1, head, d, skin[0] > 0.5 ? 'tile' : 'plaster', dark, base);
      W.flat(u0 + 0.5, u0 + 1.5, y1, ya + 2.15, d + 0.04, 'door', r() < 0.5 ? [0.30, 0.13, 0.08] : [0.42, 0.44, 0.45], s, true);
      if (w > 3.4) W.flat(u0 + 1.9, u1 - 0.4, ya + 0.9, ya + 2.15, d + 0.04, 'window', [1, 1, 1], s, true);
    }
    if (board && r() < 0.85) { W.box(u0 + 0.12, u1 - 0.12, head + 0.02, head + 0.86, 0, 0.13, 'plain', trim); W.sign(u0 + 0.16, u1 - 0.16, head + 0.05, head + 0.83, 0.135, across(Math.floor(r() * 16))); }
    else if (r() < 0.3) awning(W, u0 + 0.05, u1 - 0.05, head + 0.35, 1.0, pick(r, SHEETS));
    if (r() < 0.6) for (let q = 0, z = u0 + 0.45; q < 3; q++, z += 0.45) plant(W, z, ya + 0.02, -0.25, r);
  }
}
function roof(M, r, { pts, c, area, sheet, hotel, n, fine, top, col, gable }) {
  const lid = (list, y, kind, k) => { for (const t of THREE.ShapeUtils.triangulateShape(list, [])) { const q = t.map((i) => [list[i].x, y, -list[i].y]); M.quad(q[0], q[1], q[2], q[2], kind, k, [q[0][0], q[0][2], q[1][0], q[1][2], q[2][0], q[2][2], q[2][0], q[2][2]]); } };
  const pitched = (q4, y, k, rise) => {
    const [a, b, d, e] = q4[0].distanceTo(q4[1]) > q4[1].distanceTo(q4[2]) ? q4 : [q4[1], q4[2], q4[3], q4[0]], m = a.clone().add(b).add(d).add(e).multiplyScalar(0.25);
    const out = (p) => p.clone().sub(m).multiplyScalar(1.07).add(m), A = out(a), B = out(b), D = out(d), E = out(e), L = A.distanceTo(B), S = B.distanceTo(D) / 2;
    const p = (v, h) => [v.x, h, -v.y], m1 = E.clone().add(A).multiplyScalar(0.5), m2 = B.clone().add(D).multiplyScalar(0.5), up = y + rise;
    M.quad(p(A, y), p(B, y), p(m2, up), p(m1, up), 'corr', k, [0, 0, L, 0, L, S, 0, S]); M.quad(p(D, y), p(E, y), p(m1, up), p(m2, up), 'corr', k, [0, 0, L, 0, L, S, 0, S]);
    const u = k.map((v) => v * 0.5);
    M.quad(p(B, y - 0.02), p(A, y - 0.02), p(m1, up - 0.02), p(m2, up - 0.02), 'corr', u, [L, 0, 0, 0, 0, S, L, S]); M.quad(p(E, y - 0.02), p(D, y - 0.02), p(m2, up - 0.02), p(m1, up - 0.02), 'corr', u, [L, 0, 0, 0, 0, S, L, S]);
    M.tri(p(B, y), p(D, y), p(m2, up), 'corr', k); M.tri(p(E, y), p(A, y), p(m1, up), 'corr', k);
  };
  if (gable) { pitched(pts, top, pick(r, SHEETS), clamp(Math.min(pts[0].distanceTo(pts[1]), pts[1].distanceTo(pts[2])) * 0.17, 0.6, 2.4)); return; }
  lid(pts, top + (sheet ? 0.03 : 0.02), sheet ? 'corr' : 'plaster', sheet ? pick(r, SHEETS) : BARE.map((v) => v * 0.85));
  if (sheet || area < 36) return;
  const small = pts.map((p) => p.clone().sub(c).multiplyScalar(0.8).add(c));
  if (!hotel && pts.length === 4 && area < 260 && r() < 0.42) { // the sheet-metal room everybody adds
    const k = pick(r, SHEETS), y = top + 2.5;
    small.forEach((a, i) => { const W = M.wall(a, small[(i + 1) % 4]), L = W.L; if (fine && L > 3.4) W.opening(0, L, top, y, L * 0.3, L * 0.7, top + 1.1, top + 2.1, 0.06, 'corr', k, 'window', r()); else W.flat(0, L, top, y, 0, 'corr', k); });
    pitched(small, y, pick(r, SHEETS), 0.7);
  } else if (area < 1200) { // stair head
    const s = Math.min(1.9, Math.sqrt(area) * 0.2), ux = pts[1].clone().sub(pts[0]).normalize(), uy = new THREE.Vector2(-ux.y, ux.x);
    const q = [[-s, -s], [s, -s], [s, s], [-s, s]].map(([x, y]) => c.clone().addScaledVector(ux, x).addScaledVector(uy, y));
    q.forEach((a, i) => { const W = M.wall(a, q[(i + 1) % 4]); W.flat(0, W.L, top, top + 2.5, 0, 'plaster', BARE.map((v) => v * 1.1)); });
    lid(q.map((p) => p.clone().sub(c).multiplyScalar(1.12).add(c)), top + 2.5, 'plaster', BARE);
  }
  if (fine) for (let t = 0; t < (hotel ? 3 : 1 + Math.floor(r() * 2)); t++) { // stainless water tank on its frame
    const p = pts[t % pts.length].clone().sub(c).multiplyScalar(0.68).add(c), y = top + 0.7, R = 0.62, k = 10;
    const ring = (a, h, f = 1) => [p.x + Math.cos(a) * R * f, h, -(p.y + Math.sin(a) * R * f)];
    for (let i = 0; i < k; i++) {
      const a = (i / k) * 6.2832, b = ((i + 1) / k) * 6.2832;
      M.quad(ring(a, y), ring(b, y), ring(b, y + 1.5), ring(a, y + 1.5), 'plain', [0.62, 0.64, 0.66], [i, 0, i + 1, 0, i + 1, 1, i, 1]);
      M.tri(ring(a, y + 1.5), ring(b, y + 1.5), [p.x, y + 1.85, -p.y], 'plain', [0.6, 0.62, 0.64]);
    }
    for (let i = 0; i < 4; i++) { const a = i * 1.5708 + 0.4, W = M.wall(new THREE.Vector2(p.x + Math.cos(a) * 0.5 - 0.04, p.y + Math.sin(a) * 0.5), new THREE.Vector2(p.x + Math.cos(a) * 0.5 + 0.04, p.y + Math.sin(a) * 0.5)); W.box(0, 0.08, top, y, -0.08, 0, 'plain', [0.3, 0.3, 0.3]); }
  }
}

/** Streets where the map shows built-up ground right beside the road; gaps between mapped houses are closed with row houses. */
const STREETS = [[2030, 2350], [2920, 3440], [11980, 12240], [24620, 24800]];

export class Town {
  constructor(scene, land, course, side) { this.scene = scene; this.land = land; this.course = course; this.side = side; }

  /** Row houses for the unmapped lots, as outlines like the mapped ones. */
  infill(list, taken) {
    const out = [], grid = new Set(), key = (x, n) => Math.floor(x / 1.5) * 100003 + Math.floor(n / 1.5), ring = this.course.roads.ring;
    const mark = (f) => {
      const p = []; for (let i = 0; i < f.length; i += 2) p.push(new THREE.Vector2(f[i], f[i + 1]));
      const b = new THREE.Box2().setFromPoints(p);
      for (let x = b.min.x - 1; x <= b.max.x + 1; x += 0.75) for (let n = b.min.y - 1; n <= b.max.y + 1; n += 0.75) if (inside(p, x, n)) grid.add(key(x, n));
    };
    for (const b of list) mark(b[3]);
    const r = rng(2611), o = {};
    for (const [a, b] of STREETS) for (const q of [-1, 1]) for (let u = a; u < b;) {
      const w = 4.6 + r() * 1.6;
      ring.at(u + w / 2, 0, o);
      const { x, z, dx, dz } = o, P = (s, l) => [x + dx * s - dz * q * l, -(z + dz * s + dx * q * l)], near = 7.1;
      let deep = 0;
      for (let l = near; l <= near + 11; l += 1) {
        let ok = true;
        for (const s of [-w / 2 + 0.3, 0, w / 2 - 0.3]) { const [e, n] = P(s, l); if (grid.has(key(e, n)) || taken(e, -n) || this.side.at(e, -n, 0) < 3 || this.land.water(e, -n) || this.land.coverAt(e, -n, 2) < 0.45) ok = false; }
        if (!ok) break;
        deep = l - near;
      }
      const drop = Math.abs(this.land.height(...((p) => [p[0], -p[1]])(P(0, near + 5))) - o.y);
      if (deep >= 6 && drop < 2.6 && r() < 0.93) {
        const f = [P(-w / 2, near), P(w / 2, near), P(w / 2, near + deep), P(-w / 2, near + deep)].flat();
        out.push(['', 'row', 0, f]); mark(f);
        u += w;
      } else u += 2.5;
    }
    return out;
  }

  build(list, { replaced, taken }) {
    const mat = material(), tiles = new Map(), land = this.land, info = {}, foot = new Set(), V = new THREE.Vector2();
    const course = [];
    for (const r of Object.values(this.course.roads)) for (let i = 0; i < r.n; i += 8) course.push(r.x[i], -r.z[i]);
    const street = (x, n) => { land.height(x, -n, info); return Math.min(info.d - 4.5, this.side.at(x, -n, 0) - 1.5); };
    for (const [name, kind, floors, flat] of list) {
      if (replaced.test(name)) continue;
      const pts = [];
      for (let i = 0; i < flat.length; i += 2) pts.push(new THREE.Vector2(flat[i], flat[i + 1]));
      const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length, cn = pts.reduce((s, p) => s + p.y, 0) / pts.length;
      if (taken(cx, -cn, 0.8)) continue;
      if (THREE.ShapeUtils.area(pts) < 0) pts.reverse();
      const area = THREE.ShapeUtils.area(pts);
      let near = 1e9, lo = 1e9, hi = -1e9, door = null, best = 14;
      for (let i = 0; i < course.length; i += 2) near = Math.min(near, Math.hypot(course[i] - cx, course[i + 1] - cn));
      pts.forEach((p, i) => {
        const h = land.height(p.x, -p.y), q = p.clone().lerp(pts[(i + 1) % pts.length], 0.5), s = street(q.x, q.y);
        lo = Math.min(lo, h); hi = Math.max(hi, h);
        if (s < best) { best = s; door = land.height(q.x, -q.y); }
      });
      const y0 = door === null ? Math.min(hi, lo + 2.5) : clamp(door + 0.12, lo, hi + 0.3);
      for (let e = 0, m = Math.ceil(Math.sqrt(area) / 5) + 1; e < pts.length; e++) for (let t = 0; t < m; t++) { // no trees through houses
        V.lerpVectors(pts[e], pts[(e + 1) % pts.length], t / m);
        for (const k of [1, 0.55, 0.15]) foot.add(Math.floor((cx + (V.x - cx) * k) / 6) * 100003 + Math.floor(-(cn + (V.y - cn) * k) / 6));
      }
      const key = `${Math.floor(cx / 384)},${Math.floor(cn / 384)}`;
      if (!tiles.has(key)) tiles.set(key, new Mason());
      house(tiles.get(key), { pts, kind, floors, y0, lo, near, street, shops: kind === 'row' || kind === 'retail' || land.coverAt(cx, -cn, 2) > 0.75 });
    }
    let tris = 0;
    for (const t of tiles.values()) { this.scene.add(t.mesh(mat)); tris += t.ix.length / 3; }
    this.tris = tris;
    return foot;
  }

  /** Scooters and small cars standing along the streets. */
  park() {
    const spots = [], r = rng(515), ring = this.course.roads.ring, o = {}, info = {};
    for (const [a, b] of [[2030, 2350], [2920, 3440], [11980, 12250]]) for (const q of [-1, 1]) for (let u = a; u < b; u += 1) {
      ring.at(u, q * 6.15, o);
      if (r() > 0.26 || this.land.coverAt(o.x, o.z, 2) < 0.5 || this.side.at(o.x, o.z, 0) < 2.6 || this.side.at(o.x, o.z, 1) < 0.4) continue;
      const y = this.land.height(o.x, o.z, info);
      if (Math.abs(y - o.y) > 0.6) continue;
      spots.push([o.x, y, o.z, Math.atan2(-o.dx, -o.dz) + q * (1.25 + r() * 0.3)]); // noses to the shops
      if (r() < 0.25) u += 6 + r() * 14;
    }
    const M = new THREE.Matrix4(), c = new THREE.Color();
    const model = scooter(), paint = new THREE.InstancedMesh(model.paint, wire(new THREE.MeshStandardMaterial({ roughness: 0.3, envMapIntensity: 1 }), null, 'scoot'), spots.length);
    const trim = new THREE.InstancedMesh(model.trim, wire(new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.6 }), null, 'scoot'), spots.length);
    spots.forEach(([x, y, z, a], i) => { M.makeRotationFromEuler(new THREE.Euler(0, a, 0.13)).setPosition(x, y + 0.02, z); paint.setMatrixAt(i, M); trim.setMatrixAt(i, M); paint.setColorAt(i, c.set([0xe6e6e2, 0x1b1c1f, 0x7b1a17, 0x8b9196, 0x24405f, 0x3f6e63, 0xc9b98f][Math.floor(r() * 7)])); });
    for (const m of [paint, trim]) { m.castShadow = true; m.receiveShadow = true; m.computeBoundingSphere(); this.scene.add(m); }
  }
}
function inside(p, x, n) {
  let hit = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i].y > n !== p[j].y > n && x < p[i].x + ((p[j].x - p[i].x) * (n - p[i].y)) / (p[j].y - p[i].y)) hit = !hit;
  return hit;
}
/** A 125 cc scooter, nose towards -z. */
function scooter() {
  const side = (pts, w) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))), { depth: w - 0.06, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }).translate(0, 0, -w / 2 + 0.03).rotateY(-Math.PI / 2);
  const bar = (x0, y0, z0, x1, y1, z1, rad) => { const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1), g = new THREE.CylinderGeometry(rad, rad, a.distanceTo(b), 7); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())); return g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); };
  const wheel = (z) => [new THREE.TorusGeometry(0.2, 0.055, 8, 18).rotateY(Math.PI / 2).translate(0, 0.25, z), new THREE.CylinderGeometry(0.13, 0.13, 0.05, 12).rotateZ(Math.PI / 2).translate(0, 0.25, z)];
  const flat = (list) => mergeGeometries(list.map((g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; }));
  return {
    paint: flat([side([[0.02, 0.34], [0.5, 0.36], [0.92, 0.62], [0.9, 0.74], [0.2, 0.72], [0.05, 0.6]], 0.3), side([[-0.62, 0.42], [-0.44, 0.34], [-0.36, 0.6], [-0.40, 0.98], [-0.52, 1.0], [-0.60, 0.7]], 0.34), side([[-0.88, 0.46], [-0.48, 0.42], [-0.52, 0.52], [-0.84, 0.54]], 0.14), side([[-0.4, 0.27], [0.1, 0.27], [0.1, 0.35], [-0.42, 0.35]], 0.28)]),
    trim: flat([...wheel(-0.68), ...wheel(0.62), side([[0.02, 0.73], [0.82, 0.75], [0.84, 0.82], [0.05, 0.8]], 0.26), bar(-0.33, 1.06, -0.40, 0.33, 1.06, -0.40, 0.02), bar(0, 0.4, -0.62, 0, 1.06, -0.42, 0.03), bar(-0.33, 1.06, -0.4, -0.36, 1.26, -0.44, 0.008), bar(0.33, 1.06, -0.4, 0.36, 1.26, -0.44, 0.008), new THREE.SphereGeometry(0.06, 8, 6).scale(1, 0.7, 0.3).translate(-0.36, 1.28, -0.44), new THREE.SphereGeometry(0.06, 8, 6).scale(1, 0.7, 0.3).translate(0.36, 1.28, -0.44), bar(0.17, 0.3, 0.3, 0.17, 0.36, 0.95, 0.05)]),
  };
}
