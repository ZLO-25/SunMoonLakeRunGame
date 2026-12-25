// Sun position for the race date, sky colours, clouds, fog and the light that follows from them.
import * as THREE from 'three';
import { GLSL, U } from './core.js';
import { clamp, lerp } from './util.js';

const RAD = Math.PI / 180, LAT = 23.85, LON = 120.915;

/** Solar elevation and azimuth (radians, azimuth from north) at Taiwan clock time on 1 November. */
export function sun(hours) {
  const n = 305, g = (2 * Math.PI / 365) * (n - 1 + (hours - 12) / 24);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g);
  const solar = hours * 60 + eq + 4 * LON - 480, ha = (solar / 4 - 180) * RAD, la = LAT * RAD;
  const el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(ha));
  return { el, az: (az + 2 * Math.PI) % (2 * Math.PI) };
}

// elevation (deg): zenith, horizon, glow, sunlight, sun strength, ambient strength
const KEYS = [
  [-2, [0.10, 0.17, 0.33], [0.60, 0.50, 0.48], [1.0, 0.45, 0.22], [1.0, 0.42, 0.18], 0.0, 0.35],
  [3, [0.13, 0.24, 0.45], [0.78, 0.62, 0.52], [1.25, 0.62, 0.30], [1.0, 0.55, 0.28], 2.4, 0.5],
  [8, [0.14, 0.29, 0.56], [0.72, 0.69, 0.65], [1.3, 0.84, 0.52], [1.0, 0.72, 0.46], 4.6, 0.62],
  [18, [0.12, 0.29, 0.62], [0.58, 0.68, 0.78], [1.1, 0.96, 0.78], [1.0, 0.87, 0.70], 5.6, 0.75],
  [35, [0.10, 0.26, 0.62], [0.50, 0.65, 0.82], [0.9, 0.92, 0.90], [1.0, 0.94, 0.84], 6.0, 0.85],
  [60, [0.09, 0.24, 0.60], [0.47, 0.63, 0.82], [0.8, 0.86, 0.9], [1.0, 0.96, 0.89], 6.2, 0.9],
];
function key(deg) {
  let i = 0;
  while (i < KEYS.length - 2 && deg > KEYS[i + 1][0]) i++;
  const a = KEYS[i], b = KEYS[i + 1], t = clamp((deg - a[0]) / (b[0] - a[0]), 0, 1);
  return a.slice(1).map((v, k) => (Array.isArray(v) ? v.map((q, c) => lerp(q, b[k + 1][c], t)) : lerp(v, b[k + 1], t)));
}

export const SKY = /* glsl */ `
  uniform vec3 zenith,horizon,glow; uniform float cloud;
  vec3 skyColour(vec3 r, bool disc){
    float y=max(r.y,0.);
    vec3 c=mix(horizon,zenith,pow(1.-exp(-y*3.4),.85));
    float s=max(dot(r,uSunDir),0.);
    c+=glow*(pow(s,5.)*.20*exp(-y*2.2)+pow(s,60.)*.35+pow(s,600.)*.8);
    if(r.y>.015){ // two decks: thin cirrus and scattered cumulus
      vec2 p=r.xz/(r.y+.12);
      float ci=smoothstep(.50,.86,fbm(p*vec2(.9,2.4)+uTime*.002))*.42;
      float cu=smoothstep(.62-cloud*.22,.86-cloud*.12,fbm(p*1.15+vec2(3.1,uTime*.004)));
      float lit=clamp(fbm(p*1.15+vec2(3.1,uTime*.004)+uSunDir.xz*.16)-.35,0.,1.);
      vec3 cc=mix(horizon*1.18+glow*.22, horizon*.62+zenith*.2, lit);
      float fade=smoothstep(.015,.16,r.y);
      c=mix(c,horizon*1.12+glow*(.12+pow(s,8.)*.6),ci*fade);
      c=mix(c,cc+glow*pow(s,14.)*.7,cu*fade*.88);
    }
    if(disc) c+=glow*smoothstep(.99988,.99996,dot(r,uSunDir))*30.;
    return c;
  }`;

