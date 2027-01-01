// Lights that others see: red and green at the tips, white at the tail, each in its legal sector,
// the red beacon on the fin and the white flashes. A dot with its glare, and the light it throws on the skin.
import * as THREE from 'three';

const VERT = /* glsl */`
attribute vec4 aAxis; attribute vec3 aCol; attribute float aId; uniform float uOn[8]; uniform float uH; varying vec3 vC;
void main(){
  vec4 mv=modelViewMatrix*vec4(position,1.); float d=length(mv.xyz); mv.xyz*=1.-min(.16,d*.3)/d; gl_Position=projectionMatrix*mv;
  vec3 to=normalize((inverse(modelViewMatrix)*vec4(0.,0.,0.,1.)).xyz-position); float f=smoothstep(aAxis.w-.10,aAxis.w+.05,dot(to,aAxis.xyz)),on=uOn[int(aId+.5)];
  gl_PointSize=clamp(max(uH*.030,.55*projectionMatrix[1][1]*uH*.5/d)*(.75+.25*min(on*.05,2.)),4.,160.); vC=aCol*f*on; if(f*on<=0.)gl_Position=vec4(2.,2.,2.,1.);
}`;
const FRAG = /* glsl */`
varying vec3 vC;
void main(){ vec2 p=gl_PointCoord*2.-1.; float r=dot(p,p); gl_FragColor=vec4(vC*(exp(-r*55.)+.05*exp(-r*7.))*smoothstep(1.,.5,r),0.); }`;
const c = Math.cos(55 * Math.PI / 180), s = Math.sin(55 * Math.PI / 180), ALL = [0, 0, 1, -2];

export class Lights {
  /** tips: the two wing-tip lamps, left first; tail and beacon: places on the body; front: the landing and taxi lamps */
  constructor(parent, { tips, tail, beacon, front }) {
    const RED = [1, 0.035, 0.015], GREEN = [0.02, 1, 0.30], WHITE = [1, 0.95, 0.85], FLASH = [0.9, 0.95, 1.1];
    const list = [[tips[0], [-s, 0, -c, c], RED], [tips[1], [s, 0, -c, c], GREEN], [tail, [0, 0, 1, 0.34], WHITE], [beacon, ALL, RED], [tips[0], ALL, FLASH, 0.1], [tips[1], ALL, FLASH, 0.1], [front[0], [0, -0.05, -1, 0.75], WHITE], [front[1], [0, -0.05, -1, 0.75], WHITE]];
    const g = new THREE.BufferGeometry(), at = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
    at('position', list.flatMap(([p, , , dz = 0]) => [p.x, p.y, p.z + dz]), 3); at('aAxis', list.flatMap((l) => l[1]), 4); at('aCol', list.flatMap((l) => l[2]), 3); at('aId', list.map((_, i) => i), 1);
    this.u = { uOn: { value: new Array(8).fill(0) }, uH: { value: 720 } };
    const m = this.points = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }));
    const size = new THREE.Vector4(); m.onBeforeRender = (r) => { this.u.uH.value = r.getCurrentViewport(size).w; m.material.uniformsNeedUpdate = true; };
    m.frustumCulled = false; m.renderOrder = 30; parent.add(m);
    const lamp = (col, p, d) => { const l = new THREE.PointLight(new THREE.Color(...col), 0, d, 2); l.position.copy(p); parent.add(l); return l; };
    this.wash = [lamp(RED, tips[0].clone().add(new THREE.Vector3(-0.1, 0.12, 0)), 5), lamp(GREEN, tips[1].clone().add(new THREE.Vector3(0.1, 0.12, 0)), 5), lamp(RED, beacon.clone().add(new THREE.Vector3(0, 0.12, 0)), 7)];
    this.colors = [RED, GREEN].map((q) => new THREE.Color(...q)); this.white = new THREE.Color(...FLASH);
  }
  /** unit: what one unit of picture brightness is worth in light; t: seconds */
  update(t, night, unit, on) {
    const k = unit * (0.4 + 0.6 * night), a = t % 1.25, flash = on.strobe && (a < 0.06 || (a > 0.16 && a < 0.22)) ? 1 : 0, b = on.bcn ? Math.max(0, Math.sin(t * 5.2)) ** 6 : 0, o = this.u.uOn.value;
    o[0] = o[1] = on.nav ? 7 * k : 0; o[2] = on.nav ? 5 * k : 0; o[3] = 14 * b * k; o[4] = o[5] = 70 * flash * k; o[6] = on.land ? 60 * k : 0; o[7] = on.taxi ? 30 * k : 0;
    const w = unit * night; for (const i of [0, 1]) { const l = this.wash[i]; l.color.copy(flash ? this.white : this.colors[i]); l.intensity = (flash ? 3 : on.nav ? 0.12 : 0) * w; } this.wash[2].intensity = 0.9 * b * w;
  }
}
