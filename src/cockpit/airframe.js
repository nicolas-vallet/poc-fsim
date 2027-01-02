// Shape of the Cessna 172S, in the frame of the flight model: metres, x right, y up, z aft,
// origin at the JSBSim datum. One lofted hull serves the cabin and the outside; its windows are cut
// by a signed distance, so that their edges stay sharp at any zoom.
import * as THREE from 'three';
import { Lights } from './lights.js';
import { lerp, smooth } from '../geo.js';
import { finish, windowGlass, CABIN, cabin } from './surfaces.js';

// z, half width, top, bottom, squareness
const HULL = [[-0.90, 0.20, 0.90, 0.46, 2.4], [-0.87, 0.36, 0.935, 0.37, 2.8], [-0.70, 0.45, 0.975, 0.29, 3.1], [-0.35, 0.50, 1.02, 0.235, 3.3], [0.0, 0.53, 1.055, 0.21, 3.4], [0.13, 0.545, 1.075, 0.20, 3.4], [0.40, 0.555, 1.34, 0.19, 3.8], [0.66, 0.56, 1.585, 0.185, 4.4], [0.80, 0.56, 1.62, 0.18, 4.6], [1.3, 0.56, 1.63, 0.185, 4.8], [1.9, 0.545, 1.62, 0.20, 4.6], [2.25, 0.52, 1.56, 0.235, 4.2], [2.75, 0.455, 1.38, 0.30, 3.6], [3.2, 0.385, 1.23, 0.37, 3.1], [4.2, 0.265, 1.11, 0.51, 2.7], [5.4, 0.15, 1.05, 0.66, 2.4], [6.35, 0.06, 1.0, 0.76, 2.2]];

export const WINDOWS = /* glsl */`
float slab(vec2 p,vec2 a,vec2 b){vec2 d=normalize(b-a);return dot(p-a,vec2(d.y,-d.x));}
float smax(float a,float b){float h=max(.05-abs(a-b),0.)/.05;return max(a,b)+h*h*.0125;}
float cut(vec3 p){                                   // negative inside a window
  float w=9.; vec2 q=vec2(p.z,p.y); float ax=abs(p.x);
  if(p.z<.70&&p.y>1.0){vec2 d=abs(vec2(p.x,p.z-.385))-vec2(.492,.232)+.07; w=length(max(d,0.))+min(max(d.x,d.y),0.)-.07;}
  if(ax>.36&&p.z>.3&&p.z<1.34){ float f=slab(q,vec2(.372,1.06),vec2(.722,1.50)); w=min(w,smax(smax(-f,p.y-1.485),smax(1.075-p.y,p.z-1.27))); }
  if(ax>.36&&p.z>=1.34&&p.z<2.25){ float f=slab(q,vec2(2.16,1.10),vec2(1.98,1.48)); w=min(w,smax(smax(1.375-p.z,p.y-1.475),smax(1.10-p.y,f))); }
  if(p.z>=2.25&&p.z<3.2&&p.y>1.15){vec2 d=abs(vec2(p.x,p.z-2.62))-vec2(.33,.27)+.07; w=min(w,length(max(d,0.))+min(max(d.x,d.y),0.)-.07);}
  return w;
}`;