export class Sky {
  constructor(scene, renderer) {
    this.u = { zenith: { value: new THREE.Vector3() }, horizon: { value: new THREE.Vector3() }, glow: { value: new THREE.Vector3() }, cloud: { value: 0.35 }, uSunDir: U.uSunDir, uTime: U.uTime };
    const mat = (disc) => new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: this.u,
      vertexShader: 'varying vec3 r; void main(){ r=(modelMatrix*vec4(position,0.)).xyz; gl_Position=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position.z=gl_Position.w*.99999; }',
      fragmentShader: `varying vec3 r; uniform vec3 uSunDir; uniform float uTime; ${GLSL.noise} ${SKY} void main(){ gl_FragColor=vec4(skyColour(normalize(r),${disc}),1.); }`,
    });
    const geo = new THREE.SphereGeometry(100, 32, 20);
    this.mesh = new THREE.Mesh(geo, mat(true));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
    this.mesh.layers.enable(1);
    scene.add(this.mesh);
    this.scene = scene;

    this.light = new THREE.DirectionalLight(0xffffff, 3);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(2048, 2048);
    this.light.shadow.bias = -0.0006;
    this.light.shadow.normalBias = 0.06;
    this.light.shadow.radius = 2.5;
    this.reach = 62;
    const c = this.light.shadow.camera;
    c.left = c.bottom = -this.reach; c.right = c.top = this.reach; c.near = 1; c.far = 700;
    scene.add(this.light, this.light.target);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x445533, 0.5);
    scene.add(this.hemi);

    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, uniforms: this.u,
      vertexShader: 'varying vec3 r; void main(){ r=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 r; uniform vec3 uSunDir; uniform float uTime; ${GLSL.noise} ${SKY} void main(){ vec3 d=normalize(r); vec3 c=skyColour(d,false); c=mix(vec3(dot(c,vec3(.3,.5,.2)))*vec3(1.03,1.,.95),c,.28); if(d.y<0.) c=mix(horizon*.5,vec3(.10,.13,.07),smoothstep(0.,-.25,d.y)); gl_FragColor=vec4(min(c,vec3(3.)),1.); }`,
    })));
  }
  /** hours = clock time, mist 0..1, returns true when the light moved enough to refresh maps */
  set(hours, mist, cloud) {
    const { el, az } = sun(hours), deg = el / RAD, [z, h, g, l, si, am] = key(deg);
    U.uSunDir.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    this.u.zenith.value.set(...z); this.u.horizon.value.set(...h); this.u.glow.value.set(...g); this.u.cloud.value = cloud;
    U.uFogCol.value.setRGB(h[0] * 0.92, h[1] * 0.95, h[2] * 1.0);
    U.uFogSun.value.setRGB(h[0] * 0.75 + g[0] * 0.42, h[1] * 0.75 + g[1] * 0.42, h[2] * 0.75 + g[2] * 0.42);
    U.uFogDen.value = lerp(0.00006, 0.00014, mist);
    U.uMist.value.set(747, 0.035, 0.0003 + 0.0034 * mist ** 1.6, 0);
    const dim = 1 - cloud * 0.35;
    this.light.color.setRGB(...l);
    this.light.intensity = si * dim;
    U.uSunCol.value.setRGB(l[0] * si, l[1] * si, l[2] * si);
    const grey = (z[0] + z[1] + z[2]) / 3, pale = (h[0] + h[1] + h[2]) / 3; // cloud and haze whiten the light that reaches the shade
    this.hemi.color.setRGB(lerp(grey, z[0], 0.25) + lerp(pale, h[0], 0.5) * 0.6, lerp(grey, z[1], 0.25) + lerp(pale, h[1], 0.5) * 0.6, lerp(grey, z[2], 0.25) + lerp(pale, h[2], 0.5) * 0.56);
    this.hemi.groundColor.setRGB(0.17, 0.165, 0.10);
    this.hemi.intensity = am * 1.25;
    this.elev = deg;
    const moved = !this.envSun || this.envSun.angleTo(U.uSunDir.value) > 0.035;
    if (moved) {
      this.envSun = U.uSunDir.value.clone();
      const rt = this.pmrem.fromScene(this.envScene, 0.02);
      this.scene.environment = rt.texture;
      this.envRT?.dispose();
      this.envRT = rt;
      this.scene.environmentIntensity = 1.0;
    }
    return moved;
  }
  follow(cam, focus) {
    this.mesh.position.copy(cam);
    // snap the shadow frustum to texels so edges do not crawl
    const d = U.uSunDir.value, t = this.light.target, s = (this.reach * 2) / this.light.shadow.mapSize.x;
    const right = new THREE.Vector3(0, 1, 0).cross(d).normalize(), up = d.clone().cross(right);
    const a = Math.round(focus.dot(right) / s) * s, b = Math.round(focus.dot(up) / s) * s, c = focus.dot(d);
    t.position.set(0, 0, 0).addScaledVector(right, a).addScaledVector(up, b).addScaledVector(d, c);
    this.light.position.copy(t.position).addScaledVector(d, 350);
    t.updateMatrixWorld();
    this.light.updateMatrixWorld();
  }
}
