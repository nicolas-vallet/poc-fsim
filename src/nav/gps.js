// The GPS navigator of the panel: what it knows, its pages, its keys. Drawn by cockpit/gps-face.js.
// After the class of receivers that Cessna fitted in the 172S around 2005: a moving map, a flight plan, course guidance.
// Position comes from the flight model, without error: reception faults are not simulated.
import { bearingTo } from './plan.js';
import { clamp, wrap180, wrap360, variation, DEG, NM, FT, KT } from '../geo.js';

export const RANGES = [1, 2, 3, 5, 10, 15, 20, 30, 50];      // nautical miles, from the aeroplane to the top of the map
export const PAGES = ['NAV', 'MAP', 'TERRAIN', 'NRST'];
/** Full deflection of the needle, in nautical miles: on the way, near an aerodrome, in final */
export const FULL = { ENR: 2, TERM: 1, APR: 0.3 };
const FINAL = /^RW\d\d/, FIX = /^FI\d\d/, CELLS = 300, BOOT = 6, far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const centre = (ap) => { const r = ap.runways.at(-1); return { x: r.x + r.ux * r.len / 2, z: r.z + r.uz * r.len / 2 }; };

export class Gps {
  /** nav: the radios and their settings, shared with the cockpit; link: { source(gps), say(text, warn) } */
  constructor(nav, link = {}) { this.nav = nav; this.link = link; this.page = 1; this.win = null; this.sel = 0; this.range = 4; this.north = false; this.clear = 0; this.knob = 'COM'; this.power = true; this.boot = 0; this.t = 0; this.full = 1; this.mode = 'TERM'; this.trk = 0; this.msgs = []; this.read = new Set(); this.terrain = ''; this.vnav = { alt: 3000, before: 3 }; this.version = 0; this.s = { x: 0, z: 0, alt: 0, gs: 0, psi: 0, vs: 0 }; }
  region(cat, dirs, plan, rx) { Object.assign(this, { cat, dirs, plan, rx, win: null, sel: 0, ground: null, job: null, terrain: '', msgs: [], near: null, obs: false }); this.read.clear(); plan.hold = null; this.fields = cat.airports.map((ap) => ({ ap, id: ap.id, name: ap.name, ...centre(ap), elev: (ap.runways.at(-1).a.h + ap.runways.at(-1).b.h) / 2, len: Math.max(...ap.runways.map((r) => r.len)) })); }
  /** A new flight: same plan, no window open */
  reset() { this.win = null; this.obs = false; this.terrain = ''; this.terT = 0; if (this.plan) this.plan.hold = null; this.version++; }
  get on() { return this.power && this.boot <= 0; }

  // ---- guidance
  /** Completes what the plan says with the scale of the needle and, towards a runway, a descent path. At each step of the flight. */
  guide(s, dt) {
    const P = this.plan; if (!P) return null; if (this.obs && P.points.length) P.hold = this.nav.obs; else { P.hold = null; this.obs = false; }
    const past = P.update(s, s.gs ?? 0), g = P.nav; if (!g) { this.mode = 'TERM'; this.full = 1; return { g, past }; }
    const b = P.points[g.i], ends = [P.points[0], P.points.at(-1)], m = this.mode = FINAL.test(b.id) || FIX.test(b.id) && g.nm < 2 ? 'APR' : ends.some((e) => far(e, s) < 30 * NM) ? 'TERM' : 'ENR';
    this.full += clamp(FULL[m] - this.full, -0.05 * dt, 0.05 * dt); g.full = this.full; Object.assign(g, this.path(s)); return { g, past };
  }
  /** The runway at the end of the plan being flown, if the next waypoint is its threshold or the start of its final */
  runway() { const P = this.plan, b = P?.points[P.active], e = FINAL.test(b?.id) ? b : FIX.test(b?.id) && FINAL.test(P.points[P.active + 1]?.id) ? P.points[P.active + 1] : null; return e && !P.done ? this.dirs.find((d) => far(d, e) < 60 && e.id === 'RW' + d.name) ?? null : null; }
  /** Advisory descent path, 15 m over the threshold, drawn like a glide path: needle in full scales, positive upwards */
  path(s) {
    const d = this.runway(), none = { gs: false, gsDev: 0 }; if (!d || Math.abs(wrap180(this.plan.nav.dtk - d.hdg)) > 30) return none;      // not while crossing the axis
    const back = 15 / Math.tan(d.glide * DEG), dx = s.x - d.x - d.ux * back, dz = s.z - d.z - d.uz * back, along = -(dx * d.ux + dz * d.uz), right = Math.abs(-dx * d.uz + dz * d.ux); if (along < back * 0.7 || along > 10 * NM || right > along * 0.6) return none;
    const e = Math.atan2(s.alt - 1.25 - d.h, along) / DEG; return { gs: true, gsDev: clamp(4.16 * (1 - e / d.glide), -3, 3), angle: d.glide };
  }
  to(t) { const i = this.plan.to(t.name, t.x, t.z, t.id, this.s); this.obs = false; this.plan.hold = null; this.link.source?.(true); this.win = null; this.version++; return i; }

