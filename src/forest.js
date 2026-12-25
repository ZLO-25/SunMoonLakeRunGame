// Forest: Blender tree meshes near the runner, billboards baked from those same meshes beyond.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MAP, U, bytes, tex, wire } from './core.js';
import { SHOULDER, noise2 } from './land.js';
import { zone } from './roadside.js';
import { clamp, rng } from './util.js';

const SPECIES = ['camphor', 'fig', 'laurel', 'young', 'bamboo', 'betel', 'cedar', 'cypress'];
const LOW = ['bush', 'fern', 'silver', 'crofton', 'weed', 'grass', 'thicket', 'fronds', 'taro', 'drape'];
const CAP = { grass: 2600, thicket: 900, fronds: 1100, taro: 260, drape: 220 };
const VIEWS = 8, TILE = 128;

export async function loadTrees() {
  const glb = await new GLTFLoader().parseAsync(await bytes('assets/trees.glb'), '');
  const out = {};
  glb.scene.traverse((o) => {
    if (!o.isMesh) return;
    const name = SPECIES.concat(LOW).find((n) => o.name.startsWith(n) || o.parent.name.startsWith(n));
    (out[name] ??= {})[o.material.name] = o.geometry;
  });
  return out;
}

function sway(s) {
  s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    { vec3 b=vec3(0.);
    #ifdef USE_INSTANCING
      b=instanceMatrix[3].xyz;
    #endif
    float ph=uTime*1.1+b.x*.13+b.z*.17, k=uWind*position.y*position.y*.0011;
    transformed.x+=sin(ph)*k; transformed.z+=cos(ph*.83)*k;
    transformed+=color.g*uWind*.035*vec3(sin(uTime*3.1+position.x*4.),sin(uTime*2.7+position.z*5.),cos(uTime*3.7+position.y*4.)); }`);
}

export class Forest {
  constructor(renderer, scene, land, data, geos, opt) {
    this.land = land; this.opt = opt; this.geos = geos;
    this.near3d = { value: opt.near }; // inside this distance trees are meshes, beyond it pictures
    this.group = new THREE.Group();
    scene.add(this.group);
    this.cell = opt.card; // pixels of one billboard picture
    const leafTex = tex('foliage.webp', { repeat: false, flip: false }), leafN = tex('foliage_n.webp', { repeat: false, flip: false, srgb: false });
    const barkTex = tex('bark.jpg'), barkN = tex('bark_n.jpg', { srgb: false });
    const leaf = (low) => wire(new THREE.MeshStandardMaterial({ map: leafTex, normalMap: leafN, alphaTest: 0.42, alphaToCoverage: opt.msaa > 0, side: THREE.DoubleSide, vertexColors: true, roughness: 0.62, envMapIntensity: 0.5 }), (s) => {
      sway(s);
      s.fragmentShader = s.fragmentShader
        .replace('#include <color_fragment>', `float expo=vColor.r; diffuseColor.rgb*=mix(.26,1.,expo)*mix(vec3(.95),vec3(.98,1.,.82),smoothstep(-.02,.03,diffuseColor.g-diffuseColor.r));
          ${low ? `{ // November verge: duller than the trees, going to straw in patches
            float l=dot(diffuseColor.rgb,vec3(.3,.6,.1)), dry=smoothstep(.5,.78,vnoise(vWP.xz*.8)*.55+vnoise(vWP.xz*.11)*.45);
            diffuseColor.rgb=mix(mix(vec3(l),diffuseColor.rgb,.74)*vec3(.70,.74,.72),vec3(1.05,.86,.48)*l,dry*.75); }` : ''}
          { vec3 fn=normalize(cross(dFdx(vWP),dFdy(vWP))); diffuseColor.a*=mix(1.,smoothstep(.06,.34,abs(dot(fn,normalize(vWP-uCam)))),step(.5,vColor.g)); } // sprays seen edge-on would show as streaks`)
        .replace('#include <alphatest_fragment>', '{ float cut=.42-.12*smoothstep(8.,60.,distance(vWP,uCam)); diffuseColor.a=clamp((diffuseColor.a-cut)/max(fwidth(diffuseColor.a),.0001)+.5,0.,1.); if(diffuseColor.a<.04) discard; }')
        .replace('#include <normal_fragment_begin>', 'float faceDirection=1.; vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;')
        .replace('#include <normal_fragment_maps>', `{ // tilt of the single leaf inside the spray
          vec3 dx=dFdx(-vViewPosition), dy=dFdy(-vViewPosition); vec2 ux=dFdx(vNormalMapUv), uy=dFdy(vNormalMapUv);
          vec3 tx=dx*uy.y-dy*ux.y, ty=dy*ux.x-dx*uy.x; float l=max(max(dot(tx,tx),dot(ty,ty)),1e-20); tx/=sqrt(l); ty/=sqrt(l);
          if(ux.x*uy.y-ux.y*uy.x<0.){ tx=-tx; ty=-ty; }
          vec3 m=texture2D(normalMap,vNormalMapUv).xyz*2.-1.; normal=normalize(normal+(tx*m.x+ty*m.y)*.6); }`)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular*=.10; reflectedLight.indirectSpecular*=.25;') // no white glare at grazing angles
        .replace('#include <opaque_fragment>', `
          { // light passing through thin leaves
            float back=pow(max(dot(normalize(vWP-uCam),uSunDir),0.),3.)*.18+.03;
            outgoingLight+=diffuseColor.rgb*vec3(1.05,1.15,.45)*back*expo*directTint*hillLight(vWP);
          }
          #include <opaque_fragment>`)
        .replace('void main() {', 'uniform vec3 directTint;\nvoid main() {');
      s.uniforms.directTint = U.uSunCol;
    }, low ? 'leaf-low' : 'leaf');
    this.leaf = leaf(false); this.weeds = leaf(true);
    this.bark = wire(new THREE.MeshStandardMaterial({ map: barkTex, normalMap: barkN, vertexColors: false, roughness: 0.95, envMapIntensity: 0.5 }), null, 'bark');
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafTex, alphaTest: 0.4, side: THREE.DoubleSide });

    this.inst = {};
    for (const n of [...SPECIES, ...LOW]) {
      const cap = CAP[n] ?? (LOW.includes(n) ? 1500 : 420), parts = [];
      for (const [k, g] of Object.entries(geos[n])) {
        const m = new THREE.InstancedMesh(g, k !== 'leaf' ? this.bark : LOW.includes(n) && n !== 'silver' && n !== 'drape' ? this.weeds : this.leaf, cap);
        m.count = 0; m.castShadow = !LOW.includes(n) || (opt.near > 80 && n !== 'grass' && n !== 'weed'); m.receiveShadow = true; m.frustumCulled = false;
        if (k === 'leaf') m.customDepthMaterial = depth;
        this.group.add(m);
        parts.push(m);
      }
      this.inst[n] = parts;
    }
    this.sat = data.colour;
    this.tiles = new Map();
    this.pending = Promise.resolve(leafTex);
    this.#bake(renderer, leafTex, barkTex);
    this.card = this.#cardMaterial();
  }

  /** Photograph each species from eight sides into an albedo atlas and a normal atlas. */
  #bake(renderer, leafTex, barkTex) {
    const CELL = this.cell, w = VIEWS * CELL, h = SPECIES.length * CELL;
    const make = () => {
      const t = new THREE.WebGLRenderTarget(w, h, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
      t.texture.anisotropy = 4;
      return t;
    };
    this.atlas = [make(), make()];
    this.dim = SPECIES.map((n) => {
      const b = new THREE.Box3();
      for (const g of Object.values(this.geos[n])) { g.computeBoundingBox(); b.union(g.boundingBox); }
      return { h: b.max.y + 0.3, r: Math.max(b.max.x, -b.min.x, b.max.z, -b.min.z) };
    });
    this.bakeNow = () => {
      const scene = new THREE.Scene(), old = renderer.getRenderTarget();
      const mats = [0, 1].map((mode) => ['leaf', 'bark'].map((k) => new THREE.ShaderMaterial({
        side: THREE.DoubleSide, uniforms: { t: { value: k === 'leaf' ? leafTex : barkTex } },
        vertexShader: 'attribute vec4 color; varying vec2 u; varying vec3 n; varying float e; void main(){ u=uv; n=normal; e=color.r; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: `uniform sampler2D t; varying vec2 u; varying vec3 n; varying float e; void main(){ vec4 c=texture2D(t,u); ${k === 'leaf' ? 'if(c.a<.4) discard; c.rgb*=mix(.26,1.,e)*mix(vec3(.95),vec3(.98,1.,.82),smoothstep(-.02,.03,c.g-c.r));' : ''}
          gl_FragColor=vec4(${mode ? 'normalize(n)*.5+.5' : 'pow(c.rgb,vec3(1./2.2))'},1.); }`,
      })));
      for (const mode of [0, 1]) {
        const rt = this.atlas[mode];
        renderer.setRenderTarget(rt);
        // background: average leaf colour with zero alpha, so mipmaps do not darken the edges
        renderer.setClearColor(mode ? 0x80c080 : 0x4c5a2c, 0);
        rt.scissorTest = false;
        rt.viewport.set(0, 0, w, h);
        renderer.clear();
        const ac = renderer.autoClear;
        renderer.autoClear = false;
        SPECIES.forEach((n, row) => {
          scene.clear();
          for (const [k, g] of Object.entries(this.geos[n])) scene.add(new THREE.Mesh(g, mats[mode][k === 'leaf' ? 0 : 1]));
          const { h: H, r: R } = this.dim[row];
          for (let v = 0; v < VIEWS; v++) {
            const a = (v / VIEWS) * Math.PI * 2, cam = new THREE.OrthographicCamera(-R, R, H, 0, 0.1, 200);
            cam.position.set(Math.sin(a) * 60, 0, Math.cos(a) * 60);
            cam.lookAt(0, 0, 0);
            rt.viewport.set(v * CELL + 2, row * CELL + 2, CELL - 4, CELL - 4);
            renderer.setRenderTarget(rt);
            renderer.render(scene, cam);
          }
        });
        renderer.autoClear = ac;
      }
      renderer.setRenderTarget(old);
    };
  }

  #cardMaterial() {
    const CELL = this.cell;
    const m = new THREE.MeshStandardMaterial({ roughness: 0.8, envMapIntensity: 0.5, side: THREE.DoubleSide, alphaToCoverage: this.opt.msaa > 0 });
    wire(m, (s) => {
      s.uniforms.tSat = { value: this.sat };
      s.uniforms.atA = { value: this.atlas[0].texture };
      s.uniforms.atN = { value: this.atlas[1].texture };
      s.uniforms.uNear = this.near3d;
      s.uniforms.directTint = U.uSunCol;
      s.uniforms.dims = { value: this.dim.map((d) => new THREE.Vector2(d.r, d.h)) };
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec4 iPos; attribute vec4 iVar; uniform vec2 dims[${SPECIES.length}];
          varying vec2 aUv; varying vec2 aUv2; varying float aMix; varying float vTone; varying float vRot; varying float vDist; varying float vSeed; varying vec3 vSat; uniform sampler2D tSat;`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=vec3(0.,1.,0.);')
        .replace('#include <begin_vertex>', /* glsl */ `
          int sp=int(iVar.x+.5); vec2 dm=dims[sp]*iPos.w;
          vec3 to=uCam-iPos.xyz; vDist=length(to.xz); to.y=0.; to=normalize(to+vec3(1e-4,0.,0.));
          float grow=mix(1.,1.38,smoothstep(320.,900.,vDist));
          vec3 side=vec3(to.z,0.,-to.x);
          vec3 transformed=iPos.xyz+side*position.x*dm.x*grow+vec3(0.,position.y*dm.y*mix(1.,1.1,smoothstep(320.,900.,vDist)),0.);
          float ang=atan(to.x,to.z)-iVar.y; float v=mod(ang/6.2831853*${VIEWS}.,${VIEWS}.);
          float v0=floor(v); aMix=v-v0;
          vec2 q=vec2(position.x*.5+.5,position.y);
          q=q*(${CELL - 4}./${CELL}.)+2./${CELL}.;
          aUv=(vec2(v0,float(sp))+q)/vec2(${VIEWS}.,${SPECIES.length}.);
          aUv2=(vec2(mod(v0+1.,${VIEWS}.),float(sp))+q)/vec2(${VIEWS}.,${SPECIES.length}.);
          vSat=texture2D(tSat,vec2((iPos.x-(${MAP.x0}.))/${MAP.w}.,(iPos.z-(${MAP.z0}.))/${MAP.h}.)).rgb;
          vTone=iVar.z; vRot=iVar.y; vSeed=iVar.w;`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D atA,atN; uniform float uNear; uniform vec3 directTint; varying vec2 aUv,aUv2; varying float aMix,vTone,vRot,vDist,vSeed; varying vec3 vSat;')
        .replace('#include <map_fragment>', /* glsl */ `
          float dit=hash12(floor(gl_FragCoord.xy)+vSeed*17.);
          if(vDist<uNear && dit>smoothstep(uNear-9.,uNear,vDist)) discard;
          float mx=smoothstep(.2,.8,aMix); vec4 t0=mix(texture2D(atA,aUv),texture2D(atA,aUv2),mx);
          { float cut=mix(.42,.30,smoothstep(100.,600.,vDist)); diffuseColor.a=clamp((t0.a-cut)/max(fwidth(t0.a),.0001)+.5,0.,1.); if(diffuseColor.a<.04) discard; }
          diffuseColor.rgb=pow(t0.rgb,vec3(2.2))*mix(.78,1.22,vTone)*mix(vec3(1.),vec3(1.14,1.02,.72),step(.86,vTone)*.8);
          diffuseColor.rgb*=mix(vec3(1.),clamp(vSat/vec3(.041,.074,.031),.55,1.45),.55*smoothstep(60.,320.,vDist));`)
        .replace('#include <normal_fragment_begin>', /* glsl */ `float faceDirection=1.;
          vec3 on=mix(texture2D(atN,aUv).xyz,texture2D(atN,aUv2).xyz,mx)*2.-1.; float cr=cos(vRot),sr=sin(vRot);
          on=normalize(vec3(on.x*cr+on.z*sr,on.y+.15,-on.x*sr+on.z*cr));
          vec3 normal=normalize((viewMatrix*vec4(on,0.)).xyz); vec3 nonPerturbedNormal=normal;`)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular*=.06; reflectedLight.indirectSpecular*=.2;')
        .replace('#include <opaque_fragment>', `
          { float back=pow(max(dot(normalize(vWP-uCam),uSunDir),0.),3.)*.16+.02;
            outgoingLight+=diffuseColor.rgb*vec3(1.05,1.15,.45)*back*directTint*hillLight(vWP)*.8; }
          #include <opaque_fragment>`);
    }, 'card');
    return m;
  }

  /** Trees of one tile, always the same for the same place. */
  #plant(tx, tz) {
    const r = rng(tx * 7919 + tz * 104729 + 17), list = [], land = this.land, info = { d: 99 }, st = 5.6, n = Math.floor(TILE / st);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = (tx + (i + 0.5 + (r() - 0.5) * 0.9) / n) * TILE, z = (tz + (j + 0.5 + (r() - 0.5) * 0.9) / n) * TILE, a = r(), b = r(), c = r(), d = r();
      const cov = land.coverAt(x, z, 0);
      if (a > cov * 0.92 + 0.02) continue;
      if (land.water(x, z)) continue;
      const y = land.height(x, z, info);
      if (info.d < 6.9) continue;
      const edge = info.d < 20;
      if (info.d < 45 && info.road) { const w = zone(info.road.id, info.i * info.road.step); if (info.d < w.open[info.side]) continue; }
      if (this.blocked?.(x, z)) continue;
      // stands of bamboo and betel palm sit in patches, conifers higher up
      const stand = noise2(x * 0.011 + 40, z * 0.011), palm = noise2(x * 0.014 - 90, z * 0.014 + 7);
      let sp;
      if (stand > 0.70) sp = 4;
      else if (palm > 0.79 && y < 760) sp = 5;
      else if (y > 800 && noise2(x * 0.008, z * 0.008 + 50) > 0.68) sp = 6;
      else sp = edge ? [0, 2, 0, 3, 2, 1][Math.floor(b * 6)] : [0, 2, 0, 1, 2, 0][Math.floor(b * 6)];
      list.push({ x, y: y - 0.15, z, sp, s: (0.72 + 0.5 * c * (edge ? 0.8 : 1)) * (info.d < 9 && sp !== 4 ? 0.8 : 1), rot: d * 6.283, tone: b * 0.5 + c * 0.5, seed: a });
    }
    for (const t of this.extra?.(tx, tz, TILE) ?? []) list.push(t);
    for (let i = list.length - 1; i > 0; i--) { const k = Math.floor(r() * (i + 1)); [list[i], list[k]] = [list[k], list[i]]; }
    return list;
  }

  #tile(tx, tz) {
    const list = this.#plant(tx, tz), g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const p = new Float32Array(list.length * 4), v = new Float32Array(list.length * 4);
    let lo = 1e9, hi = -1e9;
    list.forEach((t, i) => { p.set([t.x, t.y, t.z, t.s], i * 4); v.set([t.sp, t.rot, t.tone, t.seed], i * 4); lo = Math.min(lo, t.y); hi = Math.max(hi, t.y); });
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(p, 4));
    g.setAttribute('iVar', new THREE.InstancedBufferAttribute(v, 4));
    g.instanceCount = list.length;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3((tx + 0.5) * TILE, (lo + hi) / 2 + 8, (tz + 0.5) * TILE), TILE * 0.72 + (hi - lo) / 2 + 14);
    const m = new THREE.Mesh(g, this.card);
    m.receiveShadow = false;
    m.layers.enable(1);
    m.visible = list.length > 0;
    this.group.add(m);
    return { list, m };
  }

  /** Fewer full meshes, for machines that cannot keep up. */
  ease(k) { this.full ??= { near: this.opt.near, low: this.opt.low }; this.opt.near = Math.max(34, this.full.near * k); this.opt.low = Math.max(16, this.full.low * k); this.near3d.value = this.opt.near; this.near = null; }

  update(cx, cz, budget = 3) {
    const R = this.opt.reach, ti = Math.floor(cx / TILE), tj = Math.floor(cz / TILE), n = Math.ceil(R / TILE);
    if (!this.at || this.at[0] !== ti || this.at[1] !== tj) {
      this.at = [ti, tj];
      this.queue = [];
      for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
        const d = Math.hypot(i, j) * TILE;
        if (d <= R && !this.tiles.has(`${ti + i},${tj + j}`)) this.queue.push([d, ti + i, tj + j]);
      }
      this.queue.sort((a, b) => a[0] - b[0]);
      for (const [k, t] of this.tiles) {
        const [i, j] = k.split(',').map(Number), d = Math.hypot(i - ti, j - tj) * TILE;
        if (d > R + TILE * 1.5) { this.group.remove(t.m); t.m.geometry.dispose(); this.tiles.delete(k); } else {
          t.m.geometry.instanceCount = Math.ceil(t.list.length * clamp(1.25 - d / R, 0.42, 1));
        }
      }
    }
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < budget) {
      const [, i, j] = this.queue.shift();
      this.tiles.set(`${i},${j}`, this.#tile(i, j));
      this.near = null;
    }
    if (!this.near || Math.hypot(cx - this.near[0], cz - this.near[1]) > 5) { this.near = [cx, cz]; this.#fill(cx, cz); }
    return this.queue.length;
  }

  #fill(cx, cz) {
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), sc = new THREE.Vector3();
    const count = Object.fromEntries(Object.keys(this.inst).map((k) => [k, 0]));
    const put = (name, x, y, z, s, rot, tall = 1) => {
      const parts = this.inst[name], c = count[name];
      if (c >= parts[0].instanceMatrix.count) return;
      M.compose(pos.set(x, y, z), q.setFromAxisAngle(up, rot), sc.set(s, s * tall, s));
      for (const p of parts) p.setMatrixAt(c, M);
      count[name] = c + 1;
    };
    const ti = Math.floor(cx / TILE), tj = Math.floor(cz / TILE);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const t of this.tiles.get(`${ti + i},${tj + j}`)?.list ?? []) {
      if (Math.hypot(t.x - cx, t.z - cz) < this.opt.near) put(SPECIES[t.sp], t.x, t.y, t.z, t.s, t.rot);
    }
    // roadside undergrowth: ferns, shrubs and November silvergrass
    const R = this.opt.low, st = 1.5, info = { d: 99 }, i0 = Math.floor((cx - R) / st), j0 = Math.floor((cz - R) / st), n = Math.ceil((2 * R) / st);
    this.lowCache ??= new Map();
    if (this.lowCache.size > 40000) this.lowCache.clear();
    for (let j = j0; j < j0 + n; j++) for (let i = i0; i < i0 + n; i++) {
      const key = i * 100003 + j;
      let e = this.lowCache.get(key);
      if (e === undefined) {
        const r = rng(key), x = (i + r()) * st, z = (j + r()) * st, a = r(), b = r(), c = r();
        e = null;
        const y = this.land.height(x, z, info), d = info.d;
        if (d > 5.5 && d < 46 && !this.land.water(x, z) && !this.blocked?.(x, z) && this.land.coverAt(x, z, 2) < 0.7) {
          const w = info.road && zone(info.road.id, info.i * info.road.step), open = w && d < w.open[info.side], tall = noise2(x * 0.02 + 11, z * 0.02 - 5), wet = noise2(x * 0.035 - 31, z * 0.035 + 8);
          if (open) { // mown banks and lake views: low growth only
            if (a < 0.16 && d > 7) e = [b < 0.5 ? 'crofton' : 'fern', x, y, z, 0.4 + 0.4 * c, b * 40];
          } else if (a < (d < 14 ? 0.86 : 0.42)) {
            const near = d < 7.2 ? 0.55 : d < 9 ? 0.8 : 1;
            const kind = tall > 0.66 && b < 0.6 ? 'silver' : wet > 0.64 && b < 0.34 ? 'taro' : b < 0.40 ? 'thicket' : b < 0.74 ? 'fronds' : b < 0.84 ? 'bush' : b < 0.93 ? 'crofton' : 'weed';
            if (kind === 'thicket' && d < 6.4) e = ['fronds', x, y, z, 0.6 + 0.3 * c, b * 40];
            else e = [kind, x, y - (kind === 'thicket' ? 0.1 : 0), z, (kind === 'silver' ? 0.8 : 0.7) * (0.8 + 0.6 * c) * near, b * 40];
          }
        }
        this.lowCache.set(key, e);
      }
      if (e && Math.hypot(e[1] - cx, e[3] - cz) < R) put(...e);
    }
    // creepers over the lip of each wall, and the clipped hedge by the lake
    for (const road of this.land.roads) for (let i = 0; i < road.n - 1; i++) {
      if (Math.abs(road.x[i] - cx) > R + 14 || Math.abs(road.z[i] - cz) > R + 14) continue;
      const w = zone(road.id, i * road.step);
      for (const side of [0, 1]) {
        const h = road.wall[side][i], q = side ? 1 : -1, at = (o) => [road.x[i] - road.dz[i] * q * (o + road.wide[i]), road.z[i] + road.dx[i] * q * (o + road.wide[i])];
        const r = rng(i * 7 + side + road.n * 31);
        if (h > 0.7 && !road.inTunnel(i * road.step, 6) && (w.face[side] === 'stain' ? 0.35 : 0.72) > r()) {
          const [x, z] = at(SHOULDER + 0.17 * h);
          put('drape', x, road.y[i] - 0.05 + h, z, 0.85 + 0.35 * r(), drapeTurn(road, i, q), clamp(h / 1.6, 0.6, 1.25));
        }
        if (w.guard[side] === 'hedge') for (let k = 0; k < 6; k++) { const [x, z] = at(5.35 + 0.35 * r()); put('bush', x + road.dx[i] * k * 0.68, road.y[i] - 0.1, z + road.dz[i] * k * 0.68, 0.62 + 0.1 * r(), r() * 6.28, 1.1); }
      }
    }
    // grass along the edge of the tarmac, thick enough to hide the seam
    const G = Math.min(R, 26), gs = 0.5, gi = Math.floor((cx - G) / gs), gj = Math.floor((cz - G) / gs), gn = Math.ceil((2 * G) / gs);
    this.grassCache ??= new Map();
    if (this.grassCache.size > 90000) this.grassCache.clear();
    for (let j = gj; j < gj + gn; j++) for (let i = gi; i < gi + gn; i++) {
      const key = i * 1000003 + j;
      let e = this.grassCache.get(key);
      if (e === undefined) {
        const r = rng(key), x = (i + r()) * gs, z = (j + r()) * gs, a = r(), b = r(), c = r();
        e = null;
        const y = this.land.height(x, z, info), d = info.d;
        if (d > 4.75 && d < 9 && a < (d < 6 ? 0.8 : 0.5) && !this.land.water(x, z) && !this.blocked?.(x, z) && this.land.coverAt(x, z, 2) < 0.7) e = [b < 0.05 ? 'weed' : 'grass', x, y, z, (d < 5.4 ? 0.55 : 0.8) + 0.55 * c, b * 90];
        this.grassCache.set(key, e);
      }
      if (e && Math.hypot(e[1] - cx, e[3] - cz) < G) put(...e);
    }
    for (const [k, parts] of Object.entries(this.inst)) for (const p of parts) { p.count = count[k]; p.instanceMatrix.needsUpdate = true; }
  }
}
/** The drape is modelled facing +z in game axes; turn it to look from the wall across the road. */
function drapeTurn(road, i, q) { return Math.atan2(road.dz[i] * q, -road.dx[i] * q); }
