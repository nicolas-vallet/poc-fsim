// Runways, taxiways, painted marks and lights, laid on the levelled ground.
import * as THREE from 'three';
import { U, WORLD, VERT_HEAD } from './atmosphere.js';
import { toX, toZ, DEG, clamp } from '../geo.js';

const SURF_VERT = /* glsl */`
${VERT_HEAD}
attribute vec4 aKind; varying vec4 vK; varying vec2 vLoc; uniform float uPull;
void main(){ vK=aKind; vLoc=position.xz; gl_Position=place(modelViewMatrix*vec4(position,1.),uPull); }`;
// aKind: x along the runway from the near end (m), y across (m), z length, w half width ; negative w: taxiway or apron
const SURF_FRAG = /* glsl */`
${WORLD}
varying vec3 vRel; varying vec4 vK; varying vec2 vLoc; uniform sampler2D uNoise,uRock;
void main(){
  float D=length(vRel); vec4 a=texture(uNoise,vLoc/6.),b=texture(uNoise,vLoc/90.),c=texture(uNoise,vLoc/1.1);
  vec3 alb=vK.w<0.?vec3(.21,.205,.19):vec3(.105,.103,.10); alb*=.82+.3*b.b+.35*(a.r-.5)*exp(-D/200.)+.5*(c.r-.5)*exp(-D/25.);
  vec4 rk=texture(uRock,vLoc/16.),rl=texture(uRock,vLoc/3.); float near=exp(-D/60.);
  alb*=1.+(rl.b-.5)*.45*exp(-D/35.); alb=mix(alb,vec3(.035),smoothstep(.40,.30,rk.a)*.55*exp(-D/180.));                                // sealed cracks
  { vec2 i=floor(vLoc/vec2(37.,23.)); float h=fract(sin(dot(i,vec2(12.9,78.2)))*43758.5); alb*=1.+(step(.86,h)*-.22+step(h,.10)*.13)*exp(-D/900.); }   // patches of newer surface
  if(vK.w>0.){
    float e=min(vK.x,vK.z-vK.x),y=abs(vK.y);
    float tyre=exp(-pow((e-420.)/230.,2.))*(.5*exp(-pow((y-3.2)/2.4,2.))+.22*exp(-pow(y/6.,2.)))*(.7+.6*b.g);           // rubber in the touchdown zones
    alb*=1.-clamp(tyre,0.,.7); alb*=1.-.22*smoothstep(vK.w-6.,vK.w,y); alb=mix(alb,vec3(.17,.14,.10),smoothstep(vK.w-1.4*b.g-.1,vK.w+.1,y)*.7);
    alb*=1.-.3*smoothstep(.06,.0,abs(fract(vK.y/7.5+.5)-.5)*7.5)*exp(-D/120.);                                             // joints
  } else { vec2 q=abs(fract(vLoc/7.)-.5)*7.; alb*=1.-.25*step(3.46,max(q.x,q.y))*exp(-D/150.); }
  float sun=cloudShadow(vRel)*planeShadow(vRel)*castShadow(vRel,vec3(0.,1.,0.)); float pool=uWet*smoothstep(.52,.66,b.b*.5+rk.b*.5); alb*=1.-.5*uWet; vec3 n=normalize(vec3((c.r-.5)*.25*exp(-D/20.)+(rl.r-.5)*.5*near,1.,(c.g-.5)*.25*exp(-D/20.)+(rl.g-.5)*.5*near));
  vec3 L=shade(alb,n,1.,sun,vRel);
  vec3 v=vRel/D,r=reflect(v,vec3(0.,1.,0.)); float F=pow(1.-max(-v.y,0.),5.); L+=hazeAt(normalize(r+vec3((rl.r-.5)*.1,0.,(rl.g-.5)*.1)*(1.-pool)))*(F*(.10+.55*uWet)+pool*(.03+F*.35))+uSunCol*sun*pow(max(dot(r,uSunDir),0.),24.)*F*.35;
  gl_FragColor=vec4(aerial(L,vRel),D*.001);
}`;
const PAINT_FRAG = /* glsl */`
${WORLD}
varying vec3 vRel; varying vec4 vK; varying vec2 vLoc; uniform sampler2D uNoise;
void main(){
  float D=length(vRel),w=texture(uNoise,vLoc/3.).r*.6+texture(uNoise,vLoc/40.).b*.4; vec3 alb=vK.rgb*(.72+.4*w); alb=mix(alb,vec3(.12),smoothstep(.62,.9,w)*.55);
  gl_FragColor=vec4(aerial(shade(alb,vec3(0.,1.,0.),1.,cloudShadow(vRel)*planeShadow(vRel)*castShadow(vRel,vec3(0.,1.,0.)),vRel),vRel),D*.001);
}`;
const LAMP_VERT = /* glsl */`
${VERT_HEAD}
attribute vec4 aCol; attribute vec3 aDir; varying vec4 vC; uniform float uPx;
void main(){
  vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=place(mv,.003); float d=length(vRel); vec3 to=-vRel/max(d,1.);
  float f=dot(aDir,aDir)<.1?1.:.04+.96*smoothstep(.0,.5,dot(aDir,to));
  float real=aCol.a*uPx/d,s=clamp(real,1.7,64.); gl_PointSize=s; vC=vec4(aCol.rgb,f*clamp(real*real/(s*s),.0,1.)*(1.+d*.006));
}`;
const LAMP_FRAG = /* glsl */`
${WORLD}
varying vec3 vRel; varying vec4 vC; uniform float uLamp;
void main(){ vec2 p=gl_PointCoord*2.-1.; float r=dot(p,p),g=exp(-r*3.5)*smoothstep(1.,.6,r); vec3 T=extinction(uCamAlt,normalize(vRel).y,length(vRel)); gl_FragColor=vec4(vC.rgb*T*g*vC.a*uLamp,0.); }`;