  // ---- time passes
  /** wall: seconds since the last picture; power: the switches feed the box */
  update(wall, s, power) {
    if (power !== this.power) { this.power = power; this.boot = power ? BOOT : 0; this.win = null; this.version++; } if (!power || !this.cat) return; this.t += wall; this.s = s; if (this.boot > 0) { this.boot -= wall; return; }
    this.trk = s.gs > 15 ? wrap360(Math.atan2(s.ve, s.vn) / DEG) : wrap360(s.psi / DEG); this.var = variation(s.lat, s.lon);
    if (!this.near || (this.nearT -= wall) < 0) { this.nearT = 2; this.near = [...this.fields].sort((a, b) => far(a, s) - far(b, s)); }
    if ((this.terT = (this.terT ?? 0) - wall) < 0) { this.terT = 1; this.terrain = this.ahead(s); this.look(s); } this.survey(s);
  }
  /** Ground ahead within a minute at this speed and rate of climb: '', 'caution', 'warning'. Quiet around runways, as they all lie on the ground. */
  ahead(s) {
    if (s.ground || s.gs < 40) return ''; const a = this.trk * DEG, v = s.gs * KT, up = s.vs * 0.00508; let out = '';
    for (let t = 8; t <= 60; t += 4) { const p = { x: s.x + Math.sin(a) * v * t, z: s.z - Math.cos(a) * v * t }; if (!this.cat.inside(p.x, p.z) || this.fields.some((f) => far(f, p) < f.len / 2 + 2500)) continue; if (this.cat.rawHeight(p.x, p.z) > s.alt + Math.min(up, 0) * t + Math.max(up, 0) * t * 0.7 - 45) { if (t <= 30) return 'warning'; out = 'caution'; } } return out;
  }
  /** Messages in force. One that stops being true goes away and may come back. */
  look(s) {
    const g = this.plan.nav, m = [], n = this.nav, three = (v) => String(Math.round(wrap360(v)) || 360).padStart(3, '0') + '°';
    if (this.terrain) m.push(['ter', 'TERRAIN AHEAD']); if (g && n.gps && !this.obs && !this.plan.done && Math.abs(wrap180(n.obs - g.mag)) > 5) m.push(['crs' + g.i, `SET COURSE TO ${three(g.mag)}`]);
    if (g && !this.plan.done && g.i === this.plan.points.length - 1 && g.min != null && g.min < 1) m.push(['arr', `ARRIVAL AT ${g.name}`]); if (this.plan.done) m.push(['end', 'FLIGHT PLAN COMPLETE']);
    this.msgs = m; for (const k of this.read) if (!m.some((q) => q[0] === k)) this.read.delete(k); if (this.win === 'MSG') for (const [k] of m) this.read.add(k); void s;
  }
  get fresh() { return this.msgs.some(([k]) => !this.read.has(k)); }

