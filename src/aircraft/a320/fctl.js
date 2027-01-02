// Electrical flight controls of the A320, normal law. The sidestick asks for a load factor and a rate of roll; the
// computers find the deflections, trim by themselves and keep the aeroplane inside its envelope. One step per step of the flight model.
import { clamp, lerp, smooth, DEG, KT, FT } from '../../geo.js';
import { S, B, MAC, CM_E, alphaMax, alphaProt, VMO, MMO } from './data.js';

const G = 9.80665, IYY = 3.6e6, IXX = 1.5e6, near = (v, t) => Math.abs(v) < t;

export class Fctl {
  constructor() { this.reset(); }
  reset({ air = false, stab = 0, conf = 0 } = {}) {
    Object.assign(this, { law: 'NORMAL', air: air ? 1 : 0, I: 0, J: 0, stab, el: 0, ail: 0, rud: 0, phiRef: 0, gRef: null, flare: null, high: air, conf, spoil: 0, ground: 0, brakeOn: 0, decel: 0, touch: 0, wheel: 0, floor: false, aFloor: false, tail: 0, steer: 0, calm: 9, t: 0, over: 0, prot: '' });
  }
  /** Lever 0..4 to a station of the slats and flaps. Lever 1 gives slats alone in flight, slats and flaps on the ground */
  station(lever, s) {
    const k = this.lever; if (lever !== k) { this.one = lever === 1 && k === 0 && !s.ground && s.kias > 100 ? 1 : 1.5; this.lever = lever; }
    if (lever === 1 && this.one === 1.5 && s.kias > 210 && !s.ground) this.one = 1;      // automatic retraction of the flaps
    return (this.conf = lever === 0 ? 0 : lever === 1 ? this.one ?? 1.5 : lever);
  }
  /** s: { p q r phi theta alpha beta nz v kias mach gamma ra ground conf qbar }; c: pilot's controls; cmd: the autopilot's { bank, nz } or null. Returns deflections, each -1..1 */
  step(h, s, c, cmd) {
    this.t += h; const v = Math.max(s.v, 45), q = Math.max(s.qbar, 900), flaps = s.conf > 0.5, down = s.ground;
    // ---- ground, flight, flare
    if (down) { this.air = Math.max(0, this.air - h / 2); this.touch += h; } else { this.air = Math.min(1, this.air + h / 1.5); this.touch = 0; }
    if (s.ra > 75) this.high = true; if (down) { this.high = false; this.flare = null; }
    if (this.high && s.ra < 50 * FT && c.gear && this.flare == null && !cmd) this.flare = { th: s.theta, t: 0 }; if (s.ra > 32) this.flare = null;
    // ---- pitch
    const aMax = alphaMax(s.conf) - (s.mach > 0.5 ? (s.mach - 0.5) * 16 : 0), aProt = aMax - (flaps ? 2.6 : 3.2), sp = cmd ? 0 : c.pitch, turn = Math.cos(s.theta) * Math.cos(s.phi), bank = Math.min(Math.abs(s.phi), 33 * DEG);
    let n = Math.cos(s.gamma) / Math.cos(bank) + (sp > 0 ? (flaps ? 1 : 1.5) : flaps ? 1 : 2) * Math.sign(sp) * Math.abs(sp) ** 1.5, want;
    if (cmd) { n = cmd.nz; this.gRef = null; } else if (near(sp, 0.02) && near(s.phi, 34 * DEG)) { if ((this.calm += h) > 1) this.gRef ??= s.gamma; if (this.gRef != null) n += clamp((this.gRef - s.gamma) * v / G * 0.35, -0.12, 0.12); } else { this.gRef = null; this.calm = 0; }
    n = clamp(n, flaps ? 0 : -1, flaps ? 2 : 2.5); want = G / v * (n - turn) + (n - s.nz) * 0.02;
    if (this.flare && !cmd) { const f = this.flare; f.t += h; f.th = clamp(f.th + (sp * 7 - (f.t < 8 ? 0.25 : 0)) * DEG * h, -4 * DEG, 12 * DEG); want = clamp((f.th - s.theta) * 2, -5 * DEG, 5 * DEG) + sp * 4 * DEG; }
    this.prot = ''; const top = Math.min(G / v * (s.nz - turn) + (lerp(aProt, aMax, clamp(sp, 0, 1)) - s.alpha) * DEG * 1.1, ((flaps && s.conf > 3.5 ? 25 : 30) * DEG - s.theta) * 1.2);
    if (want > top && !down) { want = top; if (s.alpha > aProt - 0.5) this.prot = 'ALPHA'; } want = Math.max(want, (-15 * DEG - s.theta) * 1.2);
    const fast = Math.max(s.kias - VMO - 6, (s.mach - MMO - 0.006) * 420); this.over = fast > -6; if (fast > 0) { want += clamp(fast * 0.0015, 0, 0.03); this.prot = 'VITESSE'; }
    this.floor = !down && s.ra > 30 && s.mach < 0.53 && s.alpha > aProt + (aMax - aProt) * 0.45;
    const M = q * S * MAC * -CM_E / IYY, rot = down && s.kias > 70 && sp > 0.05, lawQ = !down || rot || this.touch > 0 && this.touch < 2.5 && s.theta > 1.5 * DEG;
    if (rot) want = Math.min(sp * 4 * DEG, (10.5 * DEG - s.theta) * 0.9);      // rotation law: a steady rate, and no scraped tail
    else if (down && lawQ) want = clamp((Math.max(-1 * DEG, s.theta - 2.2 * DEG) - s.theta) * 0.9, -2 * DEG, 0) + sp * 2 * DEG;      // the nose comes down gently
    let el; if (lawQ) { const e = want - s.q; this.I = clamp(this.I + e * 2.2 * h, -0.9 * M, 0.9 * M); el = (e * 2.4 + this.I + want * 0.5) / M; } else { this.I = 0; el = sp * 0.5; }      // radians, nose up
    // the stabiliser slowly takes over what the elevators hold; on the ground it goes back to its take-off setting
    if (!down && !(this.flare && !cmd) && s.ra > 15 && near(s.phi, 33.5 * DEG) && this.prot !== 'ALPHA') { const d = clamp(el * 0.35, -0.5 * DEG, 0.5 * DEG) * h; this.stab = clamp(this.stab - d * 0.5, -13.5 * DEG, 4 * DEG); this.I -= d * 0.5 * 2 * M * clamp(Math.sign(el) * Math.sign(this.I), 0, 1); }
    else if (down && this.touch > 4) this.stab += clamp(-2.5 * DEG - this.stab, -0.4 * DEG * h, 0.4 * DEG * h);
    this.el += clamp(clamp(-el / (30 * DEG), -1, 0.57) - this.el, -1.2 * h, 1.2 * h);
    // ---- roll
    const sr = cmd ? 0 : c.roll, lim = (s.alpha > aProt && !down || this.prot === 'VITESSE' ? 45 : 67) * DEG, rate = 15 * DEG; let p;
    if (cmd) { p = clamp((cmd.bank * DEG - s.phi) * 1.1, -6 * DEG, 6 * DEG); this.phiRef = s.phi; }
    else if (near(sr, 0.02)) { if (this.was) this.phiRef = s.phi + s.p * 0.25; if (Math.abs(this.phiRef) > 33 * DEG) this.phiRef -= Math.sign(this.phiRef) * 5 * DEG * h; if (near(this.phiRef, 0.6 * DEG)) this.phiRef = 0; p = clamp((this.phiRef - s.phi) * 1.3, -rate, rate); }
    else { p = Math.sign(sr) * Math.min(1, Math.abs(sr) ** 1.25) * rate; if (Math.abs(s.phi) > 33 * DEG && p * s.phi > 0) p = Math.min(Math.abs(p), Math.max(0, (Math.abs(sr) * lim - Math.abs(s.phi)) * 1.5)) * Math.sign(p); }
    this.was = !near(sr, 0.02) && !cmd; const L = q * S * B * 0.05 / IXX, damp = q * S * B * B * 0.45 / (2 * v) / IXX, er = p - s.p; if (down) { this.J = 0; this.phiRef = 0; } else this.J = clamp(this.J + er * 1.5 * h, -0.5 * L, 0.5 * L);
    const a = down ? c.roll : (er * 2 + this.J + p * damp) / L; this.ail += clamp(clamp(a, -1, 1) - this.ail, -2.4 * h, 2.4 * h);
    // ---- yaw: damper and turn coordination in flight, pedals all the time; the travel shrinks with speed
    const travel = clamp(1 - (s.kias - 160) / 220, 0.14, 1), yr = s.r - G / v * Math.sin(s.phi) * Math.cos(s.theta), pedal = (c.yaw + (cmd?.yaw ?? 0)) * travel, auto = down ? -s.r * 1.2 * smooth(30, 80, s.kias) : -yr * 2.2 + s.beta * DEG * 1.1 - (c.yaw + (cmd?.yaw ?? 0)) * 0.18;
    this.rud += clamp(clamp(pedal + auto, -travel, travel) - this.rud, -1.6 * h, 1.6 * h);
    // ---- speed brakes and ground spoilers
    const idle = (c.throttle ?? 0) < 0.06, want2 = down && this.touch > 0.15 && idle && (c.armed || c.throttle < 0) && (s.gs > 72 || this.ground > 0) ? 1 : 0; this.ground = want2; if (!want2 && down && this.touch > 1 && c.throttle > 0.1) c.armed = c.armed && s.gs < 5;
    const sb = this.prot === 'ALPHA' || this.floor || s.conf > 3.5 && !down || (c.throttle ?? 0) > 0.72 && !down ? 0 : c.spoiler ?? 0; this.spoil = sb;
    // ---- wheels: autobrake keeps a deceleration, the antiskid is in the tyre model
    let b = Math.max(c.brake, c.parking ? 1 : 0); const auto2 = { LO: 1.7, MED: 3, MAX: 9 }[c.autobrake]; if (c.brake > 0.1 && down && s.gs > 20 && this.brakeOn > 0) { c.autobrake = ''; this.brakeOn = 0; }
    if (auto2 && this.ground) { this.brakeOn += h; if (this.brakeOn > ({ LO: 4, MED: 2 }[c.autobrake] ?? 0)) { const e = auto2 + (s.ax ?? 0); this.decel = clamp(this.decel + e * 0.35 * h, 0, 1); b = Math.max(b, this.decel); } } else { this.brakeOn = 0; this.decel = 0; }
    this.wheel += clamp(b - this.wheel, -3 * h, 3 * h);
    const most = lerp(1, 0.08, smooth(8, 70, s.gs)); this.steer = clamp(c.yaw + (cmd?.yaw ?? 0), -1, 1) * most;
    return this;
  }
}
