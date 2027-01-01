// Needle instruments of the Cessna 172S. A dial is a printed face, set back behind its bezel, and
// real needles above it. Scales are tables (value, angle): a 172's airspeed scale is not linear.
import * as THREE from 'three';
import { clamp, lerp, DEG, smooth, wrap180, wrap360 } from '../geo.js';
import { finish, dialGlass } from './surfaces.js';

const INK = '#EDE9DC', FACE = '#121212', FONT = '"B612", "DejaVu Sans", sans-serif';
export const lookup = (t, v) => { if (v <= t[0][0]) return t[0][1]; for (let i = 1; i < t.length; i++) if (v <= t[i][0]) return lerp(t[i - 1][1], t[i][1], (v - t[i - 1][0]) / (t[i][0] - t[i - 1][0])); return t[t.length - 1][1]; };

/** Painter with the centre at 0,0, radius 100, 0° up, clockwise */
export class Face {
  constructor(px = 768, bg = FACE) { const c = this.c = document.createElement('canvas'); this.aged = bg === FACE; c.width = c.height = px; const g = this.g = c.getContext('2d'); g.translate(px / 2, px / 2); g.scale(px / 200, px / 200); if (bg) { g.fillStyle = bg; g.fillRect(-100, -100, 200, 200); } g.textAlign = 'center'; g.textBaseline = 'middle'; }
  tick(a, r0, r1, w = 1.6, col = INK) { const g = this.g, s = Math.sin(a * DEG), c = -Math.cos(a * DEG); g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'butt'; g.beginPath(); g.moveTo(s * r0, c * r0); g.lineTo(s * r1, c * r1); g.stroke(); return this; }
  arc(a0, a1, r, w, col) { const g = this.g; g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'butt'; g.beginPath(); g.arc(0, 0, r, (a0 - 90) * DEG, (a1 - 90) * DEG); g.stroke(); return this; }
  text(s, x, y, size, col = INK, weight = 400) { const g = this.g; g.fillStyle = col; g.font = `${weight} ${size}px ${FONT}`; g.fillText(s, x, y); return this; }
  at(s, a, r, size, col, weight) { return this.text(s, Math.sin(a * DEG) * r, -Math.cos(a * DEG) * r, size, col, weight); }
  tex() {        // matt paint is never quite even
    if (this.aged) { const g = this.g; let n = 1; const r = () => { n = (n * 16807) % 2147483647; return n / 2147483647; }; for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(${i & 1 ? '255,250,235' : '0,0,0'},${0.03 * r()})`; const q = 0.4 + 2.5 * r() ** 3; g.fillRect(r() * 200 - 100, r() * 200 - 100, q, q); } const v = g.createRadialGradient(0, 0, 70, 0, 0, 101); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.35)'); g.fillStyle = v; g.fillRect(-100, -100, 200, 200); }
    const t = this.t = new THREE.CanvasTexture(this.c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
}

export class Panel {
  /** lit: materials that glow with the panel lights */
  constructor(live, ambient) { this.live = live; this.ambient = ambient; this.lit = []; this.group = new THREE.Group(); this.list = []; this.ring = null; }
  mat(tex, opt = {}) { const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75, metalness: 0, emissive: 0xffb765, emissiveMap: tex, emissiveIntensity: 0, ...opt }); this.lit.push(m); return m; }
  ink(col = 0xf2efe6) { const m = new THREE.MeshStandardMaterial({ color: col, roughness: 0.6, emissive: new THREE.Color(col).multiply(new THREE.Color(0xffc27a)), emissiveIntensity: 0 }); this.lit.push(m); return m; }
  disc(tex, r, z, seg = 48) { const m = new THREE.Mesh(new THREE.CircleGeometry(r, seg), this.mat(tex)); m.position.z = z; return m; }
  /** poly: [[x, y]...] in hundredths of the radius, tip upwards */
  needle(poly, r, z, mat) { const s = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x * r / 100, y * r / 100))), m = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.0004, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.00012, bevelThickness: 0.0002 }), mat); m.position.z = z; m.castShadow = true; return m; }
  housing(x, y, r, { square = false } = {}) {
    const g = new THREE.Group(); g.position.set(x, y, 0);
    const A = this.ambient; this.bezelMat ??= finish(new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.42, metalness: 0.15, side: THREE.DoubleSide }), { ambient: A, size: 0.05, bump: 0.00006, wear: 0.7, key: 'bezel' }); this.glassMat ??= dialGlass(this.live);
    this.screwMat ??= finish(new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.38, metalness: 0.85 }), { ambient: A, bump: 0, wear: 1, key: 'screw', code: 'diffuseColor.rgb*=1.-.85*step(abs(dot(vObj.xz,vec2(.6,.8))),.0004)*step(.5,vObjN.y)+.0; diffuseColor.rgb*=1.-.85*step(abs(dot(vObj.xz,vec2(-.8,.6))),.0004)*step(.5,vObjN.y);' });
    const b = new THREE.Mesh(new THREE.LatheGeometry([[0.965, -0.012], [0.97, -0.004], [1.0, 0.0006], [1.02, 0.0030], [1.05, 0.0042], [1.10, 0.0042], [1.135, 0.0030], [1.145, 0.0008], [1.145, 0]].map(([k, z]) => new THREE.Vector2(r * k, z)), 72), this.bezelMat); b.rotation.x = Math.PI / 2; b.receiveShadow = b.castShadow = true; g.add(b);
    const gl = new THREE.Mesh(new THREE.CircleGeometry(r, 40), this.glassMat); gl.position.z = 0.0005; gl.renderOrder = 10; g.add(gl);
    if (r > 0.03) for (let i = 0; i < 4; i++) { const a = (45 + i * 90) * DEG, s = new THREE.Mesh(new THREE.CylinderGeometry(0.0026, 0.0030, 0.0014, 16), this.screwMat); s.rotation.x = Math.PI / 2; s.rotation.y = i * 1.3 + x * 90; s.position.set(Math.cos(a) * r * 1.26, Math.sin(a) * r * 1.26, 0.0007); s.castShadow = true; g.add(s); }
    this.group.add(g); g.userData.r = r; return g;
  }
  knob(g, x, y, r = 0.0055, col = 0x111111, h = 0.012) {
    const m0 = (this.knobMats ??= {})[col] ??= finish(new THREE.MeshStandardMaterial({ color: col, roughness: 0.42 }), { ambient: this.ambient, size: 0.03, bump: 0.00003, wear: 0.9, key: 'knob' });
    const geo = new THREE.LatheGeometry([[0, h / 2], [r * 0.80, h / 2], [r * 0.90, h / 2 - 0.0007], [r * 0.93, h * 0.30], [r * 0.95, -h * 0.28], [r * 1.16, -h * 0.34], [r * 1.18, -h / 2], [0, -h / 2]].map(([a, b]) => new THREE.Vector2(a, b)).reverse(), 48), p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), q = Math.hypot(p.getX(i), p.getZ(i)); if (q > r * 0.85 && q < r * 1.0) { const f = 1 + 0.045 * Math.sign(Math.sin(a * 24 + 0.1)); p.setX(i, p.getX(i) * f); p.setZ(i, p.getZ(i) * f); } } geo.computeVertexNormals();
    const k = new THREE.Mesh(geo, m0); k.rotation.x = Math.PI / 2; k.position.set(x, y, h / 2 + 0.002); k.castShadow = k.receiveShadow = true; const m = new THREE.Mesh(new THREE.BoxGeometry(r * 0.14, 0.0005, r * 0.75), this.knobInk ??= this.ink()); m.position.set(0, h / 2, -r * 0.42); k.add(m); g.add(k); return k;
  }
  glow(level) { for (const m of this.lit) m.emissiveIntensity = level; }
}

const LONG = [[-2.2, -22], [2.2, -22], [2.6, 0], [1.6, 74], [0, 86], [-1.6, 74], [-2.6, 0]];
const NB = { black: 0x0c0c0c };

// scales
export const ASI = [[0, 0], [40, 32], [60, 72], [80, 114], [100, 154], [120, 193], [140, 231], [160, 267], [180, 302], [200, 334]];
export const VSI = [[-2000, -172], [-1500, -126], [-1000, -82], [-500, -39], [0, 0], [500, 39], [1000, 82], [1500, 126], [2000, 172]];
export const TACH = [[0, -125], [3500, 125]];

export function airspeed(p, x, y, r) {
  const f = new Face(), a = (v) => lookup(ASI, v);
  f.arc(a(40), a(85), 79, 5, '#e9e7df').arc(a(48), a(129), 88, 7, '#2f9e44').arc(a(129), a(163), 88, 7, '#e6b91e').tick(a(163), 80, 97, 3.4, '#d6281e');
  for (let v = 40; v <= 200; v += 5) if (v <= 180 || v % 10 === 0) f.tick(a(v), v % 10 ? 86 : 80, 96, v % 20 ? 1.3 : 2.2);
  for (let v = 40; v <= 200; v += 20) f.at(v, a(v), 62, 15); f.text('AIRSPEED', 0, -30, 9).text('KNOTS', 0, 32, 10); f.tick(0, 80, 96, 2.2);
  const g = p.housing(x, y, r); g.add(p.disc(f.tex(), r, -0.009)); const n = p.needle(LONG, r, -0.005, p.ink()); g.add(n, hub(p, r)); let v = 0;
  return { g, set(k, dt) { v += (k - v) * (1 - Math.exp(-dt / 0.25)); n.rotation.z = -a(v) * DEG; } };
}
const hub = (p, r, z = -0.004) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.07, r * 0.07, 0.0016, 20), p.hubMat ??= new THREE.MeshStandardMaterial({ color: NB.black, roughness: 0.4 })); m.rotation.x = Math.PI / 2; m.position.z = z; return m; };

export function altimeter(p, x, y, r) {
  const f = new Face(); for (let i = 0; i < 50; i++) f.tick(i * 7.2, i % 5 ? 88 : 80, 97, i % 5 ? 1.2 : 2.4); for (let i = 0; i < 10; i++) f.at(i, i * 36, 66, 19);
  f.text('ALT', -24, -18, 10).text('100 FEET', 0, -45, 7); f.g.fillStyle = '#000'; f.g.fillRect(34, -9, 34, 18);
  const g = p.housing(x, y, r); g.add(p.disc(f.tex(), r, -0.010));
  const k = new Face(256, '#0a0a0a'), kt = k.tex(), km = new THREE.Mesh(new THREE.PlaneGeometry(r * 0.34, r * 0.17), p.mat(kt)); kt.repeat.set(1, 0.5); kt.offset.set(0, 0.25); km.position.set(r * 0.51, 0, -0.0095); g.add(km);
  const n10k = p.needle([[-1, 0], [1, 0], [0.8, 78], [6, 92], [-6, 92], [-0.8, 78]], r, -0.0085, p.ink()), n1k = p.needle([[-2, -14], [2, -14], [5, 30], [0, 52], [-5, 30]], r, -0.0072, p.ink()), n100 = p.needle(LONG, r, -0.0055, p.ink());
  const knob = p.knob(g, -r * 0.98, -r * 1.0); g.add(n10k, n1k, n100, hub(p, r)); let shown = 0, h = null;
  return { g, knob, set(ft, hpa, dt) {
    h = h == null || Math.abs(ft - h) > 2000 ? ft : h + (ft - h) * (1 - Math.exp(-dt / 0.15)); n100.rotation.z = -(h % 1000) * 0.36 * DEG; n1k.rotation.z = -(h % 10000) * 0.036 * DEG; n10k.rotation.z = -h * 0.0036 * DEG;
    if (shown !== Math.round(hpa)) { shown = Math.round(hpa); k.g.fillStyle = '#0a0a0a'; k.g.fillRect(-100, -100, 200, 200); k.text(shown, 0, 2, 62); kt.needsUpdate = true; knob.rotation.y = hpa * 0.2; }
  } };
}
export function vertical(p, x, y, r) {
  const f = new Face(), a = (v) => -90 + lookup(VSI, v); for (let v = -2000; v <= 2000; v += 100) f.tick(a(v), v % 500 ? 88 : 79, 97, v % 500 ? 1.2 : 2.4);
  for (const v of [0, 5, 10, 15, 20]) { f.at(v, a(v * 100), 65, 15); if (v) if (v < 20) f.at(v, a(-v * 100), 65, 15); }
  f.text('VERTICAL SPEED', 0, -24, 8).text('100 FT PER MIN', 6, 26, 7).text('UP', -40, -18, 8).text('DN', -40, 18, 8);
  const g = p.housing(x, y, r); g.add(p.disc(f.tex(), r, -0.009)); const n = p.needle(LONG, r, -0.005, p.ink()); g.add(n, hub(p, r)); let v = 0;
  return { g, set(fpm, dt) { v += (fpm - v) * (1 - Math.exp(-dt / 2.2)); n.rotation.z = -a(clamp(v, -2050, 2050)) * DEG; }, zero() { v = 0; } };   // the capsule needs seconds to settle
}
export function attitude(p, x, y, r) {
  const g = p.housing(x, y, r), c = document.createElement('canvas'); c.width = 512; c.height = 1024; const q = c.getContext('2d'), P = 512 / 62;     // 62° of pitch across the window
  const sky = q.createLinearGradient(0, 0, 0, 512); sky.addColorStop(0, '#1d5f9e'); sky.addColorStop(1, '#4f9fd8'); q.fillStyle = sky; q.fillRect(0, 0, 512, 512); const gr = q.createLinearGradient(0, 512, 0, 1024); gr.addColorStop(0, '#7a4d27'); gr.addColorStop(1, '#3f2714'); q.fillStyle = gr; q.fillRect(0, 512, 512, 512);
  q.strokeStyle = q.fillStyle = '#f4f1e8'; q.lineWidth = 5; q.beginPath(); q.moveTo(0, 512); q.lineTo(512, 512); q.stroke(); q.font = `24px ${FONT}`; q.textAlign = 'center'; q.textBaseline = 'middle'; q.lineWidth = 3.5;
  for (let d = -40; d <= 40; d += 5) if (d) { const w = d % 10 ? 34 : 72, Y = 512 - d * P; q.beginPath(); q.moveTo(256 - w, Y); q.lineTo(256 + w, Y); q.stroke(); if (!(d % 10)) { q.fillText(Math.abs(d), 256 - w - 22, Y); q.fillText(Math.abs(d), 256 + w + 22, Y); } }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.repeat.set(1, 0.5); t.offset.set(0, 0.25); const ball = p.disc(t, r * 0.86, -0.012);
  const rim = new Face(768, null); rim.g.clearRect(-100, -100, 200, 200); rim.arc(0, 360, 91, 18, '#16191c'); rim.arc(-90, 90, 91, 18, '#2a6ca6'); rim.arc(90, 270, 91, 18, '#5a3a1f'); for (const d of [10, 20, 30, 45, 60, 90]) for (const s of [-1, 1]) rim.tick(d * s, 83, d % 30 ? 91 : 97, d % 30 ? 2 : 3.4, '#f4f1e8'); rim.g.fillStyle = '#f4f1e8'; rim.g.beginPath(); rim.g.moveTo(0, -83); rim.g.lineTo(-5, -95); rim.g.lineTo(5, -95); rim.g.fill();
  const ring = p.disc(rim.tex(), r, -0.0105); ring.material.transparent = true; ring.material.alphaTest = 0.5; const roll = new THREE.Group(); roll.add(ball, ring); g.add(roll);
  const o = new THREE.MeshStandardMaterial({ color: 0xf08a24, roughness: 0.6, emissive: 0xf08a24, emissiveIntensity: 0 }); p.lit.push(o);
  g.add(p.needle([[-52, 1.6], [-18, 1.6], [-10, -6], [0, -1], [10, -6], [18, 1.6], [52, 1.6], [52, -1.6], [19, -1.6], [10, -10], [0, -5], [-10, -10], [-19, -1.6], [-52, -1.6]], r, -0.006, o), p.needle([[-3, 78], [3, 78], [0, 84]], r, -0.006, o), p.needle([[-16, -100], [16, -100], [9, -72], [-9, -72]], r, -0.0068, p.hubMat ??= new THREE.MeshStandardMaterial({ color: NB.black, roughness: 0.4 })));
  p.knob(g, 0, -r * 1.02);
  return { g, set(pitch, bank) { roll.rotation.z = bank; t.offset.y = 0.25 + clamp(pitch / DEG, -28, 28) / 62 * 0.5; } };
}
export function heading(p, x, y, r) {
  const f = new Face(); for (let d = 0; d < 360; d += 5) f.tick(d, d % 10 ? 84 : 78, 92, d % 10 ? 1.3 : 2.2); for (let d = 0; d < 360; d += 30) { f.g.save(); f.g.rotate(d * DEG); f.text({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[d] ?? d / 10, 0, -64, 16, INK, d % 90 ? 400 : 700); f.g.restore(); }
  const g = p.housing(x, y, r), card = p.disc(f.tex(), r, -0.010); g.add(card); const o = new THREE.MeshStandardMaterial({ color: 0xf08a24, roughness: 0.6, emissive: 0xf08a24, emissiveIntensity: 0 }); p.lit.push(o);
  g.add(p.needle([[-1.6, 44], [1.6, 44], [1.6, 20], [22, 2], [22, -4], [1.8, 4], [1.8, -22], [9, -30], [9, -34], [0, -31], [-9, -34], [-9, -30], [-1.8, -22], [-1.8, 4], [-22, -4], [-22, 2], [-1.6, 20]], r, -0.006, o)); for (let i = 0; i < 8; i++) { const m = p.needle([[-1.5, 93], [1.5, 93], [0, 88]], r, -0.0055, i ? p.ink() : o); m.rotation.z = i * Math.PI / 4; g.add(m); }
  const bug = p.needle([[-9, 92], [9, 92], [9, 84], [3, 84], [0, 88], [-3, 84], [-9, 84]], r, -0.0075, o); g.add(bug); const knobP = p.knob(g, -r * 0.98, -r), knobB = p.knob(g, r * 0.98, -r, 0.0055, 0xc0601a);
  return { g, knob: knobP, bugKnob: knobB, set(h, b) { card.rotation.z = h * DEG; bug.rotation.z = (h - b) * DEG; } };
}
export function turn(p, x, y, r) {
  const f = new Face(); for (const s of [-1, 1]) { f.tick(90 * s, 80, 96, 4); f.tick((90 + 20) * s, 80, 96, 4); } f.text('L', -72, 46, 13).text('R', 72, 46, 13).text('2 MIN', 0, 66, 9).text('TURN COORDINATOR', 0, -62, 7.5).text('NO PITCH INFORMATION', 0, 80, 5.5);
  f.g.fillStyle = '#d9d5c6'; f.g.beginPath(); f.g.roundRect(-38, 30, 76, 20, 9); f.g.fill(); f.g.strokeStyle = '#111'; f.g.lineWidth = 1.6; for (const s of [-10.5, 10.5]) { f.g.beginPath(); f.g.moveTo(s, 30); f.g.lineTo(s, 50); f.g.stroke(); }
  const g = p.housing(x, y, r); g.add(p.disc(f.tex(), r, -0.010)); const n = p.needle([[-78, 1.2], [-9, 3], [-5, 8], [-1.5, 9], [-1.2, 22], [1.2, 22], [1.5, 9], [5, 8], [9, 3], [78, 1.2], [78, -1.2], [8, -3], [0, -8], [-8, -3], [-78, -1.2]], r, -0.006, p.ink());
  const ball = new THREE.Mesh(new THREE.SphereGeometry(r * 0.085, 20, 14), new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.15 })); ball.scale.z = 0.3; g.add(n, ball); let b = 0, vb = 0, w = 0;
  return { g, set(rate, slip, dt) { w += (rate - w) * (1 - Math.exp(-dt / 0.35)); n.rotation.z = -clamp(w / 3 * 20, -45, 45) * DEG; const k = clamp(slip * 5, -1, 1), h = Math.min(dt, 0.05); vb += ((k - b) * 60 - vb * 9) * h; b = clamp(b + vb * h, -1, 1); ball.position.set(b * r * 0.28, -r * (0.40 - 0.035 * b * b), -0.0085); } };
}
export function tach(p, x, y, r) {
  const f = new Face(), a = (v) => lookup(TACH, v); f.arc(a(2100), a(2700), 88, 7, '#2f9e44').tick(a(2700), 78, 97, 3.6, '#d6281e'); for (let v = 0; v <= 3500; v += 100) f.tick(a(v), v % 500 ? 87 : 79, 97, v % 500 ? 1.2 : 2.4); for (let v = 0; v <= 35; v += 5) f.at(v, a(v * 100), 64, 15); f.text('RPM', 0, -26, 12).text('HUNDREDS', 0, -38, 6.5).text('HOURS', 0, 48, 6.5); f.g.fillStyle = '#050505'; f.g.fillRect(-26, 28, 52, 14); f.text('1 2 4 7 . 3', 0, 35.5, 10);
  const g = p.housing(x, y, r); g.add(p.disc(f.tex(), r, -0.009)); const n = p.needle(LONG, r, -0.005, p.ink()); g.add(n, hub(p, r)); let v = 0; return { g, set(rpm, dt) { v += (rpm - v) * (1 - Math.exp(-dt / 0.3)); n.rotation.z = -a(clamp(v, 0, 3500)) * DEG; } };
}
/** Two half gauges in one case: each side has [label, min, max, greenFrom, greenTo, redAt, ticks] */
export function twin(p, x, y, r, title, L, R) {
  const f = new Face(576), g = p.housing(x, y, r), side = (s, [lab, lo, hi, g0, g1, red, marks]) => { const a = (v) => s * lerp(140, 40, (v - lo) / (hi - lo)); if (g1 > g0) f.arc(Math.min(a(g0), a(g1)), Math.max(a(g0), a(g1)), 86, 8, '#2f9e44'); for (const rd of [].concat(red ?? [])) f.tick(a(rd), 74, 97, 4, '#d6281e'); for (const [v, t] of marks) { f.tick(a(v), 76, 95, 2.6); f.at(t, a(v), 58, 17); } f.text(lab, s * 30, 0, 13); return a; };
  const aL = side(-1, L), aR = side(1, R); f.text(title, 0, -82, 12); f.tick(0, -62, 62, 1, '#555'); g.add(p.disc(f.tex(), r, -0.007)); const nm = [[-3, 24], [3, 24], [1.5, 80], [-1.5, 80]], nl = p.needle(nm, r, -0.004, p.ink()), nr = p.needle(nm, r, -0.004, p.ink()); nl.position.x = nr.position.x = 0; g.add(nl, nr); let a = L[1], b = R[1];
  return { g, set(l, q, dt) { const k = 1 - Math.exp(-dt / 0.8); a += (l - a) * k; b += (q - b) * k; nl.rotation.z = -aL(clamp(a, L[1], L[2])) * DEG; nr.rotation.z = -aR(clamp(b, R[1], R[2])) * DEG; } };
}
/** Course indicator; with `path`, also the needle and flag of the glide path */
export function vor(p, x, y, r, path = false) {
  const f = new Face(); for (let d = 0; d < 360; d += 5) f.tick(d, d % 10 ? 88 : 84, 97, d % 10 ? 1.2 : 2.2); for (let d = 0; d < 360; d += 30) { f.g.save(); f.g.rotate(d * DEG); f.text(d / 10 || 'N', 0, -73, 13); f.g.restore(); } const g = p.housing(x, y, r), card = p.disc(f.tex(), r, -0.010); g.add(card);
  const m = new Face(576); m.g.beginPath(); for (let i = -5; i <= 5; i++) if (i) { m.g.moveTo(i * 15 + 2.5, 0); m.g.arc(i * 15, 0, 2.6, 0, 7); } m.g.fillStyle = INK; m.g.fill(); m.g.strokeStyle = INK; m.g.lineWidth = 2; m.g.beginPath(); m.g.arc(0, 0, 7, 0, 7); m.g.stroke(); const mid = p.disc(m.tex(), r * 0.62, -0.0095); g.add(mid);
  const fl = [0, 1, 2].map((i) => { const q = new Face(128, i ? '#121212' : '#a3231b'); q.text(['NAV', 'TO', 'FR'][i], 0, 4, 62); return q.tex(); }), flag = new THREE.Mesh(new THREE.PlaneGeometry(r * 0.24, r * 0.24), p.mat(fl[0])); flag.position.set(r * 0.33, r * 0.26, -0.009); flag.scale.y = 0.6; g.add(flag);
  let h = null, gf = null, gt = null, e = 0, was = null; if (path) {
    for (let i = -5; i <= 5; i++) if (i) { m.g.fillStyle = INK; m.g.beginPath(); m.g.arc(0, i * 15, 2.2, 0, 7); m.g.fill(); } m.t.needsUpdate = true;
    gt = ['#a3231b', '#121212'].map((c, i) => { const q = new Face(128, c); q.text(i ? '' : 'GS', 0, 4, 84); return q.tex(); }); gf = new THREE.Mesh(new THREE.PlaneGeometry(r * 0.24, r * 0.24), p.mat(gt[0])); gf.position.set(-r * 0.33, -r * 0.26, -0.009); gf.scale.y = 0.6; h = p.needle([[-56, -1.3], [56, -1.3], [56, 1.3], [-56, 1.3]], r, -0.0076, p.ink()); g.add(gf, h);
  }
  const n = p.needle([[-1.3, -56], [1.3, -56], [1.3, 56], [-1.3, 56]], r, -0.007, p.ink()); g.add(n, p.needle([[-3.5, 99], [3.5, 99], [0, 92]], r, -0.006, p.ink(0xf0a040))); const knob = p.knob(g, -r * 0.98, -r); let c = 0, st = -1;
  return { g, knob, set(obs, dev, to, dt, ok = false, up = 0) { if (path) { e += ((ok ? clamp(up, -1.1, 1.1) : 0) - e) * (1 - Math.exp(-dt / 0.4)); h.position.y = e * r * 0.48; if (was !== ok) { was = ok; gf.material.map = gf.material.emissiveMap = gt[+ok]; } } card.rotation.z = obs * DEG; c += (clamp(dev, -11, 11) - c) * (1 - Math.exp(-dt / 0.4)); n.position.x = c / 10 * r * 0.48; if (st !== to) { st = to; flag.material.map = flag.material.emissiveMap = fl[to]; } } };
}
/** ADF: a card turned by hand and a needle that points at the beacon */
export function adf(p, x, y, r) {
  const f = new Face(); for (let d = 0; d < 360; d += 5) f.tick(d, d % 10 ? 88 : 84, 97, d % 10 ? 1.2 : 2.2); for (let d = 0; d < 360; d += 30) { f.g.save(); f.g.rotate(d * DEG); f.text({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[d] ?? d / 10, 0, -71, 15, INK, d % 90 ? 400 : 700); f.g.restore(); } f.text('ADF', 0, 26, 10);
  const g = p.housing(x, y, r), card = p.disc(f.tex(), r, -0.010), o = p.ink(0xf0a040), n = p.needle([[-1.5, -66], [-7, -74], [-7, -60], [-1.5, -50], [-1.5, 50], [-7, 50], [0, 74], [7, 50], [1.5, 50], [1.5, -50], [7, -60], [7, -74], [1.5, -66]], r, -0.006, o);
  g.add(card, n, hub(p, r), p.needle([[-3.5, 99], [3.5, 99], [0, 92]], r, -0.0055, p.ink())); const knob = p.knob(g, -r * 0.98, -r); return { g, knob, set(top, rel) { card.rotation.z = top * DEG; n.rotation.z = -rel * DEG; } };
}
/** Lit text panel redrawn only when its text changes */
export function screen(p, w, h, pxw, draw) {
  const c = document.createElement('canvas'); c.width = pxw; c.height = Math.round(pxw * h / w); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; const mat = new THREE.MeshStandardMaterial({ map: t, color: 0x888888, roughness: 0.35, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 1 }), m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); let k = null;
  m.userData.set = (...a) => { const q = JSON.stringify(a); if (q === k) return; k = q; const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#050505'; g.fillRect(0, 0, c.width, c.height); draw(g, c.width, c.height, ...a); t.needsUpdate = true; }; m.userData.mat = mat; return m;
}
export { FONT, INK };
