// Quadtree terrain around the runner, plus the distant ranges.
import * as THREE from 'three';
import { GLSL, MAP, U, tex, wire } from './core.js';
import { RIBBON } from './land.js';
import { LANE } from './side.js';

const LEAF = 64, N = 32, ROOT = 2048;

export function groundMaterial(data, ribbon) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.97, metalness: 0, envMapIntensity: 0.55 });
  const t = groundMaterial.shared ??= {
    colour: { value: data.colour }, cover: { value: data.coverTex }, litter: { value: tex('litter.jpg') }, grass: { value: tex('grass.jpg') },
    litterN: { value: tex('litter_n.jpg', { srgb: false }) }, grassN: { value: tex('grass_n.jpg', { srgb: false }) }, cut: { value: tex('cut.jpg') }, lakeY: { value: data.lake }, side: { value: data.side.tex }, tar: { value: tex('asphalt.jpg') }, ribbonFar: { value: 380 },
    portals: { value: data.portals.map((p) => new THREE.Vector4(p.x, p.z, p.dx, p.dz)) }, portalY: { value: data.portals.map((p) => new THREE.Vector2(p.y, p.w)) },
  };
  return wire(m, (s) => {
    Object.assign(s.uniforms, { tSide: t.side, tTar: t.tar, tColour: t.colour, tCover: t.cover, tLitter: t.litter, tGrass: t.grass, tRock: t.cut, tLitterN: t.litterN, tGrassN: t.grassN, lakeY: t.lakeY, ribbonFar: t.ribbonFar, portals: t.portals, portalY: t.portalY });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float rd; varying float vRd; varying vec3 vNw;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vRd=rd; vNw=normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vRd; varying vec3 vNw;
        uniform sampler2D tColour,tCover,tLitter,tGrass,tRock,tLitterN,tGrassN,tSide,tTar; uniform float lakeY,ribbonFar;
        uniform vec4 portals[${data.portals.length}]; uniform vec2 portalY[${data.portals.length}];`)
      .replace('#include <map_fragment>', /* glsl */ `
        float dist=distance(vWP,uCam);
        ${ribbon ? 'if(vRd<0.) discard;' : `if(vRd<${(RIBBON - 1.2).toFixed(1)} && dist<ribbonFar) discard;`}
        for(int i=0;i<${data.portals.length};i++){ // open the hillside at tunnel mouths
          vec2 q=vWP.xz-portals[i].xy; float al=dot(q,portals[i].zw), ac=abs(q.x*portals[i].w-q.y*portals[i].z);
          if(al>-5.&&al<30.&&ac<portalY[i].y&&vWP.y<portalY[i].x+6.) discard; }
        vec2 muv=vec2((vWP.x-(${MAP.x0}.))/${MAP.w}.,(vWP.z-(${MAP.z0}.))/${MAP.h}.);
        vec3 sat=texture2D(tColour,muv).rgb;
        vec4 cov=texture2D(tCover,muv);
        float slope=1.-vNw.y;
        float n1=fbm(vWP.xz*.06), n2=vnoise(vWP.xz*.9);
        // close range: leaf litter under trees, rough grass elsewhere, bare cut on steep faces
        vec3 lit=texture2D(tLitter,vWP.xz*.42).rgb*mix(.75,1.1,n1)*1.15;
        vec3 gra=texture2D(tGrass,vWP.xz*.36).rgb*mix(1.15,1.8,n1)*mix(vec3(1.),vec3(1.32,1.08,.78),smoothstep(.42,.66,n1));
        float verge=1.-smoothstep(5.,13.,vRd);
        float grass=clamp(max((1.-cov.r)*1.1, verge*.95)+(n1-.5)*.9,0.,1.);
        vec3 near_=mix(lit,gra,smoothstep(.35,.65,grass));
        vec3 rock=texture2D(tRock,vec2((vWP.x+vWP.z)*.3,vWP.y*.36)).rgb*mix(vec3(.7,.62,.5),vec3(.5,.56,.34),smoothstep(.4,.7,n1));
        near_=mix(near_,rock,smoothstep(.42,.62,slope+(n2-.5)*.25)*.8);
        vec2 lane=texture2D(tSide,muv).rg*12.;
        vec3 tar=texture2D(tTar,vWP.xz*.3).rgb;
        float yard=smoothstep(.42,.62,cov.b+(n1-.5)*.25)*smoothstep(4.6,5.1,vRd); // swept concrete between the houses, moss in the corners
        yard=max(yard,(1.-smoothstep(1.2,2.6,lane.g+n2))*step(5.,vRd));
        near_=mix(near_,tar*vec3(1.75,1.7,1.58)*mix(.72,1.12,n1)*mix(vec3(1.),vec3(.62,.72,.5),smoothstep(.62,.78,n1)*.6),yard);
        float path=(1.-smoothstep(${(LANE - 0.15).toFixed(2)},${(LANE + 0.1).toFixed(2)},lane.r+(n2-.5)*.25))*smoothstep(4.7,5.2,vRd);
        near_=mix(near_,tar*mix(.85,1.15,n1),path);
        float wet=smoothstep(1.4,.1,vWP.y-lakeY); near_*=mix(1.,.45,wet);
        // long range: the November satellite colour, broken up into tree crowns
        float crown=vnoise(vWP.xz*.16)*.6+vnoise(vWP.xz*.37+7.)*.4;
        vec3 far_=sat*mix(1.,mix(.50,1.42,smoothstep(.2,.8,crown)),cov.r*smoothstep(4200.,300.,dist)*.9+cov.r*.1);
        far_=mix(far_,far_*vec3(1.02,1.0,.86),.5);
        ${ribbon ? '' : 'far_=mix(far_,vec3(.30,.30,.30),(1.-smoothstep(3.5,6.5,vRd))*step(ribbonFar,dist));'}
        far_=mix(far_,vec3(.23,.225,.215),max(path,yard*.5));
        diffuseColor.rgb=mix(near_*mix(vec3(1.),min(sat*3.6+.35,vec3(1.25)),.45*(1.-max(path,yard))),far_,smoothstep(90.,620.,dist));`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        if(dist<70.){ // scanned relief of leaves and turf underfoot
          vec3 m=mix(texture2D(tLitterN,vWP.xz*.42).xyz,texture2D(tGrassN,vWP.xz*.36).xyz,smoothstep(.35,.65,grass))*2.-1.; m.xy*=1.-.8*max(path,yard);
          normal=normalize(normal+(viewMatrix*vec4(m.x,0.,-m.y,0.)).xyz*.9*(1.-smoothstep(25.,70.,dist)));
        }
        { // crown-sized bumps so far forest catches the low sun
          float k=cov.r*smoothstep(150.,600.,dist)*(1.-.6*smoothstep(2500.,6000.,dist));
          vec2 p=vWP.xz*.16; float e=.35;
          float h0=vnoise(p)*.65+vnoise(p*2.3)*.35;
          vec3 g=vec3(vnoise(p+vec2(e,0.))*.65+vnoise((p+vec2(e,0.))*2.3)*.35-h0,0.,vnoise(p+vec2(0.,e))*.65+vnoise((p+vec2(0.,e))*2.3)*.35-h0);
          normal=normalize(normal-(viewMatrix*vec4(g*2.6*k,0.)).xyz);
        }`);
  }, ribbon ? 'ground-ribbon' : 'ground-grid');
}

