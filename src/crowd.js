// Runners and volunteers: eight MakeHuman people in running kit, skinned on the GPU with
// motion-captured strides (tools/people.py). Everyone gets their own colours and race number.
import * as THREE from 'three';
import { BASE, bytes, wire } from './core.js';
import { rng } from './util.js';

const MEN = [0, 1, 2, 3], WOMEN = [4, 5, 6, 7];
const TONE = [0xffffff, 0xfff2e6, 0xf3dfcd, 0xffeadb, 0xe6cdb8, 0xd8b79e];
const SHIRT = [0xd23a2a, 0x1f63b8, 0xf0c21a, 0x18a06a, 0xf0f0ec, 0xe8641c, 0x6d3f98, 0x23272e, 0x33a5c0, 0xe24d86, 0x9fd13a, 0xf2f2f2, 0x15375e];
const SHORT = [0x14161a, 0x17233d, 0x24272d, 0x1a1c20, 0x2f3238, 0x4a1a22];
const HAIR = [0x1a1512, 0x120f0e, 0x241a14, 0x2c2019];
const GREY = 0x6b6662;
const SHOE = [0xff5a1f, 0xf2f2f2, 0x39d0c0, 0xe9e02a, 0x2a2a2e, 0xff3f7a, 0x3d6cff];

/** Everything that makes person number i look like themselves. */
export function look(i) {
  const r = rng(i * 991 + 5), pick = (a) => a[Math.floor(r() * a.length)];
  const who = pick(r() < 0.62 ? MEN : WOMEN), top = pick(SHIRT);
  return {
    who, skin: pick(TONE), top, trim: r() < 0.5 ? pick(SHIRT) : top, bottom: pick(SHORT), shoe: pick(SHOE),
    hair: (who === 3 || who === 7) && r() < 0.4 ? GREY : pick(HAIR), cap: r() < 0.4 ? pick([0xf5f5f5, 0x22252b, 0xd23a2a, 0x1f63b8, 0xf0f0f0]) : null,
    glasses: r() < 0.16, bib: true, tall: 0.965 + r() * 0.07, wide: 0.97 + r() * 0.07,
  };
}

/** The race number: a printed sheet, and a strip of digits to fill it in with. */
function bibs() {
  const make = (w, h, paint) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    paint(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  };
  const font = (px, weight = 800) => `${weight} ${px}px "Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif`;
  return {
    sheet: make(512, 368, (g, w, h) => {
      g.fillStyle = '#f7f7f4'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#0c5f86'; g.fillRect(0, 0, w, 88);
      g.fillStyle = '#ef7d22'; g.fillRect(0, 88, w, 9);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = '#fff'; g.font = font(50); g.fillText('日月潭環湖路跑', w / 2, 47);
      g.fillStyle = '#0c5f86'; g.font = font(28, 700); g.fillText('SUN MOON LAKE', w / 2, h - 28);
      g.fillStyle = '#8b8f93';
      for (const [x, y] of [[20, 112], [w - 20, 112], [20, h - 18], [w - 20, h - 18]]) { g.beginPath(); g.arc(x, y, 8, 0, 7); g.fill(); }
    }),
    digits: make(1024, 160, (g, w, h) => {
      g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#16181c'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 158px "Arial Narrow",Arial,sans-serif';
      for (let i = 0; i < 10; i++) g.fillText(String(i), (i + 0.5) * w / 10, h * 0.54, w / 10 - 8);
    }),
  };
}

