// Lifting surfaces of the A320neo. Every part, fixed or moving, is cut out of one and the same profile: a slat, a flap or a spoiler that is
// retracted cannot stand out of the wing. Frame of the airframe: metres, x right, y up, z aft. Built for the right side; the left one is its mirror image.
import * as THREE from 'three';
import { lerp, clamp, smooth, DEG } from '../../geo.js';

const V = (...a) => new THREE.Vector3(...a), seq = (a, b, n, f = (t) => t) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, f(i / n)));
// ---- profile: heights above the chord line, in chords
const half = (c, t) => 5 * t * (0.2969 * Math.sqrt(Math.max(c, 0)) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4);
const mean = (c, m = 0) => m * 4 * c * (1 - c);
export const upper = (c, { t, m = 0 }) => mean(c, m) + half(c, t), lower = (c, { t, m = 0 }) => mean(c, m) - half(c, t);

// ---- wing: station along the span, from the axis to the tip (x = 17.05), then along the curve of the sharklet
export const TIP = 17.05, KINK = 6.4, LE = (x) => 13.39 + 0.516 * (x - 1.98), TE = (x) => (x < KINK ? 19.49 : lerp(19.49, 22.67, (x - KINK) / (TIP - KINK))), Y = (x) => -1.25 + 0.089 * x + 0.0012 * x * x;
const BEND = 0.75, A0 = Math.atan(0.089 + 0.0024 * TIP), A1 = 82 * DEG, R = BEND / (A1 - A0); export const TOP = TIP + 2.66;
export function wingAt(s) {
  if (s <= TIP) { const ch = TE(s) - LE(s); return { x: s, y: Y(s), z: LE(s), ch, n: [0, 1], t: s < KINK ? lerp(0.15, 0.118, s / KINK) : lerp(0.118, 0.106, (s - KINK) / (TIP - KINK)), m: 0.014, tw: lerp(0.045, -0.008, clamp(s / TIP, 0, 1)) }; }
  const u = s - TIP, a = Math.min(A1, A0 + u / R), v = Math.max(0, u - BEND), k = clamp(u / (TOP - TIP), 0, 1), e = clamp((u - (TOP - TIP - 0.3)) / 0.3, 0, 1), cut = 1 - Math.sqrt(1 - e * e * 0.96), ch = lerp(u < BEND ? lerp(1.5, 1.2, u / BEND) : lerp(1.2, 0.62, v / (TOP - TIP - BEND)), 0.12, cut);
  const z = LE(TIP) + (u < BEND ? 0.516 * u + 0.16 * u * u : 0.477 + 0.76 * v) + cut * 0.42;
  return { x: TIP + R * (Math.sin(a) - Math.sin(A0)) + v * Math.cos(A1), y: Y(TIP) + R * (Math.cos(A0) - Math.cos(a)) + v * Math.sin(A1), z, ch, n: u < 1e-6 ? [0, 1] : [-Math.sin(a) * smooth(0, 0.2, u), lerp(1, Math.cos(a), smooth(0, 0.2, u))], t: lerp(0.106, 0.085, k), m: 0.014 * (1 - k), tw: -0.008 * (1 - k) };
}
/** Place of a point of the profile (c and h in chords) at a station */
export const point = (at, s, c, h) => { const q = at(s), k = (h - (q.tw ?? 0) * (c - 0.25)) * q.ch; return [q.x + q.n[0] * k, q.y + q.n[1] * k, q.z + c * q.ch]; };

