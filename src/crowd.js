// Runners and volunteers: eight MakeHuman people in running kit, skinned on the GPU with
// motion-captured strides (tools/people.py). Everyone gets their own colours and race number.
import * as THREE from 'three';
import { BASE, bytes, wire } from './core.js';
import { rng } from './util.js';

const HEAD_BONE = 5;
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
    // what clubs and races print across the back
    backs: make(1024, 512, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      [['日月潭環湖', 'SUN MOON LAKE 29K'], ['南投路跑團', 'NANTOU RUNNERS'], ['晨跑俱樂部', 'MORNING RUN CLUB'], ['完賽', 'KEEP GOING'], ['台中慢跑', 'TAICHUNG JOGGING'], ['跑山人', 'HILL RUNNERS'], ['埔里長跑', 'PULI DISTANCE'], ['26', 'RUN TAIWAN']].forEach(([a, b], i) => {
        const x = (i % 4 + 0.5) * w / 4, y = Math.floor(i / 4) * h / 2;
        g.font = font(a.length > 3 ? 44 : 76, 900); g.fillText(a, x, y + 104, w / 4 - 16);
        g.font = font(20, 700); g.fillText(b, x, y + 170, w / 4 - 20);
      });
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
      set('zone', new Uint8Array(buf, l.zone, n * 4), 4, false); // part, picture layer, open sky 0..255, under cloth
      geo.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, l.index, l.tris * 3), 1));
      return geo;
    });
    return { lods, bones, female: p.female, tall: p.tall, cap: p.cap, bib: p.bib };
  });
  return { people, map, boneCount: meta.bones, clips: meta.clips, ...bibs() };
}

const VERTEX = (near) => /* glsl */ `
  attribute vec4 bone,weight,zone,iAnim,iPack,iLook; uniform highp sampler2D uBones; uniform vec2 uCap;
  mat3x4 frameOf(int f){ mat3x4 m=mat3x4(0.);
    for(int k=0;k<4;k++){ if(weight[k]<=0.) continue; int b=int(bone[k]+.5)*3;
      m+=weight[k]*mat3x4(texelFetch(uBones,ivec2(b,f),0),texelFetch(uBones,ivec2(b+1,f),0),texelFetch(uBones,ivec2(b+2,f),0)); }
    return m; }
  mat3x4 pose(){ // iAnim: first frame, frames, phase 0..1
    float f=fract(iAnim.z)*iAnim.y; ${near ? 'float a=floor(f); return frameOf(int(iAnim.x+a))*(1.-f+a)+frameOf(int(iAnim.x+mod(a+1.,iAnim.y)))*(f-a);' : 'return frameOf(int(iAnim.x+mod(floor(f+.5),iAnim.y)));'} }
  bool hidden(){ if(iLook.z>7.5&&zone.x>3.5&&zone.x<8.5) return true; int z=int(zone.x+.5), f=int(iLook.z+.5); return (z==5&&(f&1)==0)||(z==6&&(f&2)==0); }`;