export class Terrain {
  constructor(land, data) {
    this.land = land;
    this.group = new THREE.Group();
    this.mat = groundMaterial(data, false);
    this.live = new Map();
    this.queue = [];
    this.index = this.#index();
    this.far = this.#farRing(data);
    this.group.add(this.far);
  }
  #index() {
    const w = N + 1, ix = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
      if ((i + j) & 1) ix.push(a, c, b, b, c, d); else ix.push(a, c, d, a, d, b);
    }
    const edge = (f) => { for (let k = 0; k < N; k++) { const [a, b, sa, sb] = f(k); ix.push(a, sa, b, b, sa, sb, a, b, sa, b, sb, sa); } };
    const s = w * w;
    edge((k) => [k, k + 1, s + k, s + k + 1]);
    edge((k) => [N * w + k, N * w + k + 1, s + w + k, s + w + k + 1]);
    edge((k) => [k * w, (k + 1) * w, s + 2 * w + k, s + 2 * w + k + 1]);
    edge((k) => [k * w + N, (k + 1) * w + N, s + 3 * w + k, s + 3 * w + k + 1]);
    return new THREE.BufferAttribute(new Uint16Array(ix), 1);
  }
  #build(x0, z0, size) {
    const w = N + 1, st = size / N, p = new Float32Array((w * w + 4 * w) * 3), nor = new Float32Array(p.length), rd = new Float32Array(w * w + 4 * w);
    const g = new Float32Array((w + 2) * (w + 2)), info = { d: 99 };
    let lo = 1e9, hi = -1e9;
    for (let j = -1; j <= w; j++) for (let i = -1; i <= w; i++) {
      const h = this.land.height(x0 + i * st, z0 + j * st, info);
      g[(j + 1) * (w + 2) + i + 1] = h;
      if (i >= 0 && j >= 0 && i < w && j < w) {
        const k = j * w + i;
        p[k * 3] = i * st; p[k * 3 + 1] = h; p[k * 3 + 2] = j * st;
        rd[k] = info.cut;
        if (h < lo) lo = h; if (h > hi) hi = h;
      }
    }
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
      const q = (j + 1) * (w + 2) + i + 1, k = (j * w + i) * 3;
      const nx = g[q - 1] - g[q + 1], nz = g[q - w - 2] - g[q + w + 2], l = Math.hypot(nx, 2 * st, nz);
      nor[k] = nx / l; nor[k + 1] = 2 * st / l; nor[k + 2] = nz / l;
    }
    const sk = w * w, copy = (a, b) => {
      for (let c = 0; c < 3; c++) { p[b * 3 + c] = p[a * 3 + c]; nor[b * 3 + c] = nor[a * 3 + c]; }
      p[b * 3 + 1] -= st * 1.5; rd[b] = rd[a];
    };
    for (let k = 0; k < w; k++) { copy(k, sk + k); copy(N * w + k, sk + w + k); copy(k * w, sk + 2 * w + k); copy(k * w + N, sk + 3 * w + k); }
    const geo = new THREE.BufferGeometry();
    geo.setIndex(this.index);
    geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('rd', new THREE.BufferAttribute(rd, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(size / 2, (lo + hi) / 2, size / 2), Math.hypot(size * 0.71, (hi - lo) / 2) + 2);
    const m = new THREE.Mesh(geo, this.mat);
    m.position.set(x0, 0, z0);
    m.receiveShadow = true;
    m.layers.enable(1);
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    this.group.add(m);
    return m;
  }
  /** Wanted leaves for a viewpoint. */
  #want(cx, cz) {
    const out = [];
    const walk = (x, z, s) => {
      const dx = Math.max(x - cx, 0, cx - x - s), dz = Math.max(z - cz, 0, cz - z - s), d = Math.hypot(dx, dz);
      if (s > LEAF && d < s * 1.35) {
        const h = s / 2;
        walk(x, z, h); walk(x + h, z, h); walk(x, z + h, h); walk(x + h, z + h, h);
      } else out.push([x, z, s, d]);
    };
    for (let x = MAP.x0; x < MAP.x0 + MAP.w; x += ROOT) for (let z = MAP.z0; z < MAP.z0 + MAP.h; z += ROOT) walk(x, z, ROOT);
    return out.sort((a, b) => a[3] - b[3]);
  }
  update(cx, cz, budget = 5) {
    if (!this.last || Math.hypot(cx - this.last[0], cz - this.last[1]) > 16) {
      this.last = [cx, cz];
      const want = this.#want(cx, cz), keep = new Set(want.map((w) => w.slice(0, 3).join()));
      this.queue = want.filter((w) => !this.live.has(w.slice(0, 3).join()));
      this.stale = [...this.live.keys()].filter((k) => !keep.has(k));
    }
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < budget) {
      const [x, z, s] = this.queue.shift();
      this.live.set([x, z, s].join(), this.#build(x, z, s));
    }
    if (!this.queue.length && this.stale?.length) { // swap only when every replacement is ready
      for (const k of this.stale) { const m = this.live.get(k); this.group.remove(m); m.geometry.dispose(); this.live.delete(k); }
      this.stale = [];
    }
    return this.queue.length;
  }

  #farRing(data) {
    const n = data.farN, half = 24000, st = (half * 2) / n, p = [], ix = [], col = [], nor = [];
    const h = (i, j) => data.far[Math.min(Math.max(j, 0), n - 1) * n + Math.min(Math.max(i, 0), n - 1)] / 16;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = -half + (i + 0.5) * st, z = -half + (j + 0.5) * st;
      const inside = x > MAP.x0 + 60 && x < MAP.x0 + MAP.w - 60 && z > MAP.z0 + 60 && z < MAP.z0 + MAP.h - 60;
      p.push(x, h(i, j) - (inside ? 400 : 0), z);
      const a = h(i - 1, j) - h(i + 1, j), b = h(i, j - 1) - h(i, j + 1), l = Math.hypot(a, 2 * st, b);
      nor.push(a / l, 2 * st / l, b / l);
      const y = h(i, j), k = Math.min(1, Math.max(0, (y - 2300) / 1000)), low = y < 550 ? 0.45 : 0;
      col.push(0.055 + 0.10 * k + 0.12 * low, 0.095 + 0.04 * k + 0.09 * low, 0.05 + 0.05 * k + 0.05 * low);
      if (i < n - 1 && j < n - 1) { const q = j * n + i; ix.push(q, q + n, q + 1, q + 1, q + n, q + n + 1); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(ix);
    const m = new THREE.Mesh(g, wire(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, envMapIntensity: 0.5 }), null, 'far'));
    m.layers.enable(1);
    m.frustumCulled = false;
    return m;
  }
}