// ---- outlines: lists of strips { p: [[c, h]…], k: shade }, each one starting where the last one ended, the list closing on itself
const along = (f, a, b, n, ease) => seq(a, b, n, ease).map((c) => [c, f(c)]), fast = (t) => t ** 1.8, slow = (t) => 1 - (1 - t) ** 1.8;
export const SLAT = 0.158, SPOIL = 0.63, LIP = 0.853, DEEP = 0.835, COVE = 0.728, SILL = 0.768, NOSE = 0.735;
/** Leading edge that the slat uncovers */
const inner = (q, side, c) => { const k = mean(c, q.m), e = side > 0 ? [SLAT, 0.03] : [0.052, 0.03]; return k + ((side > 0 ? upper(c, q) - 0.0024 : lower(c, q)) - k) * Math.sqrt(1 - clamp((e[0] - c) / (e[0] - e[1]), 0, 1) ** 2); };
/** Fixed wing. f: what is cut out of it: slat, spoil, flap; hinge: place of the hinge of an aileron, an elevator or a rudder */
export function fixed(q, { slat, spoil, flap, hinge } = {}) {
  const up = (c) => upper(c, q), lo = (c) => lower(c, q), L = [], back = flap ? LIP : hinge ?? 1, sill = flap ? SILL : hinge ?? 1;
  if (spoil) L.push({ p: [[DEEP, up(DEEP) - 0.0078], ...along((c) => up(c) - 0.0078, DEEP, SPOIL - 0.003, 6).slice(1)], k: 0.3 }, { p: [[SPOIL - 0.003, up(SPOIL - 0.003) - 0.0078], [SPOIL - 0.003, up(SPOIL - 0.003)]], k: 0.5 });
  const c0 = spoil ? SPOIL - 0.003 : back; L.push({ p: along(up, c0, slat ? SLAT : 0.12, 12), k: 1 });
  if (slat) L.push({ p: [[SLAT, up(SLAT)], ...along((c) => inner(q, 1, c), SLAT, 0.03, 16, slow), ...along((c) => inner(q, -1, c), 0.03, 0.052, 6, fast).slice(1)], k: 0.62 }, { p: along(lo, 0.052, sill, 14), k: 1 });
  else L.push({ p: [...along(up, 0.12, 0, 12, slow), ...along(lo, 0, 0.12, 12, fast).slice(1)], k: 1 }, { p: along(lo, 0.12, sill, 14), k: 1 });
  if (flap) L.push({ p: [[SILL, lo(SILL)], [SILL, lo(SILL) + 0.0025], [COVE, lo(COVE) + 0.006], [COVE, up(COVE) - 0.0125], ...along((c) => up(c) - 0.0118, COVE + 0.01, DEEP, 4), ...(spoil ? [] : [[LIP, up(LIP) - 0.0028]])], k: 0.34 }, { p: spoil ? [[DEEP, up(DEEP) - 0.0118], [DEEP, up(DEEP) - 0.0078]] : [[LIP, up(LIP) - 0.0028], [LIP, up(LIP)]], k: 0.8 });
  else if (hinge) { const r = half(hinge, q.t) * 1.02 + 0.004, a = hinge - r; L.push({ p: [[hinge, lo(hinge)], [hinge, lo(hinge) + 0.002], [a, lo(a) + 0.006], [a, up(a) - 0.006], [hinge, up(hinge) - 0.002], [hinge, up(hinge)]], k: 0.3 }); }
  return L;
}
export function slatRing(q) {
  const up = (c) => upper(c, q), lo = (c) => lower(c, q), S = (c) => Math.min(inner(q, 1, c) + 0.0014, up(c) - 0.0009), b = 0.0275;
  return [{ p: [...along(up, SLAT - 0.0008, 0, 20, slow), ...along(lo, 0, 0.05, 9, fast).slice(1)], k: 1 }, { p: [[0.05, lo(0.05)], ...along((c) => inner(q, -1, clamp(c + 0.0025, 0.03, 0.052)) * 1, 0.0485, b, 5, slow), ...along((c) => (c < 0.031 ? mean(c, q.m) + (c - b) * 1.5 : S(c)), b + 0.0005, SLAT - 0.0008, 14, fast), [SLAT - 0.0008, up(SLAT - 0.0008)]], k: 0.5 }];
}
export function flapRing(q) {
  const up = (c) => upper(c, q), lo = (c) => lower(c, q), mid = (c) => mean(c, q.m) - 0.3 * half(c, q.t), bow = (c, e) => Math.sqrt(1 - clamp((e - c) / (e - NOSE), 0, 1) ** 2), top = (c) => mid(c) + (up(c) - 0.0135 * (1 - smooth(0.832, 0.868, c)) - mid(c)) * bow(c, 0.87), bot = (c) => mid(c) + (lo(c) - mid(c)) * bow(c, 0.8);
  return [{ p: [...along(top, 1, 0.87, 6), ...along(top, 0.87, NOSE, 14, slow).slice(1), ...along(bot, NOSE, 0.8, 8, fast).slice(1), ...along(bot, 0.8, 1, 6).slice(1)], k: 1 }, { p: [[1, lo(1)], [1, up(1)]], k: 0.8 }];
}
/** Aileron, elevator, rudder: a round nose about the hinge */
export function tabRing(q, hinge) {
  const up = (c) => upper(c, q), lo = (c) => lower(c, q), r = half(hinge, q.t), k = mean(hinge, q.m);
  return [{ p: [...along(up, 1, hinge, 8), ...seq(90, 270, 12).slice(1, -1).map((a) => [hinge + r * Math.cos(a * DEG), k + r * Math.sin(a * DEG)]), ...along(lo, hinge, 1, 8)], k: 1 }, { p: [[1, lo(1)], [1, up(1)]], k: 0.8 }];
}
export const spoilRing = (q) => { const up = (c) => upper(c, q); return [{ p: along(up, LIP, SPOIL, 8), k: 1 }, { p: [[SPOIL, up(SPOIL)], [SPOIL, up(SPOIL) - 0.006], ...along((c) => up(c) - lerp(0.006, 0.0028, (c - SPOIL) / (LIP - SPOIL)), SPOIL + 0.01, LIP, 6), [LIP, up(LIP)]], k: 0.7 }]; };

