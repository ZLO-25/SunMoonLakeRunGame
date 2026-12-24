// Shared uniforms and the shader patches every lit material goes through:
// mountain shadow, height fog with sun glow, and a texture-free value noise.
import * as THREE from 'three';

export const U = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0.6, 0.4, 0) },
  uSunCol: { value: new THREE.Color(1, 0.8, 0.6) },
  uFogCol: { value: new THREE.Color(0.7, 0.78, 0.85) },
  uFogSun: { value: new THREE.Color(1, 0.75, 0.5) },
  uFogDen: { value: 0.00012 },
  uMist: { value: new THREE.Vector4(747, 0.03, 0.002, 0) }, // base height, falloff, density
  uHill: { value: null }, // mountain shadow map
  uWind: { value: 0.6 },
  uCam: { value: new THREE.Vector3() },
  uShade: { value: 1 },
};

// inner map frame in world space (x east, z south)
export const MAP = { x0: -6000, z0: -5500, w: 12000, h: 15000 };

export const GLSL = {
  noise: /* glsl */ `
    float hash12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
    float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x),mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x),f.y); }
    float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }`,
  fog: /* glsl */ `
    uniform vec3 uFogCol,uFogSun,uSunDir,uCam; uniform float uFogDen; uniform vec4 uMist;
    vec3 aerial(vec3 c, vec3 wp){
      vec3 v=wp-uCam; float d=length(v); vec3 r=v/max(d,.001);
      // exponential mist lying on the water, integrated along the ray
      float k=uMist.y, a=max(uCam.y-uMist.x,-2.), dy=r.y*d*k;
      float m=uMist.z*exp(-a*k)*(abs(dy)>.001?(1.-exp(-dy))/dy:1.)*d;
      float f=1.-exp(-(d*uFogDen+m));
      float g=pow(max(dot(r,uSunDir),0.),6.);
      return mix(c, mix(uFogCol,uFogSun,g*.75), clamp(f,0.,1.));
    }`,
  hill: /* glsl */ `
    uniform sampler2D uHill;
    float hillLight(vec3 wp){
      vec2 uv=vec2((wp.x-(${MAP.x0}.))/${MAP.w}.,(wp.z-(${MAP.z0}.))/${MAP.h}.);
      vec2 t=texture2D(uHill,uv).rg; // shadow ceiling height, softness
      return smoothstep(-6.,10.,wp.y-t.r);
    }`,
};

/** Patch a built-in material. `edit(shader)` may add more. */
export function wire(mat, edit, key = '') {
  mat.onBeforeCompile = (s) => {
    for (const k of ['uSunDir', 'uFogCol', 'uFogSun', 'uFogDen', 'uMist', 'uHill', 'uCam', 'uTime', 'uWind']) s.uniforms[k] = U[k];
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nuniform float uTime,uWind;\nuniform vec3 uCam;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 q=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          q=instanceMatrix*q;
        #endif
        vWP=(modelMatrix*q).xyz; }`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWP;\nuniform float uTime;\n${GLSL.noise}\n${GLSL.fog}\n${GLSL.hill}`)
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(
        'getDirectionalLightInfo( directionalLight, directLight );',
        'getDirectionalLightInfo( directionalLight, directLight );\n directLight.color*=hillLight(vWP);'))
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n gl_FragColor.rgb=aerial(gl_FragColor.rgb,vWP);');
    edit?.(s);
  };
  mat.customProgramCacheKey = () => key || (edit ? edit.toString() : 'plain');
  return mat;
}

export const BASE = import.meta.env?.BASE_URL ?? './';
const loader = new THREE.TextureLoader();
export const quality = { aniso: 8 };

export function tex(name, { srgb = true, repeat = true, flip = true } = {}) {
  const t = loader.load(`${BASE}tex/${name}`);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.flipY = flip;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = quality.aniso;
  return t;
}

/** Any file as an ArrayBuffer; `onByte` hears the size of each piece as it arrives. */
export async function read(path, onByte) {
  const r = await fetch(BASE + path);
  if (!r.ok) throw new Error(`${path} ${r.status}`);
  const reader = r.body.getReader(), parts = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Blob(parts).arrayBuffer();
    parts.push(value); onByte?.(value.length);
  }
}
/**
 * A binary file. Some hosts serve only text and pictures, so the `text` build carries the same
 * bytes as base64 inside JSON (see vite.config.js).
 */
export async function bytes(path, onByte) {
  if (import.meta.env?.MODE !== 'text') return read(path, onByte);
  const s = atob(JSON.parse(new TextDecoder().decode(await read(`${path}.json`, onByte)))), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}