  // ---- the ground under the map, sampled little by little
  survey(s) {
    const R = RANGES[this.range] * NM, g = this.ground, half = R * 1.75; if (this.page !== 1 && this.page !== 2 || this.win) return;
    if (this.job && this.job.R !== R) this.job = null; if (!this.job && (!g || g.R !== R || Math.hypot(s.x - g.cx, s.z - g.cz) > R * 0.3)) { const a = this.trk * DEG, lead = s.gs > 30 ? R * 0.2 : 0; this.job = { R, cx: s.x + Math.sin(a) * lead, cz: s.z - Math.cos(a) * lead, half, cell: half * 2 / CELLS, n: CELLS, y: new Float32Array(CELLS * CELLS), water: new Uint8Array(CELLS * CELLS), row: 0 }; }
    const j = this.job; if (!j) return; const end = performance.now() + 1.5, x0 = j.cx - half, z0 = j.cz - half, src = this.cat.relief.filter((r) => r.touches(x0, z0, x0 + 2 * half, z0 + 2 * half));
    do { const z = z0 + (j.row + 0.5) * j.cell; for (let i = 0, k = j.row * j.n; i < j.n; i++, k++) { const x = x0 + (i + 0.5) * j.cell, inn = this.cat.inside(x, z); j.y[k] = inn ? this.cat.rawHeight(x, z, src) : NaN; j.water[k] = inn && this.cat.coverAt(x, z) === 8 ? 1 : 0; } j.row++; } while (j.row < j.n && performance.now() < end);
    if (j.row === j.n) { this.ground = j; this.job = null; }
  }

  // ---- lists shown in the windows
  places() {      // for a direct route: the plan first, then everything around, nearest first
    const P = this.plan.points, seen = new Set(P.map((p) => p.id).filter(Boolean)), out = [...this.fields, ...this.rx.all.filter((b) => b.type === 'VOR' || b.type === 'NDB').map((b) => ({ id: b.id, name: b.id, full: b.name, type: b.type, x: b.at.x, z: b.at.z }))].filter((p) => !seen.has(p.id) && seen.add(p.id)).sort((a, b) => far(a, this.s) - far(b, this.s)); return [...P, ...out];
  }
  /** Aerodrome where the plan ends, otherwise the nearest */
  destination() { const P = this.plan.points, e = P.at(-1), d = FINAL.test(e?.id) && this.dirs.find((d) => far(d, e) < 60), id = d ? d.ap.id : e?.id; return this.fields.find((f) => f.id === id) ?? this.near?.[0] ?? this.fields[0]; }
  finals() { return this.dirs.filter((d) => d.ap.id === this.field.id); }
  /** Descent to a chosen altitude, some miles before the end of the plan */
  descent() { const g = this.plan.nav, v = this.vnav; if (!g || this.plan.done) return null; const L = this.plan.legs(); let nm = g.nm; for (let i = g.i; i < L.length; i++) nm += L[i].nm; nm -= v.before; const drop = this.s.alt / FT - v.alt, min = this.s.gs > 30 && nm > 0 ? nm / this.s.gs * 60 : null; return { nm, drop, vs: min ? -drop / min : null, begin: min == null || drop <= 0 ? null : min - drop / 500 }; }
  get count() { return { FPL: this.plan.points.length, DTO: this.list?.length ?? 0, PROC: this.win === 'PROC' ? this.finals().length : 0 }[this.win] ?? (this.page === 3 ? Math.min(8, this.fields.length) : 0); }
  brg(t) { return wrap360(bearingTo(this.s, t) - this.var); }
  nm(t) { return far(t, this.s) / NM; }

