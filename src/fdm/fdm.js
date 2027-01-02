// Flight dynamics: JSBSim compiled to WebAssembly, stepped at a fixed 120 Hz.
import { JSBSimSdk } from '@0x62/jsbsim-wasm';

export const STEP = 1 / 120;
const FT = 0.3048, DEG = Math.PI / 180;

export class Fdm {
  /** @param factory patched Emscripten factory, @param wasmBinary bytes, @param files {path: xml}, @param model name */
  static async create({ factory, wasmBinary, files, model }) {
    const f = new Fdm(); f.messages = [];
    f.sim = await JSBSimSdk.create({ moduleFactory: (o) => factory({ ...o, wasmBinary }), log: { console: false } });
    for (const c of ['stdout', 'stderr']) f.sim.on(c, (e) => { f.messages.push(e.message); if (f.messages.length > 200) f.messages.shift(); });
    for (const [p, xml] of Object.entries(files)) f.sim.writeDataFile(p, xml);
    if (!f.sim.loadModel(model)) throw new Error('JSBSim n’a pas chargé ' + model + '\n' + f.messages.slice(-5).join('\n'));
    f.set('simulation/dt', STEP);
    f.acc = 0; f.time = 0; f.slope = [0, 0]; f.tilt = 0;
    return f;
  }
  get(k) { return this.sim.getPropertyValue(k); }
  set(k, v) { this.sim.setPropertyValue(k, v); }

