// Traffic on the sea: ferries and cargo ships on lanes (region.json, « lanes »), small craft near the coasts.
// Nobody is stored: each place on the water is worked out from the clock, so that it is the same for everyone.
// Each hull has its wake, a Kelvin wedge of 19.5 degrees on either side, and its lights by night.
import * as THREE from 'three';
import { U, WORLD, VERT_HEAD } from './atmosphere.js';
import { S, SEA } from './sea.js';
import { clamp, hash, smooth, toX, toZ, KT, DEG, lerp } from '../geo.js';

// length, beam (m), usual speed (kt), longest wake drawn (s of travel)
export const KINDS = { sail: { L: 12, B: 3.8, kt: 5.5, wake: 45 }, yacht: { L: 17, B: 4.8, kt: 19, wake: 100 }, fish: { L: 13, B: 4.4, kt: 7, wake: 60 }, ferry: { L: 176, B: 28, kt: 21, wake: 190 }, cargo: { L: 205, B: 30, kt: 13.5, wake: 190 } };
const CELL = 2600, AROUND = 4, MAXN = { sail: 90, yacht: 90, fish: 60, ferry: 40, cargo: 40 }, WHITE = [1, 0.93, 0.78], RED = [1, 0.05, 0.02], GREEN = [0.05, 1, 0.35];

/** Ship on a lane: pts [[lon, lat], ...], there and back, keeping to starboard. Returns { x, z, hdg in radians } */
export function along(path, s) {
  const T = path.length, u = ((s % (2 * T)) + 2 * T) % (2 * T), back = u > T, d = back ? 2 * T - u : u, at = (q) => { q = clamp(q, 0, T); let i = 1; while (i < path.p.length - 1 && path.p[i].s < q) i++; const a = path.p[i - 1], b = path.p[i], t = (q - a.s) / (b.s - a.s); return [lerp(a.x, b.x, t), lerp(a.z, b.z, t)]; };
  const mix = (q) => { let x = 0, z = 0; for (const k of [-900, -450, 0, 450, 900]) { const p = at(q + k); x += p[0] / 5; z += p[1] / 5; } return [x, z]; }, p = mix(d), a = mix(d - 60), b = mix(d + 60), k = back ? -1 : 1, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = k * (b[0] - a[0]) / l, uz = k * (b[1] - a[1]) / l, side = 350 * smooth(0, 9000, Math.min(d, T - d));
  return { x: p[0] - uz * side, z: p[1] + ux * side, hdg: Math.atan2(ux, -uz) };
}
export function lane(pts) { const p = pts.map(([lon, lat]) => ({ x: toX(lon), z: toZ(lat), s: 0 })); for (let i = 1; i < p.length; i++) p[i].s = p[i - 1].s + Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z); return { p, length: p.at(-1).s }; }

