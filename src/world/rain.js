import * as THREE from 'three';
import { U, WORLD } from './atmosphere.js';
// Streaks in a box that travels with the eye; their slant comes from the airspeed.
export class Rain {
  constructor() {
    const n = 2600, p = new Float32Array(n * 2 * 4); for (let i = 0; i < n; i++) { const a = [Math.random(), Math.random(), Math.random()]; for (let k = 0; k < 2; k++) p.set([...a, k], (i * 2 + k) * 4); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3)); g.setAttribute('aP', new THREE.BufferAttribute(p, 4));
    this.u = { ...U, uOff: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3() }, uRate: { value: 0 } };
    this.mesh = new THREE.LineSegments(g, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: 'attribute vec4 aP;uniform vec3 uOff,uVel;varying vec3 vRel;varying float vA;void main(){vec3 p=(fract(aP.xyz+uOff)-.5)*vec3(44.,30.,44.);vA=smoothstep(22.,8.,length(p))*(1.-aP.w*.8);p+=uVel*aP.w*.022;vRel=p;gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*p,1.);}',
      fragmentShader: WORLD + 'varying vec3 vRel;varying float vA;uniform float uRate;void main(){gl_FragColor=vec4((uAmb*.3183+uSunCol*.02)*1.5,vA*uRate*.35);}' }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 9;
  }
  update(cam, v, dt, rate) { this.mesh.visible = rate > 0.02; this.u.uRate.value = rate; const r = this.u.uVel.value.set(-v.x, -8 - v.y, -v.z), o = this.u.uOff.value; o.x = (o.x + r.x * dt / 44) % 1; o.y = (o.y + r.y * dt / 30) % 1; o.z = (o.z + r.z * dt / 44) % 1; }
}
