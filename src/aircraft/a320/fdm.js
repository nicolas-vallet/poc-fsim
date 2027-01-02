// The A320neo in JSBSim: two turbofans, flight controls computed at every step, and what its instruments need.
import { Fdm, STEP } from '../../fdm/fdm.js';
import { Fctl } from './fctl.js';
import * as D from './data.js';
import { clamp, lerp, DEG, KT, FT } from '../../geo.js';

const U_CL = 0.94;      // share of the throttle given at the climb detent
/** Position of a thrust lever (-1 full reverse, 0 idle, 0.7 climb, 0.85 continuous, 1 take-off) to a throttle setting */
export const thrustOf = (t) => (t < 0 ? 0.1 + clamp((-t - 0.5) * 2, 0, 1) * 0.62 : t <= 0.7 ? t / 0.7 * U_CL : U_CL + (t - 0.7) / 0.3 * (1 - U_CL));

export class JetFdm extends Fdm {
  static async create(o) { const f = Object.setPrototypeOf(await Fdm.create(o), JetFdm.prototype); f.law = new Fctl(); f.k = {}; f.load = { payload: 14400, fuel: 7000 }; f.c = null; f.kg = D.MASS.empty; return f; }
  weigh() { for (const i of [0, 1]) { this.set(`inertia/pointmass-weight-lbs[${i}]`, this.load.payload / 2 * D.KG); this.set(`propulsion/tank[${i}]/contents-lbs`, this.load.fuel / 2 * D.KG); } this.kg = D.MASS.empty + this.load.payload + this.load.fuel; }
  reset({ lat, lon, ground, agl, hdg, kcas = 0, gamma = 0, throttle = 0, flaps = 0, gear = 1, wind = [0, 0] }) {
    const air = agl != null; this.air = this.air ?? { dT: 0, qnh: 1013.25 }; if (this.started) this.sim.resetToInitialConditions(0); this.started = true; this.applyAir(); const s = (k, v) => this.set(k, v), conf = flaps === 1 ? 1.5 : flaps; this.weigh();
    s('ic/vw-mag-fps', 0); s('ic/lat-geod-deg', lat); s('ic/long-gc-deg', lon); s('ic/terrain-elevation-ft', ground / FT); s('ic/h-agl-ft', air ? agl : (D.SIT + 0.12) / FT); s('ic/psi-true-deg', hdg); s('ic/phi-deg', 0);
    s('ic/u-fps', air ? 400 : 0); s('ic/v-fps', 0); s('ic/w-fps', 0);
    let st = null, tas = 0; if (air) {      // settings worked out from the aerodynamics, so that the flight starts steady
      const h = ground + agl * FT, T = 288.15 - 0.0065 * h + this.air.dT, p = this.air.qnh * 100 * (1 - 0.0065 * h / 288.15) ** 5.2559, rho = p / (287.05 * T), sea = 1.225, qc = 101325 * ((1 + 0.2 * (kcas * KT / 340.294) ** 2) ** 3.5 - 1), M = Math.sqrt(5 * ((qc / p + 1) ** (2 / 7) - 1)); tas = M * Math.sqrt(1.4 * 287.05 * T); void sea;
      st = D.steady({ kg: this.kg, qbar: 0.5 * rho * tas * tas, mach: M, conf, gear, gamma: gamma * DEG }); const need = (st.drag + this.kg * D.G0 * Math.sin(gamma * DEG)) / 4.44822 / 2 / D.THRUST / D.lapse(M, h / FT); st.u = Math.sqrt(clamp(need - 0.03, 0, 1));
      const a = st.alpha * DEG, g = gamma * DEG, N = hdg * DEG, vn = tas * Math.cos(g) * Math.cos(N) + wind[0], ve = tas * Math.cos(g) * Math.sin(N) + wind[1], vd = -tas * Math.sin(g), th = g + a, along = vn * Math.cos(N) + ve * Math.sin(N), right = -vn * Math.sin(N) + ve * Math.cos(N);
      s('ic/theta-deg', th / DEG); s('ic/u-fps', (along * Math.cos(th) - vd * Math.sin(th)) / FT); s('ic/w-fps', (along * Math.sin(th) + vd * Math.cos(th)) / FT); s('ic/v-fps', right / FT);
    } else s('ic/theta-deg', 0);
    for (const k of ['elevator', 'aileron', 'rudder']) s(`fcs/${k}-cmd-norm`, 0); const stab = st ? st.stab : -2.5 * DEG; s('fcs/pitch-trim-cmd-norm', stab / (13.5 * DEG)); s('fcs/flap-cmd-norm', conf / 4); s('gear/gear-cmd-norm', gear); s('fcs/speedbrake-cmd-norm', 0); s('fcs/spoiler-cmd-norm', 0);
    const u = st?.u ?? throttle; for (const i of [0, 1]) { s(`fcs/throttle-cmd-norm[${i}]`, u); s(`propulsion/engine[${i}]/reverser-angle-rad`, 0); } s('propulsion/set-running', -1); this.sim.runIc();
    s('fcs/flap-pos-norm', conf / 4); s('gear/gear-pos-norm', gear); for (const i of [0, 1]) { s(`propulsion/engine[${i}]/n2`, lerp(D.N2.idle, D.N2.max, u)); s(`propulsion/engine[${i}]/n1`, lerp(D.N1.idle, D.N1.max, u)); } this.u = [u, u];
    s('position/terrain-elevation-asl-ft', ground / FT); this.wind(...wind, 0); this.slope = [0, 0]; this.tilt = air ? 0 : 1; s('external_reactions/slope/magnitude', 0);
    this.law.reset({ air, stab, conf }); this.law.lever = flaps; this.law.one = 1.5; if (!air) { this.law.touch = 99; } this.acc = 0; this.sec = 0; this.ff = [0, 0]; this.crash = null; this.contact = null; this.out = [1, 1]; this.egt = [450, 450]; this.start = [0, 0]; this.start0 = { u, alpha: st?.alpha ?? 0 }; this.lastVs = 0;
  }
  startFlying(o) { this.reset(o); this.aloft = o.agl; /* the wheels and the height remember the last flight until the first step */ this.sense(); return { throttle: clamp(this.start0.u / U_CL * 0.7, 0, 1), trim: 0 }; }
  /** Kept for the next steps: the computers read them 120 times a second */
  controls(c) { this.c = c; }
  advance(dt, { ground, each }) { return super.advance(dt, { ground, each: (h) => { this.compute(h); this.aloft = 0; each?.(h); } }); }
  sense() {
    const g = (k) => this.get(k), k = this.k, phi = g('attitude/phi-rad'), vg = Math.max(g('velocities/vtrue-fps') * FT, 1);
    k.p = g('velocities/p-rad_sec'); k.q = g('velocities/q-rad_sec'); k.r = g('velocities/r-rad_sec'); k.phi = phi; k.theta = g('attitude/theta-rad'); const slow = vg < 12; k.alpha = slow ? 0 : g('aero/alpha-deg'); k.beta = slow ? 0 : g('aero/beta-deg'); k.nz = Math.abs(g('accelerations/Nz')); k.v = vg; k.kias = g('velocities/vc-kts'); k.mach = g('velocities/mach');
    k.gamma = Math.asin(clamp(g('velocities/h-dot-fps') * FT / Math.max(vg, 20), -0.7, 0.7)); k.ra = this.aloft ? this.aloft * FT : g('position/h-agl-ft') * FT - D.SIT; k.ground = this.onGround(); k.gs = g('velocities/vg-fps') * 0.592484; k.qbar = g('aero/qbar-psf') * 47.88; k.conf = g('fcs/flap-pos-norm') * 4; k.ax = g('accelerations/udot-ft_sec2') * FT; return k;
  }
  compute(h) {
    const c = this.c; if (!c) return; const k = this.sense(), g = (n) => this.get(n), s = (n, v) => this.set(n, v), L = this.law, st = L.station(Math.round(c.flaps), k); L.step(h, k, c, c.ap ?? null); this.floor = L.floor;
    s('fcs/elevator-cmd-norm', L.el); s('fcs/pitch-trim-cmd-norm', L.stab / (13.5 * DEG)); s('fcs/aileron-cmd-norm', L.ail); s('fcs/rudder-cmd-norm', -L.rud); s('fcs/flap-cmd-norm', st / 4); s('fcs/speedbrake-cmd-norm', L.spoil); s('fcs/spoiler-cmd-norm', L.ground);
    s('gear/gear-cmd-norm', c.gear ? 1 : 0); s('fcs/left-brake-cmd-norm', L.wheel); s('fcs/right-brake-cmd-norm', L.wheel); s('fcs/steer-cmd-norm', L.steer);
    // JSBSim burns fuel at a rate that ignores the speed: put the difference right once a second
    if ((this.sec += h) >= 1) { const ft = g('atmosphere/density-altitude'); for (const i of [0, 1]) { const o = this.out[i], w = this.ff[i] = o * D.burn(g(`propulsion/engine[${i}]/thrust-lbs`), k.mach, ft), t = `propulsion/tank[${i}]/contents-lbs`; s(t, Math.max(0, g(t) - (w * D.KG / 3600 - g(`propulsion/engine[${i}]/fuel-flow-rate-pps`)) * this.sec)); } this.sec = 0; }
    // engines: the computer moves the fuel, never faster than the engine accepts; a master switch off stops it
    const lever = c.throttle, goal = c.n1 != null && lever > 0.02 ? Math.min(c.n1, thrustOf(Math.min(lever, c.toga ? 1 : lever))) : thrustOf(lever), rev = lever < -0.1 && k.ground;
    for (const i of [0, 1]) { const on = c.engines?.[i] ?? true; this.u[i] += clamp((c.toga ? 1 : goal) - this.u[i], -0.6 * h, 0.6 * h); this.out[i] = clamp(this.out[i] + (on ? h / 28 : -h / 12), 0, 1); s(`fcs/throttle-cmd-norm[${i}]`, this.u[i]); s(`propulsion/engine[${i}]/reverser-angle-rad`, rev ? 1.95 : 0); if (!on !== !!this.start[i]) { this.start[i] = !on; s(`propulsion/engine[${i}]/cutoff`, on ? 0 : 1); if (on) s('propulsion/engine[' + i + ']/set-running', 1); } }
  }
  onGround() { return !this.aloft && this.get('gear/unit[1]/WOW') + this.get('gear/unit[2]/WOW') > 0; }
  read(s = {}) {
    const g = (k) => this.get(k), k = this.k.v ? this.k : this.sense(); this.attitude(s); s.kg = g('inertia/weight-lbs') / D.KG; s.mach = g('velocities/mach'); if (k.v < 12) s.alpha = s.beta = 0; s.conf = g('fcs/flap-pos-norm') * 4; s.station = this.law.conf; s.gear = g('gear/gear-pos-norm'); s.brakes = g('fcs/speedbrake-pos-norm'); s.spoilers = g('fcs/spoiler-pos-norm');
    s.slats = D.at(D.SLATS, s.conf); s.flaps = D.at(D.FLAPS, s.conf); s.ra = k.ra; s.gamma = k.gamma; s.ax = k.ax; s.prot = this.law.prot; s.floor = this.law.floor; s.stab = this.law.stab / DEG; s.brake = this.law.wheel; s.gspoil = this.law.ground; s.autobraking = this.law.brakeOn > 0 && this.law.decel > 0; s.steer = this.law.steer * 75;
    const E = s.engines ??= [{}, {}]; for (const i of [0, 1]) { const e = E[i], o = this.out[i], n2 = (g(`propulsion/engine[${i}]/n2`) - D.N2.idle) / (D.N2.max - D.N2.idle), x = clamp(n2, 0, 1.1); e.on = this.c?.engines?.[i] ?? true; e.n1 = lerp(0, D.N1.idle + (D.N1.max - D.N1.idle) * x ** 0.72, o); e.n2 = lerp(0, D.N2.idle + (D.N2.max - D.N2.idle) * x, Math.min(1, o * 1.1)); e.thrust = g(`propulsion/engine[${i}]/thrust-lbs`); e.ff = this.ff[i] = this.ff[i] || D.burn(e.thrust, s.mach, s.hp / FT); const hot = e.on || o > 0.9 ? 430 + 470 * x * x + (s.tempK - 288) * 1.6 : s.tempK - 273; this.egt[i] += (hot - this.egt[i]) * 0.02; e.egt = this.egt[i]; e.rev = e.thrust < -50 || this.c?.throttle < -0.1 && s.ground; e.goal = D.N1.idle + (D.N1.max - D.N1.idle) * clamp(this.u[i], 0, 1) ** 0.72; }
    s.fuel = [0, 1].map((i) => g(`propulsion/tank[${i}]/contents-lbs`) / D.KG); s.rpm = (E[0].n1 + E[1].n1) / 2; s.running = E[0].on || E[1].on; s.stall = 0; s.elevator = -this.law.el; s.aileron = this.law.ail; s.rudder = this.law.rud; return s;
  }
}
export { STEP };
