// The eye: measures how bright the view is and settles its exposure, as a camera does going from sun into shade.
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { clamp, lerp } from './util.js';

const W = 24, H = 14, KEY = 0.175, LOW = 0.55, HIGH = 2.6;
const VERT = 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }';

export class Eye extends Pass {
  constructor(renderer) {
    super();
    this.r = renderer;
    this.needsSwap = false;
    this.value = 1; this.goal = 1;
    this.rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false });
    this.px = new Uint8Array(W * H * 4);
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { t: { value: null } }, vertexShader: VERT, depthTest: false,
      fragmentShader: `varying vec2 v; uniform sampler2D t; void main(){ float s=0.;
        for(int i=0;i<4;i++) for(int j=0;j<4;j++){ vec3 c=min(texture2D(t,v+(vec2(float(i),float(j))-1.5)/vec2(${W * 4}.,${H * 4}.)).rgb,vec3(4.)); s+=log2(dot(c,vec3(.25,.6,.15))+.002); }
        gl_FragColor=vec4(vec3((s/16.+9.)/12.),1.); }`,
    }));
  }
  render(renderer, write, read) {
    this.quad.material.uniforms.t.value = read.texture;
    renderer.setRenderTarget(this.rt);
    this.quad.render(renderer);
    if (this.sync) { renderer.readRenderTargetPixels(this.rt, 0, 0, W, H, this.px); this.#read(); this.value = this.goal; } else if (!this.busy && performance.now() - (this.last ?? 0) > 180) {
      this.busy = true; this.last = performance.now();
      renderer.readRenderTargetPixelsAsync(this.rt, 0, 0, W, H, this.px).then(() => this.#read()).catch(() => {}).finally(() => (this.busy = false));
    }
  }
  #read() { // the lower middle of the picture counts most: that is where the road and the people are
    let s = 0, n = 0;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const y = j / (H - 1), w = (y < 0.62 ? 1 : 0.35) * (1 - 0.5 * Math.abs(i / (W - 1) - 0.5) * 2);
      s += (this.px[(j * W + i) * 4] / 255 * 12 - 9) * w; n += w;
    }
    this.goal = clamp(KEY / 2 ** (s / n), LOW, HIGH);
  }
  step(dt) { this.value = lerp(this.value, this.goal, 1 - Math.exp(-dt * (this.goal > this.value ? 0.9 : 2.2))); return this.value; }
}

/** Last pass: a photographic curve, a little colour, corner fall-off and fine grain. */
export class Print extends Pass {
  constructor() {
    super();
    this.u = { t: { value: null }, exposure: { value: 1 }, time: { value: 0 }, px: { value: new THREE.Vector2(1, 1) } };
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: VERT, depthTest: false,
      fragmentShader: `varying vec2 v; uniform sampler2D t; uniform float exposure,time; uniform vec2 px;
        vec3 curve(vec3 x){ return (x*(2.35*x+.055))/(x*(2.2*x+.62)+.13); } // toe, straight middle, soft shoulder
        void main(){
          vec3 c=texture2D(t,v).rgb, b=(texture2D(t,v+vec2(px.x,0.)).rgb+texture2D(t,v-vec2(px.x,0.)).rgb+texture2D(t,v+vec2(0.,px.y)).rgb+texture2D(t,v-vec2(0.,px.y)).rgb)*.25;
          c=max(c+clamp((c-b)*.28,-.25*c,.25*c),0.); // lens sharpness
          vec2 q=v-.5; c*=exposure*(1.-.34*dot(q,q));
          float peak=max(c.r,max(c.g,c.b)); vec3 m=curve(c), n=c/max(peak,1e-4)*curve(vec3(peak)).r;
          c=mix(m,n,.45); // keeps leaves green and shirts bright instead of bleaching them
          float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(l),c,1.06);
          c=mix(12.92*c,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));
          float g=fract(sin(dot(gl_FragCoord.xy+fract(time)*61.,vec2(12.9898,78.233)))*43758.5453)-.5;
          gl_FragColor=vec4(c+g*.016,1.);
        }`,
    }));
  }
  setSize(w, h) { this.u.px.value.set(1 / w, 1 / h); }
  render(renderer, write, read) {
    this.u.t.value = read.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : write);
    this.quad.render(renderer);
  }
}
