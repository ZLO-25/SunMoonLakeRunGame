// Runners and volunteers: one sculpted body, animated on the GPU from baked frames.
import * as THREE from 'three';
import { BASE, wire } from './core.js';
import { rng } from './util.js';

export async function loadRunner() {
  const [meta, buf] = await Promise.all([fetch(`${BASE}assets/runner.json`).then((r) => r.json()), fetch(`${BASE}assets/runner.bin`).then((r) => r.arrayBuffer())]);
  return meta.lods.map((l) => {
    const n = l.verts, F = l.frames, pos = new Int16Array(buf, l.at.pos, n * F * 3), nor = new Int8Array(buf, l.at.nor, n * F * 3);
    const P = new Float32Array(n * F * 4), Nn = new Float32Array(n * F * 4);
    for (let i = 0; i < n * F; i++) for (let c = 0; c < 3; c++) { P[i * 4 + c] = pos[i * 3 + c] / 1e4; Nn[i * 4 + c] = nor[i * 3 + c] / 127; }
    const T = (a) => { const t = new THREE.DataTexture(a, n, F, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; };
    const rest = Float32Array.from(new Int16Array(buf, l.at.rest, n * 3), (v) => v / 1e4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(rest, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.577), 3));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, l.at.index, l.tris * 3), 1));
    return { g, P: T(P), N: T(Nn), clips: l.clips };
  });
}
export const CLIP = { run: 0, walk: 1, idle: 2 };
const SKIN = [0xd9a47c, 0xc98f66, 0xe0b48e, 0xb97f58, 0xd6a07a, 0xe6bd9b];
const SHIRT = [0xd23a2a, 0x1f63b8, 0xf0c21a, 0x18a06a, 0xf4f4f0, 0xe8641c, 0x7b3fa0, 0x20262e, 0x33b5c9, 0xe24d86, 0x9fd13a];
const SHORT = [0x14171c, 0x1b2a4a, 0x2d3138, 0x30343a, 0x5c1720];

export function look(i) {
  const r = rng(i * 991 + 5), pick = (a) => a[Math.floor(r() * a.length)];
  return { skin: pick(SKIN), top: pick(SHIRT), bottom: pick(SHORT), shoe: pick([0xff5a1f, 0xf2f2f2, 0x39d0c0, 0xe9e02a, 0x222222, 0xff3f7a]), cap: r() < 0.42 ? pick([0xf5f5f5, 0x222222, 0xd23a2a, 0x1f63b8]) : 0x17120f, tall: 0.93 + r() * 0.13, wide: 0.94 + r() * 0.16 };
}

