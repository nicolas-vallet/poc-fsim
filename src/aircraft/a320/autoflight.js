// Autoflight of the A320: flight director, autopilot, autothrust and the panel that commands them (FCU).
// Selected targets come from the pilot, managed ones from the flight plan and the phase of flight. It gives the flight controls
// a bank and a load factor, and the engines a thrust. Modes carry the names read on top of the primary flight display.
import { clamp, lerp, wrap180, wrap360, smooth, DEG, KT, FT } from '../../geo.js';
import { speeds, takeoffSpeeds, vapp, lapse, THRUST, MASS, VMO, MMO, alphaMax } from './data.js';
import { thrustOf } from './fdm.js';

const G = 9.80665, near = (v, t) => Math.abs(v) < t, FPM = FT / 60, CLB = 0.7, LAND = ['LAND', 'FLARE', 'ROLL OUT'];
export const DETENTS = { idle: 0, clb: 0.7, mct: 0.85, toga: 1 };
export const AUTOBRAKE = ['', 'LO', 'MED', 'MAX'];
/** Impact pressure of a calibrated speed and the Mach number it makes at a pressure (hPa) */
export const machOf = (kt, p) => { const qc = 1013.25 * ((1 + 0.2 * (kt / 661.47) ** 2) ** 3.5 - 1); return Math.sqrt(5 * ((qc / p + 1) ** (2 / 7) - 1)); };
export const casOf = (m, p) => { const qc = p * ((1 + 0.2 * m * m) ** 3.5 - 1); return 661.47 * Math.sqrt(5 * ((qc / 1013.25 + 1) ** (2 / 7) - 1)); };