  // ---- keys and knobs
  open(w) { this.win = this.win === w ? null : w; this.sel = 0; }
  press(k) {
    if (!this.on || !this.cat) return; const P = this.plan, w = this.win; this.version++;
    if (k === 'C') { const n = this.nav; [n.com, n.comS] = [n.comS, n.com]; } else if (k === 'V') { const n = this.nav; [n.mhz, n.sby] = [n.sby, n.mhz]; }
    else if (k === 'IN') this.zoom(-1); else if (k === 'OUT') this.zoom(1); else if (k === 'CDI') this.link.source?.(!this.nav.gps);
    else if (k === 'OBS') { if (!P.points.length) return this.link.say?.('OBS : il faut d’abord un point de route', true); this.obs = !this.obs; if (!this.obs) P.resume(); }
    else if (k === 'MSG') { this.open('MSG'); this.look(this.s); } else if (k === 'FPL') { this.open('FPL'); this.sel = P.active; }
    else if (k === 'PROC') { this.open('PROC'); this.field = this.destination(); } else if (k === 'VNAV') { this.open('VNAV'); if (!this.vnav.set) this.vnav.alt = Math.ceil((this.destination().elev / FT + 1000) / 100) * 100; }
    else if (k === 'DTO') { const pick = w === 'FPL' ? P.points[this.sel] : !w && this.page === 3 ? this.near[this.sel] : P.nav && !P.done ? P.points[P.active] : null; this.open('DTO'); this.list = this.places(); if (pick) this.sel = Math.max(0, this.list.findIndex((p) => p === pick || p.id != null && p.id === pick.id)); }
    else if (k === 'MENU') { if (w === 'FPL') { P.reverse(); this.sel = 0; } else this.north = !this.north; }
    else if (k === 'CLR') { if (w === 'FPL' && P.points[this.sel]) { P.remove(this.sel); this.sel = clamp(this.sel, 0, Math.max(0, P.points.length - 1)); } else if (w) this.win = null; else this.clear = (this.clear + 1) % 3; }
    else if (k === 'ENT') this.enter();
  }
  enter() {
    const P = this.plan, w = this.win; if (w === 'DTO') { const t = this.list[this.sel]; if (t) { this.to(t); this.page = 1; } }
    else if (w === 'FPL') { const i = this.sel; if (!P.points[i]) return; if (i) { this.obs = false; P.hold = null; P.leg(i); this.link.source?.(true); this.win = null; } else this.to(P.points[0]); }
    else if (w === 'PROC') { const d = this.finals()[this.sel]; if (!d) return; this.obs = false; P.hold = null; P.approach(d, this.s); this.link.source?.(true); this.win = null; this.page = 1; this.link.say?.(`Finale ${d.name}, ${d.ap.name} : guidage vers le seuil, plan de ${String(d.glide).replace('.', ',')}°`); }
    else if (!w && this.page === 3) this.press('DTO'); else this.win = null;
  }
  zoom(d) { this.range = clamp(this.range + d, 0, RANGES.length - 1); this.version++; }
  /** Right knobs: the large one changes page, the small one moves in lists, changes values, or the scale of the map */
  turn(d, big) {
    if (!this.on || !this.cat) return; this.version++; if (this.win === 'VNAV') { const v = this.vnav; v.set = true; if (big) v.before = clamp(v.before + d, 0, 20); else v.alt = clamp(v.alt + d * 100, 0, 15000); return; }
    if (this.win === 'PROC' && big) { const i = this.near.indexOf(this.field); this.field = this.near[clamp(i - d, 0, this.near.length - 1)]; this.sel = 0; return; }
    if (this.win === 'MSG') return; if (this.count) { this.sel = clamp(this.sel - d * (big ? 5 : 1), 0, this.count - 1); return; } if (!this.win) this.zoom(-d);
  }
  flip(d) { if (!this.on) return; this.win = null; this.sel = 0; this.page = (this.page - d + PAGES.length) % PAGES.length; this.version++; }
  /** Left knobs: standby frequency of the communication or navigation radio */
  tune(d, big) { if (!this.on) return; const n = this.nav, r = (v) => Math.round(v * 1000) / 1000; if (this.knob === 'COM') n.comS = r(clamp(n.comS + d * (big ? 1 : 0.025), 118, 136.975)); else n.sby = r(clamp(Math.round(n.sby * 20) / 20 + d * (big ? 1 : 0.05), 108, 117.95)); this.version++; }
  swapKnob() { if (!this.on) return; this.knob = this.knob === 'COM' ? 'VLOC' : 'COM'; this.version++; }
}
