// Blades of grass around the eye, near the ground. They live on a square that repeats and follows the
// camera; a small map, filled from the same ground as everything else, tells where they stand.
import * as THREE from 'three';
import { U, WORLD, VERT_HEAD } from './atmosphere.js';
import { hash, toX, toZ, clamp } from '../geo.js';

const SIDE = 96, N = 48, MAP = SIDE * 1.5;      // metres, samples, metres
const VERT = /* glsl */`
${VERT_HEAD}
attribute vec4 aSeed; uniform sampler2D uGround,uTint; uniform vec3 uEye; uniform vec2 uMapAt,uWindV; uniform float uTime,uPx; varying vec3 vCol,vNor; varying float vT;
void main(){
  vec2 p=(fract(aSeed.xy-uEye.xz/${SIDE}.)-.5)*${SIDE}.; vec2 m=(p+uEye.xz-uMapAt)/${MAP.toFixed(1)}+.5; vec2 g=texture(uGround,m).rg; float d=length(p);
  float keep=g.g*smoothstep(${SIDE / 2}.,${SIDE / 2 - 12}.,d)*step(aSeed.z*.9,1.1-d/${SIDE / 2}.*.35); float h=(.10+.24*aSeed.w*aSeed.w)*keep;
  float a=aSeed.z*40.+position.z*2.4,t=position.y,w=max(.006,d*uPx*.9)*(1.-t*t)*(.6+aSeed.w); vec2 dir=vec2(cos(a),sin(a));
  float gust=sin(uTime*2.1+(p.x+uEye.x)*.25+(p.y+uEye.z)*.18)*.5+.5; vec2 bend=(vec2(-dir.y,dir.x)*(.35+.5*aSeed.z)*h+uWindV*(.25+gust)*h*.10)*t*t;
  vec2 foot=vec2(cos(position.z*2.1+aSeed.z*30.),sin(position.z*2.1+aSeed.z*30.))*.09; vec3 rel=vec3(p.x+foot.x+dir.x*position.x*w+bend.x,g.r-uEye.y+h*t-.01,p.y+foot.y+dir.y*position.x*w+bend.y);
  vT=t; vNor=normalize(vec3(-dir.y*.5,1.,dir.x*.5)); vec3 c=texture(uTint,m).rgb; vCol=mix(c,mix(vec3(.19,.155,.08),vec3(.055,.085,.022),step(aSeed.z,.62)),.5)*(.75+.5*aSeed.w);
  gl_Position=h<.02?vec4(2.,2.,2.,1.):place(vec4(mat3(viewMatrix)*rel,1.),0.);
}`;
const FRAG = /* glsl */`
${WORLD}
varying vec3 vRel,vCol,vNor; varying float vT;
void main(){ float sun=cloudShadow(vRel)*castShadow(vRel,vec3(0.,1.,0.)); vec3 v=normalize(vRel),L=shade(vCol*(.45+.75*vT),normalize(vNor),.5+.5*vT,sun*(.4+.6*vT),vRel);
  L+=vCol*vec3(1.2,1.15,.5)*.3183*uSunCol*sun*pow(max(dot(v,uSunDir),0.),3.)*.7*vT; gl_FragColor=vec4(aerial(L,vRel),length(vRel)*.001); }`;