export class Autoflight {
  /** hear: { tone(kind), say(text, warn) } */
  constructor(hear = {}) { this.hear = hear; this.reset({ alt: 0, field: 0 }); }
  /** alt: indicated altitude, field: elevation of the departure, both in feet; hdg: magnetic */
  reset({ alt, field, hdg = 0, air = false, kg = 64000, sel, spd = 250, conf = 0, ils = false }) {
    Object.assign(this, { ap: [false, false], fd: true, athr: air, athrMode: '', lat: null, vert: null, latArm: null, vertArm: [], t: 0, box: {}, last: {}, std: false, step: 1000, mach: false, spd, spdMan: !air || true, hdg: Math.round(wrap360(hdg)) || 360, hdgMan: false, alt: sel ?? Math.round((Math.max(alt, field + 9000)) / 1000) * 1000, vs: null, fpaMode: false, fpa: 0, phase: air ? (ils || conf > 0 ? 'approach' : 'climb') : 'takeoff', field, bank: 0, gc: 0, nz: 1, f: 0.3, vdot: 0, wind: 0, keep: null, gsI: 0, latI: 0, off: 0, athrOff: 0, lock: false, land: null, flareT: 0, retard: false, caution: '', stickT: 0, prevV: null, cat: '', yaw: 0, ready: false, ga: false, alert: 0, oldAlt: null, ceil: null });
    this.v = takeoffSpeeds(kg); this.red = field + 1500; if (air) { this.lat = 'HDG'; this.vert = ils ? 'ALT' : 'V/S'; this.vs = 0; this.ready = true; }
  }
  get on() { return this.ap[0] || this.ap[1]; }
  disconnect(quiet) { const was = this.on; this.ap = [false, false]; if (was) { this.off = 9; if (!quiet) this.hear.tone?.('cavalry'); if (!quiet) this.hear.say?.('Pilote automatique débrayé : tu as les commandes', true); } if (LAND.includes(this.vert) && !this.w?.ground) { /* the flight director stays */ } }
  /** Buttons: AP1 AP2 ATHR FD LOC APPR EXPED SPDMACH VSFPA STD STEP, knobs pushed (managed) or pulled (selected): SPD+ SPD- HDG+ HDG- ALT+ ALT- VS+ VS- */
  press(k, s = this.s) {
    if (!s) return; const say = (t, w) => this.hear.say?.(t, w), low = s.ra / FT < 100, ils = this.src?.kind === 'LOC';
    if (k === 'AP') k = this.on ? 'APOFF' : 'AP1';
    if (k === 'APOFF') return this.disconnect();
    if (k === 'AP1' || k === 'AP2') {
      const i = k === 'AP1' ? 0 : 1; if (this.ap[i]) { if (this.ap[1 - i]) { this.ap[i] = false; return; } return this.disconnect(); }
      if (s.ground || low) return say('Le pilote automatique s’engage au-dessus de 100 ft', true); if (Math.abs(s.phi) > 40 * DEG || s.theta > 25 * DEG || s.theta < -13 * DEG) return say('Attitude trop forte : stabilise l’avion, puis engage le pilote', true);
      const both = ils && (this.vertArm.includes('G/S') || /G\/S|LAND/.test(this.vert)); this.ap[i] = true; if (!both) this.ap[1 - i] = false; if (!this.fd && !this.vert) { this.lat = 'HDG'; this.hdg = Math.round(s.mag) || 360; this.vert = 'V/S'; this.vs = clamp(Math.round(s.vs / 100) * 100, -6000, 6000); } this.fd = true; this.bank = s.phi / DEG; this.gc = s.gamma; this.off = 0; return;
    }
    if (k === 'FD') { this.fd = !this.fd; if (!this.fd && !this.on) { this.lat = this.vert = this.latArm = null; this.vertArm = []; } else if (this.fd && !this.vert) { this.lat = s.ground ? null : 'HDG'; this.hdg = Math.round(s.mag) || 360; this.vert = s.ground ? null : 'V/S'; this.vs = Math.round(s.vs / 100) * 100; } return; }
    if (k === 'ATHR') { if (this.athr) { this.athr = false; this.athrOff = 9; this.lock = false; this.hear.tone?.('chime'); } else if (!(s.ground && !this.ready)) { this.athr = true; this.athrOff = 0; this.f = clamp(this.now ?? 0.3, 0.02, 1); if (s.ra / FT < 100 && s.ground) this.athr = false; } return; }
    if (k === 'SPDMACH') { this.mach = !this.mach; if (!this.spdMan) this.spd = this.mach ? Math.round(machOf(this.spd, s.pressure) * 100) / 100 : Math.round(casOf(this.spd, s.pressure)); return; }
    if (k === 'VSFPA') { this.fpaMode = !this.fpaMode; if (this.vert === 'V/S' || this.vert === 'FPA') { if (this.fpaMode) { this.fpa = Math.round(s.gamma / DEG * 10) / 10; this.vert = 'FPA'; } else { this.vs = Math.round(s.vs / 100) * 100; this.vert = 'V/S'; } } return; }
    if (k === 'STD') { this.std = !this.std; return; } if (k === 'STEP') { this.step = this.step === 1000 ? 100 : 1000; return; }
    if (k === 'SPD+') { this.spdMan = true; this.mach = false; return; } if (k === 'SPD-') { this.spdMan = false; this.spd = this.mach ? clamp(Math.round(s.mach * 100) / 100, 0.3, MMO) : clamp(Math.round(s.kias), 100, 350); return; }
    if (k === 'HDG+') { if (!this.leg) return say('Pas de plan de vol : ajoute des points sur la carte (M)', true); if (/LAND|ROLL OUT/.test(this.vert ?? '')) return; this.latArm = s.ground ? 'NAV' : near(this.leg.xtk, 1500) ? null : 'NAV'; if (!this.latArm) this.lat = 'NAV'; else if (!s.ground) this.join(); return; }
    if (k === 'HDG-') { if (LAND.includes(this.lat)) return; if (!this.touchedHdg) this.hdg = Math.round(s.mag) || 360; this.touchedHdg = false; this.lat = s.ground ? null : 'HDG'; this.latArm = null; this.drop(s); return; }
    if (k === 'ALT+' || k === 'ALT-') { if (s.ground || LAND.includes(this.vert)) return; const up = this.alt > this.ind, same = near(this.alt - this.ind, 150); if (same) { this.vert = 'ALT'; return; } this.vert = up ? (k === 'ALT+' ? 'CLB' : 'OP CLB') : k === 'ALT+' ? 'DES' : 'OP DES'; this.phase = this.phase === 'approach' && !up ? 'approach' : up ? 'climb' : 'descent'; this.vertArm = this.vertArm.filter((m) => m === 'G/S'); this.ceil = null; return; }
    if (k === 'VS+') { if (s.ground || LAND.includes(this.vert)) return; this.vert = this.fpaMode ? 'FPA' : 'V/S'; this.vs = 0; this.fpa = 0; return; }
    if (k === 'VS-') { if (s.ground || LAND.includes(this.vert)) return; if (this.vs == null || !this.touchedVs) { this.vs = clamp(Math.round(s.vs / 100) * 100, -6000, 6000); this.fpa = clamp(Math.round(s.gamma / DEG * 10) / 10, -9.9, 9.9); } this.touchedVs = false; this.vert = this.fpaMode ? 'FPA' : 'V/S'; return; }
    if (k === 'LOC' || k === 'APPR') {
      if (s.ground) return; const both = k === 'APPR', armed = this.latArm === 'LOC' || /LOC/.test(this.lat ?? '') || this.latArm === 'FINAL' || this.lat === 'FINAL', gs = this.vertArm.includes('G/S') || /G\/S/.test(this.vert ?? '');
      if (LAND.includes(this.vert)) return; if (armed && (!both || gs)) { if (/LOC|FINAL/.test(this.lat ?? '')) { this.lat = 'HDG'; this.hdg = Math.round(s.mag) || 360; } this.latArm = null; this.drop(s); return; }
      if (!this.src) return say('Aucun ILS réglé ni finale dans le plan : choisis une piste sur la carte (M)', true); if (!armed) this.latArm = this.src.kind; if (both && !this.vertArm.includes('G/S')) this.vertArm.push('G/S'); if (this.phase !== 'approach' && this.phase !== 'takeoff' && s.kias < 260) this.phase = 'approach'; return;
    }
    if (k === 'EXPED') { if (s.ground) return; const up = this.alt > this.ind; this.exped = true; this.vert = up ? 'OP CLB' : 'OP DES'; return; }
  }
  join() { const g = this.leg; if (!g || this.lat === 'NAV') return; this.lat ??= 'HDG'; }
  drop(s) { this.vertArm = this.vertArm.filter((m) => m !== 'G/S'); if (/G\/S|LAND|FLARE/.test(this.vert ?? '')) { this.vert = 'V/S'; this.vs = clamp(Math.round(s.vs / 100) * 100, -2000, 2000); } }
  /** Turn a knob. d: clicks, big: with the shift key */
  turn(k, d, big) {
    if (k === 'SPD') { if (this.spdMan) { this.spdMan = false; this.spd = this.mach ? Math.round((this.s?.mach ?? 0.78) * 100) / 100 : Math.round(this.target ?? this.s?.kias ?? 250); } this.spd = this.mach ? clamp(Math.round((this.spd + d * 0.01) * 100) / 100, 0.1, 0.99) : clamp(this.spd + d * (big ? 10 : 1), 100, 399); }
    if (k === 'HDG') { if (this.lat === 'NAV' && !this.touchedHdg) this.hdg = Math.round(this.s?.mag ?? this.hdg); this.hdg = wrap360(this.hdg + d * (big ? 10 : 1)) || 360; if (this.lat !== 'HDG') { this.touchedHdg = true; this.hdgT = 45; } }
    if (k === 'ALT') { const q = this.step * (big && this.step === 100 ? 10 : 1); this.alt = clamp(Math.round((this.alt + d * q) / q) * q, 100, 39000); if (this.vert === 'ALT*') { this.vert = 'V/S'; this.vs = Math.round((this.s?.vs ?? 0) / 100) * 100; } }
    if (k === 'VS') { if (this.vert !== 'V/S' && this.vert !== 'FPA' && !this.touchedVs) { this.vs = Math.round((this.s?.vs ?? 0) / 100) * 100; this.fpa = Math.round((this.s?.gamma ?? 0) / DEG * 10) / 10; } if (this.fpaMode) this.fpa = clamp(Math.round((this.fpa + d * 0.1) * 10) / 10, -9.9, 9.9); else this.vs = clamp(this.vs + d * (big ? 500 : 100), -6000, 6000); if (this.vert !== 'V/S' && this.vert !== 'FPA') { this.touchedVs = true; this.vsT = 45; } }
  }
  /** Lowest and highest speeds, and the target the phase of flight gives when the speed is managed */
  limits(s) { const kg = s.kg, i = [0, 1, 1.5, 2, 3, 4].findIndex((c) => c >= s.station - 0.01), v = speeds(kg, i, { takeoff: this.phase === 'takeoff', alt: s.hp / FT }); v.max = Math.min(VMO, casOf(MMO, s.pressure), v.vfe, s.gear > 0.05 ? 280 : 999); v.i = i; v.vapp = vapp(kg, i === 4 ? 4 : 5, this.head ?? 0); return v; }
  managed(s, v) {
    const hp = s.hp / FT; if (this.phase === 'takeoff') return this.v.v2 + 10; if (this.ga) return Math.max(v.vapp, v.vls);
    if (this.phase === 'approach') return v.i === 0 ? v.gd : v.i <= 2 ? v.s : v.i <= 4 && !(v.i === 4 && s.gear > 0.5 && s.ra / FT < 1000) ? v.f : v.vapp;
    return hp < 9900 ? 250 : this.phase === 'cruise' || this.phase === 'climb' || this.phase === 'descent' ? Math.min(300, casOf(0.78, s.pressure)) : 250;
  }
  /** One step. s: state; c: controls; e: { loc: nav receiver, leg: guidance along the plan, qnh, windHead } . Returns { bank, nz, yaw } for the flight controls, and sets c.n1, c.toga */
  update(dt, s, c, e) {
    this.s = s; this.t += dt; this.w = s; this.off = Math.max(0, this.off - dt); this.athrOff = Math.max(0, this.athrOff - dt); this.leg = e.leg; this.head = e.windHead ?? 0; const ft = s.ra / FT, v = Math.max(s.ktas * KT, 40), hp = s.hp / FT;
    for (const [k, f] of [['hdgT', 'touchedHdg'], ['vsT', 'touchedVs']]) if (this[f] && (this[k] -= dt) < 0) this[f] = false;
    const ind = this.ind = this.std ? hp : hp + (e.qnh - 1013.25) * 27.3, L = e.loc; this.src = L?.s?.type === 'ILS' && !L.loc?.back ? { kind: 'LOC', course: L.s.course, off: -L.dev * L.s.half * DEG, dist: Math.hypot(s.x - L.s.at.x, s.z - L.s.at.z), gs: L.gs, angle: L.s.gs?.angle ?? 3, up: -L.gsDev / 4.16, gd: L.s.gs ? Math.hypot(s.x - L.s.gs.at.x, s.z - L.s.gs.at.z) : 0 } : e.leg?.angle && e.leg.gs ? { kind: 'FINAL', course: e.leg.dtk, xtk: e.leg.xtk, gs: true, angle: e.leg.angle, up: -e.leg.gsDev / 4.16, gd: e.leg.nm * 1852 + 290 } : null;
    const lim = this.lim = this.limits(s); this.target = this.ready || !s.ground ? (this.spdMan ? this.managed(s, lim) : this.mach ? casOf(this.spd, s.pressure) : this.spd) : this.v.v2 + 10; this.target = clamp(this.target, lim.vls, lim.max - 3); if (this.exped && /OP/.test(this.vert ?? '')) this.target = this.vert === 'OP CLB' ? lim.gd : Math.min(340, lim.max - 3);
    { const a = (v - (this.prevV ?? v)) / dt; this.prevV = v; this.vdot += (clamp(a, -6, 6) - this.vdot) * Math.min(1, dt / 0.9); }
    const lever = c.throttle, to = lever > 0.8;
    // ---- start of the take-off, of the climb, go-around
    if (s.ground && s.gs < 90 && !LAND.includes(this.vert) && to && this.fd && this.vert !== 'SRS') { this.phase = 'takeoff'; this.v = takeoffSpeeds(s.kg); this.vert = 'SRS'; this.lat = 'RWY'; this.axis = s.psi; this.latArm = this.leg ? 'NAV' : null; this.vertArm = ['CLB']; this.ready = this.athr = true; this.red = this.field + 1500; this.spdMan = true; this.ga = false; }
    if (!s.ground && lever > 0.97 && c.flaps > 0 && (this.phase === 'approach' || LAND.includes(this.vert)) && this.vert !== 'SRS' && !this.lock) { this.vert = 'SRS'; this.lat = 'GA TRK'; this.latArm = this.leg ? 'NAV' : null; this.vertArm = ['CLB']; this.ga = true; this.axis = Math.atan2(s.ve, s.vn); this.red = Math.max(ind, s.alt / FT) - ft + 1500; this.land = null; this.retard = false; this.hear.say?.('Remise des gaz : rentre les volets d’un cran, puis le train'); }
    if (this.vert === 'SRS' && !s.ground && s.alt / FT > this.red) { this.vert = this.alt > ind + 200 ? 'CLB' : 'ALT*'; this.vertArm = []; this.phase = 'climb'; this.ga = false; }
    if (this.lat === 'RWY' && !s.ground && ft > 30) { if (this.latArm === 'NAV' && this.leg) { this.lat = 'NAV'; this.latArm = null; } else if (ft > 50) { this.lat = 'HDG'; if (!this.touchedHdg) this.hdg = Math.round(wrap360(this.axis / DEG - s.psi / DEG + s.mag)) || 360; } }
    if (this.phase !== 'takeoff' && this.phase !== 'approach' && !s.ground && /ALT/.test(this.vert ?? '') && hp > 15000) this.phase = 'cruise';
    if (!s.ground && this.phase !== 'takeoff' && this.phase !== 'approach' && c.flaps > 0 && s.kias < 250 && !/SRS|CLB/.test(this.vert ?? '') && s.vs < 400) this.phase = 'approach'; if (this.phase === 'approach' && /CLB/.test(this.vert ?? '')) this.phase = 'climb';
    if (!this.fd && !this.on) { this.lat = this.vert = null; }
    // ---- lateral
    const S = this.src, trk = s.gs > 30 ? Math.atan2(s.ve, s.vn) / DEG : s.psi / DEG, var0 = s.psi / DEG - s.mag, R = v * v / (G * Math.tan(25 * DEG)); let want = 0; const aim = (course) => { const e = wrap180(course - trk); return clamp(e * clamp(v / 75, 1, 2.2) * 1.0, -25, 25); };      // bank that turns the track to a course
    const line = (y, course, most, soft) => aim(course - clamp(Math.atan2(y, soft) / DEG, -most, most));      // y: distance to the right of a line
    const offset = S ? (S.kind === 'LOC' ? Math.sin(S.off) * S.dist : S.xtk) : 0; if (this.latArm === 'LOC' || this.latArm === 'FINAL') { if (S && S.kind === this.latArm) { const close = -(v * Math.sin((trk - S.course) * DEG)) * Math.sign(offset), turnIn = R * (1 - Math.cos(Math.min(90, Math.abs(wrap180(trk - S.course))) * DEG)) + v * 2.5 * Math.abs(Math.sin((trk - S.course) * DEG)); if (Math.abs(wrap180(trk - S.course)) < 115 && (close > 0 && Math.abs(offset) < turnIn + 30 || Math.abs(offset) < 60) && Math.abs(S.off ?? 0) < 20 * DEG) { this.latI = 0; this.lat = this.latArm === 'LOC' ? 'LOC*' : 'FINAL'; this.latArm = null; } } }
    if (this.latArm === 'NAV' && this.leg && !s.ground && this.lat !== 'RWY' && this.lat !== 'GA TRK') { const g = this.leg, y = g.xtk, a = Math.abs(wrap180(trk - g.dtk)), close = -v * Math.sin((trk - g.dtk) * DEG) * Math.sign(y); if (near(y, 1500) || close > 0 && Math.abs(y) < R * (1 - Math.cos(Math.min(a, 90) * DEG)) + 300) { this.lat = 'NAV'; this.latArm = null; } } if (this.lat === 'GA TRK' && this.latArm === 'NAV' && this.leg && ft > 400) { this.lat = 'NAV'; this.latArm = null; }
    if (this.lat === 'NAV' && !this.leg) { this.lat = 'HDG'; this.hdg = Math.round(s.mag) || 360; }
    if (/LOC|LAND|FLARE|ROLL OUT/.test(this.lat ?? '') && S?.kind === 'LOC') { const k = lerp(900, 1700, clamp((S.dist - 2500) / 6000, 0, 1)); if (this.lat !== 'LOC*' && near(offset, 120)) this.latI = clamp(this.latI + offset * 0.02 * dt, -60, 60); want = line(offset + this.latI, S.course, 40, k * clamp(v / 75, 0.8, 1.8)); if (this.lat === 'LOC*' && near(S.off / DEG, 0.5) && near(wrap180(trk - S.course), 3)) this.lat = 'LOC'; if (ft < 300) want = clamp(want, -8, 8); }
    else if (this.lat === 'FINAL' && S?.kind === 'FINAL') want = line(offset, S.course, 30, 1500 * clamp(v / 75, 0.8, 1.8)); else if (this.lat === 'NAV' && this.leg) want = line(this.leg.xtk, this.leg.dtk, 45, clamp(v * 14, 1000, 3500)); else if (this.lat === 'HDG') { const e = wrap180(this.hdg + var0 - s.psi / DEG); want = clamp(e * clamp(v / 75, 1, 2.2), -25, 25); } else if (this.lat === 'RWY' || this.lat === 'GA TRK') want = s.ground ? 0 : aim(this.axis / DEG);
    else if (this.lat === 'FINAL' || /LOC/.test(this.lat ?? '')) { if (ft > 250) { this.lat = 'HDG'; this.hdg = Math.round(s.mag) || 360; this.drop(s); } }
    this.bank += clamp(want - this.bank, -5 * dt, 5 * dt); if (s.ground || !this.lat) this.bank = clamp(this.bank, -2, 2);
    // ---- vertical: capture of the selected altitude, of the glide path
    const vsNow = s.vs * FPM, err = (this.alt - ind) * FT, hold = (d, a = 0.45) => clamp(Math.sign(d) * Math.min(Math.sqrt(2 * a * Math.abs(d)), Math.abs(d) * 0.16), -18, 18);
    if (this.vertArm.includes('G/S') && S?.gs && /LOC|FINAL/.test(this.lat ?? '') && (this.lat !== 'LOC*' || Math.abs(S.off) < 0.8 * DEG)) { const h = S.up * S.angle * DEG * S.gd, rel = vsNow + v * Math.tan(S.angle * DEG); if (near(h, 12) || h * rel < 0 && Math.abs(h) < Math.max(15, rel * rel / (2 * 0.5))) { this.vert = S.kind === 'FINAL' ? 'FINAL' : 'G/S*'; this.vertArm = []; this.gsI = 0; this.phase = 'approach'; } }
    this.keep ??= hp; const flying = /CLB|DES|V\/S|FPA/.test(this.vert ?? ''); if (flying && !(this.vert === 'V/S' && near(this.vs, 50))) { const d = vsNow * vsNow / (2 * 0.45) * 1.15 + 6; if ((err * vsNow > 0 || near(err, 15)) && Math.abs(err) < Math.max(d, near(vsNow, 1) ? 10 : 25)) { this.vert = 'ALT*'; this.exped = false; } } if (this.vert === 'ALT*' && near(err, 8)) this.vert = 'ALT'; if (this.vert === 'ALT' && this.oldAlt !== this.alt && !near(err, 30)) { this.vert = 'ALT HLD'; if (this.oldAlt == null) this.keep = hp; } if (this.vert === 'ALT' || this.vert === 'ALT*') this.oldAlt = this.alt; if (/ALT/.test(this.vert ?? '') && this.vert !== 'ALT HLD') this.keep = this.alt - ind + hp;
    let g = this.gc, quick = 0.15; const tv = this.target * v / Math.max(s.kias * KT, 20) * KT, pitchSpeed = (least, most) => { const pot = s.gamma + this.vdot / G, acc = clamp((tv - v) * 0.085, -1.1, 1.1); return clamp(pot - clamp(acc, pot > 0 ? -2 : -1.1, pot > 0 ? pot * G * 0.65 : 1.1) / G, least, most); };
    switch (this.vert) {
      case 'SRS': g = s.ground ? s.gamma : Math.min(pitchSpeed(0.03, 0.27), Math.max(0.03, (18 - s.alpha) * DEG)); quick = 0.3; break; case 'CLB': case 'OP CLB': g = pitchSpeed(0.006, 0.25); break; case 'DES': case 'OP DES': g = pitchSpeed(-0.12, -0.012); break;
      case 'V/S': g = Math.asin(clamp(this.vs * FPM / v, -0.2, 0.3)); break; case 'FPA': g = this.fpa * DEG; break; case 'ALT*': case 'ALT': g = Math.asin(clamp(hold(err) / v, -0.2, 0.25)); quick = 0.25; break; case 'ALT HLD': g = Math.asin(clamp(hold((this.keep - hp) * FT) / v, -0.1, 0.1)); break;
      case 'G/S*': case 'G/S': case 'FINAL': case 'LAND': if (S?.gs || ft < 120) { const a = (S?.angle ?? 3) * DEG, slope = -Math.atan(Math.tan(a) * s.gs * KT / v); if (S?.gs && ft > 60) { const h = S.up * S.angle * DEG * Math.max(S.gd, 300); this.h = h; this.gsI = clamp(this.gsI - h * 0.006 * dt, -1.2, 1.2); g = slope + clamp((-h * 0.16 + this.gsI) / v, -0.045, 0.045); if (this.vert === 'G/S*' && near(h, 8)) this.vert = 'G/S'; } else g = slope + this.gsI / v; quick = 0.25; } else if (ft > 250) { this.vert = 'V/S'; this.vs = Math.round(s.vs / 100) * 100; } break;
      case 'FLARE': { const h = Math.max(0, s.ra + vsNow * 1.25), T = -(0.6 + h * 0.235); g = Math.asin(clamp(Math.max(T, Math.min(vsNow, -0.6) * 1.05) / v, -0.1, 0)); quick = 0.35; break; }
      default: g = s.gamma;
    }
    if (s.alpha > alphaMax(s.conf) - 4 && g > s.gamma) g = s.gamma;
    this.gc = this.vert === 'FLARE' ? g : this.gc + clamp(g - this.gc, -0.02 * dt * (quick / 0.15), 0.02 * dt * (quick / 0.15)); this.nz = (Math.cos(s.gamma) + clamp((this.gc - s.gamma) * v / G * (this.vert === 'FLARE' ? 1.1 : 0.55), -quick, quick)) / Math.max(0.5, Math.cos(s.phi));
    // ---- landing
    const two = this.ap[0] && this.ap[1]; if (this.vert === 'G/S' && this.lat === 'LOC' && ft < 400) { this.vert = this.lat = 'LAND'; } this.cat = this.src?.kind === 'LOC' && (/G\/S|LAND|FLARE/.test(this.vert ?? '') || this.vertArm.includes('G/S')) ? (two && this.athr ? 'CAT 3' : this.on ? 'CAT 1' : 'CAT 1') : '';
    if (this.vert === 'LAND' && ft < 48) { this.vert = this.lat = 'FLARE'; } if (s.ground && /FLARE|LAND/.test(this.vert ?? '')) { this.vert = this.lat = 'ROLL OUT'; }
    if (s.ground && !/SRS|ROLL OUT/.test(this.vert ?? '') && this.vert) { this.lat = this.vert = this.latArm = null; this.vertArm = []; }
    this.yaw = 0; if (this.on && S?.kind === 'LOC') { if (this.vert === 'FLARE' && ft < 32) { this.yaw = clamp(wrap180(S.course - s.psi / DEG) * 0.14, -0.8, 0.8); } if (this.vert === 'ROLL OUT') this.yaw = clamp(wrap180(S.course - s.psi / DEG) * 0.12 - clamp(offset * 0.035, -0.5, 0.5) - s.r * 2.2, -1, 1); }
    if (this.vert === 'ROLL OUT' && s.gs < 8 && !this.on) { this.vert = this.lat = null; }
    // ---- autothrust
    const idle = lever < 0.02, active = this.athr && lever > 0.02 && lever <= 0.72 && !s.ground; if (!s.ground && c.floor && this.athr !== 'x' && !this.lock && ft > 100) { this.lock = true; this.athr = true; this.hear.tone?.('chime'); } this.level = 0;
    if (this.vert === 'FLARE' || ft < 42 && this.phase === 'approach' && !this.ga && lever < 0.72) this.retard = !idle && !(this.vert === 'FLARE' ? ft > 11 : ft > 21) || this.retard && !idle; else this.retard = false; if (s.ground && idle && this.athr && this.phase !== 'takeoff') { this.athr = false; this.ready = false; this.phase = 'done'; } if (s.ground && this.phase === 'done' && to) this.phase = 'ground';
    const top = THRUST * lapse(s.mach, hp) * 2 * 4.44822 / (s.kg), climbing = /SRS|CLB/.test(this.vert ?? ''), sinking = this.vert === 'DES' || this.vert === 'OP DES'; c.toga = this.lock && this.athr; c.n1 = null;
    if (this.lock) { if (!c.floor) this.athrMode = 'TOGA LK'; else this.athrMode = 'A.FLOOR'; if (!this.athr) this.lock = false; }
    else if (active) {
      const cap = thrustOf(Math.min(lever, CLB)) ** 2; if (climbing) { this.athrMode = 'THR CLB'; this.f += clamp(cap - this.f, -0.2 * dt, 0.12 * dt); } else if (sinking && !(this.vert === 'DES' && this.target - s.kias > 15)) { this.athrMode = 'THR IDLE'; this.f += clamp(-this.f, -0.10 * dt, 0); }
      else if (this.vert === 'FLARE' && ft < 40) { this.athrMode = 'THR IDLE'; this.f = Math.max(0, this.f - 0.16 * dt); } else { this.athrMode = this.mach || this.spdMan && hp > 27000 && this.phase !== 'approach' ? 'MACH' : 'SPEED'; const acc = clamp((tv - v) * 0.11, -0.7, 0.7), e = acc - this.vdot; this.f = clamp(this.f + clamp(e / top, -0.35, 0.35) * 0.42 * dt, 0, cap); }
      c.n1 = Math.sqrt(clamp(this.f, 0, 1));
    } else { this.athrMode = s.ground && this.vert !== 'SRS' ? '' : lever > 0.97 ? 'MAN TOGA' : lever > 0.8 ? 'MAN FLX' : this.athr && lever > 0.72 ? 'MAN THR' : ''; this.f = clamp(thrustOf(Math.max(lever, 0)) ** 2, 0, 1); }
    this.lvrClb = this.athr && !s.ground && lever > 0.72 && s.alt / FT > this.red && !this.lock; this.armed = this.athr && !active && !this.lock; this.active = active;
    // ---- who has the controls
    if (this.on) { const push = !near(c.pitch, 0.35) || !near(c.roll, 0.35); this.stickT = push ? this.stickT + dt : 0; if (this.stickT > 0.25 || Math.abs(s.phi) > 45 * DEG || c.floor || s.prot === 'VITESSE' && s.kias > VMO + 12 || LAND.includes(this.vert) && !S && ft > 200) { this.disconnect(); } if (/FINAL/.test(this.vert ?? '') && ft < 250) this.disconnect(); if (s.ground && !/ROLL OUT/.test(this.vert ?? '')) this.disconnect(true); }
    for (const [k, x] of [['a', this.athrMode + this.lock], ['v', this.vert], ['l', this.lat], ['c', this.cat], ['e', `${this.ap}${this.fd}${this.athr}`]]) if (this.last[k] !== x) { this.last[k] = x; this.box[k] = this.t + 10; }
    return this.on ? { bank: this.bank, nz: this.nz, yaw: this.yaw } : null;
  }
  /** Alert of the altitude chosen on the panel: '', 'pulse' as it comes near, 'flash' when the aeroplane leaves it */
  altAlert() { const d = Math.abs(this.alt - this.ind); if (/G\/S|LAND|FLARE|FINAL|ROLL/.test(this.vert ?? '') || this.w?.ground) return ''; if (d < 250) { this.was = true; return ''; } if (d < 750) return this.was ? 'flash' : 'pulse'; this.was = false; return ''; }
  /** The five columns on top of the primary flight display: [text, colour, boxed] */
  fma(c) {
    const B = (k) => this.t < (this.box[k] ?? 0), G0 = 'green', C = 'cyan', W = 'white', out = { a: [], v: [], l: [], c: [], e: [], joint: null, msg: null }, joint = LAND.includes(this.vert) && this.vert === this.lat, flash = this.t % 1 < 0.6;
    if (/^MAN/.test(this.athrMode)) out.a.push(['MAN', W], [this.athrMode.slice(4) === 'FLX' ? 'FLX' : this.athrMode.slice(4), W]), out.man = true; else if (/FLOOR|LK/.test(this.athrMode)) out.a.push([this.athrMode, G0, 'amber']); else if (this.athrMode) out.a.push([this.athrMode, G0, B('a')]);
    if (this.lvrClb) out.a[2] = flash ? ['LVR CLB', W] : null; if (joint) out.joint = [this.vert, G0, B('v')];
    else { if (this.vert) out.v.push([this.vert === 'ALT HLD' ? 'ALT' : this.vert === 'FINAL' ? 'FINAL APP' : this.exped && /OP/.test(this.vert) ? `EXP ${this.vert.slice(3)}` : this.vert, G0, B('v'), this.vert === 'V/S' ? `${this.vs > 0 ? '+' : ''}${this.vs}` : this.vert === 'FPA' ? `${this.fpa > 0 ? '+' : ''}${this.fpa.toFixed(1)}°` : '']); if (this.lat && !(this.vert === 'FINAL')) out.l.push([this.lat === 'FINAL' ? 'APP NAV' : this.lat, G0, B('l')]); }
    const arm = /CLB|DES|V\/S|FPA/.test(this.vert ?? '') && (this.alt - this.ind) * (this.s?.vs ?? 0) >= -1 && !(this.vert === 'V/S' && this.vs === 0) ? ['ALT'] : []; for (const m of [...arm, ...this.vertArm]) (out.vArm ??= []).push([m === 'G/S' && this.latArm === 'FINAL' ? 'FINAL' : m, C]); if (this.latArm) out.lArm = [this.latArm === 'FINAL' ? 'APP NAV' : this.latArm, C];
    if (this.cat) { const [a, b] = this.cat.split(' '); out.c.push([a, W], [b === '3' ? '3 DUAL' : b, W]); if (this.dh != null) out.c[2] = [`BARO ${this.dh}`, W]; }
    out.e.push([this.on ? `AP${this.ap[0] ? '1' : ''}${this.ap[0] && this.ap[1] ? '+' : ''}${this.ap[1] ? '2' : ''}` : '', W, B('e') && this.on], [this.fd ? '1 FD 2' : '', W], [this.athr ? 'A/THR' : '', this.active || this.lock ? W : C]); return out;
  }
  /** What the windows of the panel show */
  windows() { const a = this, dash = '---'; return { spd: a.spdMan ? dash : a.mach ? a.spd.toFixed(2).slice(1) : String(Math.round(a.spd)).padStart(3, '0'), spdMan: a.spdMan, mach: a.mach, hdg: a.lat === 'HDG' || a.touchedHdg || !a.lat || a.lat === 'RWY' && !a.latArm ? String(Math.round(a.hdg)).padStart(3, '0') : dash, hdgMan: a.lat === 'NAV' || a.latArm != null || /LOC|LAND|FINAL/.test(a.lat ?? ''), alt: String(a.alt).padStart(5, '0'), altMan: a.vert === 'CLB' || a.vert === 'DES' || a.vertArm.includes('CLB'), vs: a.vert === 'V/S' || a.vert === 'FPA' || a.touchedVs ? (a.fpaMode ? `${a.fpa < 0 ? '-' : '+'}${Math.abs(a.fpa).toFixed(1)}` : `${a.vs < 0 ? '-' : '+'}${String(Math.abs(a.vs) / 100).padStart(2, '0')}oo`) : '-----', fpa: a.fpaMode, lights: { AP1: a.ap[0], AP2: a.ap[1], ATHR: a.athr, LOC: a.latArm === 'LOC' && !a.vertArm.includes('G/S') || /LOC/.test(a.lat ?? '') && !/G\/S/.test(a.vert ?? '') && !a.vertArm.includes('G/S'), APPR: a.vertArm.includes('G/S') || /G\/S|LAND|FLARE|FINAL/.test(a.vert ?? ''), EXPED: !!a.exped && /OP/.test(a.vert ?? '') } }; }
}
