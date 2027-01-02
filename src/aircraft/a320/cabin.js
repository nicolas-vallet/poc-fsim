// Shapes of the flight deck of the A320neo: bevelled keys and plates, knobs, cushions, frames of the windows. Nothing here knows the aircraft systems.
import * as THREE from 'three';
import { station, flank } from './airframe.js';
import { lerp, clamp, smooth } from '../../geo.js';

const V = (...a) => new THREE.Vector3(...a), TAU = Math.PI * 2;
const geometry = (pos, nor, idx, uv) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); if (nor) g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); else g.computeVertexNormals(); return g; };
const outline = (w, h, r, n = 5) => { const p = []; for (const [sx, sy, a] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= n; i++) { const t = (a + i / n) * Math.PI / 2; p.push([sx * (w / 2 - r) + r * Math.cos(t), sy * (h / 2 - r) + r * Math.sin(t)]); } return p; };
/** Plate with rounded corners and a bevelled edge, front face at z = 0 (or at d for a key that starts at 0). Flat shading at the edges, no seams.
 *  map: [x, y, W, H], where it lies on a painting, to take its texture from there */
export function slab(w, h, d, { r = 0.002, b = 0.0008, top = 0, map = null, n = 4, dish = 0 } = {}) {
  const rings = [[outline(w, h, r, n), top - d], [outline(w, h, r, n), top - b], [outline(w - b * 1.2, h - b * 1.2, Math.max(r - b * 0.6, 0.0001), n), top - b * 0.3], [outline(w - b * 2.4, h - b * 2.4, Math.max(r - b * 1.2, 0.0001), n), top]], pos = [], idx = [], uv = [], put = (x, y, z) => { pos.push(x, y, z); if (map) { const f = w >= map[2] ? 1 : 0.97; uv.push((map[0] + x * f) / map[2] + 0.5, (map[1] + y * f) / map[3] + 0.5); } else uv.push(x / w + 0.5, y / h + 0.5); return pos.length / 3 - 1; }, N = rings[0][0].length;
  for (let k = 0; k < 3; k++) { const o = pos.length / 3; for (const [p, z] of [rings[k], rings[k + 1]]) for (const [x, y] of p) put(x, y, z); for (let i = 0; i < N; i++) { const j = (i + 1) % N; idx.push(o + i, o + j, o + N + i, o + N + i, o + j, o + N + j); } }
  const c = put(0, 0, top - dish), o = c + 1; for (const [x, y] of rings[3][0]) put(x, y, top); for (let i = 0; i < N; i++) idx.push(c, o + i, o + (i + 1) % N); return geometry(pos, null, idx, uv);
}
export function join(list) { const pos = [], nor = [], uv = [], idx = []; for (const g of list) { const o = pos.length / 3; for (const v of g.attributes.position.array) pos.push(v); for (const v of g.attributes.normal.array) nor.push(v); for (const v of g.attributes.uv?.array ?? new Array(g.attributes.position.count * 2).fill(0)) uv.push(v); const ix = g.index ?? { array: Array.from({ length: g.attributes.position.count }, (_, i) => i) }; for (const i of ix.array) idx.push(i + o); } return geometry(pos, nor, idx, uv); }
/** A frame: a plate with a hole, both with rounded corners; the edge of the hole slopes inwards */
export function bezel(w, h, iw, ih, d, { r = 0.005, ir = 0.004, b = 0.0014, slope = 0.0022 } = {}) {
  const N = 6, L = [[outline(w, h, r, N), 0], [outline(w, h, r, N), d - b], [outline(w - b * 0.7, h - b * 0.7, r, N), d - b * 0.3], [outline(w - b * 2, h - b * 2, r - b * 0.6, N), d], [outline(iw + slope * 2, ih + slope * 2, ir + slope, N), d], [outline(iw + slope * 1.4, ih + slope * 1.4, ir + slope * 0.7, N), d - b * 0.5], [outline(iw, ih, ir, N), 0.0004]], pos = [], idx = [], uv = [], M = L[0][0].length;
  for (let k = 0; k + 1 < L.length; k++) { const o = pos.length / 3; for (const [p, z] of [L[k], L[k + 1]]) for (const [x, y] of p) { pos.push(x, y, z); uv.push(x / w + 0.5, y / h + 0.5); } for (let i = 0; i < M; i++) { const j = (i + 1) % M; idx.push(o + i, o + j, o + M + i, o + M + i, o + j, o + M + j); } } return geometry(pos, null, idx, uv);
}
/** Turned knob with flutes, along y, base at -h / 2. flat: a bar across it, as on the selectors */
export function knob(r, h, { flutes = 20, bar = false } = {}) {
  const P = [[0, h / 2 - 0.0005], [r * 0.52, h / 2 - 0.0005], [r * 0.60, h / 2 - 0.0001], [r * 0.80, h / 2], [r * 0.91, h / 2 - r * 0.06], [r * 0.96, h / 2 - r * 0.18], [r * 0.98, h * 0.1], [r, -h * 0.26], [r * 1.02, -h * 0.30], [r * 1.24, -h * 0.34], [r * 1.30, -h * 0.40], [r * 1.30, -h / 2]], n = flutes * 6, pos = [], idx = [];
  for (const [q, y] of P) for (let i = 0; i <= n; i++) { const a = i / n * TAU, cut = q > r * 0.85 && q < r * 1.01 ? 1 - 0.055 * (0.5 + 0.5 * Math.cos(a * flutes)) ** 2 : 1; pos.push(q * cut * Math.sin(a), y, q * cut * Math.cos(a)); }
  for (let k = 0; k + 1 < P.length; k++) for (let i = 0; i < n; i++) { const a = k * (n + 1) + i, b = a + n + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); } const g = geometry(pos, null, idx); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(pos.length / 3 * 2).fill(0), 2)); if (!bar) return g;
  const q = slab(r * 0.62, r * 2.25, h * 0.55, { r: r * 0.28, b: r * 0.10, top: h * 0.42 }).rotateX(-Math.PI / 2).translate(0, h * 0.28, 0); return join([g, q]);
}
/** Cushion: w, h, d; the lower e, the squarer it is */
export function pillow(w, h, d, e = 0.32, nu = 40, nv = 24) {
  const pos = [], idx = [], f = (v, k) => Math.sign(v) * Math.abs(v) ** k, uv = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const a = f(Math.sin((i / nu * 2 - 1) * Math.PI / 2), 1), u = i / nu * TAU, v = (j / nv - 0.5) * Math.PI; void a; const cv = f(Math.cos(v), e); pos.push(w / 2 * cv * f(Math.cos(u), e), h / 2 * f(Math.sin(v), e), d / 2 * cv * f(Math.sin(u), e)); uv.push(i / nu, j / nv); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); } const g = geometry(pos, null, idx, uv), q = g.attributes.normal; for (let j = 0; j <= nv; j++) { const a = j * (nu + 1), b = a + nu, v = V(q.getX(a) + q.getX(b), q.getY(a) + q.getY(b), q.getZ(a) + q.getZ(b)).normalize(); q.setXYZ(a, v.x, v.y, v.z); q.setXYZ(b, v.x, v.y, v.z); } return g;
}

