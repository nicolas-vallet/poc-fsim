// Tiling noise textures, made once at start.
import * as THREE from 'three';
import { hash } from '../geo.js';

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
function grid2(n, seed) { const g = new Float32Array(n * n); for (let i = 0; i < n * n; i++) g[i] = hash(i, seed, 7); return g; }
function value2(g, n, u, v) {
  const x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y), a = fade(x - i), b = fade(y - j);
  const q = (p, r) => g[((r % n) + n) % n * n + ((p % n) + n) % n];
  return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b;
}
function fbm(size, base, oct, seed, gain = 0.5) {
  const o = new Float32Array(size * size); let amp = 1, sum = 0;
  for (let k = 0; k < oct; k++) {
    const n = base << k, g = grid2(n, seed + k); sum += amp;
    for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) o[i] += amp * value2(g, n, x / size, y / size);
    amp *= gain;
  }
  for (let i = 0; i < o.length; i++) o[i] /= sum;
  return o;
}
function worley2(size, n, seed) {
  const o = new Float32Array(size * size);
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const u = x / size * n, v = y / size * n, a = u | 0, b = v | 0; let m = 9;
    for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) {
      const ca = (a + p + n) % n, cb = (b + q + n) % n, dx = a + p + hash(ca, cb, seed) - u, dy = b + q + hash(ca, cb, seed + 1) - v;
      m = Math.min(m, dx * dx + dy * dy);
    }
    o[i] = 1 - Math.min(1, Math.sqrt(m));
  }
  return o;
}
function stretch(a) { let lo = 9, hi = -9; for (const v of a) { lo = Math.min(lo, v); hi = Math.max(hi, v); } return a.map((v) => (v - lo) / (hi - lo)); }
function texture(size, chans) {
  const d = new Uint8Array(size * size * 4);
  chans.forEach((c, k) => { for (let i = 0; i < c.length; i++) d[i * 4 + k] = c[i] * 255; });
  return wrap(new THREE.DataTexture(d, size, size, THREE.RGBAFormat));
}
function wrap(t) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
/** r: grain, g: clumps, b: broad patches, a: blades and ruts */
export function groundNoise() {
  const S = 512, r = stretch(fbm(S, 32, 4, 11, 0.75)), g = stretch(worley2(S, 28, 31)), f = fbm(S, 8, 5, 41), b = stretch(fbm(S, 4, 6, 21)), a = new Float32Array(S * S);
  for (let i = 0; i < g.length; i++) g[i] = g[i] * 0.65 + f[i] * 0.35;
  const w = fbm(S, 64, 3, 51, 0.8);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) a[y * S + x] = w[y * S + ((x + (w[((y >> 3) * S + x)] * 24 | 0)) % S)];
  return texture(S, [r, g, b, stretch(a)]);
}
/** Broken ground, as a relief: r, g slope, b height, a hollows */
export function rockTexture(S = 1024) {
  const h = new Float32Array(S * S), a = fbm(S, 6, 7, 91, 0.58), w = worley2(S, 14, 97), c = worley2(S, 46, 99), f = fbm(S, 9, 5, 95);
  for (let i = 0; i < h.length; i++) { const ridge = 1 - Math.abs(2 * f[i] - 1); h[i] = a[i] * 0.55 + ridge ** 3 * 0.24 + (1 - w[i]) * 0.16 + (1 - c[i]) * 0.10; }
  const n = stretch(h), d = new Uint8Array(S * S * 4), at = (x, y) => n[((y + S) % S) * S + (x + S) % S];
  for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i++) {
    const m = (at(x - 5, y) + at(x + 5, y) + at(x, y - 5) + at(x, y + 5)) / 4;
    d[i * 4] = clampByte(128 + (at(x - 1, y) - at(x + 1, y)) * 1500); d[i * 4 + 1] = clampByte(128 + (at(x, y - 1) - at(x, y + 1)) * 1500); d[i * 4 + 2] = n[i] * 255; d[i * 4 + 3] = clampByte(150 + (n[i] - m) * 1500);
  }
  return wrap(new THREE.DataTexture(d, S, S, THREE.RGBAFormat));
}
/** Cabin surfaces: r leather grain, g smudges, b scratches, a specks of dust */
export function cabinTexture(S = 512) {
  const r = stretch(worley2(S, 60, 201)), g = stretch(fbm(S, 5, 6, 211, 0.6)), b = new Float32Array(S * S), a = new Float32Array(S * S); let n = 1; const rnd = () => hash(n++, 223);
  for (let i = 0; i < 520; i++) { let x = rnd() * S, y = rnd() * S, d = rnd() * 6.28, l = 8 + 90 * rnd() ** 3, v = 0.2 + 0.8 * rnd() ** 3, c = (rnd() - 0.5) * 0.02; for (let k = 0; k < l; k++) { const q = ((y | 0) + S) % S * S + ((x | 0) + S) % S; b[q] = Math.max(b[q], v * Math.sin(Math.PI * k / l)); x += Math.cos(d); y += Math.sin(d); d += c; } }
  for (let i = 0; i < 1500; i++) { const x = rnd() * S | 0, y = rnd() * S | 0, v = 0.3 + 0.7 * rnd(), R = rnd() < 0.05 ? 1 : 0; for (let j = -R; j <= R; j++) for (let k = -R; k <= R; k++) a[((y + j + S) % S) * S + (x + k + S) % S] = v; }
  return texture(S, [r, g, b, a]);
}
const clampByte = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
/** Where clouds may form: r large cells with cauliflower edges */
export function cloudMap() {
  const S = 512, p = stretch(fbm(S, 5, 5, 61)), w = stretch(worley2(S, 9, 71)), w2 = stretch(worley2(S, 26, 81)), r = new Float32Array(S * S);
  for (let i = 0; i < r.length; i++) r[i] = p[i] * 0.5 + w[i] * 0.34 + w2[i] * 0.16;
  // make the value a rank, so that « cover 0.4 » really covers four tenths of the sky
  const order = [...r.keys()].sort((a, b) => r[a] - r[b]); order.forEach((i, k) => { r[i] = k / r.length; });
  return texture(S, [r, p, w, w2]);
}
/** Cloud volume: r billows joined by smooth noise, g fine billows */
export function cloudVolume(S = 64) {
  const N3 = S * S * S, d = new Uint8Array(N3 * 2), acc = [new Float32Array(N3), new Float32Array(N3)], per = new Float32Array(N3);
  const noise = (n, seed, amp, out) => {
    const g = new Float32Array(n * n * n); for (let i = 0; i < g.length; i++) g[i] = hash(i, seed, 5); const ix = [], f = [];
    for (let x = 0; x < S; x++) { const u = x / S * n, a = u | 0; ix.push(a, (a + 1) % n); f.push(fade(u - a)); }
    for (let z = 0, i = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++, i++) {
      const x0 = ix[x * 2], x1 = ix[x * 2 + 1], y0 = ix[y * 2] * n, y1 = ix[y * 2 + 1] * n, z0 = ix[z * 2] * n * n, z1 = ix[z * 2 + 1] * n * n, a = f[x], b = f[y], c = f[z];
      const p = (g[z0 + y0 + x0] * (1 - a) + g[z0 + y0 + x1] * a) * (1 - b) + (g[z0 + y1 + x0] * (1 - a) + g[z0 + y1 + x1] * a) * b, q = (g[z1 + y0 + x0] * (1 - a) + g[z1 + y0 + x1] * a) * (1 - b) + (g[z1 + y1 + x0] * (1 - a) + g[z1 + y1 + x1] * a) * b;
      out[i] += amp * (p * (1 - c) + q * c);
    }
  };
  for (const [n, amp] of [[4, 0.5], [8, 0.27], [16, 0.15], [32, 0.08]]) noise(n, n, amp, per);
  for (const [n, ch, amp] of [[4, 0, 0.55], [8, 0, 0.3], [16, 0, 0.15], [10, 1, 0.55], [21, 1, 0.45]]) {
    const pts = new Float32Array(n * n * n * 3); for (let i = 0; i < n * n * n; i++) for (let k = 0; k < 3; k++) pts[i * 3 + k] = hash(i, n, k + 3);
    const o = acc[ch], m2 = new Float32Array(N3).fill(9), W = S / n;
    // each point reaches one cell around its own: visit points, not texels
    for (let c = 0, q = 0; c < n; c++) for (let b = 0; b < n; b++) for (let a = 0; a < n; a++, q += 3) {
      const px = (a + pts[q]) * W, py = (b + pts[q + 1]) * W, pz = (c + pts[q + 2]) * W;
      for (let z = Math.ceil(pz - W); z <= pz + W; z++) for (let y = Math.ceil(py - W); y <= py + W; y++) { const e = (z - pz) ** 2 + (y - py) ** 2, row = (((z + S) % S) * S + (y + S) % S) * S; for (let x = Math.ceil(px - W); x <= px + W; x++) { const k = row + (x + S) % S, v = (e + (x - px) ** 2) / (W * W); if (v < m2[k]) m2[k] = v; } }
    }
    for (let i = 0; i < N3; i++) o[i] += amp * (1 - Math.min(1, Math.sqrt(m2[i])));
  }
  const p = stretch(per), w = stretch(acc[0]), g = stretch(acc[1]);
  for (let i = 0; i < N3; i++) { d[i * 2] = clampByte(((p[i] * 0.42 + w[i] * 0.72 - 0.56) * 1.75 + 0.56) * 255); d[i * 2 + 1] = g[i] * 255; }
  const t = new THREE.Data3DTexture(d, S, S, S);
  t.format = THREE.RGFormat; t.type = THREE.UnsignedByteType; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}