/** Hulls and what stands on them. Bow towards -z, water at y = 0. Colour, then a code: 0 plain, 1 painted as the instance, 2 rows of windows, 3 cloth */
function shape(kind) {
  const P = [], C = [], I = [], quad = (a, b, c, d, col, k = 0) => { const o = P.length / 3; P.push(...a, ...b, ...c, ...d); for (let i = 0; i < 4; i++) C.push(...col, k); I.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  const box = (x, y, z, w, h, d, col, k = 0, rake = 0) => { const a = x - w / 2, b = x + w / 2, e = y + h, f = z - d / 2, g = z + d / 2, r = f + rake; quad([a, y, g], [b, y, g], [b, e, g], [a, e, g], col, k); quad([b, y, f], [a, y, f], [a, e, r], [b, e, r], col, k); quad([b, y, g], [b, y, f], [b, e, r], [b, e, g], col, k); quad([a, y, f], [a, y, g], [a, e, g], [a, e, r], col, k); quad([a, e, g], [b, e, g], [b, e, r], [a, e, r], col === undefined ? [1, 1, 1] : col); };
  const hull = (L, B, free, deck, sharp, side = [1, 1, 1], code = 1, boot = [0.16, 0.03, 0.025]) => {      // stations from stern to bow: [place, half beam on deck, half beam at the water, sheer]
    const st = [[0.5, 0.86, 0.72, 0], [0.3, 1, 0.94, 0], [0.5 - sharp, 1, 0.94, 0], [-0.5 + sharp * 0.55, 0.84, 0.66, 0.06], [-0.5 + sharp * 0.2, 0.44, 0.24, 0.2], [-0.5, 0.03, 0.01, 0.32]].map(([z, a, b, s], i) => ({ z: z * L, a: a * B / 2, b: b * B / 2, y: free * (1 + s), w: z * L + (i === 5 ? L * 0.035 : i === 4 ? L * 0.012 : 0) })), low = free * 0.16;
    for (let i = 0; i < 5; i++) { const m = st[i], n = st[i + 1], k = (q, t) => lerp(q.b, q.a, t); for (const s of [-1, 1]) { const r = (q, t, y) => [s * k(q, t), y, lerp(q.w, q.z, t)]; quad(r(m, 0, -1.2), r(n, 0, -1.2), r(n, 0.16, low), r(m, 0.16, low), boot); quad(r(m, 0.16, low), r(n, 0.16, low), r(n, 1, n.y), r(m, 1, m.y), side, code); } quad([-m.a, m.y - 0.05, m.z], [m.a, m.y - 0.05, m.z], [n.a, n.y - 0.05, n.z], [-n.a, n.y - 0.05, n.z], deck); }
    const q = st[0]; quad([-q.b, -1.2, q.w], [q.b, -1.2, q.w], [q.a, q.y, q.z], [-q.a, q.y, q.z], side, code);
  };
  const W = [0.74, 0.74, 0.72], TEAK = [0.34, 0.24, 0.15], DARK = [0.07, 0.08, 0.09];
  if (kind === 'sail') {
    hull(12, 3.8, 1.25, TEAK, 0.5); box(0, 1.2, 0.2, 2, 0.5, 4, W, 0, 0.5); box(0, 1.2, -0.9, 0.16, 16, 0.16, [0.6, 0.6, 0.6]); box(0, 2.4, 1.7, 0.12, 0.14, 5, [0.6, 0.6, 0.6]);
    const sail = (a, b, c, belly) => { const m = [(a[0] + b[0] + c[0]) / 3 + belly, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3]; for (const [p, q] of [[a, b], [b, c], [c, a]]) quad(p, q, m, m, [0.8, 0.79, 0.75], 3); }; sail([0, 2.6, -0.8], [0.5, 2.6, 4.1], [0, 16.8, -0.75], 0.55); sail([0, 1.6, -5.7], [0.9, 1.9, 0.5], [0, 14.6, -1.1], 0.75);
  } else if (kind === 'yacht') { hull(17, 4.8, 1.9, TEAK, 0.55); box(0, 1.8, 0.8, 3.7, 1.25, 8, W, 2, 1.8); box(0, 3.05, 1.4, 3.1, 1.0, 4.4, W, 2, 1.3); box(0, 4.05, 2.2, 2.6, 0.14, 2.6, W); box(0, 4.1, 2.9, 0.12, 1.5, 0.3, W); }
  else if (kind === 'fish') { hull(13, 4.4, 1.5, [0.3, 0.3, 0.28], 0.5); box(0, 1.4, -1.6, 2.6, 2.5, 3, W, 2, 0.4); box(0, 1.4, 0.6, 0.18, 5.2, 0.18, [0.5, 0.45, 0.3]); box(0, 1.4, 5.4, 2.8, 2.6, 0.3, [0.35, 0.33, 0.3]); box(0, 1.4, 3.4, 1.8, 0.8, 1.6, [0.10, 0.16, 0.3]); }
  else if (kind === 'ferry') {
    hull(176, 28, 13, [0.2, 0.28, 0.24], 0.3); box(0, 12.5, 6, 27.4, 8.6, 128, W, 2, 5); box(0, 21, 2, 25, 5.8, 104, W, 2, 5); box(0, 26.8, -36, 27, 3.4, 15, W, 2, 2.5); box(0, 26.8, 10, 18, 0.5, 60, [0.16, 0.34, 0.3]);
    box(0, 26.8, 36, 9, 11.5, 13, [1, 1, 1], 1, 3); box(0, 38.3, 37, 7, 1, 9, DARK); box(0, 30.2, -34, 0.9, 13, 0.9, W); for (const s of [-1, 1]) for (let i = 0; i < 5; i++) box(s * 13.9, 20.5, -28 + i * 15, 2.6, 2.6, 9, [0.75, 0.2, 0.03]);
  } else {
    hull(205, 30, 11, [0.22, 0.09, 0.06], 0.26); box(0, 11, 82, 27, 19, 14, W, 2); box(0, 30, 80, 31, 3, 9, W, 2); box(0, 11, 93, 9, 22, 7, [1, 1, 1], 1); box(0, 33, 80, 0.8, 7, 0.8, W); box(0, 13, -95, 0.9, 13, 0.9, W);
    const col = [[0.34, 0.07, 0.05], [0.06, 0.13, 0.30], [0.36, 0.17, 0.04], [0.28, 0.29, 0.30], [0.06, 0.22, 0.14], [0.45, 0.43, 0.38]]; for (let i = 0; i < 11; i++) for (let j = -2; j <= 2; j++) { const n = 2 + Math.floor(hash(i, j, 733) * 4) - (i < 2 ? 1 : 0); for (let k = 0; k < n; k++) box(j * 5.4, 11.2 + k * 2.7, 66 - i * 14, 5.2, 2.6, 12.6, col[hash(i * 7 + k, j, 734) * 6 | 0]); }
  }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aCol', new THREE.Float32BufferAttribute(C, 4)); g.setIndex(I); return g;
}

const BOAT_VERT = /* glsl */`
${VERT_HEAD}
attribute vec4 aCol,aPos,aMove; attribute vec3 aPaint; varying vec4 vCol; varying vec3 vP; varying vec2 vDir;
void main(){
  float r=aMove.z,p=aMove.w,c=cos(aPos.w),s=sin(aPos.w); vec3 q=position; q=vec3(q.x*cos(r)-q.y*sin(r),q.x*sin(r)+q.y*cos(r),q.z); q=vec3(q.x,q.y*cos(p)-q.z*sin(p),q.y*sin(p)+q.z*cos(p));
  vP=position; vDir=vec2(c,s); vCol=vec4(aCol.w>.5&&aCol.w<1.5?aPaint:aCol.rgb,aCol.w); gl_Position=place(vec4(mat3(viewMatrix)*(vec3(q.x*c-q.z*s,q.y,q.x*s+q.z*c)+aPos.xyz),1.),.0004);
}`;
const BOAT_FRAG = /* glsl */`
${WORLD}
varying vec3 vRel,vP; varying vec4 vCol; varying vec2 vDir; uniform float uBig;
void main(){
  vec3 v=normalize(vRel),n=normalize(cross(dFdx(vRel),dFdy(vRel))),a=vCol.rgb; if(dot(n,v)>0.)n=-n; float D=length(vRel),glass=0.,lit=0.;
  if(vCol.w>1.5&&vCol.w<2.5&&abs(n.y)<.7){
    vec3 m=vec3(n.x*vDir.x+n.z*vDir.y,0.,-n.x*vDir.y+n.z*vDir.x); float u=abs(m.x)>.7?vP.z:vP.x,w=uBig>.5?2.6:1.3,h=uBig>.5?2.85:1.25,px=max(fwidth(u)/w,fwidth(vP.y)/h); vec2 f=abs(fract(vec2(u/w,vP.y/h))-.5);
    glass=mix(.34,smoothstep(.36+px,.36-px,f.x)*smoothstep(.26+px,.26-px,f.y),smoothstep(1.,.3,px)); lit=step(.35,fract(sin(dot(floor(vec2(u/w,vP.y/h)),vec2(12.9,78.2)))*43758.5)); lit=mix(.6,lit,smoothstep(1.,.3,px)); }
  a=mix(a,vec3(.03,.045,.055),glass); float sun=cloudShadow(vRel); vec3 L=shade(a,n,.8+.2*n.y,sun,vRel);
  if(vCol.w>2.5)L+=a*.3183*uSunCol*sun*max(dot(-n,uSunDir),0.)*.55;                 // cloth lets light through
  L+=uAmbG*a*.10*max(-n.y+.4,0.); vec3 r=reflect(v,n); r.y=abs(r.y); float F=.04+.9*pow(1.-max(dot(-v,n),0.),5.); L+=(.15+.85*glass)*hazeAt(r)*F+uSunCol*sun*pow(max(dot(r,uSunDir),0.),180.)*F*6.;
  L+=uNight*glass*lit*vec3(1.,.72,.40)*.014+uNight*a*uBig*vec3(1.,.8,.55)*.0012;
  gl_FragColor=vec4(aerial(L,vRel),D*.001);
}`;
const WAKE_VERT = /* glsl */`
${VERT_HEAD}
attribute vec4 aPos,aMove,aSize; varying vec4 vW; varying vec3 vK; varying vec2 vDir;      // aSize: length, beam, length of the wake, seed
void main(){
  float s=position.y*position.y*aSize.z,half_=aSize.y*.9+s*.40,t=position.x*half_; vW=vec4(s,t,aSize.x,aSize.y); vK=vec3(aMove.x,aSize.z,aSize.w); float c=cos(aPos.w),d=sin(aPos.w),x=t+aMove.y*s*s*.5,z=s-aSize.x*.5; vDir=vec2(c,d);
  gl_Position=place(vec4(mat3(viewMatrix)*vec3(x*c-z*d+aPos.x,aPos.y,x*d+z*c+aPos.z),1.),.0012);
}`;
const WAKE_FRAG = /* glsl */`
${WORLD}
varying vec3 vRel,vK; varying vec4 vW; varying vec2 vDir; uniform sampler2D uNoise;
${SEA}
void main(){
  float s=vW.x,y=abs(vW.y),L=vW.z,B=vW.w,V=vK.x,D=length(vRel); vec3 v=vRel/D; vec2 gx=dFdx(vRel.xz),gy=dFdy(vRel.xz); float px=sqrt(max(dot(gx,gx),dot(gy,gy))),big=smoothstep(20.,90.,L);
  vec2 P=vec2(vW.y,s)+vK.z*97.; float n=texture(uNoise,P/mix(14.,42.,big)).r,m=texture(uNoise,P/mix(60.,190.,big)).b,end=smoothstep(1.,.55,s/vK.y),age=max(s-L*.9,0.);
  // the two arms: crests set askew along a line at 19.5 degrees from the track
  float lam=min(.64*V*V*.72,L*1.1),side=1.-smoothstep(.72,1.,y/(B*.9+s*.40)),u=y-B*.35-s*.345,w=B*.45+.045*s,arm=exp(-u*u/(w*w))*side*end*exp(-s/(V*85.)),ph=6.2832/lam*(s*.57+y*.82),seen=1.-smoothstep(lam*.18,lam*.55,px);
  vec2 sl=normalize(vec2(sign(vW.y)*.82,.57))*arm*cos(ph)*mix(.13,.085,big)*(.55+.9*m)*seen; sl.y+=cos(6.2832*s/(lam*1.4))*.035*end*smoothstep(0.,w,-u)*seen; sl=vec2(sl.x*vDir.x-sl.y*vDir.y,sl.x*vDir.y+sl.y*vDir.x);
  // the churned track behind the stern, wide and white, then a smooth pale ribbon
  float tw=(B*(.42+.10*big)+.03*age)*(.72+.56*m),core=smoothstep(tw,tw*.45,y)*step(.01,age),foam=core*exp(-age/(V*mix(16.,34.,big)))*smoothstep(.12+.40*smoothstep(0.,V*22.,age),.62,n*.75+m*.25)*1.1*smoothstep(0.,B*.3,age)+core*exp(-age/(V*120.))*.16*(.4+m)*end;
  foam+=arm*smoothstep(.35,1.,sin(ph)*seen+(1.-seen)*.45)*exp(-s/(L*1.3))*smoothstep(.32,.62,n)*.8; foam+=smoothstep(B*.30,0.,abs(y-B*.5*smoothstep(0.,L*.35,s)))*step(s,L*1.05)*(.25+.7*n)*smoothstep(2.,8.,V);      // along the hull
  foam=clamp(foam*smoothstep(1.5,6.,V),0.,.92);
  float var=.003+.005*uSeaW.z,sun=cloudShadow(vRel); vec3 flat_=mirror(v,vec2(0.),var*(1.+arm*2.),sun),d=clamp(mirror(v,sl,var*(1.+arm*2.)*mix(1.,.45,core*end),sun)-flat_,-flat_*.4,flat_*.9)+vec3(.0,.006,.006)*uSunCol*max(uSunDir.y,0.)*sun*core*exp(-age/(V*90.))*end;
  vec3 T=extinction(uCamAlt,v.y,D),w0=vec3(.62)*.3183*(uSunCol*max(uSunDir.y,0.)*sun+uAmb)*(.7+.45*n); vec3 c=(d*(1.-foam)+w0*foam)*T+hazeAt(normalize(vec3(v.x,.012,v.z)))*(1.-T)*foam;
  gl_FragColor=vec4(c,foam);
}`;
const LIGHT_VERT = /* glsl */`
${VERT_HEAD}
attribute vec4 aCol,aBeam; varying vec3 vC; varying float vFlat; uniform float uPx,uMin;      // aBeam: axis (x, z), cosine of the half sector, 1 for the glint on the water
void main(){
  vec3 r=position; vec2 to=normalize(-r.xz); float on=smoothstep(-.03,.03,dot(to,aBeam.xy)-aBeam.z); gl_Position=place(vec4(mat3(viewMatrix)*r,1.),aBeam.w>.5?.01:.003);
  float d=max(length(vRel),1.),core=clamp(aCol.a*uPx/d,uMin,20.),s=core*(aBeam.w>.5?26.:6.); vFlat=aBeam.w; vC=aCol.rgb*on*min(1.,pow(700./d,.8))*(aBeam.w>.5?.34:1.); gl_PointSize=s; if(on<.01)gl_Position=vec4(2.,2.,2.,1.);
}`;
const LIGHT_FRAG = /* glsl */`
${WORLD}
varying vec3 vRel,vC; varying float vFlat; uniform float uLamp;
void main(){ vec2 p=gl_PointCoord*2.-1.; if(vFlat>.5)p.x*=6.5; float r=dot(p,p); if(r>1.)discard; float g=vFlat>.5?exp(-r*4.)*(.5+.5*sin(p.y*41.+uTime*5.))*(.7+.3*sin(p.y*17.-uTime*3.)):exp(-r*40.)+.03*exp(-r*6.)*smoothstep(1.,.5,r); gl_FragColor=vec4(vC*extinction(uCamAlt,normalize(vRel).y,length(vRel))*g*uLamp,0.); }`;

const PAINT = { sail: [[0.75, 0.75, 0.73], [0.05, 0.09, 0.2], [0.75, 0.74, 0.7], [0.3, 0.03, 0.03]], yacht: [[0.78, 0.78, 0.77], [0.72, 0.73, 0.75], [0.06, 0.08, 0.12]], fish: [[0.06, 0.2, 0.42], [0.6, 0.6, 0.55], [0.4, 0.07, 0.04], [0.05, 0.28, 0.22]], ferry: [[0.74, 0.74, 0.73], [0.05, 0.12, 0.28], [0.62, 0.16, 0.05]], cargo: [[0.05, 0.08, 0.16], [0.30, 0.04, 0.03], [0.04, 0.04, 0.045], [0.06, 0.2, 0.16]] };
const ROOM = Object.values(MAXN).reduce((a, b) => a + b), OVER = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };      // alpha holds the distance: left as it is

