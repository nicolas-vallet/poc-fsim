// The six screens of the A320: gathers what the computers know, and redraws each screen at its own pace.
import { Screen } from './draw.js';
import { drawPfd } from './pfd.js';
import { drawNd, RANGES, MODES } from './nd.js';
import { drawEwd, drawSd, SD_PAGES } from './ecam.js';
import * as D from './data.js';
import { Warnings } from './warn.js';
import { clamp, wrap180, wrap360, DEG, FT, NM, KT } from '../../geo.js';

const n1Of = (u) => D.N1.idle + (D.N1.max - D.N1.idle) * clamp(u, 0, 1) ** 0.72;
export class Screens {
  constructor(hear) {
    this.warn = new Warnings(hear); this.pfd = new Screen(1536, 158.75); this.nd = new Screen(1536, 768); this.ewd = new Screen(1280, 768); this.sd = new Screen(1280, 768); this.o = { mode: 'ARC', range: 20, terr: true, show: ['ARPT', 'VOR'], ls: false }; this.page = null; this.auto = 'ENG'; this.turn = 0; this.reset();
  }
  reset() { this.warn.reset(); this.d = { t: 0 }; this.last = [-9, -9, -9, -9]; this.trend = 0; this.v0 = null; this.used = null; this.fuel0 = null; this.heat = [60, 62, 58, 61]; this.cab = null; this.nz = 1; this.reverse = [0, 0]; }
  get showing() { return this.page ?? this.auto; }
  range(d) { const i = RANGES.indexOf(this.o.range); this.o.range = RANGES[clamp(i + d, 0, RANGES.length - 1)]; }
  mode(d = 1) { this.o.mode = MODES[(MODES.indexOf(this.o.mode) + d + MODES.length) % MODES.length]; }
  next() { const i = this.page ? SD_PAGES.indexOf(this.page) + 1 : 0; this.page = SD_PAGES[i] ?? null; }
  /** s: state; c: controls; af: autoflight; rx: radios; e: { plan, nav, runways, airports, relief(x, z), qnh, utc hours, tempC, wind: [north, east] m/s, sw } */
  feed(dt, s, c, af, rx, e) {
    const d = this.d, ft = 1 / FT, kts = s.kias, v = s.ktas; d.t += dt; if (this.v0 != null && dt > 0) this.trend += (clamp((kts - this.v0) / dt, -12, 12) * 10 - this.trend) * Math.min(1, dt / 1.2); this.v0 = kts; const I = rx.nav1?.s?.type === 'ILS' ? rx.nav1 : null, n = e.plan?.nav, kg = s.kg, L = af.lim;
    this.warn.update(dt, s, c, af, { ils: I, relief: e.relief, runways: e.runways, sw: e.sw }); this.fuel0 ??= [...s.fuel]; this.nz += (Math.cos(s.gamma) / Math.max(0.3, Math.cos(s.phi)) - this.nz) * Math.min(1, dt * 2);
    for (let i = 0; i < 4; i++) { const cool = s.gear > 0.5 ? 0.0022 : 0.0009; this.heat[i] += (s.ground ? s.brake * s.gs ** 2 * 0.0016 * (1 + i * 0.03) : 0) * dt - (this.heat[i] - 25) * cool * dt; } const hpf = s.hp * ft, target = clamp(hpf * 0.2, Math.min(hpf, 1000), 8000), c0 = this.cab ??= { alt: Math.min(target, 8000), vs: 0, dp: 0 }, rate = clamp((target - c0.alt) * 0.05, -6, 10); c0.alt += rate * dt; c0.vs = rate * 60; const pa = (h) => 14.696 * (1 - h * 0.3048 / 44331) ** 5.2559; c0.dp = Math.max(0, pa(c0.alt) - pa(Math.max(hpf, 0)));
    const trk = s.gs > 5 ? Math.atan2(s.ve, s.vn) / DEG : s.psi / DEG, mv = s.psi / DEG - s.mag, a0 = -D.at(D.TABLES.CL0, s.conf) / D.at(D.TABLES.SLOPE, s.conf), va = (al) => kts * Math.sqrt(clamp(s.alpha - a0, 0.5, 30) / (al - a0)), idx = [0, 1, 1.5, 2, 3, 4].findIndex((k) => k >= s.station - 0.01), hold = (k, x) => (d[k] = d[k] == null || Math.abs(x - d[k]) > 40 ? x : d[k] + (x - d[k]) * Math.min(1, dt * 1.4)), sat = s.tempK - 273.15, lever = c.throttle;
    Object.assign(d, {
      af: Object.assign(d.af ?? {}, { lat: af.lat, vert: af.vert, latArm: af.latArm, fd: af.fd, alt: af.alt, altMan: /^(CLB|DES)$/.test(af.vert ?? ''), spdMan: af.spdMan, mach: af.mach, fma: af.fma(c) }), adr: true, theta: s.theta / DEG, phi: s.phi / DEG, slip: clamp(-s.beta / 15, -1, 1), blue: s.engines[0].on !== s.engines[1].on && c.flaps > 0, ground: s.ground, stick: [c.roll, c.pitch], ra: Math.max(-8, s.ra * ft), raOk: s.ra * ft < 2500,
      fd: af.fd && af.vert ? { roll: af.bank - s.phi / DEG, pitch: s.ground && af.vert !== 'SRS' ? null : s.ground ? 12 - s.theta / DEG : (af.gc - s.gamma) / DEG, yaw: I && s.ground ? I.dev * 30 : null } : null, ias: kts, tas: v, gs: s.gs, trend: Math.abs(this.trend) < 1.5 ? 0 : this.trend, mach: s.mach, machShown: s.mach > (d.machShown ? 0.45 : 0.5), machSel: af.spd, conf: s.conf, lim: L && { ...L, max: L.max }, target: af.target, takeoff: af.phase === 'takeoff' || s.ground && af.phase !== 'done', v: af.v,
      nextVfe: hpf < 20000 && idx < 5 && c.flaps < 4 ? D.VFE[idx === 0 ? 1 : idx < 3 ? 3 : idx + 1] : null, alt: af.ind ?? hpf, altTrue: s.alt * ft, std: af.std, qnh: e.qnh, altAlert: af.altAlert(), vs: s.vs, mag: s.mag, psi: s.psi, trk: wrap360(trk - mv), x: s.x, z: s.z, hdgSel: af.lat === 'NAV' && !af.touchedHdg || /LOC|LAND|FLARE|ROLL|FINAL/.test(af.lat ?? '') && !af.touchedHdg ? null : af.hdg, ls: this.o.ls || /LOC|LAND|FLARE|ROLL/.test(`${af.lat}${af.latArm}`), autobrake: s.autobraking, brk: !/MAN/.test(af.athrMode) && c.autobrake && (s.ground || s.gear > 0.9 && s.ra * ft < 2000) ? `BRK ${c.autobrake}` : '', brkOn: s.autobraking,
      ils: I ? { id: I.s.id, mhz: I.s.mhz, course: wrap360(I.s.course - mv), dme: rx.dme?.s === I.s || I.s.dme ? rx.dme?.nm : null, loc: I.loc?.back ? null : I.dev, gs: I.gs ? I.gsDev : null, marker: rx.marker?.[0] } : null, final: !I && n?.angle && (af.lat === 'FINAL' || af.latArm === 'FINAL') ? { loc: n.dev / 0.3, gs: n.gsDev } : null, red: { 'PULL UP': 'PULL UP', TERRAIN: '' }[this.warn.level] || (af.on ? '' : s.prot === 'ALPHA' ? '' : ''), msg: null, tail: null,
      plan: e.plan, nav: n ? { name: n.name, brgMag: wrap360(n.brg - mv), nm: n.nm, min: n.min, xtk: n.xtk / NM } : null, runways: e.runways, airports: e.airports, beacons: rx.all, relief: e.relief, gearDown: s.gear > 0.9, utc: e.utc, wind: { from: wrap360(Math.atan2(-e.wind[1], -e.wind[0]) / DEG - mv), kt: Math.hypot(...e.wind) / KT }, terrain: this.warn.terrain,
      engines: s.engines.map((q, i) => ({ ...q, ref: n1Of(lever < 0 ? 0.1 : lever <= 0.7 ? lever / 0.7 * 0.94 : 0.94 + (lever - 0.7) / 0.3 * 0.06), revOut: this.reverse[i] = clamp(this.reverse[i] + (q.rev ? dt : -dt) / 1.6, 0, 1), goal: c.n1 != null ? n1Of(c.n1) : q.goal })), n1Max: D.N1.max + 1, egtMax: lever > 0.9 ? 1060 : 1025, cmdLines: c.n1 != null, toga: lever > 0.97, rate: lever > 0.97 || c.toga ? ['TOGA', D.N1.max] : lever > 0.8 ? ['MCT', n1Of(0.97)] : s.ground && lever < 0.69 ? ['TOGA', D.N1.max] : ['CL', n1Of(0.94)], idle: !s.ground && lever < 0.02 || c.n1 != null && c.n1 < 0.05 && !s.ground, afloor: af.athrMode === 'A.FLOOR',
      field: e.field, fuel: s.fuel, slats: s.slats, flaps: s.flaps, lever: c.flaps, station: s.station, slatsTo: D.at(D.SLATS, s.station), flapsTo: D.at(D.FLAPS, s.station), warn: this.warn.ecam, memoL: this.warn.memoL, memoR: this.warn.memoR, used: this.fuel0.map((f, i) => Math.max(0, f - s.fuel[i])), oil: s.engines.map((q) => 60 + q.n2 * 0.32), sat, tat: s.tempK * (1 + 0.2 * s.mach ** 2) - 273.15, kg, nz: this.nz, cab: c0, elev: e.field ?? 0, gear: s.gear, spoil: s.brakes, groundSpoil: s.spoilers, brakeT: this.heat, autobrakeSet: c.autobrake, parking: c.parking, stab: s.stab, surf: { el: -s.elevator, ail: s.aileron, rud: s.rudder },
    }); d.raOk = !(s.ra * ft > 2500); hold('aprot', va(D.alphaProt(s.conf))); hold('amax', va(D.alphaMax(s.conf)));
    d.sets = [rx.nav1, rx.nav2].map((r, i) => { const b = r?.s; return b?.type === 'VOR' ? { id: b.id, nm: i === 0 || rx.dme?.s === b ? rx.dme?.nm : null } : null; }); d.needles = [rx.nav1, rx.nav2].map((r) => { const b = r?.s; return b?.type === 'VOR' ? { rel: wrap180(Math.atan2(b.at.x - s.x, -(b.at.z - s.z)) / DEG - s.psi / DEG) } : null; }); d.tuned = [rx.nav1?.s, rx.nav2?.s].filter(Boolean);
    const gear = s.gear > 0.01 && !s.ground && af.phase !== 'takeoff' || s.ground && af.phase === 'done'; this.auto = s.ground && af.phase !== 'done' ? (Math.abs(c.pitch) + Math.abs(c.roll) > 0.3 && s.gs < 40 ? 'F/CTL' : s.gs < 5 && lever < 0.2 ? 'WHEEL' : 'ENG') : gear ? 'WHEEL' : af.phase === 'takeoff' ? 'ENG' : 'CRUISE'; return d;
  }
  /** Redraws what is due, one screen at most beside the primary one. Returns the list redrawn. */
  draw(force) {
    const d = this.d, out = [], due = (i, hz) => force || d.t - this.last[i] > 1 / hz - 0.004; if (due(0, 30)) { this.last[0] = d.t; drawPfd(this.pfd, d); out.push('pfd'); }
    for (let k = 0; k < 3; k++) { const i = (this.turn + k) % 3; if (!due(i + 1, [15, 10, 6][i])) continue; this.last[i + 1] = d.t; if (i === 0) { drawNd(this.nd, d, this.o); out.push('nd'); } else if (i === 1) { drawEwd(this.ewd, d); out.push('ewd'); } else { drawSd(this.sd, d, this.showing); out.push('sd'); } if (!force) { this.turn = (i + 1) % 3; break; } } return out;
  }
}