export async function loadRunner() {
  const meta = await fetch(`${BASE}assets/people.json`).then((r) => r.json());
  const picture = (i) => new THREE.ImageLoader().loadAsync(`${BASE}tex/people/${String(i).padStart(2, '0')}.webp`);
  const [buf, ...pics] = await Promise.all([bytes('assets/people.bin'), ...Array.from({ length: meta.layers }, (_, i) => picture(i))]);
  const N = 1024, px = new Uint8Array(N * N * 4 * pics.length), c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d', { willReadFrequently: true });
  pics.forEach((im, i) => { // stored bottom row first, the way uv runs
    g.setTransform(1, 0, 0, -1, 0, N); g.clearRect(0, 0, N, N); g.drawImage(im, 0, 0, N, N);
    px.set(g.getImageData(0, 0, N, N).data, i * N * N * 4);
  });
  const map = new THREE.DataArrayTexture(px, N, N, pics.length);
  Object.assign(map, { colorSpace: THREE.SRGBColorSpace, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 8, needsUpdate: true });
  const size = meta.bones * 12 * meta.frames;
  const people = meta.people.map((p, k) => {
    const bones = new THREE.DataTexture(new Float32Array(buf, meta.matrices + k * size * 4, size), meta.bones * 3, meta.frames, THREE.RGBAFormat, THREE.FloatType);
    bones.needsUpdate = true;
    const lods = p.lods.map((l) => {
      const geo = new THREE.BufferGeometry(), n = l.verts, set = (name, a, w, norm) => geo.setAttribute(name, new THREE.BufferAttribute(a, w, norm));
      set('position', Float32Array.from(new Int16Array(buf, l.pos, n * 3), (v) => v / 1e4), 3);
      const nor = new Int8Array(n * 4), src = new Int8Array(buf, l.nor, n * 3);
      for (let i = 0; i < n; i++) nor.set(src.subarray(i * 3, i * 3 + 3), i * 4);
      set('normal', nor, 4, true);
      set('uv', new Uint16Array(buf, l.uv, n * 2), 2, true);
      set('bone', new Uint8Array(buf, l.bone, n * 4), 4, false);
      set('weight', new Uint8Array(buf, l.weight, n * 4), 4, true);
      const zone = new Uint8Array(n * 4), z = new Uint8Array(buf, l.zone, n * 2);
      for (let i = 0; i < n; i++) { zone[i * 4] = z[i * 2]; zone[i * 4 + 1] = z[i * 2 + 1]; }
      set('zone', zone, 4, false);
      geo.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, l.index, l.tris * 3), 1));
      return geo;
    });
    return { lods, bones, female: p.female, tall: p.tall, cap: p.cap, bib: p.bib };
  });
  return { people, map, clips: meta.clips, ...bibs() };
}

const VERTEX = (near) => /* glsl */ `
  attribute vec4 bone,weight,zone,iAnim,iPack,iLook; uniform highp sampler2D uBones; uniform vec2 uCap;
  mat3x4 frameOf(int f){ mat3x4 m=mat3x4(0.);
    for(int k=0;k<4;k++){ if(weight[k]<=0.) continue; int b=int(bone[k]+.5)*3;
      m+=weight[k]*mat3x4(texelFetch(uBones,ivec2(b,f),0),texelFetch(uBones,ivec2(b+1,f),0),texelFetch(uBones,ivec2(b+2,f),0)); }
    return m; }
  mat3x4 pose(){ // iAnim: first frame, frames, phase 0..1
    float f=fract(iAnim.z)*iAnim.y; ${near ? 'float a=floor(f); return frameOf(int(iAnim.x+a))*(1.-f+a)+frameOf(int(iAnim.x+mod(a+1.,iAnim.y)))*(f-a);' : 'return frameOf(int(iAnim.x+mod(floor(f+.5),iAnim.y)));'} }
  bool hidden(){ int z=int(zone.x+.5), f=int(iLook.z+.5); return (z==5&&(f&1)==0)||(z==6&&(f&2)==0); }`;