export class Boats {
  constructor(noise) {
    this.group = new THREE.Group(); this.group.visible = false; this.kinds = {}; this.cells = new Map(); this.lanes = []; const inst = (n, k) => new THREE.InstancedBufferAttribute(new Float32Array(n * k), k).setUsage(THREE.DynamicDrawUsage), add = (m, order) => { m.frustumCulled = false; m.renderOrder = order; this.group.add(m); return m; };
    for (const k in KINDS) { const g = shape(k); g.setAttribute('aPos', inst(MAXN[k], 4)); g.setAttribute('aMove', inst(MAXN[k], 4)); g.setAttribute('aPaint', inst(MAXN[k], 3)); g.instanceCount = 0; this.kinds[k] = g; add(new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: BOAT_VERT, fragmentShader: BOAT_FRAG, uniforms: { ...U, uBig: { value: +(KINDS[k].L > 50) } }, side: THREE.DoubleSide, toneMapped: false })), 7); }
    const p = [], idx = [], X = 12, Y = 40, w = this.wake = new THREE.InstancedBufferGeometry(); for (let j = 0; j <= Y; j++) for (let i = 0; i <= X; i++) p.push(i / X * 2 - 1, j / Y, 0); for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++) { const a = j * (X + 1) + i, b = a + X + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    w.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); w.setIndex(idx); w.setAttribute('aPos', inst(ROOM, 4)); w.setAttribute('aMove', inst(ROOM, 4)); w.setAttribute('aSize', inst(ROOM, 4)); w.instanceCount = 0;
    add(new THREE.Mesh(w, new THREE.ShaderMaterial({ vertexShader: WAKE_VERT, fragmentShader: WAKE_FRAG, uniforms: { ...U, ...S, uNoise: { value: noise } }, side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false, ...OVER })), 6);
    const l = this.lights = new THREE.BufferGeometry(); for (const [k, n] of [['position', 3], ['aCol', 4], ['aBeam', 4]]) l.setAttribute(k, new THREE.BufferAttribute(new Float32Array(ROOM * 12 * n), n).setUsage(THREE.DynamicDrawUsage)); l.setDrawRange(0, 0);
    this.lamp = new THREE.ShaderMaterial({ vertexShader: LIGHT_VERT, fragmentShader: LIGHT_FRAG, uniforms: { ...U, uPx: { value: 600 }, uMin: { value: 2 }, uLamp: { value: 1 } }, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }); add(new THREE.Points(l, this.lamp), 9);
  }
  region(R, cat, terrain) { this.cells.clear(); this.terrain = terrain; this.group.visible = !!R.lanes; this.lanes = (R.lanes ?? []).map((q, i) => ({ ...q, i, path: lane(q.pts) })); }
  /** Small craft of a square of the sea: a place, and the circle each goes round, always clear of the coast */
  cell(i, j) {
    const key = i + ',' + j; let c = this.cells.get(key); if (c) return c; c = [];
    for (let k = 0; k < 5; k++) {
      const r = (n) => hash(i * 5 + k, j, 740 + n), x = (i + r(0)) * CELL, z = (j + r(1)) * CELL, off = this.terrain.offshore(x, z); if (off < 90 || r(2) > (off < 2500 ? 0.62 : off < 9000 ? 0.20 : 0.035)) continue;
      const kind = r(3) < 0.46 ? 'sail' : r(3) < 0.8 ? 'yacht' : 'fish', still = off < 420 && r(4) < 0.75, R = still ? 0 : Math.min(off - 70, kind === 'yacht' ? 700 + 1500 * r(5) : 400 + 1100 * r(5)); if (!still && R < (kind === 'yacht' ? 260 : 130)) continue;
      c.push({ kind, x, z, R, turn: r(6) < 0.5 ? -1 : 1, a: r(7) * 6.28, v: still ? 0 : KINDS[kind].kt * KT * (0.75 + 0.5 * r(8)), seed: r(9), paint: PAINT[kind][r(10) * PAINT[kind].length | 0] });
    } this.cells.set(key, c); if (this.cells.size > 900) this.cells.delete(this.cells.keys().next().value); return c;
  }
  /** Everything afloat around a point, at a time in seconds */
  *fleet(x, z, t, night) {
    for (const q of this.lanes) { const K = KINDS[q.kind], v = (q.kt ?? K.kt) * KT, n = q.n ?? 2; for (let k = 0; k < n; k++) { const s = v * t + (k + hash(q.i, k, 751) * 0.6) * 2 * q.path.length / n, p = along(q.path, s); if (Math.hypot(p.x - x, p.z - z) < 90e3) { const f = along(q.path, s + 200); yield { kind: q.kind, ...p, v, bend: Math.sin(f.hdg - p.hdg) / 200, seed: hash(q.i, k, 752), paint: PAINT[q.kind][hash(q.i, k, 753) * PAINT[q.kind].length | 0] }; } } }
    const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL); for (let j = -AROUND; j <= AROUND; j++) for (let i = -AROUND; i <= AROUND; i++) for (const b of this.cell(ci + i, cj + j)) {
      if (b.v && b.seed < night * 0.6) continue; if (!b.R) { yield { ...b, hdg: null, bend: 0 }; continue; } const a = b.a + b.turn * b.v * t / b.R; yield { ...b, x: b.x + Math.cos(a) * b.R, z: b.z + Math.sin(a) * b.R, hdg: a + (b.turn > 0 ? Math.PI : 0), bend: b.turn / b.R }; }
  }
  update(cam, date, { px, high, night, exposure }, sea) {
    if (!this.group.visible) return; const t = date.getTime() / 1000 % 8640000, H = cam.y, N = Object.fromEntries(Object.keys(KINDS).map((k) => [k, 0])), W = this.wake, P = this.lights, lp = P.attributes.position.array, lc = P.attributes.aCol.array, lb = P.attributes.aBeam.array; let w = 0, l = 0; const wind = (sea.dir ?? 0) * DEG, rough = S.uSeaW.value.y;
    const lamp = (x, y, z, col, size, ax, az, half) => { if (l + 2 > ROOM * 12) return; for (const g of [0, 1]) { const f = g ? H / (H + y) : 1; if (g && (H <= 1 || Math.hypot(x, z) > 9000)) continue; lp.set([x * f, g ? -H + 0.3 : y - H, z * f], l * 3); lc.set([...col, size], l * 4); lb.set([ax, az, half, g], l * 4); l++; } };
    for (const b of this.fleet(cam.x, cam.z, t, night)) {
      const K = KINDS[b.kind], i = N[b.kind]; if (i >= MAXN[b.kind]) continue; N[b.kind]++; const g = this.kinds[b.kind], big = K.L > 50, hdg = b.hdg ?? wind - Math.PI / 2 + 0.25 * Math.sin(t / 47 + b.seed * 9), x = b.x - cam.x, z = b.z - cam.z, fx = Math.sin(hdg), fz = -Math.cos(hdg), q = t * (1.1 + b.seed * 0.5) + b.seed * 40, sway = big ? 0.004 : 0.06 * Math.min(1.5, rough);
      const lean = b.kind === 'sail' && b.v ? -0.24 * Math.sign(Math.cos(wind) * -fz + Math.sin(wind) * fx) * clamp(sea.wind / 7, 0, 1.2) : 0; g.attributes.aPos.setXYZW(i, x, -H + (big ? 0 : 0.22 * rough * Math.sin(q)), z, hdg); g.attributes.aMove.setXYZW(i, b.v, 0, lean + sway * Math.sin(q * 0.83), (b.kind === 'yacht' && b.v ? 0.055 : 0) + sway * 0.7 * Math.sin(q * 1.13 + 1)); g.attributes.aPaint.setXYZ(i, ...b.paint);
      if (b.v) { W.attributes.aPos.setXYZW(w, x, -H, z, hdg); W.attributes.aMove.setXYZW(w, b.v, b.bend, 0, 0); W.attributes.aSize.setXYZW(w, K.L, K.B, Math.min(b.v * K.wake, b.bend ? 1.15 / Math.abs(b.bend) : 1e9), b.seed); w++; }
      if (night > 0.02) {      // lights of the collision regulations: who shows what, and over which sector
        const at = (a, r, y, col, size, turn, half) => { const c = hdg + turn * DEG; lamp(x + fx * a - fz * r, y, z + fz * a + fx * r, col, size, Math.sin(c), -Math.cos(c), half >= 180 ? -2 : Math.cos(half * DEG)); }, k = big ? 1 : 0.42, L = K.L, M = { sail: 17, yacht: 5.6, fish: 6.6, ferry: 43, cargo: 40 }[b.kind];
        if (!b.v) { at(0, 0, M, WHITE, 0.5 * k, 0, 180); continue; } const y = { sail: 1.9, yacht: 3.2, fish: 3.6, ferry: 27.5, cargo: 31 }[b.kind], fore = big ? (b.kind === 'ferry' ? L * 0.2 : -L * 0.39) : L * 0.1;
        at(fore, -K.B / 2, y, RED, 0.75 * k, -56.25, 56.25); at(fore, K.B / 2, y, GREEN, 0.75 * k, 56.25, 56.25); at(-L / 2, 0, big ? 9 : 1.9, WHITE, 0.6 * k, 180, 67.5); if (b.kind !== 'sail') at(big ? -L * 0.05 : 0, 0, M, WHITE, 0.95 * k, 0, 112.5); if (big) at(L * 0.44, 0, 25, WHITE, 0.95 * k, 0, 112.5);
      }
    }
    for (const k in N) { const g = this.kinds[k]; g.instanceCount = N[k]; for (const a of ['aPos', 'aMove', 'aPaint']) g.attributes[a].needsUpdate = true; } W.instanceCount = w; for (const a of ['aPos', 'aMove', 'aSize']) W.attributes[a].needsUpdate = true;
    P.setDrawRange(0, l); if (l) for (const a of Object.values(P.attributes)) a.needsUpdate = true; const u = this.lamp.uniforms; u.uPx.value = px; u.uMin.value = clamp(high / 420, 1.7, 5); u.uLamp.value = (0.4 + 13 * smooth(0, 1, night)) / exposure; this.count = N;
  }
}