export class Crowd {
  constructor(scene, lods, caps) {
    this.sets = lods.map((l, k) => {
      const cap = caps[k], g = new THREE.InstancedBufferGeometry().copy(l.g);
      g.setIndex(l.g.index);
      const at = (n) => new THREE.InstancedBufferAttribute(new Float32Array(cap * n), n).setUsage(THREE.DynamicDrawUsage);
      const a = { iAnim: at(4), iSkin: at(3), iTop: at(3), iBot: at(3), iShoe: at(3), iCap: at(3) };
      for (const [n, v] of Object.entries(a)) g.setAttribute(n, v);
      const clip = Object.values(l.clips);
      const head = `
        attribute vec4 iAnim; uniform sampler2D vP,vN;
        vec3 vat(sampler2D t, vec4 an){ // clip, phase 0..1
          vec2 c=an.x<.5?vec2(${clip[0].join('.,')}.):an.x<1.5?vec2(${clip[1].join('.,')}.):vec2(${clip[2].join('.,')}.);
          float f=fract(an.y)*c.y, a=floor(f), b=mod(a+1.,c.y);
          return mix(texelFetch(t,ivec2(gl_VertexID,int(c.x+a)),0).xyz,texelFetch(t,ivec2(gl_VertexID,int(c.x+b)),0).xyz,f-a); }`;
      const mat = wire(new THREE.MeshStandardMaterial({ roughness: 0.72, envMapIntensity: 0.7 }), (s) => {
        s.uniforms.vP = { value: l.P }; s.uniforms.vN = { value: l.N };
        s.vertexShader = s.vertexShader
          .replace('#include <common>', `#include <common>\n${head}\nattribute vec3 iSkin,iTop,iBot,iShoe,iCap; varying vec3 cS,cT,cB,cH,cC,vR; varying float vNo;`)
          .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=vat(vN,iAnim);')
          .replace('#include <begin_vertex>', 'vec3 transformed=vat(vP,iAnim); vR=position; cS=iSkin;cT=iTop;cB=iBot;cH=iShoe;cC=iCap; vNo=iAnim.z;');
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 cS,cT,cB,cH,cC,vR; varying float vNo;')
          .replace('#include <map_fragment>', /* glsl */ `
            { // clothes are painted from the rest pose, so edges stay sharp
              float ax=abs(vR.x), y=vR.y, f=-vR.z; vec3 c=cS;
              float nk=f>0.?.105:.055; bool strap=length(vec2(ax/.07,(1.475-y)/nk))<1.;
              if(y>1.&&y<1.468&&ax<.166&&!strap){ c=cT; c*=.93+.14*vnoise(vR.xy*vec2(38.,16.)+vR.z*20.); if(ax>.128&&y<1.33) c*=.55; }
              if(y>.655&&y<=1.012&&ax<.215){ c=cB*(.9+.25*vnoise(vR.xy*24.)); if(ax>.142&&y<.98) c=mix(c,vec3(.8),.55*step(.158,ax)); }
              if(abs(y-1.185)<.075&&ax<.092&&f>.03){ c=vec3(.86); if(y>1.232) c=vec3(.05,.23,.45);
                vec2 q=vec2(vR.x+.070,y-1.132)/vec2(.035,.082); // race number, seven-segment style
                if(q.x>0.&&q.x<4.&&q.y>0.&&q.y<1.){ float dg=floor(mod(floor(vNo/pow(10.,3.-floor(q.x))+.001),10.)); vec2 h=vec2(fract(q.x),q.y);
                  int m=int[10](119,36,93,109,46,107,123,37,127,111)[int(dg)]; bool on=false;
                  if(h.x>.16&&h.x<.84){ bool L=h.x<.36,R=h.x>.64,T=h.y>.5;
                    if(h.y>.86&&(m&1)!=0) on=true; if(L&&T&&(m&2)!=0) on=true; if(R&&T&&(m&4)!=0) on=true; if(abs(h.y-.5)<.07&&(m&8)!=0) on=true;
                    if(L&&!T&&(m&16)!=0) on=true; if(R&&!T&&(m&32)!=0) on=true; if(h.y<.14&&(m&64)!=0) on=true; }
                  if(on) c=vec3(.03); } }
              if(y<.150) c=vec3(.82); if(y<.108) c=cH; if(y<.03) c=vec3(.75);
              bool hair=(y>1.688||(y>1.60&&f<-.008)||(y>1.64&&f<.028));
              if(hair&&y>1.545){ c=cC; if(cC.r+cC.g+cC.b<.08) c*=.7+.8*vnoise(vR.xy*90.); }
              if(y>1.632&&y<1.65&&f>.07&&abs(ax-.032)<.013) c=vec3(.03,.02,.02);
              if(abs(y-1.578)<.004&&f>.07&&ax<.022) c*=.55;
              diffuseColor.rgb=c;
            }`);
      }, 'runner' + k);
      const m = new THREE.InstancedMesh(g, mat, cap);
      m.count = 0; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      dm.onBeforeCompile = (s) => {
        s.uniforms.vP = { value: l.P }; s.uniforms.vN = { value: l.N };
        s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${head}`).replace('#include <begin_vertex>', 'vec3 transformed=vat(vP,iAnim);');
      };
      dm.customProgramCacheKey = () => 'runner-depth' + k;
      m.customDepthMaterial = dm;
      scene.add(m);
      return { m, a, cap };
    });
    this.col = new Map();
  }
  /** people: [{id, x, y, z, heading, clip, phase, d, look?, lean?}] sorted near to far */
  draw(people) {
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(), n = this.sets.map(() => 0), c = new THREE.Color();
    for (const h of people) {
      const k = h.d < 26 && n[0] < this.sets[0].cap ? 0 : 1, set = this.sets[k], i = n[k];
      if (i >= set.cap) continue;
      n[k]++;
      if (!this.col.has(h.id)) {
        const l = h.look ?? look(h.id);
        this.col.set(h.id, { l, v: ['skin', 'top', 'bottom', 'shoe', 'cap'].map((f) => c.set(l[f]).toArray()) });
      }
      const { l, v } = this.col.get(h.id);
      M.compose(p.set(h.x, h.y, h.z), q.setFromAxisAngle(up, h.heading), s.set(l.wide, l.tall, l.wide));
      set.m.setMatrixAt(i, M);
      set.a.iAnim.setXYZW(i, h.clip, h.phase, h.id === 'me' ? 2026 : h.id, 0);
      set.a.iSkin.setXYZ(i, ...v[0]); set.a.iTop.setXYZ(i, ...v[1]); set.a.iBot.setXYZ(i, ...v[2]); set.a.iShoe.setXYZ(i, ...v[3]); set.a.iCap.setXYZ(i, ...v[4]);
    }
    this.sets.forEach((set, k) => {
      set.m.count = n[k];
      set.m.instanceMatrix.needsUpdate = true;
      for (const a of Object.values(set.a)) a.needsUpdate = true;
    });
  }
}