// strokes of the painted figures, in a 3 × 9 m box
const FIG = { 0: [[0, 0, .9, 9], [2.1, 0, .9, 9], [0, 0, 3, 1.2], [0, 7.8, 3, 1.2]], 1: [[1.05, 0, .9, 9]], 2: [[0, 0, 3, 1.2], [0, 0, .9, 5], [0, 3.9, 3, 1.2], [2.1, 3.9, .9, 5.1], [0, 7.8, 3, 1.2]], 3: [[2.1, 0, .9, 9], [0, 0, 3, 1.2], [.6, 3.9, 2.4, 1.2], [0, 7.8, 3, 1.2]], 4: [[2.1, 0, .9, 9], [0, 3.2, 3, 1.2], [0, 3.2, .9, 5.8]], 5: [[0, 0, 3, 1.2], [2.1, 0, .9, 5], [0, 3.9, 3, 1.2], [0, 3.9, .9, 5.1], [0, 7.8, 3, 1.2]], 6: [[0, 0, .9, 9], [2.1, 0, .9, 5], [0, 0, 3, 1.2], [0, 3.9, 3, 1.2], [0, 7.8, 3, 1.2]], 7: [[2.1, 0, .9, 9], [0, 7.8, 3, 1.2]], 8: [[0, 0, .9, 9], [2.1, 0, .9, 9], [0, 0, 3, 1.2], [0, 3.9, 3, 1.2], [0, 7.8, 3, 1.2]], 9: [[2.1, 0, .9, 9], [0, 4, .9, 5], [0, 0, 3, 1.2], [0, 3.9, 3, 1.2], [0, 7.8, 3, 1.2]] };

