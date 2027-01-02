// What stands on the surveyed aerodromes: signs at the holding points, aircraft parked on the stands.
// Both are generic drawings of ours: no real airline is shown.
import * as THREE from 'three';
import { U, WORLD, VERT_HEAD } from './atmosphere.js';
import { CAST } from './shadows.js';
import { toX, toZ, DEG, hash, clamp } from '../geo.js';

const SIGN_VERT = `${VERT_HEAD} varying vec2 vU; void main(){ vU=uv; gl_Position=place(modelViewMatrix*vec4(position,1.),0.); }`;
const SIGN_FRAG = /* glsl */`
${WORLD}
varying vec3 vRel; varying vec2 vU; uniform sampler2D uText;
void main(){ vec3 a=vU.x<0.?vec3(.05):texture(uText,vU).rgb; a*=a; if(vU.x>=0.)a*=1.3; vec3 n=normalize(cross(dFdx(vRel),dFdy(vRel))); gl_FragColor=vec4(aerial(shade(a*.8,n,1.,cloudShadow(vRel),vRel)+(vU.x<0.?0.:1.)*a*uNight*.05,vRel),length(vRel)*.001); }`;

/** Boards drawn side by side on one picture: [[text, 'place' | 'stop'], ...] for each sign */
function board(signs) {
  const H = 64, per = 2, c = document.createElement('canvas'); c.width = 1024; c.height = H * Math.ceil(signs.length / per); const q = c.getContext('2d'); q.font = '700 50px B612,"DejaVu Sans",sans-serif'; q.textAlign = 'center'; q.textBaseline = 'middle';
  const at = signs.map((s, i) => { let x = (i % per) * 512; const x0 = x, y = (i / per | 0) * H; for (const [t, kind] of s) { const w = Math.min(330, q.measureText(t).width + 34); q.fillStyle = kind === 'stop' ? '#c4121c' : '#0b0b0b'; q.fillRect(x, y, w, H); q.fillStyle = kind === 'stop' ? '#fff' : '#ffd21a'; q.fillText(t, x + w / 2, y + H / 2 + 3, w - 16); if (kind !== 'stop') { q.strokeStyle = '#ffd21a'; q.lineWidth = 4; q.strokeRect(x + 5, y + 5, w - 10, H - 10); } x += w; } return [x0, y, x - x0]; });
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.colorSpace = THREE.NoColorSpace; return { t, at, W: c.width, H: c.height, h: H };
}

const JET_VERT = /* glsl */`
${VERT_HEAD}
attribute vec4 aPos; attribute vec4 aLook; attribute float aPart; varying vec3 vN,vP; varying vec3 vTail; varying float vPart;
vec3 turn(vec3 q){ float c=cos(aPos.w),s=sin(aPos.w); return vec3(q.x*c-q.z*s,q.y,q.x*s+q.z*c); }
void main(){ vP=position; vPart=aPart; vTail=aLook.rgb; vN=turn(normal); gl_Position=place(modelViewMatrix*vec4(turn(position*aLook.w)+aPos.xyz,1.),0.); }`;
const JET_CAST = `attribute vec4 aPos,aLook; void main(){ vec3 q=position*aLook.w; float c=cos(aPos.w),s=sin(aPos.w); gl_Position=projectionMatrix*modelViewMatrix*vec4(vec3(q.x*c-q.z*s,q.y,q.x*s+q.z*c)+aPos.xyz,1.); }`;
// aPart: 0 fuselage, 1 wings and tailplane, 2 fin, 3 engines, 4 wheels
const JET_FRAG = /* glsl */`
${WORLD}
varying vec3 vRel,vN,vP,vTail; varying float vPart;
void main(){
  vec3 n=normalize(vN),v=normalize(vRel),a=vec3(.78); float D=length(vRel),gloss=1.;
  if(vPart>.5&&vPart<2.5){ vec3 f=normalize(cross(dFdx(vRel),dFdy(vRel))); n=dot(f,v)>0.?-f:f; }
  if(vPart<.5){ float px=max(fwidth(vP.z),.01); float win=smoothstep(.30,.24,abs(fract(vP.z/1.05)-.5))*smoothstep(.20,.14,abs(vP.y-4.15))*step(5.5,vP.z)*step(vP.z,31.); a=mix(a,vec3(.04,.05,.06),mix(win,win>0.?.4:0.,smoothstep(.2,.8,px)));
    if(vP.z<3.4&&vP.z>1.5&&vP.y>4.05&&vP.y<4.85)a=vec3(.03,.035,.04); a=mix(a,vec3(.34,.35,.37),smoothstep(2.75,2.6,vP.y)); a=mix(a,vTail,smoothstep(30.5,32.5,vP.z+vP.y*.5)); }
  else if(vPart<1.5)a=vec3(.42,.43,.45); else if(vPart<2.5)a=vTail; else if(vPart<3.5)a=mix(vTail,vec3(.5),.55); else { a=vec3(.03); gloss=0.; }
  float sun=cloudShadow(vRel)*castShadow(vRel+n*.25,n); vec3 L=shade(a,n,.75+.25*n.y,sun,vRel),r=reflect(v,n); r.y=abs(r.y); float F=.04+.6*pow(1.-max(dot(-v,n),0.),5.);
  L+=gloss*(skyAt(r)*F*.7+uSunCol*sun*pow(max(dot(r,uSunDir),0.),220.)*F*12.); gl_FragColor=vec4(aerial(L,vRel),D*.001);
}`;