  /** Place the aircraft. Units of aviation: feet, knots, true degrees. On the ground when `agl` is absent. */
  reset({ lat, lon, ground, agl, hdg, kcas = 0, gamma = 0, throttle = 0, mixture = 1, flaps = 0, trim, wind = [0, 0], running = true }) {
    const onGround = agl == null;
    this.air = this.air ?? { dT: 0, qnh: 1013.25 };
    if (this.started) this.sim.resetToInitialConditions(0);
    this.started = true;
    this.applyAir();
    this.set('ic/vw-mag-fps', 0); this.set('ic/lat-geod-deg', lat); this.set('ic/long-gc-deg', lon);
    this.set('ic/terrain-elevation-ft', ground / FT);
    this.set('ic/h-agl-ft', onGround ? 4.45 : agl);
    this.set('ic/psi-true-deg', hdg); this.set('ic/phi-deg', 0);
    this.set('ic/theta-deg', onGround ? 0 : 2);
    // wipe the previous flight's velocity: a stale one can leave the aircraft flying backwards (alpha 180)
    this.set('ic/u-fps', onGround ? 0 : 150); this.set('ic/v-fps', 0); this.set('ic/w-fps', 0);
    // the starting speed is over the ground: add the wind that will be blowing along the heading
    const along = (wind[0] * Math.cos(hdg * DEG) + wind[1] * Math.sin(hdg * DEG)) / 0.514444;
    this.set('ic/vc-kts', onGround ? 0 : kcas + along * 0.88);
    if (!onGround) this.set('ic/gamma-deg', gamma);
    // given last: JSBSim then keeps the ground speed and works out the airspeed
    this.set('ic/vw-mag-fps', onGround ? 0 : Math.hypot(...wind) / FT); this.set('ic/vw-dir-deg', (Math.atan2(wind[1], wind[0]) / DEG + 360) % 360);
    for (const k of ['elevator', 'aileron', 'rudder']) this.set(`fcs/${k}-cmd-norm`, 0);
    this.set('fcs/pitch-trim-cmd-norm', trim ?? 0);
    this.set('fcs/flap-cmd-norm', flaps / 30);
    this.set('fcs/throttle-cmd-norm', throttle); this.set('fcs/mixture-cmd-norm', mixture);
    this.set('propulsion/magneto_cmd', running ? 3 : 0);
    if (running) this.set('propulsion/set-running', -1);
    this.sim.runIc();
    this.set('fcs/flap-pos-deg', flaps); this.set('fcs/flap-pos-norm', flaps / 30);
    this.set('position/terrain-elevation-asl-ft', ground / FT);
    this.wind(...wind, 0);
    this.slope = [0, 0]; this.tilt = onGround ? 1 : 0; this.set('external_reactions/slope/magnitude', 0);
    this.acc = 0; this.crash = null; this.contact = null; this.wasAir = !onGround;
  }
  /** Find pitch trim and throttle for the current speed and slope. Returns false when it does not converge. */
  trim() {
    try { this.set('simulation/do_simple_trim', 0); return true; } catch { return false; }
  }
  /** Start in steady flight, slower if the engine cannot hold the speed asked for. Returns the control positions. */
  startFlying(o) {
    for (let v = o.kcas; v > 60; v -= 7) {
      this.reset({ ...o, kcas: v, throttle: 0.6 });
      if (this.trim() && this.get('fcs/throttle-cmd-norm') <= 1) break;
      this.reset({ ...o, kcas: v, throttle: 0.75 });
    }
    return { throttle: this.get('fcs/throttle-cmd-norm'), trim: -this.get('fcs/pitch-trim-cmd-norm') };
  }
  atmosphere({ tempC, elevation, qnh }) {
    // temperature is observed at the field, JSBSim wants a deviation from standard; pressure is QNH
    this.air = { dT: tempC - (15 - 0.0065 * elevation), qnh };
    this.applyAir();
  }
  applyAir() { this.set('atmosphere/delta-T', this.air.dT * 1.8); this.set('atmosphere/P-sl-psf', this.air.qnh * 2.0885434); }
  /** Air moving towards north/east/down, in m/s */
  wind(n, e, d = 0) {
    this.set('atmosphere/wind-north-fps', n / FT); this.set('atmosphere/wind-east-fps', e / FT); this.set('atmosphere/wind-down-fps', d / FT);
  }
  controls(c) {
    const s = (k, v) => this.set(k, v);
    s('fcs/elevator-cmd-norm', -c.pitch); s('fcs/aileron-cmd-norm', c.roll); s('fcs/rudder-cmd-norm', -c.yaw);
    s('fcs/steer-cmd-norm', c.yaw);
    s('fcs/pitch-trim-cmd-norm', -c.trim); s('fcs/throttle-cmd-norm', c.throttle); s('fcs/mixture-cmd-norm', c.mixture);
    s('fcs/flap-cmd-norm', c.flaps / 30);
    const b = Math.max(c.brake, c.parking ? 1 : 0);
    s('fcs/left-brake-cmd-norm', b); s('fcs/right-brake-cmd-norm', b); s('fcs/center-brake-cmd-norm', 0);
    s('propulsion/magneto_cmd', c.magnetos); s('propulsion/starter_cmd', c.starter ? 1 : 0);
  }
  /** Advance by real time. `each(dt)` runs before every step, `ground(lat, lon)` gives metres above sea level. */
  advance(dt, { ground, each }) {
    this.acc = Math.min(this.acc + dt, 0.25);
    let n = 0;
    while (this.acc >= STEP) {
      this.acc -= STEP; n++;
      if (n % 2 === 1) this.terrain(ground);
      each?.(STEP);
      const vs = (this.get('velocities/h-dot-fps') - this.rise()) * 60, air = !this.onGround();
      this.sim.run(); this.time += STEP;
      const down = this.onGround();
      if (air && down) this.contact = { time: this.time, fpm: vs };
    }
    return n;
  }
  /** JSBSim only knows a level ground at the height under the aeroplane. On a slope, the part of the weight that pulls downhill is added as an outside force. */
  terrain(ground) {
    const la = this.get('position/lat-geod-deg'), lo = this.get('position/long-gc-deg'), h = ground(la, lo), g = this.slope; this.set('position/terrain-elevation-asl-ft', h / FT);
    const low = this.get('position/h-agl-ft') < 40, dn = 3 / 111200, de = dn / Math.cos(la * DEG); g[0] = low ? (ground(la + dn, lo) - ground(la - dn, lo)) / 6 : 0; g[1] = low ? (ground(la, lo + de) - ground(la, lo - de)) / 6 : 0;
    const on = this.onGround(), q = Math.hypot(g[0], g[1]), W = on ? this.get('inertia/weight-lbs') * q / (1 + q * q) : 0; this.tilt += ((on ? 1 : 0) - this.tilt) * 0.06;
    this.set('external_reactions/slope/magnitude', W); if (q > 1e-6) { this.set('external_reactions/slope/x', -g[0] / q); this.set('external_reactions/slope/y', -g[1] / q); }
  }
  /** How fast the ground comes up under the wheels, ft/s */
  rise() { return this.slope[0] * this.get('velocities/v-north-fps') + this.slope[1] * this.get('velocities/v-east-fps'); }
  onGround() { return this.get('gear/unit[1]/WOW') + this.get('gear/unit[2]/WOW') > 0; }
  /** Place, attitude and motion, common to all aircraft */
  attitude(s) {
    const g = (k) => this.get(k);
    s.lat = g('position/lat-geod-deg'); s.lon = g('position/long-gc-deg'); s.alt = g('position/h-sl-ft') * FT;
    s.agl = g('position/h-agl-ft') * FT;
    s.phi = g('attitude/phi-deg') * DEG; s.theta = g('attitude/theta-deg') * DEG; s.psi = g('attitude/psi-deg') * DEG;
    if (this.tilt > 0.01) { const c = Math.cos(s.psi), d = Math.sin(s.psi), [n, e] = this.slope; s.theta += this.tilt * Math.atan(n * c + e * d); s.phi -= this.tilt * Math.atan(e * c - n * d); }   // sit on the slope
    s.p = g('velocities/p-rad_sec'); s.q = g('velocities/q-rad_sec'); s.r = g('velocities/r-rad_sec');
    s.kias = Math.max(0, g('velocities/vc-kts')); s.ktas = g('velocities/vtrue-kts'); s.gs = g('velocities/vg-fps') * 0.592484;
    s.vn = g('velocities/v-north-fps') * FT; s.ve = g('velocities/v-east-fps') * FT; s.vs = g('velocities/h-dot-fps') * 60;
    s.alpha = g('aero/alpha-deg'); s.beta = g('aero/beta-deg');
    s.nx = g('accelerations/Nx'); s.ny = g('accelerations/Ny'); s.nz = g('accelerations/Nz');
    s.ground = this.onGround(); s.noseWow = g('gear/unit[0]/WOW') > 0;
    s.pressure = g('atmosphere/P-psf') / 2.0885434; s.tempK = g('atmosphere/T-R') / 1.8;
    s.hp = (1 - Math.pow(s.pressure / 1013.25, 0.190263)) * 145366.45 * FT;   // pressure altitude
    return s;
  }
  read(s = {}) {
    const g = (k) => this.get(k); this.attitude(s);
    s.rpm = g('propulsion/engine/engine-rpm'); s.power = g('propulsion/engine/power-hp'); s.running = g('propulsion/engine/set-running') > 0;
    s.fuelFlow = g('propulsion/engine/fuel-flow-rate-gph'); s.egt = g('propulsion/engine/egt-degF'); s.cht = g('propulsion/engine/cht-degF');
    s.oilP = g('propulsion/engine/oil-pressure-psi'); s.oilT = g('propulsion/engine/oil-temperature-degF');
    s.fuelL = g('propulsion/tank[0]/contents-lbs') / 6; s.fuelR = g('propulsion/tank[1]/contents-lbs') / 6;
    s.flaps = g('fcs/flap-pos-deg');
    s.stall = g('aero/stall-hyst-norm');
    s.elevator = g('fcs/elevator-pos-norm'); s.aileron = g('fcs/right-aileron-pos-norm'); s.rudder = g('fcs/rudder-pos-norm');
    return s;
  }
}
