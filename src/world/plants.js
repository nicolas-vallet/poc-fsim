// Pictures of plants, grown leaf by leaf in three dimensions when the page opens, then flattened with the
// direction each leaf faces, so that the sun can light them from any side.
import * as THREE from 'three';
import { hash } from '../geo.js';

export const KINDS = ['feuillu', 'eucalyptus', 'buisson', 'cardon', 'epicea', 'meleze', 'tipa', 'peuplier', 'pin', 'cypres', 'olivier', 'palmier'];
/** Width of each picture relative to its height */
export const WIDTH = [1, 0.62, 1.3, 0.55, 0.52, 0.5, 1.5, 0.3, 1.1, 0.22, 1.1, 0.75];
const S = 256, COLS = 4, ROWS = 3;

export function plantAtlas() {
  const W = S * COLS, H = S * ROWS, px = new Uint8Array(W * H * 4); let n = 1; const rnd = () => hash(n++, 177);
  KINDS.forEach((name, k) => {
    n = 1000 * k + 1; const col = new Float32Array(S * S * 4), depth = new Float32Array(S * S).fill(-9), asp = WIDTH[k];
    // x across, y up (0..1), z towards the eye, all in heights of the plant
    const leaf = (x, y, z, r, nx, ny, nz, shade, flat = 0.6, turn = rnd() * 3.14) => {
      const cx = (x / asp + 0.5) * S, cy = (1 - y) * S, rx = r * S / asp, ry = r * S, R = Math.max(rx, ry, 0.7), c = Math.cos(turn), s = Math.sin(turn);
      for (let j = Math.max(0, Math.floor(cy - R)); j <= Math.min(S - 1, cy + R); j++) for (let i = Math.max(0, Math.floor(cx - R)); i <= Math.min(S - 1, cx + R); i++) {
        const u = (i + 0.5 - cx) / Math.max(rx, 0.7), v = (j + 0.5 - cy) / Math.max(ry, 0.7), a = u * c + v * s, b = (-u * s + v * c) / flat; if (a * a + b * b > 1) continue;
        const q = j * S + i; if (z < depth[q]) continue; depth[q] = z; col[q * 4] = nx; col[q * 4 + 1] = ny; col[q * 4 + 2] = shade; col[q * 4 + 3] = 1;
      }
    };
    const wood = (a, b, w0, w1) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), m = Math.ceil(d * S * 1.5); for (let i = 0; i <= m; i++) { const t = i / m, w = w0 + (w1 - w0) * t; for (let e = -2; e <= 2; e++) { const o = e / 2; leaf(a[0] + (b[0] - a[0]) * t + o * w, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t + w * Math.sqrt(1 - o * o * 0.96), w * 0.45, o * 0.9, 0.1, 0.5, 0.06 + 0.10 * rnd(), 1, 0); } } };
    // leaves over the skin of a cluster; the deeper inside the crown, the darker
    const cluster = (c, r, count, size, core, R) => { for (let i = 0; i < count; i++) {
      const u = rnd() * 2 - 1, a = rnd() * 6.2832, q = Math.sqrt(1 - u * u), d = [q * Math.cos(a), u, q * Math.sin(a)], k = Math.cbrt(0.25 + 0.75 * rnd()), x = c[0] + d[0] * r * k, y = c[1] + d[1] * r * 0.82 * k, z = c[2] + d[2] * r * k;
      const out = Math.hypot((x - core[0]) / R[0], (y - core[1]) / R[1], (z - core[2]) / R[2]), sh = Math.min(1, 0.30 + 0.62 * out ** 1.6) * (0.80 + 0.2 * d[1]) * (0.78 + 0.44 * rnd());
      const g = [(x - core[0]) / R[0], (y - core[1]) / R[1], (z - core[2]) / R[2]], e = [d[0] * 0.75 + g[0] * 0.6 + (rnd() - 0.5) * 0.9, d[1] * 0.75 + g[1] * 0.6 + 0.12 + (rnd() - 0.5) * 0.9, d[2] * 0.75 + g[2] * 0.6 + (rnd() - 0.5) * 0.9], l = Math.hypot(...e) || 1;
      leaf(x, y, z, size * (0.6 + 0.8 * rnd()), e[0] / l, e[1] / l, e[2] / l, Math.max(0.26, Math.min(1, sh)));
    } };
    const crown = (core, R, m, r, count, size, base, w) => { for (let i = 0; i < m; i++) {
      const u = rnd() * 2 - 1, a = rnd() * 6.2832, q = Math.sqrt(1 - u * u), k = 0.45 + 0.5 * Math.sqrt(rnd()), c = [core[0] + q * Math.cos(a) * R[0] * k, core[1] + u * R[1] * k, core[2] + q * Math.sin(a) * R[2] * k];
      if (w) wood(base, c, w * 0.45, w * 0.12); cluster(c, r * (0.7 + 0.6 * rnd()), count, size, core, R);
    } };
    const conifer = (levels, rBase, top, droop, count, size, open) => { wood([0, 0, 0], [0, 0.97, 0], 0.016, 0.003); for (let i = 0; i < levels; i++) { const t = i / levels, y = 0.07 + 0.89 * t, R = rBase * (1 - t) ** 0.85 * (0.82 + 0.36 * rnd()) + top, m = 7 + (rnd() * 4 | 0), a0 = rnd() * 6.28; for (let b = 0; b < m; b++) {
      const a = a0 + b / m * 6.2832 + rnd() * 0.3, L = R * (0.72 + 0.5 * rnd()), cnt = Math.ceil(count * (L / rBase + 0.15)); for (let q = 0; q < cnt; q++) { const f = Math.sqrt(rnd()), w = (1 - f * 0.75) * L * 0.34 * (rnd() - 0.5) * 2, x = Math.cos(a) * L * f - Math.sin(a) * w, z = Math.sin(a) * L * f + Math.cos(a) * w, yy = y - droop * f * f * L - rnd() * 0.028 * (1 - f * 0.5) + 0.012 * f; if (rnd() < open) continue;
        leaf(x, yy, z, size * (0.6 + 0.7 * rnd()), Math.cos(a) * 0.6 + (rnd() - 0.5) * 0.7, 0.45 + (rnd() - 0.5) * 0.8, Math.sin(a) * 0.6, Math.max(0.26, Math.min(1, (0.24 + 0.62 * f) * (0.72 + 0.5 * rnd()) + 0.08 * t)), 0.45, a * 0 + 0.3 + rnd() * 0.5); } } } };
    if (name === 'feuillu') { wood([0, 0, 0], [0.01, 0.34, 0], 0.028, 0.02); crown([0, 0.61, 0], [0.37, 0.30, 0.37], 34, 0.14, 560, 0.0095, [0.01, 0.3, 0], 0.03); }
    if (name === 'eucalyptus') { wood([0, 0, 0], [0.02, 0.9, 0], 0.016, 0.004); crown([0.01, 0.64, 0], [0.21, 0.29, 0.21], 30, 0.085, 340, 0.0085, [0.01, 0.35, 0], 0.02); }
    if (name === 'buisson') { for (let i = 0; i < 9; i++) wood([0, 0, 0], [(rnd() - 0.5) * 0.9, 0.6 + rnd() * 0.3, (rnd() - 0.5) * 0.6], 0.012, 0.004); crown([0, 0.5, 0], [0.56, 0.44, 0.5], 26, 0.17, 330, 0.014, null, 0); }
    if (name === 'cardon') {
      const stem = (x, y0, y1, r) => { const m = Math.ceil((y1 - y0) * S); for (let j = 0; j <= m; j++) { const y = y0 + (y1 - y0) * j / m, e = Math.min(1, (y1 - y) / r), rr = r * Math.sqrt(1 - (1 - e) ** 2 * 0.92); for (let i = -12; i <= 12; i++) { const o = i / 12 * 0.98, rib = Math.sin(Math.asin(o) * 9); leaf(x + o * rr, y, rr * Math.sqrt(1 - o * o), 0.0042, o * 0.85 + 0.25 * Math.cos(Math.asin(o) * 9), (1 - e) * 0.7, 0.5, 0.66 + 0.2 * rib + (rnd() < 0.10 ? 0.2 : 0), 1, 0); } } };
      stem(0, 0, 0.97, 0.062); stem(-0.155, 0.36, 0.72, 0.042); stem(0.16, 0.44, 0.84, 0.044); for (let i = 0; i < 26; i++) { const t = i / 25; leaf(-0.155 * t, 0.345 + 0.03 * (1 - t), 0.02, 0.036, 0, -0.3, 0.8, 0.6, 1, 0); leaf(0.16 * t, 0.425 + 0.03 * (1 - t), 0.02, 0.037, 0, -0.3, 0.8, 0.6, 1, 0); }
    }
    if (name === 'epicea') conifer(34, 0.215, 0.012, 0.55, 300, 0.0085, 0);
    if (name === 'meleze') conifer(34, 0.205, 0.014, 0.30, 190, 0.0075, 0.1);
    if (name === 'tipa') { wood([0, 0, 0], [0.02, 0.36, 0], 0.036, 0.026); for (let i = 0; i < 7; i++) { const a = i * 0.9; wood([0.02, 0.33, 0], [Math.cos(a) * 0.5, 0.64, Math.sin(a) * 0.4], 0.018, 0.006); } crown([0, 0.70, 0], [0.62, 0.20, 0.6], 44, 0.125, 460, 0.0105, null, 0); }
    if (name === 'peuplier') { wood([0, 0, 0], [0, 0.95, 0], 0.014, 0.003); crown([0, 0.52, 0], [0.085, 0.42, 0.085], 70, 0.050, 190, 0.0075, null, 0); }
    if (name === 'pin') { wood([0, 0, 0], [0.04, 0.3, 0.01], 0.03, 0.024); wood([0.04, 0.3, 0.01], [0.01, 0.66, 0], 0.024, 0.014); for (let i = 0; i < 8; i++) { const a = i * 0.8 + rnd() * 0.3; wood([0.03, 0.42 + 0.03 * i, 0], [Math.cos(a) * 0.36, 0.7 + 0.1 * rnd(), Math.sin(a) * 0.3], 0.012, 0.004); } crown([0.01, 0.76, 0], [0.43, 0.17, 0.43], 40, 0.105, 480, 0.0085, null, 0); }
    if (name === 'cypres') { wood([0, 0, 0], [0, 0.9, 0], 0.012, 0.003); crown([0, 0.42, 0], [0.066, 0.43, 0.066], 90, 0.036, 240, 0.006, null, 0); for (let i = 0; i < 6; i++) cluster([0, 0.80 + i * 0.03, 0], 0.046 - i * 0.006, 220, 0.005, [0, 0.8, 0], [0.05, 0.2, 0.05]); }
    if (name === 'olivier') { wood([0, 0, 0], [0.03, 0.22, 0], 0.05, 0.034); for (let i = 0; i < 6; i++) { const a = i * 1.05; wood([0.03, 0.2, 0], [Math.cos(a) * 0.3, 0.6, Math.sin(a) * 0.3], 0.022, 0.006); } crown([0, 0.62, 0], [0.42, 0.32, 0.42], 30, 0.13, 420, 0.0095, null, 0); }
    if (name === 'palmier') { wood([0, 0, 0], [0.01, 0.74, 0], 0.03, 0.026); for (let i = 0; i < 46; i++) { const a = i * 2.4, e = 1.25 - 1.9 * i / 46, L = 0.34; for (let j = 0; j <= 46; j++) { const t = j / 46, y = 0.75 + Math.sin(e) * L * t - 0.20 * t * t, r = Math.cos(e) * L * t; for (const q of [-1, 1]) { const w = q * 0.045 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.1)) * rnd(); leaf(Math.cos(a) * r - Math.sin(a) * w, y - Math.abs(w) * 0.5, Math.sin(a) * r + Math.cos(a) * w, 0.007, Math.cos(a) * 0.4, 0.7, Math.sin(a) * 0.4, 0.45 + 0.45 * t * rnd() + 0.1, 0.5); } } } }
    // fill around the leaves with their own colours, so that small sizes keep no dark rim
    let src = col; for (let pass = 0; pass < 6; pass++) { const o = src.slice(); for (let j = 1; j < S - 1; j++) for (let i = 1; i < S - 1; i++) { const q = (j * S + i) * 4; if (src[q + 2] > 0) continue; let m = 0, v = [0, 0, 0]; for (const d of [-4, 4, -S * 4, S * 4]) if (src[q + d + 2] > 0) { m++; for (let c = 0; c < 3; c++) v[c] += src[q + d + c]; } if (m) for (let c = 0; c < 3; c++) o[q + c] = v[c] / m; } src = o; }
    const X = (k % COLS) * S, Y = (k / COLS | 0) * S; for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const q = (j * S + i) * 4, o = ((H - 1 - Y - j) * W + X + i) * 4; px[o] = 128 + src[q] * 127; px[o + 1] = 128 + src[q + 1] * 127; px[o + 2] = (src[q + 2] || 0.5) * 255; px[o + 3] = col[q + 3] * (j < 2 || i < 2 || i > S - 3 ? 0 : 255); }
  });
  const t = new THREE.DataTexture(px, W, H, THREE.RGBAFormat); t.generateMipmaps = true; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}