export class Airports {
  constructor(catalog, noise, rock) {
    this.cat = catalog; this.group = new THREE.Group(); this.lampU = { ...U, uPx: { value: 600 }, uLamp: { value: 1 } }; this.papis = [];
    const n = { value: noise }, rk = { value: rock };
    this.surf = new THREE.ShaderMaterial({ vertexShader: SURF_VERT, fragmentShader: SURF_FRAG, uniforms: { ...U, uNoise: n, uRock: rk, uPull: { value: 0.0015 } }, toneMapped: false });
    this.paint = new THREE.ShaderMaterial({ vertexShader: SURF_VERT, fragmentShader: PAINT_FRAG, uniforms: { ...U, uNoise: n, uPull: { value: 0.003 } }, toneMapped: false });
    this.lamp = new THREE.ShaderMaterial({ vertexShader: LAMP_VERT, fragmentShader: LAMP_FRAG, uniforms: this.lampU, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    for (const ap of catalog.airports) this.build(ap);
  }
  build(ap) {
    const ox = toX(ap.runways[0].a.lon), oz = toZ(ap.runways[0].a.lat), oy = this.cat.height(ox, oz);
    const bin = () => ({ p: [], k: [], i: [] }), surf = bin(), top = bin(), paint = bin(), L = { p: [], c: [], d: [] };
    const put = (b, x, z, lift, k) => { b.p.push(x - ox, this.cat.height(x, z) + lift - oy, z - oz); b.k.push(...k); return b.p.length / 3 - 1; };
    // a strip laid on the ground, cut into pieces short enough to follow it
    const strip = (b, x, z, ux, uz, s0, s1, t0, t1, lift, kind, cut = 10) => {
      const n = Math.max(1, Math.ceil((s1 - s0) / cut)), m = Math.max(1, Math.ceil((t1 - t0) / 12)), base = b.p.length / 3;
      for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const s = s0 + (s1 - s0) * i / n, t = t0 + (t1 - t0) * j / m; put(b, x + ux * s - uz * t, z + uz * s + ux * t, lift, kind(s, t)); }
      for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = base + i * (m + 1) + j, c = a + m + 1; b.i.push(a, c, a + 1, a + 1, c, c + 1); }
    };
    const light = (x, z, up, col, size, dir = [0, 0, 0]) => { L.p.push(x - ox, this.cat.height(x, z) + up - oy, z - oz); L.c.push(...col, size); L.d.push(...dir); };
    const W = [0.62, 0.62, 0.6, 1], Y = [0.55, 0.36, 0.04, 1], white = [1, 0.86, 0.62], green = [0.1, 1, 0.35], red = [1, 0.06, 0.03], blue = [0.12, 0.25, 1];
    for (const poly of ap.paving ?? []) {      // surveyed outlines: cut into triangles, then until no side is longer than 16 m, to follow the ground
      const rings = poly.map((r) => r.map(([a, b]) => new THREE.Vector2(toX(a), toZ(b)))), all = rings.flat(), at = all.map((v) => put(surf, v.x, v.y, 0.03, [0, 0, 0, -1])), mid = new Map();
      const half = (a, b) => { const k = Math.min(a, b) * 1e6 + Math.max(a, b); if (!mid.has(k)) { const A = all[a], B = all[b]; all.push(new THREE.Vector2((A.x + B.x) / 2, (A.y + B.y) / 2)); at.push(put(surf, all.at(-1).x, all.at(-1).y, 0.03, [0, 0, 0, -1])); mid.set(k, all.length - 1); } return mid.get(k); };
      const todo = THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1));
      while (todo.length) {
        const [a, b, c] = todo.pop(), l = [[a, b, c], [b, c, a], [c, a, b]].map(([p, q, r]) => [all[p].distanceTo(all[q]), p, q, r]).sort((p, q) => q[0] - p[0])[0];
        if (l[0] > 16) { const m = half(l[1], l[2]); todo.push([l[1], m, l[3]], [m, l[2], l[3]]); } else surf.i.push(at[a], at[b], at[c]);
      }
      if (ap.runways.some((r) => r.lights)) for (const r of rings) r.forEach((p, i) => {      // blue along the edges, away from the runway
        const q = r[(i + 1) % r.length], l = p.distanceTo(q); for (let s = Math.min(20, l / 2); s < l; s += 45) { const x = p.x + (q.x - p.x) * s / l, z = p.y + (q.y - p.y) * s / l; if (l > 12 && ap.runways.every((w) => Math.abs((z - w.z) * w.ux - (x - w.x) * w.uz) > w.width / 2 + 12)) light(x, z, 0.4, blue, 0.30); }
      });
    }
    for (const t of ap.taxi ?? []) for (let i = 0; i + 1 < t.pts.length; i++) {
      const x = toX(t.pts[i][0]), z = toZ(t.pts[i][1]), X = toX(t.pts[i + 1][0]), Z = toZ(t.pts[i + 1][1]), l = Math.hypot(X - x, Z - z), ux = (X - x) / l, uz = (Z - z) / l;
      if (!ap.paving) strip(surf, x, z, ux, uz, -t.w / 2, l + t.w / 2, -t.w / 2, t.w / 2, 0.03, () => [0, 0, 0, -1]); strip(paint, x, z, ux, uz, 0, l, -0.15, 0.15, 0.06, () => Y);
      if (!ap.paving) for (let s = 0; s < l; s += 45) for (const q of [-1, 1]) light(x + ux * s - uz * q * (t.w / 2 + 2), z + uz * s + ux * q * (t.w / 2 + 2), 0.4, blue, 0.30);
    }
    for (const a of ap.aprons ?? []) { const t = a.hdg * DEG, ux = Math.sin(t), uz = -Math.cos(t); strip(surf, a.x, a.z, ux, uz, -a.d / 2, a.d / 2, -a.w / 2, a.w / 2, 0.035, () => [0, 0, 0, -1]); for (let k = -4; k <= 4; k++) light(a.x - uz * k * 24 + ux * a.d / 2, a.z + ux * k * 24 + uz * a.d / 2, 14, [1, 0.72, 0.4], 1.1); }
    ap.runways.forEach((r, ri) => {
      const { x, z, ux, uz, len, width } = r, h = width / 2, main = ri === ap.runways.length - 1, b = main ? top : surf;
      strip(b, x, z, ux, uz, 0, len, -h, h, 0.05, (s, t) => [s, t, len, h], 20);
      const P = (s0, s1, t0, t1) => strip(paint, x, z, ux, uz, s0, s1, t0, t1, 0.07, () => W);
      for (let s = 75; s < len - 75; s += 50) P(s, Math.min(s + 30, len - 75), -0.3, 0.3);
      if (width >= 30) { P(0, len, -h + 0.9, -h + 1.8); P(0, len, h - 1.8, h - 0.9); }
      for (const [end, far] of [[r.a, false], [r.b, true]]) {
        // local axes seen by a pilot landing on this end
        const ex = far ? x + ux * len : x, ez = far ? z + uz * len : z, vx = far ? -ux : ux, vz = far ? -uz : uz;
        const Q = (s0, s1, t0, t1) => strip(paint, ex, ez, vx, vz, s0, s1, t0, t1, 0.07, () => W), n = width >= 45 ? 6 : width >= 30 ? 4 : 3;
        for (let k = 0; k < n; k++) for (const q of [-1, 1]) { const t = 1.8 + k * (h - 4) / n; q > 0 ? Q(6, 36, t, t + 1.8) : Q(6, 36, -t - 1.8, -t); }
        let t = -(end.name.length * 3 + 1.6) / 2; for (const c of end.name) { for (const [a, b0, w, d] of FIG[c] ?? []) Q(48 + b0, 48 + b0 + d, t + a, t + a + w); t += 4.6; }
        if (width >= 30) { const w = width >= 45 ? 9 : 6, m = width >= 45 ? 9 : 6; Q(400, 445, m, m + w); Q(400, 445, -m - w, -m); if (main && len > 2500) for (const s of [150, 300, 600, 750]) for (const q of [-1, 1]) for (let k = 0; k < (s < 200 ? 3 : s < 400 ? 2 : s < 700 ? 2 : 1); k++) { const a = m + k * 3; q > 0 ? Q(s, s + 22.5, a, a + 1.8) : Q(s, s + 22.5, -a - 1.8, -a); } }
        if (r.lights) {
          const back = [-vx, 0.1, -vz], fwd = [vx, 0.1, vz], at = (s, u) => [ex + vx * s - vz * u, ez + vz * s + vx * u];
          for (let u = -h; u <= h + 0.1; u += width / 10) { light(...at(-1, u), 0.35, green, 0.42, back); light(...at(-2, u), 0.35, red, 0.42, fwd); }
          if (main) for (let s = 60; s <= 420; s += 60) for (let u = -1; u <= 1; u++) light(...at(-s, u * 1.5), 0.5, white, 0.55, back);
          if (r.papi) for (let k = 0; k < 4; k++) { const [px, pz] = at(310, -(h + 15 + k * 9)); this.papis.push({ ap, at: L.p.length / 3, x: px, z: pz, y: this.cat.height(px, pz), dir: [vx, vz], limit: (end.glide ?? 3) + [0.5, 0.17, -0.17, -0.5][k], L }); light(px, pz, 0.6, white, 1.15, back); }
        }
      }
      if (r.lights) for (let s = 0; s <= len; s += 60) for (const q of [-1, 1]) light(x + ux * s - uz * q * (h + 1.5), z + uz * s + ux * q * (h + 1.5), 0.45, s > len - 600 ? [1, 0.62, 0.2] : white, 0.42);
    });
    const mesh = (b, mat, order) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3)); g.setAttribute('aKind', new THREE.Float32BufferAttribute(b.k, 4)); g.setIndex(b.i); const m = new THREE.Mesh(g, mat); m.position.set(ox, oy, oz); m.renderOrder = order; mat.side = THREE.DoubleSide; this.group.add(m); };
    if (surf.i.length) mesh(surf, this.surf, 1);
    if (top.i.length) mesh(top, this.top ??= Object.assign(this.surf.clone(), { uniforms: { ...this.surf.uniforms, uPull: { value: 0.002 } } }), 2);
    mesh(paint, this.paint, 3);
    if (L.p.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(L.p, 3)); g.setAttribute('aCol', new THREE.Float32BufferAttribute(L.c, 4)); g.setAttribute('aDir', new THREE.Float32BufferAttribute(L.d, 3));
      const m = new THREE.Points(g, this.lamp); m.position.set(ox, oy, oz); m.renderOrder = 8; this.group.add(m); L.geo = g;
    }
    this.sock(ap);
  }
  sock(ap) {        // windsock, abeam the main runway's first threshold
    const r = ap.runways[ap.runways.length - 1], s = 330, off = r.width / 2 + 55, x = r.x + r.ux * s + r.uz * off, z = r.z + r.uz * s - r.ux * off, y = this.cat.height(x, z);
    const mk = (pts, cols) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setAttribute('aKind', new THREE.Float32BufferAttribute(cols, 4)); return new THREE.Mesh(g, this.paint); };
    const tube = (r0, r1, l0, l1, col) => { const p = [], c = []; for (let i = 0; i < 12; i++) { const a = i / 12 * 6.2832, b = (i + 1) / 12 * 6.2832, q = [[l0, r0, a], [l0, r0, b], [l1, r1, a], [l1, r1, a], [l0, r0, b], [l1, r1, b]]; for (const [l, k, t] of q) { p.push(l, Math.cos(t) * k, Math.sin(t) * k); c.push(...col, 1); } } return [p, c]; };
    const g = new THREE.Group(); g.position.set(x, y, z); const cloth = new THREE.Group(); cloth.position.y = 6.2; let P = [], C = [];
    for (let i = 0; i < 5; i++) { const [p, c] = tube(0.45 - i * 0.05, 0.4 - i * 0.05, i * 0.72, (i + 1) * 0.72, i & 1 ? [0.6, 0.6, 0.58] : [0.62, 0.13, 0.02]); P.push(...p); C.push(...c); }
    cloth.add(mk(P, C)); const [pp, pc] = tube(0.07, 0.06, 0, 6.3, [0.5, 0.5, 0.5]), pole = mk(pp, pc); pole.rotation.z = Math.PI / 2; g.add(pole, cloth); this.group.add(g); (this.socks ??= []).push(cloth);
  }
  dispose() { this.group.traverse((m) => m.geometry?.dispose()); for (const m of [this.surf, this.paint, this.lamp, this.top]) m?.dispose(); }
  update(cam, wind, time, level, px) {
    this.lampU.uPx.value = px; this.lampU.uLamp.value = level;
    const sp = Math.hypot(wind.e, wind.n), a = Math.atan2(wind.n, wind.e);      // the sock points where the air goes
    for (const c of this.socks) { c.rotation.set(0, a + Math.sin(time * 1.7) * 0.06 * Math.min(1, sp / 3), -(1 - clamp(sp / 7.7, 0, 1)) * 1.35 + Math.sin(time * 5.1) * 0.03, 'YZX'); }
    for (const p of this.papis) {
      const dx = cam.x - p.x, dz = cam.z - p.z, d = Math.hypot(dx, dz), e = Math.atan2(cam.y - p.y, d) / DEG, w = clamp((e - p.limit) / 0.05 + 0.5, 0, 1), c = p.L.c, k = p.at * 4;
      if (d < 20000 && p.w !== w) { p.w = w; const att = p.L.geo.attributes.aCol; att.setXYZ(p.at, 1, 0.05 + 0.85 * w, 0.02 + 0.68 * w); att.needsUpdate = true; }
    }
  }
}
