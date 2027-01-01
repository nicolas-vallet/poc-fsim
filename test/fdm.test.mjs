// The Cessna must fly by the numbers of the C172S handbook (2550 lb, standard day), within the margins below.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load-fdm.mjs';

const f = await load();
f.atmosphere({ tempC: 15, elevation: 0, qnh: 1013.25 });
const base = { pitch: 0, roll: 0, yaw: 0, trim: 0, throttle: 1, mixture: 1, flaps: 0, brake: 0, parking: false, magnetos: 3, starter: false };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const near = (v, want, tol, what) => assert.ok(Math.abs(v - want) <= tol, `${what}: ${v.toFixed(1)}, attendu ${want} ± ${tol}`);
function load2550() {
  for (const i of [1, 2, 3]) f.set(`inertia/pointmass-weight-lbs[${i}]`, 0);
  f.sim.run();
  const d = 2550 - f.get('inertia/weight-lbs');
  f.set('inertia/pointmass-weight-lbs[1]', 180); for (const i of [2, 3]) f.set(`inertia/pointmass-weight-lbs[${i}]`, (d - 180) / 2);
}
function hold(kias, ft, throttle, seconds, { flaps = 0, mixture = 1, level = false } = {}) {
  f.reset({ lat: -24.8, lon: -65.5, ground: 0, agl: ft, hdg: 0, kcas: kias, throttle, mixture, flaps }); load2550();
  const c = { ...base, throttle, mixture, flaps }, s = {}; let I = 0, J = 0, h0; const n = seconds * 120;
  for (let i = 0; i < n; i++) {
    f.read(s);
    const e = level ? (ft * 0.3048 - s.alt) * 0.004 - (s.vs / 196.85) * 0.02 : (s.kias - kias) * 0.012;
    I = clamp(I + e * 0.3 / 120, -0.35, 0.35);
    const th = clamp(0.04 + e + I, -0.25, 0.3);
    J = clamp(J + (th - s.theta) * 0.8 / 120, -0.8, 0.8);
    c.pitch = clamp((th - s.theta) * 2.5 + J - s.q * 0.8, -1, 1); c.roll = -s.phi * 1.5 - s.p * 0.4;
    f.controls(c); f.advance(1 / 120, { ground: () => 0 });
    if (i === n >> 1) h0 = s.alt;
  }
  f.read(s); s.fpm = (s.alt - h0) / 0.3048 / (seconds / 120); return s;
}
test('montée à Vy', () => {
  near(hold(74, 500, 1, 60).fpm, 730, 80, 'niveau de la mer, ft/min');
  near(hold(72, 8000, 1, 60, { mixture: 0.75 }).fpm, 380, 60, '8000 ft, ft/min');
});
test('palier plein gaz', () => {
  near(hold(120, 300, 1, 90, { level: true }).ktas, 126, 4, 'niveau de la mer, kt');
  near(hold(105, 8000, 1, 90, { level: true, mixture: 0.75 }).ktas, 122, 4, '8000 ft, kt');
});
test('plané à 68 kt', () => near(-hold(68, 5000, 0, 60).fpm, 850, 120, 'ft/min'));
test('posé sur ses roues, frein de parc, il ne bouge pas', () => {
  f.reset({ lat: -24.8, lon: -65.5, ground: 1243, hdg: 12 }); const c = { ...base, throttle: 0, parking: true };
  const a = { ...f.read() };
  for (let i = 0; i < 1200; i++) { f.controls(c); f.advance(1 / 120, { ground: () => 1243 }); }
  const b = f.read();
  assert.ok(Math.hypot(a.lat - b.lat, a.lon - b.lon) * 111000 < 0.3); near(b.rpm, 1000, 350, 'ralenti');
  near(f.get('inertia/weight-lbs'), 2120, 460, 'masse');
});

test('départ en vol par vent : la vitesse demandée est une vitesse air', () => {
  f.atmosphere({ tempC: 20, elevation: 1243, qnh: 1015 });
  for (const [hdg, wind] of [[191, [6, 1]], [11, [6, 1]], [11, [-6, -2]], [90, [7, 0]]]) {
    const o = f.startFlying({ lat: -24.9, lon: -65.5, ground: 1243, agl: 1000, hdg, kcas: 90, mixture: 0.9, wind }), c = { ...base, throttle: o.throttle, trim: o.trim, mixture: 0.9 };
    near(f.read().kias, 90, 4, `cap ${hdg}`);
    for (let i = 0; i < 600; i++) { const s = f.read(); c.roll = -s.phi - s.p * 0.3; c.yaw = s.beta * 0.055; f.controls(c); f.wind(...wind); f.advance(1 / 120, { ground: () => 1243 }); }
    near(f.read().kias, 90, 7, `cap ${hdg}, 5 s après`); near(f.read().vs, 0, 350, 'vario');
  }
});
