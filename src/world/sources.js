// Catalogue of sources. A region is described by whatever data exists for it: several layers, each
// with its own area and cell size. Everything that needs the world (mesh, physics, scenery) asks
// here, and gets the finest source available at that point, blended over its border with the next one.
import { toX, toZ, clamp, smooth, lerp, DEG, hash } from '../geo.js';

const mirror = (t) => { t = Math.abs(t) % 2; return t > 1 ? 2 - t : t; };   // beyond the data, the land goes on

export function unpackRelief(bytes, W, H) {
  const n = W * H, q = new Uint16Array(n);
  let left, up, upleft;
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    const z = bytes[i] | (bytes[i + n] << 8), d = (z >>> 1) ^ -(z & 1);
    left = x ? q[i - 1] : 0; up = y ? q[i - W] : 0; upleft = x && y ? q[i - W - 1] : 0;
    q[i] = d + left + up - upleft;
  }
  return q;   // half metres
}

export class Source {
  constructor(d) {
    Object.assign(this, d);
    const [w, s, e, n] = d.bounds;
    this.x0 = toX(w); this.x1 = toX(e); this.z0 = toZ(n); this.z1 = toZ(s);
    this.sx = this.x1 - this.x0; this.sz = this.z1 - this.z0;
    this.band = d.priority ? Math.min(this.sx, this.sz) * 0.06 : 0;
  }
  /** 0 outside, 1 well inside, a ramp along the border */
  weight(x, z) {
    if (!this.priority) return 1;
    const m = Math.min(x - this.x0, this.x1 - x, z - this.z0, this.z1 - z);
    return m <= 0 ? 0 : smooth(0, this.band, m);
  }
  touches(x0, z0, x1, z1) { return !this.priority || (x1 > this.x0 && x0 < this.x1 && z1 > this.z0 && z0 < this.z1); }
}

/** A runway whose slope changes, as [distance from its first end, height] pairs: breaks rounded over 60 m, one value every 4 m */
function profileTable(pts, len) {
  const at = (s) => { s = clamp(s, 0, pts.at(-1)[0]); const i = Math.max(1, pts.findIndex((p) => p[0] >= s)), [a, h] = pts[i - 1], [b, k] = pts[i]; return lerp(h, k, (s - a) / (b - a)); };
  const out = []; for (let s = 0; s <= len + 4; s += 4) { let h = 0; for (let d = -30; d <= 30; d += 6) h += at(s + d); out.push(h / 11); } return out;
}
const profileAt = (p, along) => { const t = clamp(along, 0, p.len) / 4, i = t | 0; return lerp(p.table[i], p.table[i + 1] ?? p.table[i], t - i); };