const PAINT = /* glsl */ `
  { int z=int(vZone.x+.5); vec4 t=texture(uPeople,vec3(vUvP,vZone.y)); vec3 c=t.rgb;
    float weave=.96+.07*vnoise(vR.xy*vec2(34.,30.)+vR.z*vec2(9.,31.));
    if(z==0) { c=t.rgb*unpack(iLookF.x); }
    else if(z==1){ c=unpack(iPackF.x)*weave; if(vR.x*vR.x>.0132&&abs(vN0.x)>.72&&vR.y<vSh) c=unpack(iLookF.w)*weave;
      vec2 b=vec2(vR.x/.2+.5,(vR.y-vBib)/.144+.5); // the race number is printed on the shirt front
      if((int(iLookF.z+.5)&4)!=0&&vN0.z>0.&&b.x>0.&&b.x<1.&&b.y>0.&&b.y<1.){ vec2 dx=vec2(dFdx(vR.x)/.2,dFdx(vR.y)/.144), dy=vec2(dFdy(vR.x)/.2,dFdy(vR.y)/.144);
        c=textureGrad(uSheet,b,dx,dy).rgb; vec2 q=(b-vec2(.13,.17))/vec2(.74,.52);
        if(q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.){ float i=floor(q.x*4.), d=floor(mod(floor(iNo/pow(10.,3.-i)+.001),10.));
          c=min(c,textureGrad(uDigits,vec2((d+.04+.92*fract(q.x*4.))/10.,q.y),dx*vec2(.54,1.92),dy*vec2(.54,1.92)).rgb); } } }
    else if(z==2||z==9) c=unpack(iPackF.y)*weave;
    else if(z==3) c=vR.y>.118?vec3(.82)*weave:vR.y<.022?vec3(.80):t.rgb*mix(vec3(.85),unpack(iPackF.z),.86)*1.25;
    else if(z==4){ c=(.35+1.5*t.rgb)*unpack(iLookF.y); diffuseColor.a=t.a; if((int(iLookF.z+.5)&1)!=0&&vR.y>uCapF.x+uCapF.y*vR.z+.012) discard; }
    else if(z==5){ c=unpack(iPackF.w)*weave; c*=mix(1.,.72,smoothstep(.0022,.0008,abs(vR.x))*step(vR.z,.09)); }
    else if(z==6) c=mix(vec3(.02,.025,.04),vec3(.16,.05,.015),vUvP.y);
    else if(z==8){ c=unpack(iLookF.y)*1.3; diffuseColor.a=t.a*1.5; }
    diffuseColor.rgb=c; }`;