/** Mountain shadow: for each map cell, the height below which the sun is hidden. */
export class HillShadow {
  constructor(renderer, heightTex) {
    this.r = renderer;
    this.rt = new THREE.WebGLRenderTarget(600, 750, { type: THREE.HalfFloatType, depthBuffer: false });
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { h: { value: heightTex }, sun: { value: new THREE.Vector3() } },
      vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: /* glsl */ `
        varying vec2 v; uniform sampler2D h; uniform vec3 sun;
        void main(){
          vec2 uv=vec2(v.x,v.y); vec2 d=normalize(sun.xz); float slope=sun.y/max(length(sun.xz),.001);
          float top=-500.; vec2 st=d/vec2(${MAP.w}.,${MAP.h}.);
          float t=24.;
          for(int i=0;i<150;i++){ vec2 p=uv+st*t; if(p.x<0.||p.y<0.||p.x>1.||p.y>1.) break;
            top=max(top, texture2D(h,p).r-slope*t); t*=1.036; }
          gl_FragColor=vec4(top,0.,0.,1.);
        }`,
    });
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat));
    U.uHill.value = this.rt.texture;
  }
  update(sun) {
    this.mat.uniforms.sun.value.copy(sun);
    const old = this.r.getRenderTarget();
    this.r.setRenderTarget(this.rt);
    this.r.render(this.scene, this.cam);
    this.r.setRenderTarget(old);
  }
}