/** An airliner of the size of ours (nose at z = 0, tail behind, metres), or a business jet: engines at the back */
function jet(small) {
  const P = [], N = [], K = [], I = [], tri = (k, rows, closed = true) => {      // a skin through rings of points, smooth
    const b = P.length / 3, m = rows[0].length, V = rows.map((r) => r.map((p) => new THREE.Vector3(...p))); rows.forEach((r, i) => r.forEach((p, j) => {
      const A = V[Math.max(0, i - 1)][j], B = V[Math.min(rows.length - 1, i + 1)][j], C = V[i][closed ? (j + m - 1) % m : Math.max(0, j - 1)], E = V[i][closed ? (j + 1) % m : Math.min(m - 1, j + 1)], n = B.clone().sub(A).cross(E.clone().sub(C)); if (n.lengthSq() < 1e-9) n.set(0, 0, i ? 1 : -1); n.normalize(); P.push(...p); N.push(n.x, n.y, n.z); K.push(k); }));
    for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j < (closed ? m : m - 1); j++) { const a = b + i * m + j, c = b + i * m + (j + 1) % m; I.push(a, a + m, c, c, a + m, c + m); } };
  const ring = (z, r, y, n = 14, x = 0) => Array.from({ length: n }, (_, i) => { const a = i / n * 6.2832; return [x + Math.cos(a) * r, y + Math.sin(a) * r, z]; });
  tri(0, [[0, .05, 3.35], [.5, .75, 3.4], [1.4, 1.25, 3.55], [2.8, 1.75, 3.8], [5, 1.98, 3.95], [24, 1.98, 3.95], [28, 1.75, 4.15], [32, 1.15, 4.6], [35.5, .55, 5.0], [37.3, .18, 5.2]].map(([z, r, y]) => ring(z, r, y)));
  // a wing: front and back edges, from root to tip, folded round a thin section
  const wing = (k, s) => { for (const q of [-1, 1]) tri(k, s.map(([x, y, f, b, t]) => { const e = [[f, 0], [f + (b - f) * .3, t], [b, 0], [f + (b - f) * .35, -t * .7]].map(([z, u]) => [q * x, y + u, z]); return q > 0 ? e.reverse() : e; })); };
  wing(1, [[1.2, 3.0, 12.2, 20.2, .5], [6.2, 3.35, 15.1, 20.0, .3], [16.2, 4.1, 20.6, 22.3, .1], [17, 5.9, 22.2, 23.2, .06]]); if (small) wing(1, [[.1, 9.9, 33.6, 37, .12], [5.2, 10.1, 35.8, 37.6, .05]]); else wing(1, [[.5, 5.0, 31.4, 35.3, .2], [6.2, 5.6, 34.4, 36.2, .07]]);
  const fin = [[4.9, 28.6, 35.6, .22], [10.3 + (small ? 0 : 1.3), 33.4, 36.9, .09]].map(([y, f, b, t]) => [[0, y, f], [t, y, f + (b - f) * .35], [0, y, b], [-t, y, f + (b - f) * .35]]); tri(2, fin);
  for (const q of [-1, 1]) { const x = q * (small ? 3.1 : 5.75), y = small ? 4.9 : 2.15, z = small ? 26 : 10.9, r = small ? .95 : 1.22; tri(3, [[z + .9, .3], [z, r * .86], [z + .25, r], [z + 2.4, r * 1.02], [z + 4.2, r * .72], [z + 5, r * .4]].map(([a, b]) => ring(a, b, y, 12, x)));
    tri(4, [[17.2, .05], [17.2, .58], [18.3, .58], [18.3, .05]].map(([a, b]) => ring(0, b, 0, 10).map(([u, v]) => [q * 3.8 + (a - 17.75) * .8, .58 + v, 17.75 + u]))); tri(4, [[0, .16], [1, .14]].map(([a, b]) => ring(0, b, 0, 6).map(([u, v]) => [q * 3.6 + u, .6 + a * 2.5, 17.75 + v]))); }
  tri(4, [[-.3, .05], [-.3, .38], [.3, .38], [.3, .05]].map(([a, b]) => ring(0, b, 0, 10).map(([u, v]) => [a, .38 + v, 5 + u]))); tri(4, [[0, .1], [1, .1]].map(([a, b]) => ring(0, b, 0, 6).map(([u, v]) => [u, .4 + a * 1.9, 5 + v])));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aPart', new THREE.Float32BufferAttribute(K, 1)); g.setIndex(I); return g;
}
const TAILS = [[.02, .05, .22], [.35, .03, .04], [.55, .22, .02], [.03, .2, .25], [.04, .16, .07], [.5, .5, .5], [.12, .03, .2], [.55, .42, .03]];