/** Solid drawn through the outlines at the stations ss, closed at both ends. from: origin of the result */
export function loft(at, ss, ring, from = [0, 0, 0]) {
  const pos = [], col = [], idx = [], R = ss.map((s) => ring(at(s), s)); let m = 0;
  R[0].forEach((strip, j) => { const n = strip.p.length; ss.forEach((s, i) => R[i][j].p.forEach(([c, h]) => { const p = point(at, s, c, h); pos.push(p[0] - from[0], p[1] - from[1], p[2] - from[2]); col.push(strip.k, strip.k, strip.k); })); for (let i = 0; i + 1 < ss.length; i++) for (let k = 0; k + 1 < n; k++) { const a = m + i * n + k, b = a + n; idx.push(a, a + 1, b, b, a + 1, b + 1); } m += n * ss.length; });
  const side = idx.length; for (const i of [0, ss.length - 1]) { const p = R[i].flatMap((q) => q.p.slice(0, -1)), c = p.map(([a, b]) => new THREE.Vector2(a, b)); for (const [a, b] of p) { const v = point(at, ss[i], a, b); pos.push(v[0] - from[0], v[1] - from[1], v[2] - from[2]); col.push(0.7, 0.7, 0.7); } const ccw = THREE.ShapeUtils.area(c) > 0, tri = THREE.ShapeUtils.triangulateShape(c, []); for (const [a, b, d] of tri) (i === 0) === ccw ? idx.push(m + a, m + b, m + d) : idx.push(m + a, m + d, m + b); m += p.length; }
  // the faces must look outwards, whatever the way the outline turns
  let v = 0; const P = (i) => pos.slice(i * 3, i * 3 + 3), o = P(idx[0]); for (let i = 0; i < side; i += 3) { const [a, b, c] = [P(idx[i]), P(idx[i + 1]), P(idx[i + 2])].map((p) => p.map((w, k) => w - o[k])); v += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]); }
  if (v < 0) for (let i = 0; i < side; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
export function merge(list) { const pos = [], nor = [], col = [], idx = []; for (const g of list) { const o = pos.length / 3; for (const v of g.attributes.position.array) pos.push(v); for (const v of g.attributes.normal.array) nor.push(v); const c = g.attributes.color; for (let i = 0; i < g.attributes.position.count * 3; i++) col.push(c ? c.array[i] : 1); for (const i of g.index.array) idx.push(i + o); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); return g; }

// ---- travel: how far the slats and the flaps slide, so that the slot has the right width at every angle
const outline = (L) => L.flatMap((s) => s.p.slice(0, -1)), inside = (p, O) => { let w = false; for (let i = 0, j = O.length - 1; i < O.length; j = i++) { const [a, b] = O[i], [c, d] = O[j]; if ((b > p[1]) !== (d > p[1]) && p[0] < (c - a) * (p[1] - b) / (d - b) + a) w = !w; } return w; };
const gapTo = (p, O) => { let m = 9; for (let i = 0, j = O.length - 1; i < O.length; j = i++) { const [a, b] = O[j], dx = O[i][0] - a, dy = O[i][1] - b, t = clamp(((p[0] - a) * dx + (p[1] - b) * dy) / (dx * dx + dy * dy || 1e-12), 0, 1); m = Math.min(m, Math.hypot(p[0] - a - t * dx, p[1] - b - t * dy)); } return m; };
export const turn = (O, H, a, dz, dy) => { const c = Math.cos(a), s = Math.sin(a); return O.map(([x, y]) => [H[0] + (x - H[0]) * c + (y - H[1]) * s + dz, H[1] - (x - H[0]) * s + (y - H[1]) * c + dy]); };
/** Smallest gap between a moved part and the fixed wing, negative if they touch, in chords */
export const clearance = (part, wing) => { let m = 9; for (const p of part) { if (inside(p, wing)) return -1; m = Math.min(m, gapTo(p, wing)); } for (const p of wing) { if (inside(p, part)) return -1; m = Math.min(m, gapTo(p, part)); } return m; };
export const HINGE = { flap: [0.755, 0], slat: [0.09, 0.02], ail: 0.785 }, FULL = { flap: 35, slat: 27 };
export const SLIDE = { flap: (k) => 0.118 * Math.min(1, k * 1.9) ** 0.9, slat: (k) => -0.088 * k }, SLOT = { flap: 0.013, slat: 0.012 };
/** Table of the vertical shift, one value for every twelfth of the travel */
export function travel(name, q) {
  const part = outline(name === 'flap' ? flapRing(q) : slatRing(q)), wing = outline(fixed(q, { [name]: true })), H = HINGE[name], T = [0];
  for (let i = 1; i <= 12; i++) { const k = i / 12, a = k * FULL[name] * DEG * (name === 'slat' ? -1 : 1), slot = SLOT[name] * Math.min(1, k * 2), ok = (y) => clearance(turn(part, H, a, SLIDE[name](k), y), wing) >= slot; let y = T[i - 1] + 0.008; if (name === 'flap') { while (y > -0.2 && !ok(y)) y -= 0.002; } else { while (y > -0.2 && !ok(y)) y -= 0.001; while (y > -0.2 && ok(y)) y -= 0.001; y += 0.001; } T.push(y); }
  return T;
}

const TMP = { a: V(), b: V(), q: new THREE.Quaternion(), r: new THREE.Quaternion() };
/** A moving part: its hinge line goes from station a to station b */
class Part {
  constructor(name, mesh, at, a, b, H, T = null) { const end = (s) => { const q = at(s), h = typeof H === 'function' ? H(q) : H; return { p: V(...point(at, s, h[0], h[1])), ch: q.ch, T: T ? T(q) : null }; }; this.name = name; this.mesh = mesh; this.ends = [end(a), end(b)]; this.axis = this.ends[1].p.clone().sub(this.ends[0].p).normalize(); mesh.position.copy(this.ends[0].p); }
  /** a: radians, trailing edge down. The ends slide in proportion to the chord, as on the real tracks */
  set(a, k = 0) {
    const [A, B] = this.ends, go = (o, e) => { o.copy(e.p); if (e.T) { const u = clamp(k, 0, 1) * 12, i = Math.min(11, u | 0); o.y += lerp(e.T[i], e.T[i + 1], u - i) * e.ch; o.z += SLIDE[this.name](k) * e.ch; } return o; };
    go(TMP.a, A); go(TMP.b, B); this.mesh.position.copy(TMP.a); TMP.b.sub(TMP.a).normalize(); TMP.r.setFromUnitVectors(this.axis, TMP.b); this.mesh.quaternion.setFromAxisAngle(TMP.b, a).multiply(TMP.r);
  }
}
export const SPANS = { flap: [[2.12, 6.385], [6.415, 13.55]], slat: [[2.75, 5.22], [6.2, 8.84], [8.86, 11.5], [11.52, 14.15], [14.17, 16.72]], spoil: [[3.05, 5.75], [6.5, 8.16], [8.18, 9.86], [9.88, 11.56], [11.58, 13.26]], ail: [[13.63, 16.6]] };
const stations = (a, b, step = 1.3) => { const L = seq(a, b, Math.max(1, Math.ceil((b - a) / step))); if (a < KINK && b > KINK && !L.includes(KINK)) L.push(KINK); return L.sort((p, q) => p - q); };

/** One wing. mat: { skin, metal, tip } */
export function buildWing(mat) {
  const g = new THREE.Group(), add = (geo, m, parent = g) => { const o = new THREE.Mesh(geo, m); o.castShadow = o.receiveShadow = true; parent.add(o); return o; }, hit = (L, s, e = 0) => L.some(([a, b]) => s > a - e && s < b + e), ring = (f) => (q) => fixed(q, f);
  const cuts = [...new Set([1.2, 2.1, 13.57, 13.61, 16.62, TIP, ...SPANS.spoil.flat().map((x, i) => x + (i % 2 ? 0.004 : -0.004)), SPANS.slat[0][0] - 0.01, SPANS.slat[0][1] + 0.01, SPANS.slat[1][0] - 0.01, SPANS.slat[4][1] + 0.01])].sort((a, b) => a - b), fix = [];
  for (let i = 0; i + 1 < cuts.length; i++) { const a = cuts[i], b = cuts[i + 1], m = (a + b) / 2; fix.push(loft(wingAt, stations(a, b), ring({ slat: m > 2.74 && m < 5.23 || m > 6.19 && m < 16.73, spoil: hit(SPANS.spoil, m), flap: m > 2.1 && m < 13.57, hinge: m > 13.61 && m < 16.62 ? HINGE.ail : undefined }))); }
  add(merge(fix), mat.skin); add(loft(wingAt, [TIP, TIP + 0.1, TIP + 0.2, TIP + 0.3], ring()), mat.skin); add(loft(wingAt, [...seq(TIP + 0.3, TIP + BEND, 6), ...seq(TIP + BEND, TOP - 0.3, 4).slice(1), ...seq(TOP - 0.3, TOP, 8).slice(1)], ring()), mat.tip);
  const make = (name, rings, m, H, T) => SPANS[name].map(([a, b]) => { const h = typeof H === 'function' ? H(wingAt(a)) : H, o = add(loft(wingAt, stations(a, b), rings, point(wingAt, a, h[0], h[1])), m); return new Part(name, o, wingAt, a, b, H, T); });
  const out = { group: g, flap: make('flap', flapRing, mat.skin, HINGE.flap, (q) => travel('flap', q)), slat: make('slat', slatRing, mat.metal, HINGE.slat, (q) => travel('slat', q)), spoil: make('spoil', spoilRing, mat.skin, (q) => [SPOIL + 0.003, upper(SPOIL + 0.003, q) - 0.003]), ail: make('ail', (q) => tabRing(q, HINGE.ail), mat.skin, (q) => [HINGE.ail, mean(HINGE.ail, q.m)]), pods: [] };
  // rails of the slats
  for (const [i, [a, b]] of SPANS.slat.entries()) for (const k of [0.22, 0.78]) { const s = lerp(a, b, k), q = wingAt(s), p = V(...point(wingAt, s, 0.07, 0.008)).sub(out.slat[i].ends[0].p), r = add(new THREE.BoxGeometry(0.035, 0.016 * q.ch, 0.11 * q.ch), mat.rail, out.slat[i].mesh); r.position.copy(p).add(V(0, 0, 0.045 * q.ch)); r.rotation.y = 0.45; }
  // fairings of the flap tracks: the rear half follows the flap
  for (const s of [6.75, 9.4, 12.1]) {
    const q = wingAt(s), L = 0.34 * Math.sqrt(q.ch / 3), w = 0.15, c0 = 0.46, c1 = 1.10, body = (a, b, o) => { const at = (c) => { const u = clamp((c - c0) / (c1 - c0), 0, 1), r = Math.max(0.02, (u < 0.45 ? Math.sin(u / 0.45 * Math.PI / 2) ** 0.75 : Math.cos((u - 0.45) / 0.55 * Math.PI / 2) ** 0.85)), p = point(wingAt, s, Math.min(c, 1), lower(Math.min(c, 1), q)); return { c, r, x: p[0], y: p[1] + 0.01 - (c > 1 ? (c - 1) * 0.1 : 0), z: q.z + c * q.ch }; }, N = 20, pos = [], idx = [], zs = seq(a, b, 14); for (const c of zs) { const e = at(c); for (let j = 0; j <= N; j++) { const t = j / N * Math.PI * 2; pos.push(e.x + w * e.r * Math.sin(t) - o.x, e.y + (Math.cos(t) > 0 ? 0.03 : L) * e.r * Math.cos(t) - o.y, e.z - o.z); } } for (let i = 0; i < 14; i++) for (let j = 0; j < N; j++) { const k = i * (N + 1) + j, n = k + N + 1; idx.push(k, k + 1, n, n, k + 1, n + 1); } const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0.94), 3)); geo.setIndex(idx); geo.computeVertexNormals(); return geo; };
    add(body(c0, 0.80, V()), mat.skin); const o = V(...point(wingAt, s, 0.79, lower(0.79, q))).add(V(0, -0.05, 0)), piv = add(body(0.775, c1, o), mat.skin); piv.position.copy(o); out.pods.push(piv);
  }
  return out;
}
/** A tail surface with its rudder or elevator, hinged between the stations a and b of at() */
export function buildTail(at, { from, to, a, b, hinge }, mat) {
  const g = new THREE.Group(), add = (geo) => { const o = new THREE.Mesh(geo, mat); o.castShadow = o.receiveShadow = true; g.add(o); return o; }, H = (q) => [hinge, mean(hinge, q.m ?? 0)], h = H(at(a)), L = [];
  if (a - 0.012 > from) L.push(loft(at, stations(from, a - 0.012), (q) => fixed(q))); L.push(loft(at, stations(Math.max(from, a - 0.012), b + 0.012), (q) => fixed(q, { hinge }))); if (to > b + 0.012) L.push(loft(at, [b + 0.012, ...seq(b + 0.012, to, 8).slice(1)], (q) => fixed(q)));
  add(merge(L)); return { group: g, tab: new Part('tab', add(loft(at, stations(a, b), (q) => tabRing(q, hinge), point(at, a, h[0], h[1]))), at, a, b, H) };
}