// ---- windows: the same outlines as in the shader that cuts the hull (WINDOWS in airframe.js)
const edge = (x, y, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return ((x - a[0]) * dy - (y - a[1]) * dx) / l; }, smax = (a, b) => { const h = Math.max(0.06 - Math.abs(a - b), 0) / 0.06; return Math.max(a, b) + h * h * 0.015; }, quad = (x, y, a, b, c, d) => smax(smax(edge(x, y, a, b), edge(x, y, c, d)), smax(edge(x, y, b, c), edge(x, y, d, a)));
const post = (x, y) => x - (1.135 - 0.41 * (y - 0.46)), depthAt = (x, y) => { let a = 1.0, b = 4.3; for (let i = 0; i < 40; i++) { const m = (a + b) / 2, [, top, bot] = station(m); if (y < top && y > bot && flank(m, y) > x) b = m; else a = m; } return b; };
export const PANES = { front: { c: [0.5, 0.86], f: (x, y) => Math.max(quad(x, y, [0.035, 0.5], [1.1, 0.46], [0.79, 1.215], [0.035, 1.3]), post(x, y) * 1.5), at: (x, y) => [x, y, depthAt(Math.max(x, 0), y)] },
  slide: { c: [3.16, 0.82], f: (z, y) => Math.max(quad(z, y, [2.42, 0.46], [3.36, 0.42], [3.42, 1.22], [3.04, 1.24]), -post(flank(z, y), y) * 1.5), at: (z, y) => [flank(z, y), y, z] }, aft: { c: [3.76, 0.84], f: (z, y) => quad(z, y, [3.46, 0.43], [4.06, 0.62], [3.95, 1.12], [3.5, 1.215]), at: (z, y) => [flank(z, y), y, z] } };