/** Outline of the hull at a station: half width where the height is y */
const station = (z) => { let i = 1; while (i < HULL.length - 1 && z > HULL[i][0]) i++; const a = HULL[i - 1], b = HULL[i], t = (z - a[0]) / (b[0] - a[0]); return a.map((v, k) => lerp(v, b[k], t)); };
const flank = (z, y) => { const [, w, top, bot, n] = station(z), mid = lerp(bot, top, 0.52), h = y > mid ? (y - mid) / (top - mid) : (mid - y) / (mid - bot); return w * (1 - Math.min(1, h) ** n) ** (1 / n); };
export function hullGeometry(z0 = -0.9, z1 = 6.35, nz = 120, na = 88) {
  const pos = [], idx = [], at = (z) => { let i = 1; while (i < HULL.length - 1 && z > HULL[i][0]) i++; const a = HULL[i - 1], b = HULL[i], t = (z - a[0]) / (b[0] - a[0]); return a.map((v, k) => lerp(v, b[k], k === 0 ? t : t)); };
  const stations = []; for (let i = 0; i <= nz; i++) stations.push(lerp(z0, z1, i / nz)); for (const h of HULL) if (h[0] > z0 && h[0] < z1) stations.push(h[0]); stations.sort((a, b) => a - b);
  for (const z of stations) { const [, w, top, bot, n] = at(z), mid = lerp(bot, top, 0.52); for (let j = 0; j <= na; j++) { const a = j / na * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = 2 / n; pos.push(w * Math.sign(c) * Math.abs(c) ** e, mid + (s > 0 ? top - mid : mid - bot) * Math.sign(s) * Math.abs(s) ** e, z); } }
  const M = na + 1; for (let i = 0; i < stations.length - 1; i++) for (let j = 0; j < na; j++) { const a = i * M + j, b = a + M; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const nr = g.attributes.normal; for (let i = 0; i < stations.length; i++) { const a = i * M, b = a + na; for (const k of [a, b]) nr.setXYZ(k, 1, 0, 0); }   // the seam, on the right flank
  return g;
}

/** Adds to a standard material: windows, rubber around them, the two-tone livery, and less sky light indoors */
export function hullMaterial({ inside = false, ambient = null } = {}) {
  cabin(); const glass = false, m = new THREE.MeshStandardMaterial(inside ? { color: 0x8f887b, roughness: 0.80, side: THREE.BackSide } : { color: 0xe9e9e4, roughness: 0.28, metalness: 0.0, side: THREE.FrontSide });
  if (!glass) m.alphaToCoverage = true;
  m.onBeforeCompile = (s) => {
    if (ambient) s.uniforms.uIn = ambient; s.uniforms.uCabin = CABIN;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHull;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHull=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vHull;${ambient ? 'uniform float uIn;' : ''}uniform sampler2D uCabin;\n${WINDOWS}`).replace('#include <color_fragment>', `#include <color_fragment>
      float wd=cut(vHull),fw=max(fwidth(wd),1e-5);
      ${glass ? 'if(wd>0.)discard;' : `
      float cov=clamp(.5+(wd-.004)/fw,0.,1.); if(cov<.02)discard; diffuseColor.a=cov;
      ${inside ? `
        float trim=smoothstep(.030,.026,wd); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.055,.053,.05),trim);
        float y=vHull.y,z=vHull.z,low=smoothstep(1.042,1.036,y)*(1.-trim); vec4 ca=texture2D(uCabin,vec2(z,y)/.085),cb=texture2D(uCabin,vec2(z,y)/.7);
        diffuseColor.rgb*=.86+.28*cb.g; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.085,.079,.070)*(.8+.4*cb.g),low);
        if(y>1.53){ vec2 q=abs(fract(vec2(vHull.x,z)/.012)-.5); diffuseColor.rgb*=1.06-.45*smoothstep(.14,.06,length(q))*smoothstep(.004,.001,fwidth(z)); }          // headliner, pierced
        vec2 dc=vec2(z-.86,y-.66); vec2 dd=abs(dc)-vec2(.37,.235)+.05; float card=length(max(dd,0.))+min(max(dd.x,dd.y),0.)-.05;                                      // door card, cloth in a plastic frame
        vec2 w2=fract(vec2(z,y)/.0035); float weave=.82+.36*abs(w2.x-.5)*2.*step(.5,fract(y/.007))+.18*w2.y; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.125,.112,.098)*mix(1.,weave,smoothstep(.003,.0008,fwidth(y))),low*smoothstep(.002,-.002,card));
        float groove=smoothstep(.0045,.0015,abs(card))*low; groove=max(groove,smoothstep(.004,.0015,min(abs(z-1.31),abs(z-.36)))*(1.-trim)); groove=max(groove,smoothstep(.0035,.001,abs(wd-.052))*.6);
        vec2 sc=vec2(fract(z/.16)-.5,0.)*.16; float scr=length(vec2(sc.x,wd-.041)); diffuseColor.rgb*=1.-.72*groove; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.36),smoothstep(.0042,.0034,scr)*(1.-smoothstep(.0012,.0006,abs(sc.x))*.8)*(1.-trim));
        float rough=mix(.80,.62,low)+(ca.r-.5)*.25;` : `
        float l=vHull.y-.60-.05*max(0.,vHull.z-1.)*.55,z=vHull.z; vec3 blue=vec3(.012,.075,.14),sand=vec3(.42,.27,.10);
        float a=smoothstep(fwidth(l),0.,abs(l)-.052-.03*smoothstep(3.,-1.,z)),b=smoothstep(fwidth(l),0.,abs(l+.115+.02*smoothstep(3.,-1.,z))-.012); diffuseColor.rgb=mix(diffuseColor.rgb,blue,a); diffuseColor.rgb=mix(diffuseColor.rgb,sand,b);
        if(vHull.z<0.&&vHull.y>.9)diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.045,.047,.05),smoothstep(.34,.33,abs(vHull.x))*smoothstep(-.02,-.03,vHull.z)); // matt anti-glare paint ahead of the pilot
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.03),smoothstep(.014,.011,wd));
        float seam=min(min(abs(vHull.z-.02),abs(vHull.y-.62)+step(.02,vHull.z)),abs(vHull.z-1.31)+step(vHull.z,0.)*9.+step(1.5,vHull.y)); diffuseColor.rgb*=1.-.6*smoothstep(.003,.0015,seam);
        vec2 rv=vec2(fract((vHull.y+abs(vHull.x)*.4)/.045)-.5,0.)*.045; float rz=min(min(abs(vHull.z-2.25),abs(vHull.z-3.2)),min(abs(vHull.z-4.2),abs(vHull.z-5.1))),rw=max(fwidth(vHull.z),.0005); diffuseColor.rgb*=1.-.35*smoothstep(.0022+rw,.001,rz)*min(1.,.004/rw);
        diffuseColor.rgb*=1.-.28*smoothstep(.006,.003,length(vec2(rv.x,rz-.018)))*min(1.,.003/rw); vec4 cb=texture2D(uCabin,vHull.zy/1.7); diffuseColor.rgb*=.93+.10*cb.g;
        float oil=smoothstep(.45,.2,vHull.y)*smoothstep(-.4,.4,vHull.z)*smoothstep(5.,1.,vHull.z)*cb.g; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.10,.085,.07),oil*.5);`}`}`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${inside ? 'roughnessFactor=rough;' : 'roughnessFactor*=.75+.6*texture2D(uCabin,vHull.zy/.9).g;'}`);
    if (ambient) s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse*=uIn; reflectedLight.indirectSpecular*=uIn;');
  };
  m.customProgramCacheKey = () => 'hull' + inside + glass + !!ambient;
  return m;
}
export function hullDepth(windows = WINDOWS) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHull;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHull=position;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vHull;\n${windows}`).replace('#include <map_fragment>', '#include <map_fragment>\nif(cut(vHull)<0.)discard;'); };
  return m;
}

const AIRFOIL = (c, t = 0.12) => { const y = 5 * t * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4), m = 0.02, p = 0.4, k = c < p ? m / p ** 2 * (2 * p * c - c * c) : m / (1 - p) ** 2 * (1 - 2 * p + 2 * p * c - c * c); return [k + y, k - y]; };
/** Piece of wing: span stations [x, y, z of leading edge, chord], between two chord fractions */
export function wing(st, c0, c1, t = 0.12, vertical = false) {
  const n = 18, pos = [], idx = [], ring = []; for (let i = 0; i <= n; i++) { const c = lerp(c0, c1, c0 === 0 ? (i / n) ** 1.7 : i / n); ring.push([c, AIRFOIL(c, t)[0]]); } for (let i = n; i >= 0; i--) { const c = ring[i][0]; ring.push([c, AIRFOIL(c, t)[1]]); }
  const M = ring.length; for (const [x, y, z, ch] of st) for (const [c, h] of ring) vertical ? pos.push(x + (h - 0.0) * ch, y, z + c * ch) : pos.push(x, y + h * ch, z + c * ch);
  for (let s = 0; s + 1 < st.length; s++) for (let i = 0; i < M; i++) { const a = s * M + i, b = s * M + (i + 1) % M; idx.push(a, b, a + M, b, b + M, a + M); }
  for (const [s, f] of [[0, 1], [st.length - 1, 0]]) { const base = pos.length / 3; for (let i = 0; i < M; i++) pos.push(pos[(s * M + i) * 3], pos[(s * M + i) * 3 + 1], pos[(s * M + i) * 3 + 2]); for (let i = 1; i < M - 1; i++) f ? idx.push(base, base + i + 1, base + i) : idx.push(base, base + i, base + i + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

export class Airframe {
  constructor(ambient, behind) {
    const g = this.group = new THREE.Group(), white = this.white = finish(new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: 0.3, side: THREE.DoubleSide }), { size: 1.3, bump: 0, wear: 0.10, key: 'skin', code: `{ float fx=max(fwidth(vObj.x),fwidth(vObj.z)),sx=abs(vObj.x),rb=abs(fract(sx/.62+.1)-.5)*.62,k=step(.6,sx)*step(abs(vObjN.x),.5); rb=.31-rb;
      diffuseColor.rgb*=1.-k*.30*smoothstep(.0020+fx,.0008,rb)*min(1.,.004/fx); vec2 q=vec2(rb-.016,(fract(vObj.z/.05)-.5)*.05); diffuseColor.rgb*=1.-k*.30*smoothstep(.0055,.0028,length(q))*min(1.,.0025/fx); }` }), dark = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.8 }), metal = new THREE.MeshStandardMaterial({ color: 0x9a9a9a, roughness: 0.3, metalness: 0.9 });
    const add = (geo, mat, parent = g) => { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
    const hull = hullGeometry(); this.skin = add(hull, hullMaterial()); this.skin.customDepthMaterial = hullDepth(); this.cabin = new THREE.Mesh(hullGeometry(0.1, 3.3, 70, 88), hullMaterial({ inside: true, ambient })); this.cabin.receiveShadow = true; g.add(this.cabin);
    this.live = { uSunIn: { value: 1 }, uOut: { value: 0 }, uSpeed: { value: 0 }, uFlow: { value: 0 }, uRain: { value: 0 }, uBody: { value: new THREE.Matrix3() } };
    this.glass = new THREE.Mesh(hullGeometry(0.1, 3.3, 50, 64), windowGlass(this.live, behind)); this.glass.renderOrder = 20; g.add(this.glass);
    // cowling face, spinner, propeller
    const nose = add(new THREE.SphereGeometry(1, 32, 16, 0, 6.3, 0, 1.57), white); nose.scale.set(0.3, 0.06, 0.25); nose.rotation.x = -Math.PI / 2; nose.position.set(0, 0.68, -0.88);
    for (const s of [-1, 1]) { const i = add(new THREE.CylinderGeometry(0.085, 0.085, 0.02, 24), dark); i.rotation.x = Math.PI / 2; i.scale.x = 1.25; i.position.set(s * 0.215, 0.70, -0.925); }
    this.prop = new THREE.Group(); this.prop.position.set(0, 0.676, -0.97); g.add(this.prop); const sp = add(new THREE.LatheGeometry([[0, -0.20], [0.05, -0.18], [0.1, -0.11], [0.135, -0.02], [0.14, 0.04]].map(([r, z]) => new THREE.Vector2(r, -z)), 32), white, this.prop); sp.rotation.x = -Math.PI / 2;
    this.blades = new THREE.Group(); this.prop.add(this.blades); for (const s of [0, Math.PI]) { const b = add(new THREE.BoxGeometry(0.13, 0.86, 0.018, 2, 10, 1), dark, this.blades), p = b.geometry.attributes.position; for (let i = 0; i < p.count; i++) { const t = (p.getY(i) + 0.43) / 0.86, a = lerp(0.75, 0.25, t), x = p.getX(i) * lerp(0.8, 1, Math.sin(t * 3)), z = p.getZ(i); p.setXYZ(i, x * Math.cos(a) - z * Math.sin(a), p.getY(i) + 0.53, x * Math.sin(a) + z * Math.cos(a)); } b.geometry.computeVertexNormals(); b.rotation.z = s; }
    const pc = document.createElement('canvas'); pc.width = pc.height = 256; const q = pc.getContext('2d'); const rg = q.createRadialGradient(128, 128, 14, 128, 128, 127); rg.addColorStop(0, 'rgba(20,20,20,.35)'); rg.addColorStop(0.35, 'rgba(20,20,20,.07)'); rg.addColorStop(0.93, 'rgba(25,25,25,.045)'); rg.addColorStop(0.945, 'rgba(230,200,60,.06)'); rg.addColorStop(0.99, 'rgba(230,200,60,.04)'); rg.addColorStop(1, 'rgba(0,0,0,0)'); q.fillStyle = rg; q.fillRect(0, 0, 256, 256);
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(0.965, 64), new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(pc), transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6 })); this.disc.position.set(0, 0.676, -0.985); this.disc.renderOrder = 18; g.add(this.disc);
    // wings, high and braced
    this.surf = {}; const st = (s, a) => a.map(([x, ...r]) => [s * x, ...r]); const Y = (x) => 1.565 + x * 0.03, R = (x) => (x < 2.65 ? 1.63 : lerp(1.63, 1.13, (x - 2.65) / 2.8)), Z = (x) => 0.67 + (x < 2.65 ? 0 : (x - 2.65) / 2.8 * 0.17), S = (x) => [x, Y(x), Z(x), R(x)];
    for (const s of [-1, 1]) {
      add(wing(st(s, [S(0), S(0.55), S(2.65), S(5.45)]), 0, 0.72), white); add(wing(st(s, [S(0), S(0.57)]), 0.72, 1), white); add(wing(st(s, [S(5.25), S(5.45)]), 0.72, 1), white);
      const tip = add(new THREE.SphereGeometry(1, 24, 12), white); tip.scale.set(0.12, 0.055, 0.55); tip.position.set(s * 5.44, Y(5.45) + 0.02, Z(5.45) + 0.5);
      for (const [k, a, b] of [['flap', 0.58, 2.62], ['ail', 2.66, 5.23]]) { const piv = new THREE.Group(), c = 0.72, pz = Z((a + b) / 2) + c * R((a + b) / 2), py = Y((a + b) / 2) + 0.02; piv.position.set(0, py, pz); add(wing(st(s, [S(a), S(b)]), c, 1).translate(0, -py, -pz), white, piv); g.add(piv); (this.surf[k] ??= [])[s > 0 ? 1 : 0] = piv; }
      const tube = (p0, p1, r, rz, mat = white) => { const a = new THREE.Vector3(...p0), b = new THREE.Vector3(...p1), d = b.clone().sub(a), m = add(new THREE.CylinderGeometry(r, r, d.length(), 16), mat); m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); m.scale.z = rz; return m; };
      tube([s * 0.55, 0.42, 1.02], [s * 2.55, 1.63, 1.12], 0.022, 3.2);
      tube([s * 0.45, 0.30, 1.45], [s * 1.06, -0.08, 1.50], 0.022, 2); this.wheel(add, dark, white, [s * 1.10, -0.105, 1.48], 0.215, 0.075);
      add(wing([[s * 0.06, 0.93, 5.55, 1.12], [s * 1.73, 0.93, 5.78, 0.74]], 0, 0.62, 0.09), white);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), new THREE.MeshStandardMaterial({ color: s > 0 ? 0x0a6a2a : 0x8a0f0a, emissive: s > 0 ? 0x18ff60 : 0xff2012, emissiveIntensity: 0 })); lamp.position.set(s * 5.54, Y(5.5) + 0.02, Z(5.5) + 0.25); g.add(lamp); (this.navL ??= []).push(lamp);
    }
    const el = this.surf.elev = new THREE.Group(); el.position.set(0, 0.935, 6.26); for (const s of [-1, 1]) add(wing([[s * 0.06, 0.93, 5.55, 1.12], [s * 1.73, 0.93, 5.78, 0.74]], 0.62, 1, 0.09).translate(0, -0.935, -6.26), white, el); g.add(el);
    add(wing([[0, 0.95, 5.05, 1.55], [0, 1.25, 5.38, 1.2], [0, 2.18, 6.08, 0.72]], 0, 0.62, 0.09, true), white); const ru = this.surf.rud = new THREE.Group(); ru.position.set(0, 0, 6.28); add(wing([[0, 0.98, 5.05, 1.55], [0, 1.25, 5.38, 1.2], [0, 2.18, 6.08, 0.72]], 0.62, 1, 0.09, true).translate(0, 0, -6.28), white, ru); g.add(ru);
    this.beacon = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), new THREE.MeshStandardMaterial({ color: 0x7a1510, emissive: 0xff2010, emissiveIntensity: 0 })); this.beacon.position.set(0, 2.24, 6.5); g.add(this.beacon);
    const leg = add(new THREE.CylinderGeometry(0.035, 0.03, 0.55, 14), white); leg.position.set(0, 0.14, -0.19); leg.rotation.x = 0.12; this.wheel(add, dark, white, [0, -0.135, -0.17], 0.185, 0.065);
    // registration, both flanks
    const rc = document.createElement('canvas'); rc.width = 512; rc.height = 128; const t = rc.getContext('2d'); t.font = '700 104px "B612", "DejaVu Sans", sans-serif'; t.textAlign = 'center'; t.textBaseline = 'middle'; t.fillStyle = '#0f3550'; t.fillText('LV-FSM', 256, 68); const rt = new THREE.CanvasTexture(rc); rt.colorSpace = THREE.SRGBColorSpace; const rm = new THREE.MeshStandardMaterial({ map: rt, transparent: true, roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const s of [-1, 1]) {      // laid on the curve of the flank, reading towards the nose on the left and the tail on the right
      const g2 = new THREE.PlaneGeometry(1.15, 0.29, 16, 8), q = g2.attributes.position; for (let i = 0; i < q.count; i++) { const z = 3.62 - s * q.getX(i), y = 0.985 + q.getY(i) - (z - 3.62) * 0.02; q.setXYZ(i, s * (flank(z, y) + 0.004), y, z); } g2.computeVertexNormals(); const m = new THREE.Mesh(g2, rm); g.add(m); this.reg = m;
    }
    // small things that catch the eye: pitot tube, exhaust, aerials, step, fuel caps, landing lights
    const rod = (p, r, l, mat, ax = 'z') => { const m = add(new THREE.CylinderGeometry(r, r, l, 12), mat); if (ax === 'z') m.rotation.x = Math.PI / 2; m.position.set(...p); return m; };
    rod([-2.2, 1.55, 0.62], 0.009, 0.26, metal); rod([-2.2, 1.59, 0.74], 0.007, 0.08, white, 'y'); const ex = rod([0.16, 0.17, -0.30], 0.026, 0.24, new THREE.MeshStandardMaterial({ color: 0x4a3a30, roughness: 0.7, metalness: 0.6 }), 'y'); ex.rotation.x = 0.5;
    for (const [x, z, h] of [[0.16, 1.9, 0.30], [-0.14, 2.5, 0.28]]) { const a = rod([x, 1.60 + h / 2 - 0.06, z], 0.006, h, dark, 'y'); a.rotation.x = 0.45; }
    for (const s of [-1, 1]) { rod([s * 1.35, 1.565 + 1.35 * 0.03 + 0.155, 1.12], 0.045, 0.008, metal, 'y'); const st2 = add(new THREE.BoxGeometry(0.09, 0.012, 0.11), dark); st2.position.set(s * 0.60, 0.20, 1.10); }
    for (const x of [-0.055, 0.055]) { const l = new THREE.Mesh(new THREE.CircleGeometry(0.045, 24), new THREE.MeshStandardMaterial({ color: 0xcfd4d6, roughness: 0.08, metalness: 0.9, emissive: 0xfff0d8, emissiveIntensity: 0 })); l.rotation.y = Math.PI; l.position.set(x, 0.49, -0.905); g.add(l); (this.beams ??= []).push(l); }
    this.lights = new Lights(g, { tips: this.navL.map((l) => l.position), tail: new THREE.Vector3(0, 0.98, 6.86), beacon: this.beacon.position.clone().add(new THREE.Vector3(0, 0.03, 0)), front: this.beams.map((l) => l.position) });
    void metal;
  }
  wheel(add, dark, white, [x, y, z], r, w) { const t = add(new THREE.TorusGeometry(r - w * 0.75, w * 0.75, 14, 32), dark); t.rotation.y = Math.PI / 2; t.position.set(x, y + 0.02, z); const h = add(new THREE.CylinderGeometry(r * 0.5, r * 0.5, w * 1.1, 20), white); h.rotation.z = Math.PI / 2; h.position.copy(t.position); }
  update(s, dt, { night, strobe, lights }) {
    const fast = s.rpm > 350; this.blades.visible = !fast; this.disc.visible = fast; this.spin = ((this.spin ?? 0) + s.rpm * Math.PI / 30 * dt) % 6.2832; this.blades.rotation.z = -this.spin; this.disc.rotation.z = -this.spin * 0.07;
    const D = Math.PI / 180; for (const i of [0, 1]) { this.surf.flap[i].rotation.x = s.flaps * D; this.surf.ail[i].rotation.x = (i ? -1 : 1) * s.aileron * 18 * D; } this.surf.elev.rotation.x = s.elevator * 25 * D; this.surf.rud.rotation.y = -s.rudder * 16 * D;
    for (const l of this.navL) l.material.emissiveIntensity = lights.nav ? strobe * (0.5 + night) : 0; for (const [i, l] of this.beams.entries()) l.material.emissiveIntensity = lights[i ? 'taxi' : 'land'] ? strobe * 12 : 0; this.beacon.material.emissiveIntensity = lights.bcn ? strobe * 1.5 * Math.max(0, Math.sin(performance.now() / 1000 * 5.2)) ** 6 : 0; this.lights.update(performance.now() / 1000, night, strobe, lights);
  }
}
