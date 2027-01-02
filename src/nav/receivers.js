// The radios of the aeroplane: two VOR/LOC receivers (the first with glide path), DME, ADF, marker receiver.
// They know only what reaches the aerials: tuned frequency, strength, and the time each set takes to answer.
import { prepare, margin, vor, localizer, glide, overMarker, bearing, slant } from './beacons.js';
import { clamp, wrap180, wrap360, DEG } from '../geo.js';

const near = (a, b) => Math.abs(a - b) < 0.011, LOOK = 0.4;      // seconds between two looks at the relief, for each set

export class Receivers {
  /** tuned: { mhz, mhz2, obs, obs2, khz, adfMode, dmeSrc }, turned by the pilot and read here */
  constructor(tuned) { this.n = tuned; this.all = []; this.ground = () => null; this.reset(); }
  region(list, ground, dirs) { this.ground = ground; this.all = prepare(list, ground, dirs); this.reset(); }
  /** The ground is better known than before: aerials stand on it */
  settle() { for (const s of this.all) s.seat(); }
  reset() { this.sets = {}; this.dme = { nm: null, kt: 0 }; this.adf = { ok: false, rel: 90, rate: 0 }; this.t = 0; this.marker = null; this.nav1 = this.nav2 = { to: 0, dev: 0 }; }
  /** Strength of any beacon at a point, in dB above what is needed */
  level(s, p) { return margin(s.type, s.at, s.range, p, this.ground); }
  beacons(mhz) { return this.all.filter((s) => s.mhz != null && near(s.mhz, mhz)); }
  ils(ap, rwy) { return this.all.find((s) => s.type === 'ILS' && s.ap === ap && s.rwy === rwy); }
  /** The strongest beacon among candidates, looked for again every LOOK seconds; a set holds on 3 dB longer than it needs to catch */
  hear(key, list, type, at, range, p, dt) {
    const e = this.sets[key] ??= { t: 9, s: null, db: -99 }, id = list.map((s) => s.type + s.id).join(); e.t += dt;
    if (id !== e.id || e.t > LOOK) {
      const old = e.s; if (id !== e.id) e.s = null; e.id = id; e.t = 0; e.db = -99; let best = null;
      for (const s of list) { const db = margin(type, at(s), range(s), p, this.ground); if (db > e.db) { e.db = db; best = s; } } e.s = e.db > (best === old && old ? -3 : 0) ? best : null;
    }
    return e;
  }
  nav(key, mhz, obs, p, dt, hasGlide) {
    const none = { to: 0, dev: 0, gs: false, gsDev: 0 }, list = this.beacons(mhz).filter((s) => s.type === 'VOR' || s.type === 'ILS'), e = this.hear(key, list, 'VOR', (s) => s.at, (s) => s.range, p, dt), s = e.s; if (!s) return none;
    const shake = clamp(0.5 - e.db * 0.08, 0, 0.6) * Math.sin(this.t * 5.3) * Math.sin(this.t * 2.1);      // a weak signal makes the needle tremble
    if (s.type === 'VOR') { const r = vor(s, p, obs); return { ...none, s, ...r, dev: r.dev + shake }; }
    const l = localizer(s, p); if (!l.ok || l.back && e.db < 8) return none; const out = { ...none, s, loc: l, to: 1, dev: l.dev + shake };
    if (hasGlide && s.gs && !l.back) { const g = this.hear(key + 'g', [s], 'GS', () => s.gs.at, () => 12, p, dt), r = glide(s, p); if (g.s && r.ok) { out.gs = true; out.gsDev = r.dev; out.gsAngle = r.angle; } }
    return out;
  }
  /** p: aerial of the aeroplane { x, y, z }; a: { hdg true, bank in radians, night 0..1 } */
  update(p, a, dt, power) {
    const n = this.n; this.t += dt; if (!power) { this.reset(); return; }
    this.nav1 = this.nav('1', n.mhz, n.obs, p, dt, true); this.nav2 = this.nav('2', n.mhz2, n.obs2, p, dt, false); this.range(p, dt); this.direction(p, a, dt);
    this.marker = this.all.find((s) => s.type === 'MARKER' && overMarker(s, p))?.kind ?? null;
  }
  range(p, dt) {        // DME: asks, waits for the answer, then tracks; speed is the change of slant range
    const n = this.n, o = this.dme, mhz = n.dmeSrc === 'H' ? n.hold : n.dmeSrc === '2' ? n.mhz2 : n.mhz, where = (s) => s.dme?.at ?? s.at, e = this.hear('dme', this.beacons(mhz).filter((s) => s.dme || s.type === 'DME'), 'DME', where, (s) => s.range * 1.2, p, dt), s = e.s;
    if (s !== o.s) { o.s = s; o.lock = 0; o.nm = null; o.kt = 0; } if (!s) return; o.lock += dt; if (o.lock < 1.2) return;
    const d = slant(where(s), p); if (o.nm == null) { o.nm = o.d0 = d; o.t = 0; return; } o.nm = d; o.t += dt;
    if (o.t >= 1) { const v = Math.abs(d - o.d0) / o.t * 3600; o.kt += (v - o.kt) * (o.kt ? 0.25 : 1); o.d0 = d; o.t = 0; }
  }
  direction(p, a, dt) {      // ADF: the needle points at the beacon, with the faults of its trade: banking, night, distance
    const n = this.n, o = this.adf, e = this.hear('adf', this.all.filter((s) => s.type === 'NDB' && Math.abs(s.khz - n.khz) < 0.6), 'NDB', (s) => s.at, (s) => s.range, p, dt), s = o.s = e.s; o.ok = !!s && n.adfMode === 'ADF'; let want = 90;
    if (o.ok) {
      const rel = wrap360(bearing(s, p) - a.hdg), d = slant(s.at, p), weak = clamp(1 - e.db / 14, 0, 1), up = Math.atan2(p.y - s.at.y, d * 1852) / DEG, over = clamp((up - 50) / 30, 0, 1);
      const dip = Math.sin(a.bank) * 14 * Math.cos(rel * DEG), nightly = a.night * clamp(d / 30, 0, 1) * 22 * Math.sin(this.t * 0.21) * Math.sin(this.t * 0.083 + 1), noise = (2 + 14 * weak) * weak * Math.sin(this.t * 1.7) * Math.sin(this.t * 0.9) + over * 40 * Math.sin(this.t * 1.3);
      want = rel + dip + nightly + noise;
    }
    const gap = wrap180(want - o.rel), v = clamp(gap * 2.2, -35, 35); o.rate += (v - o.rate) * Math.min(1, dt * 5); o.rel = wrap360(o.rel + o.rate * dt);      // without a signal it parks at 090
  }
  /** What is heard on each set: station identifiers, in Morse */
  idents() { const d = this.dme; return { nav1: this.nav1.s?.id, nav2: this.nav2.s?.id, adf: this.adf.s?.id, dme: d.nm == null ? null : d.s?.id }; }
}
