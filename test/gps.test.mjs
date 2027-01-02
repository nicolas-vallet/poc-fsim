// The GPS of the panel: its keys, its guidance, the ground it warns about, and the autopilot flying a final with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { load } from './load-fdm.mjs';
import { Gps, FULL } from '../src/nav/gps.js';
import { Plan } from '../src/nav/plan.js';
import { Receivers } from '../src/nav/receivers.js';
import { Kap140 } from '../src/autopilot.js';
import { Catalog, unpackRelief } from '../src/world/sources.js';
import { directions, relative } from '../src/flight.js';
import { setFrame, toX, toZ, toLat, toLon, variation, wrap180, wrap360, DEG, FT, NM, clamp } from '../src/geo.js';

const raw = (f) => fs.readFileSync(new URL('../data/' + f, import.meta.url)), json = (f) => JSON.parse(raw(f)), R = json('alpes/region.json'); setFrame(R);
const cat = new Catalog(json('alpes/catalog.json').filter((d) => d.layer === 'relief').map((d) => ({ ...d, data: unpackRelief(zlib.inflateSync(raw(`alpes/${d.file}`)), d.width, d.height) })), json('alpes/airports.json')); cat.preparePads(); const dirs = directions(cat.airports);
const near = (v, want, tol, what) => assert.ok(Math.abs(v - want) <= tol, `${what} : ${v.toFixed(2)}, attendu ${want} ± ${tol}`), dir = (ap, rwy) => dirs.find((d) => d.ap.id === ap && d.name === rwy);
function box(s = {}) {
  const nav = { com: 118.2, comS: 121.5, mhz: 115.75, sby: 109.5, obs: 0, gps: false }, rx = new Receivers(nav), plan = new Plan(), g = new Gps(nav, { source: (on) => { nav.gps = on; } }); rx.region(json('alpes/navaids.json'), (x, z) => (cat.inside(x, z) ? cat.height(x, z) : null), dirs); g.region(cat, dirs, plan, rx);
  const st = { x: 0, z: 0, alt: 2000, gs: 100, psi: 0, vn: 50, ve: 0, vs: 0, ground: false, ...s }; st.lat = toLat(st.z); st.lon = toLon(st.x); g.update(0.1, st, true); return { g, nav, plan, s: st };
}
test('route directe : la liste part du plus proche, ENT active le point et branche l’aiguille', () => {
  const { g, nav, plan, s } = box({ z: -4000 }); g.press('DTO'); assert.equal(g.list[0].id, 'LFLP'); for (let i = 1; i < g.list.length; i++) assert.ok(g.nm(g.list[i]) >= g.nm(g.list[i - 1])); g.turn(-1); const t = g.list[1]; g.press('ENT'); g.guide(s, 0.1);
  assert.equal(plan.nav.name, t.name); assert.ok(nav.gps); near(plan.nav.xtk, 0, 1, 'écart'); assert.equal(g.win, null); g.press('CDI'); assert.equal(nav.gps, false);
});
test('radios : la fréquence d’attente se règle, puis permute', () => {
  const { g, nav } = box(); g.tune(2); near(nav.comS, 121.55, 1e-6, 'COM'); g.press('C'); near(nav.com, 121.55, 1e-6, 'COM'); g.swapKnob(); g.tune(1, true); g.press('V'); near(nav.mhz, 110.5, 1e-6, 'VLOC');
});
test('OBS : route choisie à la main, sans séquence, puis gardée', () => {
  const { g, nav, plan, s } = box(); plan.add('A', 0, -3000); plan.add('B', 20000, -3000); plan.leg(0); g.guide(s, 0.1); nav.obs = 90; g.press('OBS'); g.guide({ ...s, x: -4000, z: -2000 }, 0.1); near(plan.nav.mag, 90, 0.01, 'route'); assert.equal(plan.nav.to, 1); const v = variation(toLat(-3000), toLon(0)); near(plan.nav.xtk, 1000 * Math.cos(v * DEG) + 4000 * Math.sin(v * DEG), 60, 'à droite de la route vers l’est');
  g.guide({ ...s, x: 4000, z: -3000 }, 0.1); assert.equal(plan.nav.name, 'A', 'ne passe pas au point suivant'); assert.equal(plan.nav.to, 2); g.press('OBS'); g.guide({ ...s, x: -4000, z: -2000 }, 0.1); near(plan.nav.dtk, 90 + v, 0.01, 'même route ensuite'); assert.equal(plan.hold, null);
});
test('finale : plan remplacé, échelle resserrée, plan de descente', () => {
  const { g, nav, plan, s } = box({ x: 20000, z: 20000 }), d = dir('LFLP', '04'); plan.add('X', 5000, 5000); g.press('PROC'); while (g.field.id !== 'LFLP') g.turn(-1, true); g.sel = g.finals().indexOf(d); g.press('ENT'); g.guide(s, 0.1); assert.deepEqual(plan.points.map((p) => p.id ?? p.name), ['X', 'FI04', 'RW04']); assert.equal(plan.nav.name, 'FI04'); assert.ok(nav.gps);
  const at = (m, right, up) => ({ ...s, gs: 70, x: d.x - d.ux * m - d.uz * right, z: d.z - d.uz * m + d.ux * right, alt: d.h + 1.25 + 15 + m * Math.tan(d.glide * DEG) + up }); plan.leg(2); for (let i = 0; i < 40; i++) g.guide(at(5000, 100, 0), 1); near(g.full, FULL.APR, 1e-6, 'échelle'); assert.equal(g.mode, 'APR'); near(plan.nav.xtk, 100, 1, 'écart'); near(plan.nav.gsDev, 0, 0.02, 'sur le plan'); g.guide(at(5000, 0, 60), 1); assert.ok(plan.nav.gsDev < -0.3, 'trop haut : aiguille vers le bas'); g.guide(at(5000, 0, -60), 1); assert.ok(plan.nav.gsDev > 0.3);
  g.press('PROC'); g.sel = g.finals().findIndex((q) => q.name === '22'); g.press('ENT'); assert.deepEqual(plan.points.map((p) => p.id ?? p.name), ['X', 'FI22', 'RW22'], 'une seule finale à la fois');
});
test('relief : prévient face au mont Blanc, se tait près d’une piste', () => {
  const x = toX(6.865), z = toZ(45.8326) - 2500; let b = box({ x, z: z - 1500, alt: 3500, psi: Math.PI, vn: -50 }); assert.equal(b.g.terrain, 'caution'); b = box({ x, z, alt: 3500, psi: Math.PI, vn: -50 }); assert.equal(b.g.terrain, 'warning'); assert.ok(b.g.fresh); b = box({ x, z, alt: 5200, psi: Math.PI, vn: -50 }); assert.equal(b.g.terrain, '');
  const d = dir('LFLP', '04'), m = 2500, a = d.hdg * DEG; b = box({ x: d.x - d.ux * m, z: d.z - d.uz * m, alt: d.h + 150, psi: a, vn: 35 * Math.cos(a), ve: 35 * Math.sin(a), gs: 68, vs: -400 }); assert.equal(b.g.terrain, '');
});
test('alimentation : essai au démarrage, puis carte du relief complète', () => {
  const { g, s } = box(); g.update(0.1, s, false); assert.equal(g.on, false); g.update(0.1, s, true); assert.equal(g.on, false); for (let i = 0; i < 70; i++) g.update(0.1, s, true); assert.ok(g.on); for (let i = 0; i < 2000 && !g.ground; i++) g.update(0.016, s, true); assert.ok(g.ground); const y = g.ground.y; near(y[(y.length + g.ground.n) / 2 | 0], cat.rawHeight(g.ground.cx, g.ground.cz), 60, 'relief au centre');
});
test('pilote automatique : finale GPS de Genève 22 en APR, axe puis plan, jusqu’à 200 ft', async () => {
  const f = await load(), d = dir('LSGG', '22'), m = 8 * NM, x = d.x - d.ux * m - d.uz * 700, z = d.z - d.uz * m + d.ux * 700, alt = d.h + 15 + 5 * NM * Math.tan(d.glide * DEG); f.atmosphere({ tempC: 12, elevation: 0, qnh: 1013.25 }); const o = f.startFlying({ lat: toLat(z), lon: toLon(x), ground: 0, agl: alt / FT, hdg: d.hdg, kcas: 90, mixture: 0.85, wind: [2, 4] }), { g, nav, plan } = box({ x, z }), ap = new Kap140(), s = {}, c = { pitch: 0, roll: 0, yaw: 0, trim: o.trim, throttle: o.throttle, mixture: 0.85, flaps: 0, brake: 0, parking: false, magnetos: 3, starter: false }; let I = o.throttle;
  const look = () => { f.read(s); s.x = toX(s.lon); s.z = toZ(s.lat); }; look(); ap.reset(s.hp / FT, 1013.25); plan.approach(d, s); nav.gps = true; ap.press('AP', s); ap.press('ALT', s); ap.press('APR', s); let armed = false;
  for (let i = 0; i < 900 * 30 && s.alt - d.h > 62; i++) {
    const dt = 1 / 30; look(); c.pitch = c.roll = 0; c.yaw = clamp(s.beta * 0.055 - (s.r - s.phi * 0.15) * 0.25, -0.6, 0.6); I = clamp(I + (90 - s.kias) * 0.0004, 0, 1); c.throttle = clamp(I + (90 - s.kias) * 0.05, 0, 1); const { g: n } = g.guide(s, dt);
    ap.update(dt, s, c, { power: true, hi: wrap360(s.psi / DEG - variation(s.lat, s.lon)), bug: 0, cdi: { valid: true, kind: 'GPS', dev: n.dev, full: n.full, gs: n.gs, gsDev: n.gsDev, angle: n.angle, steer: { dtk: n.dtk, trk: Math.atan2(s.ve, s.vn) / DEG } } }); armed ||= ap.gsArm; f.controls(c); f.wind(2, 4); f.advance(dt, { ground: () => 0 });
  }
  assert.ok(armed, 'GS armé'); assert.equal(ap.roll, 'APR'); assert.equal(ap.pitch, 'GS'); near(relative(d, s.x, s.z).right, 0, 30, 'écart à l’axe, m'); near(plan.nav.gsDev, 0, 0.4, 'plan'); near(wrap180(Math.atan2(s.ve, s.vn) / DEG - d.hdg), 0, 3, 'route'); near(s.kias, 90, 8, 'vitesse');
});
