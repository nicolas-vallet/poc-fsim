// The real night sky: the stars seen with the naked eye, each a soft dot a little wider than a pixel,
// so that it neither flickers nor vanishes whatever the size of the picture.
import * as THREE from 'three';
import packed from './star-data.js';
import { U } from './atmosphere.js';

const VERT = /* glsl */`
attribute vec2 aStar; uniform mat3 uStars; uniform float uH,uGain,uCamAlt,uBM,uNight,uTime; varying vec3 vC; varying float vK;
void main(){
  vec3 d=position*uStars; gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*d*1000.,1.);
  float m=aStar.x,b=aStar.y,air=1./(max(d.y,0.)+.05*exp(-max(d.y,0.)*11.)+.01),l=pow(10.,-.23*m);
  vec3 T=exp(-(vec3(.05,.11,.25)*exp(-uCamAlt/8000.)+uBM*1500.*exp(-uCamAlt/1500.))*min(air,40.));
  float dusk=smoothstep(0.,1.,uNight*7.-max(m,0.)),tw=1.+.35*min(air*.12,1.)*sin(uTime*(9.+fract(m*77.)*7.)+position.x*900.);
  vec3 c=b<.4?mix(vec3(.68,.80,1.25),vec3(1.,1.,1.02),clamp((b+.3)/.7,0.,1.)):mix(vec3(1.,1.,1.02),vec3(1.25,.82,.50),clamp((b-.4)/1.3,0.,1.));
  float px=uH/900.,s=max(3.2,(2.6+2.2*min(l,2.2))*px); gl_PointSize=s; vK=s;
  vC=c*T*dusk*tw*l*uGain*min(1.,(2.6+2.2*min(l,2.2))*(2.6+2.2*min(l,2.2))*px*px/(s*s)+.35)*step(-.02,d.y);
}`;
const FRAG = /* glsl */`
varying vec3 vC; varying float vK;
void main(){ vec2 p=gl_PointCoord*2.-1.; float r=dot(p,p); gl_FragColor=vec4(vC*exp(-r*4.5)*smoothstep(1.,.5,r),0.); }`;

export class Stars {
  constructor(sky) {
    const s = atob(packed), n = s.length / 6, v = new DataView(Uint8Array.from(s, (c) => c.charCodeAt(0)).buffer), pos = new Float32Array(n * 3), star = new Float32Array(n * 2), R = Math.PI / 180;
    for (let i = 0; i < n; i++) { const ra = v.getUint16(i * 6, true) / 65535 * 360 * R, dec = v.getInt16(i * 6 + 2, true) / 32767 * 90 * R; pos.set([Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)], i * 3); star.set([v.getUint8(i * 6 + 4) / 30 - 2, v.getUint8(i * 6 + 5) / 100 - 0.4], i * 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aStar', new THREE.BufferAttribute(star, 2));
    this.u = { uStars: sky, uH: { value: 900 }, uGain: { value: 0.03 }, uCamAlt: U.uCamAlt, uBM: U.uBM, uNight: U.uNight, uTime: U.uTime };
    this.mesh = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -9;      // after the sky, before the land that hides them
  }
  /** h: height of the picture in pixels. City lights close the eye, but never to the point of an empty sky */
  update(h, exposure) { this.mesh.visible = U.uNight.value > 0.001; this.u.uH.value = h; this.u.uGain.value = 10 / Math.pow(exposure, 0.75) / Math.pow(70, 0.25); }
}
