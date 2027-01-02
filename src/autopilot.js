// Two-axis autopilot of the Cessna 172S, after the Bendix/King KAP 140: roll and pitch only. The pilot keeps
// the throttle and the feet. It follows what it is connected to: the heading indicator and its drift, the
// needles of NAV 1 or the GPS, a pressure sensor. It knows nothing of the airspeed and can stall the aeroplane.
import { clamp, wrap180, DEG, FT } from './geo.js';

const HPA = 27.3, BANK = 20, near = (v, t) => Math.abs(v) < t;
/** Limits of the flight manual: for the pilot, the box does not enforce them */
export const LIMITS = { max: 140, min: 70, flaps: 10, approach: 200, other: 800 };

export class Kap140 {
  /** hear: { tone(kind), say(text, warn) } */
  constructor(hear = {}) { this.hear = hear; this.baro = 1013.25; this.sel = 3000; this.reset(); }
  reset(alt, qnh) { this.off(true); this.test = 0; this.power = true; this.view = null; this.viewT = 0; this.altArm = false; this.flash = 0; this.band = null; this.alert = ''; this.pt = 0; this.t = 0; if (qnh) this.baro = qnh; if (alt != null) this.sel = clamp(Math.round(alt / 100) * 100, 0, 20000); }
  off(quiet) { const was = this.on; this.on = false; this.roll = this.pitch = this.arm = null; this.gsArm = this.altArm = false; this.remind = 0; this.lost = 0; if (was && !quiet) { this.flash = 5; this.hear.tone?.('off'); } }
  /** Feet shown by its own sensor, with its own pressure setting */
  altitude(s) { return s.hp / FT + (this.baro - 1013.25) * HPA; }
  show(v) { this.view = v; this.viewT = 3; }
  /** A button: AP HDG NAV APR REV ALT UP DN ARM BARO. s: state of the aeroplane */
  press(k, s) {
    if (!this.power || this.test > 0) return;
    if (k === 'BARO') return this.show('baro'); if (k === 'ARM') { if (this.on && this.pitch !== 'GS') this.altArm = !this.altArm; return; }
    if (k === 'AP') {
      if (this.on) return this.off(); if (s.ground) return this.hear.say?.('Le pilote automatique s’engage en vol', true);
      Object.assign(this, { on: true, roll: 'ROL', pitch: 'VS', vsRef: clamp(Math.round(s.vs / 100) * 100, -2000, 2000), flash: 0, arm: null, gsArm: false, bank: s.phi / DEG, vsCmd: s.vs, ail: 0, ele: 0, I: s.theta, J: 0, wind: 0, late: 0, gl: 0, rollT: 0, loadT: 0, nz: 1 }); return this.show('vs');
    }
    if (!this.on) return;
    if (k === 'HDG') { this.arm = null; this.gsArm = false; if (this.pitch === 'GS') this.hold(s); this.roll = this.roll === 'HDG' ? 'ROL' : 'HDG'; }
    else if (k === 'NAV' || k === 'APR' || k === 'REV') {
      if (this.pitch === 'GS') this.hold(s); this.gsArm = false; if (this.arm === k || this.roll === k) { this.arm = null; if (this.roll === k) this.roll = 'ROL'; return; }
      if (/NAV|APR|REV/.test(this.roll)) this.roll = 'HDG'; this.arm = k; this.wind = 0; this.rate = 0; this.prev = null; this.fresh = true; this.remind = 5; this.keep = this.hi;
    } else if (k === 'ALT') { if (this.pitch === 'ALT') { this.pitch = 'VS'; this.vsRef = 0; this.show('vs'); } else this.hold(s); }
    else if (k === 'UP' || k === 'DN') {
      const d = k === 'UP' ? 1 : -1; if (this.pitch === 'GS') return;
      if (this.pitch === 'ALT') { this.altRef += 20 * d; return; } if (this.view !== 'vs') return this.show('vs'); this.vsRef = clamp(this.vsRef + 100 * d, -2000, 2000); this.show('vs');      // the first press only shows the present rate
    }
  }
  hold(s, at) { this.pitch = 'ALT'; this.altRef = (at ?? this.altitude(s)) - (this.baro - 1013.25) * HPA; }      // kept as a pressure: a new BARO setting does not move the aeroplane
  /** The knob: selected altitude, or pressure just after BARO */
  turn(d, big) { if (!this.power) return; if (this.view === 'baro') { this.baro = clamp(this.baro + d, 940, 1060); this.show('baro'); return; } this.sel = clamp(this.sel + d * (big ? 1000 : 100), 0, 20000); this.view = null; this.band = null; if (this.on && this.pitch !== 'GS') this.altArm = true; }
  /** One step. c: pilot's controls, moved here. e: { power, hi: heading indicator, bug, cdi: { valid, dev, kind, back, full, gs, gsDev, angle, steer } } */
  update(dt, s, c, e) {
    this.t += dt; if (this.viewT > 0 && (this.viewT -= dt) <= 0) this.view = null; this.flash = Math.max(0, this.flash - dt); this.remind = Math.max(0, this.remind - dt);
    if (e.power !== this.power) { this.power = e.power; if (e.power) this.test = 8; else this.off(); } if (!e.power) return; if (this.test > 0) { this.test -= dt; return; }      // self-test each time it is switched on
    this.hi = e.hi; const alt = this.altitude(s); this.watch(alt, dt); if (!this.on) return;
    // it lets go by itself when the motion is violent, as when a servo runs away
    this.nz += (Math.abs(s.nz) - this.nz) * Math.min(1, dt * 3); this.rollT = Math.abs(s.p) > 14 * DEG ? this.rollT + dt : 0; if (this.rollT > 0.4 || this.nz > 1.4 || this.nz < 0.6 || s.ground) { this.off(); this.hear.say?.('Pilote automatique débrayé', true); return; }
    // ---- roll
    const q = e.cdi, rev = this.arm === 'REV' || this.roll === 'REV', dev = clamp(rev ? -q.dev : q.dev, -3, 3), datum = (v) => (q.steer ? wrap180(q.steer.dtk + v - q.steer.trk) : wrap180(e.bug + v - e.hi)); let turn = 0;
    if (this.roll === 'HDG') turn = wrap180((this.arm && this.remind > 0 && !q.steer ? this.keep : e.bug) - e.hi);      // while HDG flashes, the pilot sets the bug on the new course
    if (this.arm) {
      if (q.valid && (this.arm !== 'REV' || q.kind === 'LOC')) {
        if (this.prev != null) this.rate += ((dev - this.prev) / dt - this.rate) * Math.min(1, dt * 1.5); this.prev = dev; const closing = -this.rate * Math.sign(dev), ready = this.remind <= 0 || q.steer;
        if (ready && this.roll === 'HDG') turn = datum(45 * Math.sign(dev)); if (ready && (near(dev, 0.15) || this.fresh && near(dev, 0.5) || near(dev, 1.6) && closing > 0 && Math.abs(dev) / closing < 13)) { this.roll = this.arm; this.arm = null; this.lost = 0; } if (ready) this.fresh = false;
      } else { this.prev = null; if (this.roll === 'HDG' && this.remind <= 0 && !q.steer) turn = wrap180(this.keep - e.hi); }
    }
    if (/NAV|APR|REV/.test(this.roll)) {
      const gain = q.kind === 'LOC' ? 15 : q.kind === 'GPS' ? 75 : 40, most = q.kind === 'GPS' ? 45 : 30; this.lost = q.valid ? 0 : this.lost + dt;
      if (q.valid) { if (!q.steer && near(dev, 0.6)) this.wind = clamp(this.wind + dev * gain * 0.022 * dt, -15, 15); this.fix = clamp(dev * gain, -most, most) + this.wind; } else this.fix = this.wind; turn = datum(this.fix);
      if (this.roll === 'APR' && (q.kind === 'LOC' || q.kind === 'GPS' && q.angle < 4.6) && q.gs && !q.back && this.pitch !== 'GS' && near(dev / (q.full ?? 1), 0.6)) { this.gsArm = true; if (near(q.gsDev, 0.08) || this.gl * q.gsDev < 0) { this.pitch = 'GS'; this.gsArm = this.altArm = false; this.gsI = 0; } this.gl = q.gsDev; }
    }
    const want = clamp(turn * 1.05, -BANK, BANK); this.bank += clamp(want - this.bank, -6 * dt, 6 * dt); const a = clamp((this.bank * DEG - s.phi) * 1.4 - s.p * 0.45, -0.5, 0.5); this.ail += clamp(a - this.ail, -1.2 * dt, 1.2 * dt);
    // ---- pitch
    if (this.altArm && this.pitch === 'VS') { const d = this.sel - alt; if (d * s.vs > 0 && Math.abs(d) < Math.max(30, Math.abs(s.vs) * 0.13) || near(d, 15)) { this.hold(s, this.sel); this.altArm = false; } }
    let vs = this.pitch === 'VS' ? this.vsRef : clamp((this.altRef - s.hp / FT) * 6, -600, 600);
    if (this.pitch === 'GS') { if (q.gs) { this.gsI = clamp(this.gsI + q.gsDev * 12 * dt, -250, 250); this.path = -s.gs * 101.27 * Math.tan(q.angle * DEG) + clamp(q.gsDev, -1, 1) * 380 + this.gsI; } vs = this.path; }
    this.vsCmd += clamp(vs - this.vsCmd, -220 * dt, 220 * dt); const err = this.vsCmd - s.vs; this.I = clamp(this.I + err * 0.0011 * dt, -0.16, 0.24); const th = clamp(this.I + clamp(err * 0.0002, -0.12, 0.12), -0.18, 0.26); this.J = clamp(this.J + (th - s.theta) * 0.5 * dt, -0.5, 0.5);
    const p = clamp((th - s.theta) * 2.6 + this.J - s.q * 0.9, -0.6, 0.6); this.ele += clamp(p - this.ele, -1.2 * dt, 1.2 * dt);
    // the trim motor relieves the servo, slowly; the clutches let the pilot win
    this.pt = near(c.pitch, 0.08) && !near(this.ele, 0.05) ? this.pt + dt : 0; if (this.pt > 1) { const d = Math.sign(this.ele) * 0.02 * dt; if (near(c.trim + d, 1)) { c.trim += d; this.J -= d; } }
    if (near(c.roll, 0.08)) c.roll = clamp(c.roll + this.ail, -1, 1); else this.ail = 0; if (near(c.pitch, 0.08)) c.pitch = clamp(c.pitch + this.ele, -1, 1); else { this.ele = this.J = 0; this.I = s.theta; this.vsCmd = s.vs; }
  }
  /** Altitude alert: a lamp from 1000 to 200 ft before, a flashing one and a tone when the aeroplane wanders off */
  watch(alt) {
    const d = Math.abs(alt - this.sel), b = d > 1000 ? 2 : d > 200 ? 1 : 0; if (this.pitch === 'GS') { this.alert = ''; this.band = b; return; }
    if (this.band != null && b !== this.band) { if (b === 1) { this.hear.tone?.('alt'); this.out = this.band === 0; } } this.band = b; this.alert = b === 1 ? (this.out ? 'flash' : 'on') : near(alt - this.sel, 20) ? 'on' : '';
  }
  /** What the display shows, texts already blinking */
  face() {
    if (!this.power) return { top: ['', ''], low: ['', ''], num: '', unit: '', ap: false }; const hz = (f) => Math.sin(this.t * f * 6.283) > -0.2;
    if (this.test > 0) return { top: ['PFT', String(9 - Math.ceil(this.test))], low: ['', ''], num: '', unit: '', ap: false };
    const blink = this.remind > 0 && this.arm && this.roll === 'HDG' || this.lost > 1.5, out = { ap: this.on || this.flash > 0 && hz(2), top: [this.on ? (blink && !hz(1.5) ? '' : this.roll) : '', this.on ? this.pitch : ''], low: [this.arm ? this.arm + ' ARM' : this.gsArm ? 'GS ARM' : '', this.altArm ? 'ALT ARM' : ''], alert: this.alert === 'on' || this.alert === 'flash' && hz(2), pt: this.pt > 1 && hz(1.5) ? Math.sign(this.ele) : 0 };
    [out.num, out.unit] = this.view === 'baro' ? [String(Math.round(this.baro)), 'HPA'] : this.view === 'vs' && this.pitch === 'VS' ? [String(this.vsRef), 'FPM'] : [String(this.sel), 'FT']; return out;
  }
}