export class Catalog {
  constructor(descriptors, airports) {
    this.sources = descriptors.map((d) => new Source(d));
    this.layer = (name) => this.sources.filter((s) => s.layer === name).sort((a, b) => a.priority - b.priority);
    this.relief = this.layer('relief'); this.image = this.layer('image'); this.cover = this.layer('cover');
    this.pads = []; this.airports = airports;
  }
  /** Finest source of a layer around a rectangle, apart from the base one */
  finest(layer, x0, z0, x1, z1) {
    let best = null, most = 0;
    for (const s of this[layer]) {
      if (!s.priority || !s.touches(x0, z0, x1, z1)) continue;
      if (s.nested && (x0 < s.x0 + s.sx * 0.06 || x1 > s.x1 - s.sx * 0.06 || z0 < s.z0 + s.sz * 0.06 || z1 > s.z1 - s.sz * 0.06)) continue;     // a patch inside a zone: only where it is whole
      const area = (Math.min(x1, s.x1) - Math.max(x0, s.x0)) * (Math.min(z1, s.z1) - Math.max(z0, s.z0));     // neighbours of equal rank: the one that covers most
      if (!best || s.priority > best.priority || (s.priority === best.priority && area > most)) { best = s; most = area; }
    }
    return best;
  }
  /** Smallest cell of the relief anywhere in a rectangle: how far it is worth cutting the ground */
  cellIn(x0, z0, x1, z1) { let c = 1e9; for (const s of this.relief) if (s.cell < c && s.touches(x0, z0, x1, z1)) c = s.cell; return c; }
  bilinear(s, x, z) {
    const W = s.width, H = s.height, d = s.data;
    const u = clamp(mirror((x - s.x0) / s.sx) * W - 0.5, 0, W - 1.001), v = clamp(mirror((z - s.z0) / s.sz) * H - 0.5, 0, H - 1.001);
    const i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * W + i;
    return ((d[k] * (1 - a) + d[k + 1] * a) * (1 - b) + (d[k + W] * (1 - a) + d[k + W + 1] * a) * b) * 0.5;
  }
  rawHeight(x, z, sources = this.relief) {
    let h = 0;
    for (const s of sources) { const w = s.weight(x, z); if (w > 0) h = w === 1 ? this.bilinear(s, x, z) : lerp(h, this.bilinear(s, x, z), w); }
    return h;
  }
  /** The one ground height, in metres: what is drawn is what the wheels touch. */
  height(x, z, sources, pads = this.pads) {
    let h = this.rawHeight(x, z, sources);
    for (const p of pads) {
      const dx = x - p.x, dz = z - p.z;
      const along = dx * p.ux + dz * p.uz, across = Math.abs(dx * -p.uz + dz * p.ux);
      const out = Math.hypot(Math.max(0, -along, along - p.len), Math.max(0, across - p.half));
      if (out < p.ramp) h = lerp(p.table ? profileAt(p, along) : lerp(p.h0, p.h1, clamp(along / p.len, 0, 1)), h, smooth(0, p.ramp, out));
    }
    return h;
  }
  /** Runways are levelled on their published threshold elevations. */
  preparePads() {
    for (const ap of this.airports) for (const r of ap.runways) {
      const x = toX(r.a.lon), z = toZ(r.a.lat), X = toX(r.b.lon), Z = toZ(r.b.lat), len = Math.hypot(X - x, Z - z);
      r.a.h = r.a.ft ? r.a.ft * 0.3048 : this.rawHeight(x, z); r.b.h = r.b.ft ? r.b.ft * 0.3048 : this.rawHeight(X, Z);
      const main = ap.runways[ap.runways.length - 1] === r;
      Object.assign(r, { x, z, len, ux: (X - x) / len, uz: (Z - z) / len, hdg: (Math.atan2(X - x, -(Z - z)) / DEG + 360) % 360 });
      this.pads.push({ x, z, ux: r.ux, uz: r.uz, len, half: r.width / 2 + (r.margin ?? (main ? 45 : 20)), h0: r.a.h, h1: r.b.h, ramp: r.ramp ?? (main ? 160 : 140), airport: ap.id, table: r.profile && profileTable(r.profile, len) });
    }
    for (const ap of this.airports) for (const a of ap.aprons ?? []) {
      const x = toX(a.c[0]), z = toZ(a.c[1]); a.x = x; a.z = z; a.h = this.height(x, z);
      const t = a.hdg * DEG, ux = Math.sin(t), uz = -Math.cos(t);
      this.pads.unshift({ x: x - ux * a.d / 2, z: z - uz * a.d / 2, ux, uz, len: a.d, half: a.w / 2, h0: a.h, h1: a.h, ramp: 90, airport: ap.id });
    }
  }
  /** Is there a real paving or building here? Cells of 12 m, filled once per airport: nothing may be invented on them. */
  occupied(x, z) {
    if (!this.taken) {
      this.taken = new Set(); this.rings = []; const put = (x, z) => { const i = Math.floor(x / 12), j = Math.floor(z / 12); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) this.taken.add((i + a) * 1e5 + j + b); };
      for (const ap of this.airports) if (ap.paving) {
        for (const poly of ap.paving) {
          const rings = poly.map((r) => r.map(([a, b]) => [toX(a), toZ(b)])); this.rings.push(rings); const zs = rings[0].map((p) => p[1]);
          for (let z = Math.min(...zs); z < Math.max(...zs); z += 12) {
            const cut = []; for (const r of rings) r.forEach((p, i) => { const q = r[(i + 1) % r.length]; if ((p[1] > z) !== (q[1] > z)) cut.push(p[0] + (z - p[1]) / (q[1] - p[1]) * (q[0] - p[0])); });
            cut.sort((a, b) => a - b); for (let i = 0; i + 1 < cut.length; i += 2) for (let x = cut[i]; x < cut[i + 1]; x += 12) put(x, z);
          }
        }
        for (const b of ap.buildings) { const t = b.hdg * DEG, x = toX(b.c[0]), z = toZ(b.c[1]); for (let u = -b.w / 2; u <= b.w / 2; u += 9) for (let v = -b.d / 2; v <= b.d / 2; v += 9) put(x + u * Math.cos(t) + v * Math.sin(t), z + u * Math.sin(t) - v * Math.cos(t)); }
      }
    }
    return this.taken.has(Math.floor(x / 12) * 1e5 + Math.floor(z / 12));
  }
  /** On a surveyed paving, to the metre */
  paved(x, z) {
    if (!this.occupied(x, z)) return false;
    return this.rings.some((rings) => { let odd = false; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const p = r[i], q = r[j]; if ((p[1] > z) !== (q[1] > z) && x < p[0] + (z - p[1]) / (q[1] - p[1]) * (q[0] - p[0])) odd = !odd; } return odd; });
  }
  padsIn(x0, z0, x1, z1) {
    return this.pads.filter((p) => {
      const m = p.ramp + p.half, ax = p.x + p.ux * p.len, az = p.z + p.uz * p.len;
      return Math.max(p.x, ax) + m > x0 && Math.min(p.x, ax) - m < x1 && Math.max(p.z, az) + m > z0 && Math.min(p.z, az) - m < z1;
    });
  }
  /** Land cover class of ESA WorldCover at a point: 1 trees 2 shrubs 3 grass 4 crops 5 built 6 bare 7 snow 8 water 9 wetland */
  coverAt(x, z) {
    let c = 0;
    for (const s of this.cover) if (s.weight(x, z) > (s.priority ? hash(x * 3 | 0, z * 3 | 0) * 0.99 : 0)) {
      const u = clamp(mirror((x - s.x0) / s.sx) * s.width | 0, 0, s.width - 1), v = clamp(mirror((z - s.z0) / s.sz) * s.height | 0, 0, s.height - 1);
      c = s.data[v * s.width + u] || c;
    }
    return c;
  }
  /** Ground colour (linear reflectance) from the finest image */
  colorAt(x, z, out) {
    let s = this.image[0];
    for (const t of this.image) if (t.weight(x, z) > 0.5) s = t;
    const u = clamp(mirror((x - s.x0) / s.sx) * s.pw | 0, 0, s.pw - 1), v = clamp(mirror((z - s.z0) / s.sz) * s.ph | 0, 0, s.ph - 1), k = (v * s.pw + u) * 4;
    out[0] = s.pixels[k] / 255; out[1] = s.pixels[k + 1] / 255; out[2] = s.pixels[k + 2] / 255;
    return out;
  }
  inside(x, z) { const s = this.relief[0]; return x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1; }
}
