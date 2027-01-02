// What the pilot's hands do: keyboard by key position (any layout), mouse yoke, stick or gamepad.
import { clamp } from './geo.js';

const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('fsim.' + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('fsim.' + k, JSON.stringify(v)); } catch { /* private window */ } } };
export { store };

export class Controls {
  constructor() {
    Object.assign(this, { pitch: 0, roll: 0, yaw: 0, trim: 0, throttle: 0, mixture: 1, flaps: 0, brake: 0, parking: true, magnetos: 3, starter: false });
    this.down = new Set(); this.kb = { pitch: 0, roll: 0, yaw: 0 }; this.mouse = null; this.mouseYoke = false; this.axes = store.get('axes', {}); this.padName = ''; this.look = { x: 0, y: 0 }; this.btn = []; this.auto = { rudder: true }; this.on = {};
  }
  key(e, down) {
    const c = e.code, H = this.hands; if (!down) { this.down.delete(c); if (c === 'KeyS') this.starter = false; return true; } if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (H) { if (H.used.includes(c)) { this.down.add(c); return true; } if (e.repeat) return H.keys.test(c); if (!H.press(this, c)) return false; this.on.change?.(c); return true; }      // an aeroplane with levers of its own
    const used = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD', 'KeyB', 'Home', 'End', 'KeyS', 'Numpad8', 'Numpad2', 'Numpad4', 'Numpad6', 'KeyK', 'KeyJ'].includes(c); if (used) { this.down.add(c); if (c === 'KeyS') { this.starter = true; if (this.magnetos < 3) this.magnetos = 3; } return true; }
    if (e.repeat) return /^(F[1-8]|KeyP|KeyT|KeyY)$/.test(c);      // the browser keeps its own F keys otherwise
    const gas = (v) => () => { this.throttle = clamp(v(this.throttle), 0, 1); }, flap = (v) => () => { this.flaps = clamp(v(this.flaps), 0, 30); };
    const f = { F1: gas(() => 0), F2: gas((t) => t - 0.03), F3: gas((t) => t + 0.03), F4: gas(() => 1), F5: flap(() => 0), F6: flap((d) => d - 10), F7: flap((d) => d + 10), F8: flap(() => 30), KeyP: () => { this.parking = !this.parking; }, KeyT: () => { this.trim = clamp(this.trim + this.pitch, -1, 1); this.kb.pitch = 0; }, KeyY: () => { this.mouseYoke = !this.mouseYoke; } }[c]; if (f) { if (c === 'F2' || c === 'F3') this.down.add(c); f(); this.on.change?.(c); return true; } return false;
  }
  pads() { try { return [...(navigator.getGamepads?.() ?? [])].filter(Boolean); } catch { return []; } }
  update(dt, s) {
    const d = (...k) => k.some((c) => this.down.has(c)), K = this.kb, H = this.hands, fast = H ? 0.9 : clamp(95 / Math.max(s.kias, 45), 0.55, 1.5);
    // a key moves the yoke at a human pace, less far at high speed, and lets it come back
    const go = (k, t, rate, back) => { const r = (t ? rate : back) * dt; K[k] += clamp(t - K[k], -r, r); };
    const push = d('ArrowDown', 'Numpad2') - d('ArrowUp', 'Numpad8'); this.held = push ? (this.held ?? 0) + dt : 0;      // on a sidestick a touch is a small order, a key kept down asks for more
    go('pitch', push * (H ? 0.22 + 0.5 * clamp((this.held - 0.35) / 1.2, 0, 1) : clamp(0.75 * fast, 0.3, 1)), 1.1, 2.2); go('roll', (d('ArrowRight', 'Numpad6') - d('ArrowLeft', 'Numpad4')) * clamp(0.85 * fast, 0.4, 1), 2.0, 3.2); go('yaw', d('KeyD') - d('KeyA'), 1.8, 2.6);
    let p = K.pitch, r = K.roll, y = K.yaw, b = +d('KeyB');
    if (this.mouseYoke && this.mouse) { p = clamp(p + Math.sign(this.mouse.y) * Math.abs(this.mouse.y) ** 1.4, -1, 1); r = clamp(r + Math.sign(this.mouse.x) * Math.abs(this.mouse.x) ** 1.4, -1, 1); }
    if (H) { if (d('F3')) H.slide(this, dt * 0.5); if (d('F2')) H.slide(this, -dt * 0.5); }
    else { if (d('F3')) this.throttle = clamp(this.throttle + dt * 0.45, 0, 1); if (d('F2')) this.throttle = clamp(this.throttle - dt * 0.45, 0, 1); if (d('Home')) this.trim = clamp(this.trim - dt * 0.09, -1, 1); if (d('End')) this.trim = clamp(this.trim + dt * 0.09, -1, 1); if (d('KeyK')) this.mixture = clamp(this.mixture + dt * 0.2, 0, 1); if (d('KeyJ')) this.mixture = clamp(this.mixture - dt * 0.2, 0, 1); }
    let rudderAxis = false; this.look.x = this.look.y = 0;
    for (const g of this.pads()) {
      this.padName = g.id; const dz = (v, z = 0.07) => (Math.abs(v) < z ? 0 : (v - Math.sign(v) * z) / (1 - z)), cv = (v) => v * (0.55 + 0.45 * v * v), m = this.axes[g.id];
      if (m) { const v = (k) => (m[k] ? g.axes[m[k].i] * m[k].s : null), q = (x, a) => (a == null ? x : clamp(x + cv(dz(a, 0.03)), -1, 1)); r = q(r, v('roll')); p = q(p, v('pitch')); if (m.yaw) { y = q(y, v('yaw')); rudderAxis = true; } const t = v('throttle'); if (t != null && Math.abs(t - (this.lastT ?? t)) > 0.004 || this.lastT == null) { this.lastT = t; if (this.sawT && t != null) this.throttle = clamp((t + 1) / 2, 0, 1); this.sawT = true; } }
      else { r = clamp(r + cv(dz(g.axes[0] ?? 0)), -1, 1); p = clamp(p + cv(dz(g.axes[1] ?? 0)), -1, 1); if (g.mapping === 'standard') { const t = (g.buttons[7]?.value ?? 0) - (g.buttons[6]?.value ?? 0); y = clamp(y + t, -1, 1); if (Math.abs(t) > 0.05) rudderAxis = true; this.look.x = dz(g.axes[2] ?? 0, 0.12); this.look.y = dz(g.axes[3] ?? 0, 0.12); } }
      if (g.mapping === 'standard') { const B = g.buttons, hit = (i) => B[i]?.pressed && !this.btn[i]; const rb = B[5]?.pressed, lb = B[4]?.pressed; if (H) { if (!rb && !lb && !this.down.size) this.stop = false; if (rb || lb) H.slide(this, (rb ? 1 : -1) * dt * 0.4); } else { if (rb) this.throttle = clamp(this.throttle + dt * 0.4, 0, 1); if (lb) this.throttle = clamp(this.throttle - dt * 0.4, 0, 1); } if (B[1]?.pressed) b = 1; if (hit(0)) this.flaps = H ? Math.min(4, this.flaps + 1) : Math.min(30, this.flaps + 10); if (hit(2)) this.flaps = Math.max(0, this.flaps - (H ? 1 : 10)); if (hit(3)) this.on.view?.(); if (hit(9)) this.on.menu?.(); if (B[12]?.pressed) this.trim = clamp(this.trim - dt * 0.09, -1, 1); if (B[13]?.pressed) this.trim = clamp(this.trim + dt * 0.09, -1, 1); this.btn = B.map((q) => q.pressed); }
    }
    // feet that keep the ball centred, for those who have no rudder pedals
    if (this.auto.rudder && !H && !rudderAxis && !s.ground && s.kias > 40) y = clamp(y + clamp(s.beta * 0.055 - (s.r - s.phi * 0.15) * 0.25, -0.6, 0.6), -1, 1);
    this.pitch = p; this.roll = r; this.yaw = y; this.brake = b;
  }
  /** Returns the axis being moved, to assign it */
  moving(ref) { for (const g of this.pads()) { const a = g.axes.findIndex((v, i) => Math.abs(v - (ref[g.id]?.[i] ?? 0)) > 0.5); if (a >= 0) return { id: g.id, i: a, s: Math.sign(g.axes[a] - (ref[g.id]?.[a] ?? 0)) }; } return null; }
  rest() { return Object.fromEntries(this.pads().map((g) => [g.id, [...g.axes]])); }
  assign(id, k, v) { (this.axes[id] ??= {})[k] = v; store.set('axes', this.axes); }
}
