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
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat);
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
/** Where clouds may form: r large cells with cauliflower edges */
export function cloudMap() {
  const S = 512, p = stretch(fbm(S, 5, 5, 61)), w = stretch(worley2(S, 9, 71)), w2 = stretch(worley2(S, 26, 81)), r = new Float32Array(S * S);
  for (let i = 0; i < r.length; i++) r[i] = p[i] * 0.5 + w[i] * 0.34 + w2[i] * 0.16;
  // make the value a rank, so that « cover 0.4 » really covers four tenths of the sky
  const order = [...r.keys()].sort((a, b) => r[a] - r[b]); order.forEach((i, k) => { r[i] = k / r.length; });
  return texture(S, [r, p, w, w2]);
}
/** Billows for the cloud volume: r coarse Worley, g fine Worley */
export function cloudVolume(S = 48) {
  const d = new Uint8Array(S * S * S * 2), lay = [[4, 0, 0.62], [9, 0, 0.38], [12, 1, 0.6], [24, 1, 0.4]];
  const acc = [new Float32Array(S * S * S), new Float32Array(S * S * S)];
  for (const [n, ch, amp] of lay) {
    const pts = new Float32Array(n * n * n * 3);
    for (let i = 0; i < n * n * n; i++) for (let k = 0; k < 3; k++) pts[i * 3 + k] = hash(i, n, k + 3);
    for (let z = 0, i = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++, i++) {
      const u = x / S * n, v = y / S * n, w = z / S * n, a = u | 0, b = v | 0, c = w | 0; let m = 9;
      for (let r = -1; r < 2; r++) for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) {
        const k = (((c + r + n) % n) * n * n + ((b + q + n) % n) * n + (a + p + n) % n) * 3;
        const dx = a + p + pts[k] - u, dy = b + q + pts[k + 1] - v, dz = c + r + pts[k + 2] - w, e = dx * dx + dy * dy + dz * dz;
        if (e < m) m = e;
      }
      acc[ch][i] += amp * (1 - Math.min(1, Math.sqrt(m)));
    }
  }
  for (let i = 0; i < S * S * S; i++) { d[i * 2] = Math.min(255, acc[0][i] * 300); d[i * 2 + 1] = Math.min(255, acc[1][i] * 300); }
  const t = new THREE.Data3DTexture(d, S, S, S);
  t.format = THREE.RGFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}