/** Frame round a window of the right side. prof: [distance from the edge of the glass, depth under the skin, shade] */
export function windowFrame({ c, f, at }, prof, n = 128) {
  const pos = [], col = [], idx = [], rim = (a, d) => { let lo = 0, hi = 1.6; const s = Math.sin(a), k = Math.cos(a); for (let i = 0; i < 34; i++) { const m = (lo + hi) / 2; if (f(c[0] + k * m, c[1] + s * m) < d) lo = m; else hi = m; } return [c[0] + k * lo, c[1] + s * lo]; };
  for (let i = 0; i <= n; i++) for (const [d, h, shade] of prof) { const p = at(...rim(i / n * TAU, d)), [w, top, bot] = station(p[2]), r = (top - bot) / 2, mid = (top + bot) / 2, nx = p[0] / w ** 2, ny = (p[1] - mid) / r ** 2, l = Math.hypot(nx, ny) || 1; pos.push(p[0] - nx / l * h, p[1] - ny / l * h, p[2] + h * 0.7 * smooth(3.4, 2, p[2])); col.push(shade, shade, shade); }
  const M = prof.length; for (let i = 0; i < n; i++) for (let k = 0; k + 1 < M; k++) { const a = i * M + k, b = a + M; idx.push(a, a + 1, b, b, a + 1, b + 1); } const g = geometry(pos, null, idx); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); const q = g.attributes.normal; for (let k = 0; k < M; k++) { const a = k, b = n * M + k, v = V(q.getX(a) + q.getX(b), q.getY(a) + q.getY(b), q.getZ(a) + q.getZ(b)).normalize(); q.setXYZ(a, v.x, v.y, v.z); q.setXYZ(b, v.x, v.y, v.z); } return g;
}
/** Height of the lining of the ceiling */
export const ceiling = (x, z, inset = 0.06) => { const [w, top, bot] = station(z), ww = w - inset; return (top + bot) / 2 + ((top - bot) / 2 - inset) * Math.sqrt(1 - clamp(x / ww, -1, 1) ** 2); };
/** A wall that rises from the edge of a panel to the ceiling. pts: corners in order, [x, y, z] */
export function skirt(pts, step = 12) { const pos = [], idx = []; let m = 0; pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]; for (let k = 0; k <= step; k++) { const t = k / step, x = lerp(a[0], b[0], t), y = lerp(a[1], b[1], t), z = lerp(a[2], b[2], t); pos.push(x, y, z, x * 1.06, Math.max(y + 0.002, ceiling(x, z, 0.045)), z); if (k < step) { const o = m + k * 2; idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); } } m += (step + 1) * 2; }); return geometry(pos, null, idx); }
/** Round bar bent through points */
export const rod = (pts, r, n = 24, seg = 10) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => V(...p)), false, 'centripetal'), n, r, seg);
/** Flat strap that follows points, its width across the direction w */
export function strap(pts, w, across, n = 24) { const c = new THREE.CatmullRomCurve3(pts.map((p) => V(...p))), a = V(...across).normalize().multiplyScalar(w / 2), pos = [], idx = [], uv = []; for (let i = 0; i <= n; i++) { const p = c.getPoint(i / n); pos.push(p.x - a.x, p.y - a.y, p.z - a.z, p.x + a.x, p.y + a.y, p.z + a.z); uv.push(0, i / n, 1, i / n); if (i < n) { const o = i * 2; idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3); } } return geometry(pos, null, idx, uv); }