/** Parked aircraft, as the survey of the stands has them: nose position, heading, room around; some stands stay free */
export const parked = (ap) => (ap.stands ?? []).map((q, i) => ({ x: toX(q.at[0]), z: toZ(q.at[1]), hdg: q.hdg, r: q.r, small: q.r < 13, free: !q.busy || hash(i, Math.round(q.at[0] * 1e5), 31) > 0.72, i })).filter((q) => !q.free);

export class Ramp {
  constructor(ap, cat, group) {
    this.trash = []; const o = ap.runways[0], ox = o.x, oz = o.z, oy = cat.height(ox, oz), put = (m) => { m.position.set(ox, oy, oz); group.add(m); return m; };
    if (ap.holds?.length) {
      // on the left of who comes to the runway, beyond the edge of the paving
      const S = board(ap.holds.map((h) => [...(h.name ? [[h.name, 'place']] : []), [h.rwy, 'stop']])), p = [], uv = [], idx = [];
      ap.holds.forEach((h, i) => {
        const t = h.hdg * DEG, ux = Math.sin(t), uz = -Math.cos(t), x = toX(h.at[0]), z = toZ(h.at[1]), [u0, v0, w] = S.at[i]; for (const q of [-1, 1]) {
          let d = 9; while (d < 34 && cat.paved(x - uz * q * d, z + ux * q * d)) d += 1.5; if (d >= 34) continue; const L = w / S.h * 1.3, c = q * (d + 2.5 + L / 2), cx = x - uz * c, cz = z + ux * c, y = cat.height(cx, cz) - oy, b = p.length / 3;
          for (const back of [0, 1]) for (const [a, e] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { const k = a * L / 2, f = back ? 0.3 : 0; p.push(cx - uz * k + ux * f - ox, y + 0.35 + e * 1.3, cz + ux * k + uz * f - oz); back ? uv.push(-1, 0) : uv.push((u0 + (a + 1) / 2 * w) / S.W, 1 - (v0 + (1 - e) * S.h) / S.H); }
          idx.push(b, b + 1, b + 2, b, b + 2, b + 3, b + 5, b + 4, b + 7, b + 5, b + 7, b + 6, b + 3, b + 2, b + 6, b + 3, b + 6, b + 7, b + 1, b + 5, b + 6, b + 1, b + 6, b + 2, b + 4, b, b + 3, b + 4, b + 3, b + 7);
        }
      });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
      const m = new THREE.ShaderMaterial({ vertexShader: SIGN_VERT, fragmentShader: SIGN_FRAG, uniforms: { ...U, uText: { value: S.t } }, side: THREE.DoubleSide, toneMapped: false }); put(new THREE.Mesh(g, m)); this.trash.push(m, S.t);
    }
    const here = parked(ap); for (const small of [false, true]) {
      const list = here.filter((q) => q.small === small); if (!list.length) continue; const base = jet(small), g = new THREE.InstancedBufferGeometry(), A = [], B = []; for (const k of ['position', 'normal', 'aPart']) g.setAttribute(k, base.attributes[k]); g.index = base.index;
      for (const q of list) { const s = clamp(q.r / 18, 0.34, 1.05), t = q.hdg * DEG, T = TAILS[hash(q.i, 7, Math.round(q.x)) * TAILS.length | 0]; A.push(q.x - ox, cat.height(q.x - Math.sin(t) * 15 * s, q.z + Math.cos(t) * 15 * s) - oy + 0.05, q.z - oz, t); B.push(...T, s); }
      g.setAttribute('aPos', new THREE.InstancedBufferAttribute(new Float32Array(A), 4)); g.setAttribute('aLook', new THREE.InstancedBufferAttribute(new Float32Array(B), 4)); g.instanceCount = list.length; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 4000);
      const m = new THREE.ShaderMaterial({ vertexShader: JET_VERT, fragmentShader: JET_FRAG, uniforms: U, side: THREE.DoubleSide, toneMapped: false }), c = new THREE.ShaderMaterial({ vertexShader: JET_CAST, fragmentShader: 'void main(){gl_FragColor=vec4(1.);}', side: THREE.DoubleSide }), mesh = put(new THREE.Mesh(g, m)), s = new THREE.Mesh(g, c); s.layers.set(CAST); mesh.add(s); this.trash.push(m, c);
    }
  }
  dispose() { for (const t of this.trash) t.dispose(); }
}
