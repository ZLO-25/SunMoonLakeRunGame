// Lake surface: ripples, sky and mountain reflection, sun glitter, and the shallows at the shore.
import * as THREE from 'three';
import { GLSL, MAP, U } from './core.js';
import { SKY } from './sky.js';

export class Lake {
  constructor(scene, renderer, sky, data, size) {
    this.scene = scene; this.r = renderer; this.y = data.lake;
    this.rt = size ? new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, samples: 0 }) : null;
    this.cam = new THREE.PerspectiveCamera();
    this.cam.layers.set(1);
    this.matrix = new THREE.Matrix4();
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      defines: size ? { MIRROR: 1 } : {},
      uniforms: { ...sky.u, uFogCol: U.uFogCol, uFogSun: U.uFogSun, uFogDen: U.uFogDen, uMist: U.uMist, uHill: U.uHill, uCam: U.uCam, uSunCol: U.uSunCol, uWind: U.uWind,
        mirror: { value: this.rt?.texture ?? null }, mm: { value: this.matrix }, tH: { value: data.heightTex } },
      vertexShader: `uniform mat4 mm; varying vec3 wp; varying vec4 mc; void main(){ vec4 w=modelMatrix*vec4(position,1.); wp=w.xyz; mc=mm*w; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: /* glsl */ `
        varying vec3 wp; varying vec4 mc; uniform sampler2D mirror,tH; uniform float uTime,uWind; uniform vec3 uSunCol;
        ${GLSL.noise} ${GLSL.fog} ${GLSL.hill} ${SKY}
        vec3 wave(vec2 p,float s,vec2 d,float a){ // value-noise gradient
          p=p*s+d*uTime; float e=.12; float h=vnoise(p); return vec3(h-vnoise(p+vec2(e,0.)),0.,h-vnoise(p+vec2(0.,e)))*a; }
        void main(){
          float d=distance(wp,uCam); vec3 V=(uCam-wp)/d;
          float calm=smoothstep(.36,.62,fbm(wp.xz*.0042+uTime*.002)); // glassy lanes between cat's paws
          float amp=uWind*mix(.35,1.5,calm);
          vec3 g=wave(wp.xz,.55,vec2(.35,.22),1.1)+wave(wp.xz,1.7,vec2(-.6,.5),.7)*exp(-d*.012)+wave(wp.xz,.13,vec2(.10,.06),.9);
          vec3 N=normalize(vec3(g.x*amp,1.,g.z*amp));
          vec3 Nf=normalize(mix(N,vec3(0.,1.,0.),smoothstep(300.,2600.,d)*.75));
          float ndv=max(dot(V,Nf),0.02), F=.02+.98*pow(1.-ndv,5.);
          vec3 R=reflect(-V,Nf); R.y=abs(R.y);
          vec3 ref=skyColour(R,false);
          #ifdef MIRROR
            vec2 uv=mc.xy/mc.w+Nf.xz*vec2(.32,.55)*(.25+min(1.,40./d));
            vec4 m=texture2D(mirror,clamp(uv,.002,.998));
            ref=mix(ref,m.rgb,m.a);
          #endif
          float bed=texture2D(tH,vec2((wp.x-(${MAP.x0}.))/${MAP.w}.,(wp.z-(${MAP.z0}.))/${MAP.h}.)).r;
          float depth=max(wp.y-bed,0.);
          float lit=hillLight(wp);
          vec3 body=mix(vec3(.055,.105,.085),vec3(.012,.052,.058),smoothstep(0.,7.,depth));
          body*=(.32*horizon+uSunCol*.16*lit*max(uSunDir.y,.05));
          vec3 c=mix(body*2.2,ref,F);
          vec3 Hv=normalize(V+uSunDir);
          float sp=pow(max(dot(N,Hv),0.),mix(900.,260.,smoothstep(0.,900.,d)));
          c+=uSunCol*sp*lit*2.6*(.4+F);
          c=aerial(c,wp);
          gl_FragColor=vec4(c,mix(.55,1.,smoothstep(0.,1.1,depth)));
        }`,
    });
    const g = new THREE.PlaneGeometry(4700, 4800, 24, 24);
    g.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.position.set(630, this.y, -250);
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
    const pond = new THREE.Mesh(new THREE.PlaneGeometry(460, 460).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: this.mat.uniforms, vertexShader: this.mat.vertexShader, fragmentShader: this.mat.fragmentShader, transparent: true }));
    pond.position.set(-1860, data.pond, 1440);
    pond.renderOrder = 2;
    scene.add(pond);
  }
  /** Render the mirrored view; only layer 1 (land, far trees, landmarks, sky) takes part. */
  reflect(cam) {
    if (!this.rt || cam.position.y < this.y) return;
    const v = this.cam;
    v.projectionMatrix.copy(cam.projectionMatrix);
    const y = this.y;
    const p = cam.getWorldPosition(new THREE.Vector3()), dir = cam.getWorldDirection(new THREE.Vector3()), up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    v.position.set(p.x, 2 * y - p.y, p.z);
    v.up.set(up.x, -up.y, up.z).negate();
    v.up.set(-up.x, up.y, -up.z);
    v.lookAt(v.position.x + dir.x, v.position.y - dir.y, v.position.z + dir.z);
    v.updateMatrixWorld();
    // oblique near plane at the water so the lake bed is cut away
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(y - 0.3)).applyMatrix4(v.matrixWorldInverse);
    const c = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant), e = v.projectionMatrix.elements;
    const q = new THREE.Vector4((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    c.multiplyScalar(2 / c.dot(q));
    e[2] = c.x; e[6] = c.y; e[10] = c.z + 1; e[14] = c.w;
    v.projectionMatrixInverse.copy(v.projectionMatrix).invert();
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    const r = this.r, sh = r.shadowMap.autoUpdate, old = r.getRenderTarget(), camU = U.uCam.value.clone();
    U.uCam.value.copy(v.position);
    U.uCam.value.y = p.y; // fog distances as seen from the eye
    r.shadowMap.autoUpdate = false;
    this.mesh.visible = false;
    r.setRenderTarget(this.rt);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(this.scene, v);
    r.setRenderTarget(old);
    this.mesh.visible = true;
    r.shadowMap.autoUpdate = sh;
    U.uCam.value.copy(camU);
  }
}