export class Grass {
  constructor(catalog) {
    this.cat = catalog; const g = this.geo = new THREE.InstancedBufferGeometry(), pos = [], idx = [];
    for (let b = 0; b < 5; b++) { const o = pos.length / 3; for (let i = 0; i <= 2; i++) for (const s of [-1, 1]) pos.push(s, i / 2, b); for (let i = 0; i < 2; i++) { const a = o + i * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); } }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); const M = 36000, s = new Float32Array(M * 4); for (let i = 0; i < M * 4; i++) s[i] = hash(i, 5, 401); g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(s, 4)); g.instanceCount = 0;
    const T = (data, type) => { const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, type); t.minFilter = t.magFilter = THREE.LinearFilter; return t; };
    this.h = new Float32Array(N * N * 4); this.c = new Uint8Array(N * N * 4); this.half = new Uint16Array(N * N * 4); this.ht = T(this.half, THREE.HalfFloatType); this.ct = T(this.c, THREE.UnsignedByteType);
    this.u = { ...U, uGround: { value: this.ht }, uTint: { value: this.ct }, uEye: { value: new THREE.Vector3() }, uMapAt: { value: new THREE.Vector2(1e9, 0) }, uWindV: { value: new THREE.Vector2() }, uPx: { value: 0.001 } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.u, side: THREE.DoubleSide, toneMapped: false })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 4; this.mesh.visible = false;
    this.at = new THREE.Vector3(1e9, 0, 0); this.hard = [];
    for (const ap of catalog.airports) { for (const r of ap.runways) this.hard.push([r.x, r.z, r.ux, r.uz, 0, r.len, r.width / 2 + 1]); for (const a of ap.aprons ?? []) { const t = a.hdg * Math.PI / 180; this.hard.push([a.x, a.z, Math.sin(t), -Math.cos(t), -a.d / 2, a.d / 2, a.w / 2 + 1]); }
      for (const t of ap.taxi ?? []) for (let i = 0; i + 1 < t.pts.length; i++) { const x = toX(t.pts[i][0]), z = toZ(t.pts[i][1]), X = toX(t.pts[i + 1][0]), Z = toZ(t.pts[i + 1][1]), l = Math.hypot(X - x, Z - z); this.hard.push([x, z, (X - x) / l, (Z - z) / l, -t.w / 2, l + t.w / 2, t.w / 2 + 1]); } }
  }
  dispose() { this.geo.dispose(); this.mesh.material.dispose(); this.ht.dispose(); this.ct.dispose(); }
  count(n) { this.geo.instanceCount = n; }
  paved(x, z, near) { let m = 9; for (const [a, b, ux, uz, s0, s1, w] of near) { const dx = x - a, dz = z - b, s = dx * ux + dz * uz, t = Math.abs(dz * ux - dx * uz); m = Math.min(m, Math.hypot(Math.max(0, s0 - s, s - s1), Math.max(0, t - w))); if (!m) break; } return clamp(m / 2.5 - 0.2, 0, 1); }
  update(cam, agl, w, px) {
    const on = this.mesh.visible = this.geo.instanceCount > 0 && agl < 45; if (!on) return;
    if (Math.hypot(cam.x - this.at.x, cam.z - this.at.z) > 12) {
      const c = this.cat, st = MAP / N, x0 = Math.round(cam.x / st) * st, z0 = Math.round(cam.z / st) * st, pads = c.padsIn(x0 - MAP, z0 - MAP, x0 + MAP, z0 + MAP), near = this.hard.filter((h) => Math.abs(h[0] + h[2] * (h[4] + h[5]) / 2 - x0) < (h[5] - h[4]) / 2 + MAP + h[6] && Math.abs(h[1] + h[3] * (h[4] + h[5]) / 2 - z0) < (h[5] - h[4]) / 2 + MAP + h[6]), col = [0, 0, 0], F = THREE.DataUtils.toHalfFloat; this.at.set(x0, c.height(x0, z0), z0);
      for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k += 4) {
        const x = x0 + ((i + 0.5) / N - 0.5) * MAP, z = z0 + ((j + 0.5) / N - 0.5) * MAP, v = c.coverAt(x, z), open = v === 3 || v === 4 || v === 9 ? 1 : v === 1 || v === 2 || v === 5 ? 0.45 : 0.06; c.colorAt(x, z, col); const snow = Math.min(col[0], col[2]) > 0.6 || c.occupied(x, z) || this.at.y > U.uSnow.value.x + 100 ? 0 : 1;
        this.half[k] = F(c.height(x, z, undefined, pads) - this.at.y); this.half[k + 1] = F(open * snow * this.paved(x, z, near)); for (let q = 0; q < 3; q++) this.c[k + q] = Math.min(255, col[q] * 0.3558 * 255);
      }
      this.ht.needsUpdate = this.ct.needsUpdate = true; this.u.uMapAt.value.set(0, 0);
    }
    // positions stay small numbers: everything is counted from the middle of the map
    const e = this.u.uEye.value, f = (v) => ((v % SIDE) + SIDE) % SIDE; this.u.uMapAt.value.set(this.at.x - cam.x + f(cam.x), this.at.z - cam.z + f(cam.z)); e.set(f(cam.x), cam.y - this.at.y, f(cam.z));
    const a = w.windDir * Math.PI / 180, k = Math.min(w.windKt, 25) * 0.2; this.u.uWindV.value.set(-Math.sin(a) * k, Math.cos(a) * k); this.u.uPx.value = 1 / px;
  }
}
