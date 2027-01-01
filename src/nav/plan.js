// The flight plan: waypoints, the legs between them, and the guidance a GPS gives along the active one.
import { toX, toZ, toLat, toLon, variation, wrap180, wrap360, clamp, DEG, NM, KT, FT } from '../geo.js';

const G = 9.81, BANK = 18 * DEG;      // turns are anticipated for this bank
export const bearingTo = (a, b) => wrap360(Math.atan2(b.x - a.x, -(b.z - a.z)) / DEG);

export class Plan {
  /** save(data): called after each change */
  constructor(save = () => {}) { this.save = save; this.points = []; this.alt = null; this.clear(true); }
  /** Waypoints of a region, as saved: { points: [{ name, lat, lon }], alt } */
  open(d) { this.points = (d?.points ?? []).map((p) => this.point(p.name, toX(p.lon), toZ(p.lat), p.id)); this.alt = d?.alt ?? null; this.from = null; this.active = 0; this.nav = null; this.done = false; this.version = (this.version ?? 0) + 1; }
  point(name, x, z, id) { return { name, id, x, z, lat: toLat(z), lon: toLon(x) }; }
  changed() { this.version++; this.active = clamp(this.active, 0, Math.max(0, this.points.length - 1)); if (!this.points.length) this.nav = null; this.save({ points: this.points.map(({ name, id, lat, lon }) => ({ name, id, lat, lon })), alt: this.alt }); }
  free() { let n = 1; while (this.points.some((p) => p.name === 'WP' + n)) n++; return 'WP' + n; }
  add(name, x, z, at = this.points.length, id) { this.points.splice(at, 0, this.point(name ?? this.free(), x, z, id)); if (at < this.active) this.active++;      // put into the leg being flown, the new waypoint is the next one
    this.done = false; this.changed(); return this.points[at]; }
  move(i, x, z) { const p = this.points[i]; this.points[i] = this.point(p.id ? this.free() : p.name, x, z); this.version++; }
  remove(i) { this.points.splice(i, 1); if (i < this.active) this.active--; if (i === this.active) this.from = null; this.changed(); }
  reverse() { this.points.reverse(); this.active = 0; this.from = null; this.done = false; this.changed(); }
  clear(quiet) { this.points = []; this.active = 0; this.from = null; this.nav = null; this.done = false; this.version = (this.version ?? 0) + 1; if (!quiet) this.changed(); }
  /** Go straight to a waypoint from where the aeroplane is */
  direct(i, p) { this.active = i; this.from = { x: p.x, z: p.z }; this.done = false; this.version++; }
  /** Fly a leg of the plan as drawn */
  leg(i) { this.active = i; this.from = null; this.done = false; this.version++; }
  legs() { return this.points.slice(1).map((b, i) => { const a = this.points[i]; return { a, b, nm: Math.hypot(b.x - a.x, b.z - a.z) / NM, mag: wrap360(bearingTo(a, b) - variation(a.lat, a.lon)) }; }); }
  get length() { return this.legs().reduce((s, l) => s + l.nm, 0); }
  /** Guidance. p: { x, z }, gs: ground speed in knots. Returns the waypoint just passed, or null. */
  update(p, gs) {
    const P = this.points; if (!P.length) { this.nav = null; return null; } let past = null;
    for (let k = 0; k <= P.length; k++) {
      const b = P[this.active], a = this.from ?? P[this.active - 1] ?? (this.from = { x: p.x, z: p.z }), L = Math.max(1, Math.hypot(b.x - a.x, b.z - a.z)), ux = (b.x - a.x) / L, uz = (b.z - a.z) / L, along = (p.x - a.x) * ux + (p.z - a.z) * uz, xtk = -(p.x - a.x) * uz + (p.z - a.z) * ux, left = Math.hypot(b.x - p.x, b.z - p.z), dtk = L > 1 ? bearingTo(a, b) : bearingTo(p, b), next = P[this.active + 1];
      // fly-by: the turn starts before the waypoint, sooner when it is sharp or the aeroplane is fast
      let lead = 60; if (next) { const t = Math.abs(wrap180(bearingTo(b, next) - dtk)), v = gs * KT; lead = clamp(v * v / (G * Math.tan(BANK)) * Math.tan(Math.min(t, 120) / 2 * DEG) + v * 3, 150, 3000); }
      if (!this.done && (L - along < lead && Math.abs(xtk) < 2 * NM || left < 150)) { past = b; if (next) { this.active++; this.from = null; this.version++; continue; } this.done = true; }
      this.nav = { i: this.active, name: b.name, dtk, xtk, dev: -xtk / NM, to: along <= L ? 1 : 2, nm: left / NM, min: gs > 20 ? left / NM / gs * 60 : null, brg: bearingTo(p, b), mag: wrap360(dtk - variation(b.lat, b.lon)) }; break;
    }
    return past;
  }
  /** Ground under the plan: [distance in NM, height in feet], and the highest within 1.5 km of each leg */
  profile(height) {
    const out = [], top = []; let d0 = 0; this.legs().forEach(({ a, b, nm }) => { const n = Math.max(2, Math.ceil(nm * NM / 300)), nx = -(b.z - a.z) / (nm * NM || 1), nz = (b.x - a.x) / (nm * NM || 1); let m = 0;
      for (let i = 0; i <= n; i++) { const t = i / n, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, h = height(x, z); out.push([d0 + nm * t, h / FT]); m = Math.max(m, h, height(x + nx * 1500, z + nz * 1500), height(x - nx * 1500, z - nz * 1500)); } d0 += nm; top.push(m / FT); });
    return { line: out, top };
  }
}