export class Crowd {
  constructor(scene, kit, caps) {
    this.caps = caps; this.kit = kit; this.sets = [];
    const DETAIL = [1, 1, 0];
    kit.people.forEach((p, who) => p.lods.forEach((geo, lod) => {
      const cap = caps[lod], g = new THREE.InstancedBufferGeometry();
      for (const [n, a] of Object.entries(geo.attributes)) g.setAttribute(n, a);
      g.setIndex(geo.index);
      const at = () => new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
      const a = { iAnim: at(), iPack: at(), iLook: at() };
      for (const [n, v] of Object.entries(a)) g.setAttribute(n, v);
      const give = (s) => Object.assign(s.uniforms, { uBones: { value: p.bones }, uCap: { value: new THREE.Vector2(...p.cap) }, uCapF: { value: new THREE.Vector2(...p.cap) }, uPeople: { value: kit.map }, uSheet: { value: kit.sheet }, uDigits: { value: kit.digits }, uSh: { value: p.tall * 0.76 }, uBib: { value: p.bib } });
      const mat = wire(new THREE.MeshStandardMaterial({ roughness: 0.8, envMapIntensity: 0.8, side: THREE.DoubleSide, alphaTest: 0.42, alphaToCoverage: true }), (s) => {
        give(s);
        s.vertexShader = s.vertexShader
          .replace('#include <common>', `#include <common>\n${VERTEX(DETAIL[lod])}\nuniform float uSh,uBib; varying vec3 vR,vN0; varying vec2 vUvP; flat varying vec2 vZone; flat varying vec4 iPackF,iLookF; flat varying float iNo,vSh,vBib;`)
          .replace('#include <beginnormal_vertex>', 'mat3x4 B=pose(); vec3 objectNormal=vec4(normal,0.)*B;')
          .replace('#include <begin_vertex>', 'vec3 transformed=hidden()?vec3(0.):vec4(position,1.)*B; vR=position; vN0=normal; vUvP=uv; vZone=zone.xy; iPackF=iPack; iLookF=iLook; iNo=iAnim.w; vSh=uSh; vBib=uBib;');
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', `#include <common>
            uniform highp sampler2DArray uPeople; uniform sampler2D uSheet,uDigits; uniform vec2 uCapF;
            varying vec3 vR,vN0; varying vec2 vUvP; flat varying vec2 vZone; flat varying vec4 iPackF,iLookF; flat varying float iNo,vSh,vBib;
            vec3 unpack(float p){ vec3 c=vec3(floor(p/65536.),mod(floor(p/256.),256.),mod(p,256.))/255.; return pow(c,vec3(2.2)); }`)
          .replace('#include <map_fragment>', PAINT)
          .replace('#include <roughnessmap_fragment>', 'int zz=int(vZone.x+.5); float roughnessFactor=zz==0?.50:zz==4?.46:zz==6?.12:zz==7?.16:zz==9?.55:zz==3?.6:.84;')
          .replace('#include <normal_fragment_maps>', lod ? '#include <normal_fragment_maps>' : /* glsl */ `#include <normal_fragment_maps>
            if(zz==1||zz==2){ // creases in thin cloth
              vec3 e=vec3(.004,0.,0.), q=vR*vec3(26.,11.,22.)+vec3(0.,vR.x*9.,iNo); float n0=vnoise(q.xy+q.z);
              vec3 g=vec3(vnoise(q.xy+q.z+vec2(.12,0.))-n0,vnoise(q.xy+q.z+vec2(0.,.12))-n0,0.); normal=normalize(normal+(viewMatrix*vec4(g,0.)).xyz*(zz==1?2.4:2.8)); }`)
          .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
            if(zz==0){ // light bleeds a little past the shadow edge in skin
              float nl=dot(normal,directionalLights[0].direction);
              reflectedLight.directDiffuse+=max(0.,smoothstep(-.35,.5,nl)-max(nl,0.)-.12)*vec3(.30,.13,.08)*diffuseColor.rgb*directionalLights[0].color*hillLight(vWP)*.35; }`);
      }, 'people' + lod);
      const m = new THREE.InstancedMesh(g, mat, cap);
      Object.assign(m, { count: 0, castShadow: true, receiveShadow: true, frustumCulled: false, visible: false });
      const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
      dm.onBeforeCompile = (s) => {
        give(s);
        s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX(0)}`).replace('#include <begin_vertex>', 'vec3 transformed=hidden()?vec3(0.):vec4(position,1.)*pose();');
      };
      dm.customProgramCacheKey = () => 'people-depth';
      m.customDepthMaterial = dm;
      scene.add(m);
      this.sets.push({ m, a, cap, who, lod });
    }));
    this.known = new Map();
  }
  /** people: [{id, x, y, z, heading, clip, phase, d, look?}] sorted near to far; clip is a name from people.json */
  draw(people) {
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
    const used = [0, 0, 0], n = this.sets.map(() => 0), L = this.kit.people[0].lods.length;
    for (const h of people) {
      let lod = h.d < 9 ? 0 : h.d < 38 ? 1 : 2;
      while (lod < 3 && used[lod] >= this.caps[lod]) lod++;
      if (lod > 2) continue;
      used[lod]++;
      let l = h.look;
      if (!l) { if (!this.known.has(h.id)) this.known.set(h.id, look(h.id)); l = this.known.get(h.id); }
      const j = l.who * L + lod, set = this.sets[j], i = n[j]++, [first, count] = this.kit.clips[h.clip];
      M.compose(p.set(h.x, h.y, h.z), q.setFromAxisAngle(up, h.heading + Math.PI), s.set(l.wide, l.tall, l.wide));
      set.m.setMatrixAt(i, M);
      set.a.iAnim.setXYZW(i, first, count, h.phase - Math.floor(h.phase), l.no ?? h.id % 10000);
      set.a.iPack.setXYZW(i, l.top, l.bottom, l.shoe, l.cap ?? 0);
      set.a.iLook.setXYZW(i, l.skin, l.hair, (l.cap != null ? 1 : 0) + (l.glasses ? 2 : 0) + (l.bib ? 4 : 0), l.trim);
    }
    this.sets.forEach((set, k) => {
      set.m.count = n[k]; set.m.visible = n[k] > 0;
      if (!n[k]) return;
      for (const a of [set.m.instanceMatrix, ...Object.values(set.a)]) { a.clearUpdateRanges(); a.addUpdateRange(0, n[k] * a.itemSize); a.needsUpdate = true; }
    });
  }
}