const PAINT = /* glsl */ `
  if(iLookF.z>7.5&&(distance(vWP,uCam)<.36||(vR.y>vSh*1.06&&abs(vR.x)<.15))) discard; // looking out of these eyes: no head in the way
  { int z=int(vZone.x+.5); vec4 t=texture(uPeople,vec3(vUvP,vZone.y)); vec3 c=t.rgb;
    float weave=.96+.07*vnoise(vR.xy*vec2(34.,30.)+vR.z*vec2(9.,31.)), id=fract(iNo*.6180339+iPackF.x*.00137);
    if(z==0) { c=t.rgb*unpack(iLookF.x)*vec3(.80,.755,.70); }
    else if(z==1){ vec3 A=unpack(iPackF.x), B2=unpack(iLookF.w); float cut=0.; // how this shirt is cut and coloured
      float side=step(.0132,vR.x*vR.x)*step(.72,abs(vN0.x))*step(vR.y,vSh);
      if(id<.30) cut=side; else if(id<.45) cut=step(vSh*.965,vR.y-abs(vR.x)*.10); else if(id<.58) cut=smoothstep(vSh*.93,vSh*.72,vR.y+.02*vnoise(vR.xy*40.));
      else if(id<.68) cut=step(.5,fract((vR.y+vR.x*.5)*9.))*step(vR.y,vSh*.92)*step(vSh*.78,vR.y); else if(id<.76) cut=step(.16,abs(vR.x));
      c=mix(A,B2,cut); c=mix(vec3(dot(c,vec3(.3,.55,.15))),c,.86)*.84*weave;
      if(vN0.z<-.2&&(int(iLookF.z+.5)&4)!=0&&id>.12){ vec2 b=vec2(-vR.x/.23+.5,(vR.y-vBib-.055)/.115+.5); // club name across the back
        if(b.x>.01&&b.x<.99&&b.y>.01&&b.y<.99){ float k=floor(fract(id*37.)*8.); vec2 u=vec2((mod(k,4.)+b.x)/4.,1.-(floor(k/4.)+1.-(b.y*.55+.22))/2.);
          float ink=textureGrad(uBacks,u,vec2(dFdx(vR.x),dFdx(vR.y))/vec2(-.92,.42),vec2(dFdy(vR.x),dFdy(vR.y))/vec2(-.92,.42)).a; float lum=dot(c,vec3(.3,.6,.1)); c=mix(c,lum>.25?vec3(.03,.035,.05):vec3(.82),ink*.9); } }
      { // sweat: down the spine, the chest and under the arms
        float s=smoothstep(.115,.02,abs(vR.x)+.05*vnoise(vR.xy*vec2(22.,15.)+iNo))*smoothstep(vSh*.74,vSh*.88,vR.y)*smoothstep(vSh*1.12,vSh*1.02,vR.y);
        c*=1.-(.12+.30*fract(id*13.))*s; }
      vec2 b=vec2(vR.x/.2+.5,(vR.y-vBib)/.144+.5); // the race number is printed on the shirt front
      if((int(iLookF.z+.5)&4)!=0&&vN0.z>0.&&b.x>0.&&b.x<1.&&b.y>0.&&b.y<1.){ vec2 dx=vec2(dFdx(vR.x)/.2,dFdx(vR.y)/.144), dy=vec2(dFdy(vR.x)/.2,dFdy(vR.y)/.144);
        c=textureGrad(uSheet,b,dx,dy).rgb; vec2 q=(b-vec2(.13,.17))/vec2(.74,.52);
        if(q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.){ float i=floor(q.x*4.), d=floor(mod(floor(iNo/pow(10.,3.-i)+.001),10.));
          c=min(c,textureGrad(uDigits,vec2((d+.04+.92*fract(q.x*4.))/10.,q.y),dx*vec2(.54,1.92),dy*vec2(.54,1.92)).rgb); } } }
    else if(z==2||z==9){ c=unpack(iPackF.y)*weave; if(z==2&&id>.55&&abs(vN0.x)>.86) c=mix(c,unpack(iLookF.w)*.8,.85); }
    else if(z==3) c=vR.y>.118?vec3(.58)*(.8+.3*vnoise(vec2(vR.x*300.,vR.y*60.))):vR.y<.022?vec3(.62):t.rgb*mix(vec3(.85),unpack(iPackF.z),.86)*1.25;
    else if(z==4){ c=(.22+1.5*t.rgb)*unpack(iLookF.y); diffuseColor.a=t.a; if((int(iLookF.z+.5)&1)!=0&&vR.y>uCapF.x+uCapF.y*vR.z+.012) discard; }
    else if(z==5){ c=unpack(iPackF.w)*weave; c*=mix(1.,.72,smoothstep(.0022,.0008,abs(vR.x))*step(vR.z,.09)); }
    else if(z==6) c=mix(vec3(.02,.025,.04),vec3(.16,.05,.015),vUvP.y);
    else if(z==8){ c=unpack(iLookF.y)*1.3; diffuseColor.a=t.a*1.5; }
    if(z==1||z==2){ vec2 q=vec2(vR.x*(vR.z>0.?1.:-1.)+sin(vPh*6.2832)*.012,vR.y); float hang=q.x/(abs(q.x)+.05);
      float n1=vnoise(vec2((q.x+(q.y-vSh)*.42*hang)*13.+iNo,q.y*2.6)), n2=vnoise(vec2(q.x*4.+iNo*1.7,(q.y+abs(q.x)*.5)*15.));
      float r1=pow(1.-abs(2.*n1-1.),5.), r2=pow(1.-abs(2.*n2-1.),6.)*smoothstep(vSh*.98,vSh*.70,vR.y);
      c*=mix(.86,1.08,n1)*(1.-.34*r1)*(1.-.30*r2); } // light does not reach down into the folds
    if(z==0) c*=.90+.12*vnoise(vR.xy*vec2(60.,34.)+vR.z*40.)+.08*vnoise(vR.xy*11.+vR.z*9.);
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
      const give = (s) => Object.assign(s.uniforms, { uBones: { value: p.bones }, uCap: { value: new THREE.Vector2(...p.cap) }, uCapF: { value: new THREE.Vector2(...p.cap) }, uPeople: { value: kit.map }, uSheet: { value: kit.sheet }, uDigits: { value: kit.digits }, uBacks: { value: kit.backs }, uSh: { value: p.tall * 0.76 }, uBib: { value: p.bib } });
      const mat = wire(new THREE.MeshStandardMaterial({ roughness: 0.8, envMapIntensity: 0.8, side: THREE.DoubleSide, alphaTest: 0.42, alphaToCoverage: true }), (s) => {
        give(s);
        s.vertexShader = s.vertexShader
          .replace('#include <common>', `#include <common>\n${VERTEX(DETAIL[lod])}\nuniform float uSh,uBib; varying vec3 vR,vN0; varying vec2 vUvP; varying float vSky; flat varying vec2 vZone,vFace; flat varying vec4 iPackF,iLookF; flat varying float iNo,vSh,vBib,vPh;`)
          .replace('#include <beginnormal_vertex>', 'mat3x4 B=pose(); vec3 objectNormal=vec4(normal,0.)*B;')
          .replace('#include <begin_vertex>', 'vec3 transformed=hidden()?vec3(0.):vec4(position-normal*(zone.w>0.?(zone.x>1.5?.007:.014):0.),1.)*B; vR=position; vSky=zone.z/255.; vFace=normalize(instanceMatrix[2].xz); vPh=iAnim.z; vN0=normal; vUvP=uv; vZone=zone.xy; iPackF=iPack; iLookF=iLook; iNo=iAnim.w; vSh=uSh; vBib=uBib;');
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', `#include <common>
            uniform highp sampler2DArray uPeople; uniform sampler2D uSheet,uDigits,uBacks; uniform vec2 uCapF;
            varying vec3 vR,vN0; varying vec2 vUvP; varying float vSky; flat varying vec2 vZone,vFace; flat varying vec4 iPackF,iLookF; flat varying float iNo,vSh,vBib,vPh;
            vec3 unpack(float p){ vec3 c=vec3(floor(p/65536.),mod(floor(p/256.),256.),mod(p,256.))/255.; return pow(c,vec3(2.2)); }`)
          .replace('void main() {', /* glsl */ `float fold(vec3 p){ // slack cloth: long folds hanging from the shoulders, short ones across the waist, both swinging with the stride
              float s=sin(vPh*6.2832)*.02; vec2 q=vec2(p.x*(p.z>0.?1.:-1.)+s,p.y);
              float drop=vnoise(vec2((q.x+(q.y-vSh)*.35*q.x/(abs(q.x)+.05))*17.,q.y*3.1+iNo*.37)), cross_=vnoise(vec2(q.x*5.+iNo,(q.y+abs(q.x)*.45)*21.+s*30.));
              return drop*.62+cross_*.55*smoothstep(vSh*.95,vSh*.74,p.y)+.18*vnoise(vec2(q.x*46.,q.y*30.)); }
          void main() {`)
          .replace('#include <map_fragment>', PAINT)
          .replace('#include <roughnessmap_fragment>', 'int zz=int(vZone.x+.5); float roughnessFactor=zz==0?.46:zz==4?.46:zz==6?.12:zz==7?.16:zz==9?.55:zz==3?.6:.84;')
          .replace('#include <normal_fragment_maps>', lod ? '#include <normal_fragment_maps>' : /* glsl */ `#include <normal_fragment_maps>
            if(zz==1||zz==2){ // creases in thin cloth
              const float e=.006; float f0=fold(vR); vec3 g=vec3(fold(vR+vec3(e,0.,0.))-f0,fold(vR+vec3(0.,e,0.))-f0,0.)/e;
              g.z=g.x*-vN0.x*vN0.z; g.xy*=mix(1.,.35,abs(vN0.x)); // in body axes, turned the way the runner faces
              vec3 wg=vec3(vFace.y*g.x+vFace.x*g.z,g.y,-vFace.x*g.x+vFace.y*g.z);
              normal=normalize(normal-(viewMatrix*vec4(wg,0.)).xyz*(zz==1?.034:.030)*smoothstep(26.,9.,distance(vWP,uCam))); }`)
          .replace('#include <opaque_fragment>', 'outgoingLight=clamp(outgoingLight,0.,2.5);\n#include <opaque_fragment>') // no sparks off wet hair
          .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
            if(zz==0){ // light bleeds a little past the shadow edge in skin
              float nl=dot(normal,directionalLights[0].direction);
              reflectedLight.directDiffuse+=max(0.,smoothstep(-.35,.5,nl)-max(nl,0.)-.12)*vec3(.30,.13,.08)*diffuseColor.rgb*directionalLights[0].color*hillLight(vWP)*.35; }
            { float o=vSky*vSky; reflectedLight.indirectDiffuse*=mix(.12,1.12,o); reflectedLight.indirectSpecular*=mix(.05,1.,o); reflectedLight.directDiffuse*=mix(.45,1.,smoothstep(.1,.6,vSky)); }`);
      }, 'people' + lod);
      const m = new THREE.InstancedMesh(g, mat, cap);
      Object.assign(m, { count: 0, castShadow: true, receiveShadow: true, frustumCulled: false, visible: false });
      const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
      dm.onBeforeCompile = (s) => {
        give(s);
        s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX(0).replace('if(iLook.z>7.5&&zone.x>3.5&&zone.x<8.5) return true;', '')}`).replace('#include <begin_vertex>', 'vec3 transformed=hidden()?vec3(0.):vec4(position,1.)*pose();');
      };
      dm.customProgramCacheKey = () => 'people-depth';
      m.customDepthMaterial = dm;
      scene.add(m);
      this.sets.push({ m, a, cap, who, lod });
    }));
    this.known = new Map();
    // the soft dark patch under each pair of feet, which open shade gives as much as sun does
    const g = new THREE.PlaneGeometry(0.95, 1.15).rotateX(-Math.PI / 2);
    this.feet = new THREE.InstancedMesh(g, wire(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vQ=uv*2.-1.;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ;').replace('#include <map_fragment>', 'float rr=dot(vQ,vQ); diffuseColor.a=.62*pow(max(0.,1.-rr),1.6)*smoothstep(90.,40.,distance(vWP,uCam));');
    }, 'feet'), caps.reduce((a, b) => a + b));
    this.feet.frustumCulled = false; this.feet.count = 0; this.feet.renderOrder = 1;
    scene.add(this.feet);
  }
  /** Where the eyes of person `who` are at this point of a clip, in body axes: right, up, forward (metres). */
  eyes(who, clip, phase, out) {
    const p = this.kit.people[who], b = p.bones.image.data, w = this.kit.boneCount * 12, [first, n] = this.kit.clips[clip], f = (phase - Math.floor(phase)) * n, i = Math.floor(f), k = f - i;
    const rest = [0, p.tall * 0.937, 0.085, 1];
    for (let r = 0; r < 3; r++) {
      let v = 0;
      for (let c = 0; c < 4; c++) v += rest[c] * (b[(first + i) * w + HEAD_BONE * 12 + r * 4 + c] * (1 - k) + b[(first + (i + 1) % n) * w + HEAD_BONE * 12 + r * 4 + c] * k);
      out[r] = v;
    }
    out[0] = -out[0]; // the model faces +z, so its right hand is at -x
    return out;
  }
  /** Phase at which a foot lands (it lands again half a cycle later): just before the head is lowest. */
  footfall(who, clip) {
    const key = who + clip;
    this.falls ??= new Map();
    if (!this.falls.has(key)) {
      let low = 9, at = 0;
      for (let i = 0; i < 24; i++) { const y = this.eyes(who, clip, i / 48, [])[1] + this.eyes(who, clip, i / 48 + 0.5, [])[1]; if (y < low) { low = y; at = i / 48; } }
      this.falls.set(key, at - 0.07);
    }
    return this.falls.get(key);
  }
  /** people: [{id, x, y, z, heading, clip, phase, d, look?}] sorted near to far; clip is a name from people.json.
      Whoever is well behind `camera` is left out: half the field stands there at the start. */
  draw(people, camera) {
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
    let shade = 0;
    const used = [0, 0, 0], n = this.sets.map(() => 0), L = this.kit.people[0].lods.length;
    const e = camera?.matrixWorld.elements;
    for (const h of people) {
      if (e && (h.x - e[12]) * e[8] + (h.z - e[14]) * e[10] > 3.5 * Math.hypot(e[8], e[10])) continue; // 3.5 m, for the shadows they throw forward
      let lod = h.d < 13 ? 0 : h.d < 44 ? 1 : 2;
      while (lod < 3 && used[lod] >= this.caps[lod]) lod++;
      if (lod > 2) continue;
      used[lod]++;
      let l = h.look;
      if (!l) { if (!this.known.has(h.id)) this.known.set(h.id, look(h.id)); l = this.known.get(h.id); }
      const j = l.who * L + lod, set = this.sets[j], i = n[j]++, [first, count] = this.kit.clips[h.clip];
      M.compose(p.set(h.x, h.y, h.z), q.setFromAxisAngle(up, h.heading + Math.PI), s.set(l.wide, l.tall, l.wide));
      set.m.setMatrixAt(i, M);
      if (shade < this.feet.instanceMatrix.count) { M.elements[13] += 0.02; this.feet.setMatrixAt(shade++, M); }
      set.a.iAnim.setXYZW(i, first, count, h.phase - Math.floor(h.phase), l.no ?? h.id % 10000);
      set.a.iPack.setXYZW(i, l.top, l.bottom, l.shoe, l.cap ?? 0);
      set.a.iLook.setXYZW(i, l.skin, l.hair, (l.cap != null ? 1 : 0) + (l.glasses ? 2 : 0) + (l.bib ? 4 : 0) + (h.eyes ? 8 : 0), l.trim);
    }
    this.feet.count = shade; this.feet.instanceMatrix.needsUpdate = true;
    this.sets.forEach((set, k) => {
      set.m.count = n[k]; set.m.visible = n[k] > 0;
      if (!n[k]) return;
      for (const a of [set.m.instanceMatrix, ...Object.values(set.a)]) { a.clearUpdateRanges(); a.addUpdateRange(0, n[k] * a.itemSize); a.needsUpdate = true; }
    });
  }
}
