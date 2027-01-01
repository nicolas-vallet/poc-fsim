// The autopilot flies the real flight model: headings, altitudes, a plan, an ILS, all by its own sensors.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { load } from './load-fdm.mjs';
import { Kap140 } from '../src/autopilot.js';
import { Plan } from '../src/nav/plan.js';
import { Receivers } from '../src/nav/receivers.js';
import { Catalog, unpackRelief } from '../src/world/sources.js';
import { directions, relative } from '../src/flight.js';
import { situations } from '../src/region.js';
import { setFrame, toX, toZ, toLat, toLon, variation, wrap180, wrap360, DEG, FT, NM, clamp } from '../src/geo.js';

const raw = (f) => fs.readFileSync(new URL('../data/' + f, import.meta.url)), json = (f) => JSON.parse(raw(f)), R = json('alpes/region.json'); setFrame(R);
const cat = new Catalog(json('alpes/catalog.json').filter((d) => d.layer === 'relief').map((d) => ({ ...d, data: unpackRelief(zlib.inflateSync(raw(`alpes/${d.file}`)), d.width, d.height) })), json('alpes/airports.json')); cat.preparePads(); const dirs = directions(cat.airports);
const f = await load(); f.atmosphere({ tempC: 12, elevation: 0, qnh: 1013.25 });
const near = (v, want, tol, what) => assert.ok(Math.abs(v - want) <= tol, `${what} : ${v.toFixed(1)}, attendu ${want} ± ${tol}`);
/** The aeroplane in flight, its autopilot and a pilot who only holds the speed with the throttle */
function fly({ x = 0, z = 0, ft = 6000, alt, hdg = 0, wind = [0, 0], kias = 90 }) {
  const o = { lat: toLat(z), lon: toLon(x), ground: 0, agl: alt ? alt / FT : ft, hdg, kcas: kias, mixture: 0.85, wind }, t = f.startFlying(o), heard = [], n = { bug: 0, obs: 0, mhz: 0, mhz2: 0, obs2: 0, khz: 0, dmeSrc: '1', adfMode: 'ADF' }, rx = new Receivers(n), plan = new Plan();
  rx.region(json('alpes/navaids.json'), (x, z) => (cat.inside(x, z) ? cat.height(x, z) : null), dirs);
  const w = { s: {}, ap: new Kap140({ tone: (k) => heard.push(k) }), c: { pitch: 0, roll: 0, yaw: 0, trim: t.trim, throttle: t.throttle, mixture: 0.85, flaps: 0, brake: 0, parking: false, magnetos: 3, starter: false }, n, rx, plan, heard, gps: false, most: 0, I: t.throttle };
  const look = () => { const s = f.read(w.s); s.x = toX(s.lon); s.z = toZ(s.lat); w.mag = wrap360(s.psi / DEG - variation(s.lat, s.lon)); return s; }; look(); n.bug = Math.round(w.mag); w.ap.reset(w.s.hp / FT, 1013.25);
  w.run = (sec, each) => { const dt = 1 / 30; for (let i = 0; i < sec * 30; i++) {
    const s = look(), c = w.c; c.pitch = c.roll = 0; c.yaw = clamp(s.beta * 0.055 - (s.r - s.phi * 0.15) * 0.25, -0.6, 0.6); w.I = clamp(w.I + (kias - s.kias) * 0.0004, 0, 1); c.throttle = clamp(w.I + (kias - s.kias) * 0.05, 0, 1);
    if (!w.gps && i % 2 === 0) rx.update({ x: s.x, y: s.alt + 1.5, z: s.z }, { hdg: s.psi / DEG, bank: s.phi, night: 0 }, dt * 2, true); let cdi; if (w.gps) { plan.update(s, s.gs); const g = plan.nav; cdi = { valid: !!g, dev: g?.dev ?? 0, kind: 'GPS', steer: g && { dtk: g.dtk, trk: Math.atan2(s.ve, s.vn) / DEG } }; } else { const v = rx.nav1; cdi = { valid: !!v.s && v.to !== 0, dev: v.dev, kind: v.s?.type === 'ILS' ? 'LOC' : 'VOR', back: v.loc?.back, gs: v.gs, gsDev: v.gsDev, angle: v.s?.gs?.angle }; }
    w.cdi = cdi; w.ap.update(dt, s, c, { power: true, hi: w.mag, bug: n.bug, cdi }); f.controls(c); f.wind(...wind); f.advance(dt, { ground: () => 0 }); w.most = Math.max(w.most, Math.abs(s.phi) / DEG); if (each?.(s) === false) break; } look(); return w.s; };
  return w;
}
test('cap et altitude : vire à 20° au plus, monte, capture l’altitude choisie', () => {
  const w = fly({}), { ap, n } = w; w.run(2); ap.press('AP', w.s); assert.deepEqual([ap.roll, ap.pitch], ['ROL', 'VS']); n.bug = wrap360(n.bug + 90); ap.press('HDG', w.s); w.run(60); near(wrap180(w.mag - n.bug), 0, 2, 'cap'); near(w.most, 20, 2.5, 'inclinaison au plus');
  ap.press('ALT', w.s); w.run(20); const a0 = w.s.hp / FT; w.run(40); near(w.s.hp / FT, a0, 25, 'altitude tenue');
  ap.turn(1, true); ap.press('ALT', w.s); ap.press('UP', w.s); for (let i = 0; i < 4; i++) ap.press('UP', w.s); assert.ok(ap.altArm); w.run(30); near(w.s.vs, ap.vsRef, 70, 'vitesse verticale'); w.run(200); assert.equal(ap.pitch, 'ALT'); near(w.s.hp / FT, ap.sel, 30, 'altitude capturée'); assert.ok(w.heard.includes('alt'), 'alerte d’altitude'); assert.ok(Math.abs(w.c.pitch) < 0.09, 'effort repris par le compensateur');
});
test('le pilote l’emporte, puis le débraye', () => {
  const w = fly({}), { ap } = w; ap.press('AP', w.s); w.run(3); const c = { ...w.c, pitch: 0, roll: 0.3 }; ap.update(1 / 30, w.s, c, { power: true, hi: 0, bug: 0, cdi: w.cdi }); assert.equal(c.roll, 0.3);
  ap.press('AP', w.s); assert.equal(ap.on, false); assert.ok(w.heard.includes('off')); const d = { ...w.c, pitch: 0, roll: 0 }; ap.update(1 / 30, w.s, d, { power: true, hi: 0, bug: 0, cdi: w.cdi }); assert.equal(d.roll, 0);
  ap.press('AP', w.s); ap.update(1 / 30, w.s, d, { power: false }); assert.equal(ap.on, false, 'radios coupées'); ap.update(1 / 30, w.s, d, { power: true, hi: 0, bug: 0, cdi: w.cdi }); ap.press('AP', w.s); assert.equal(ap.on, false, 'essai interne en cours');
});
test('plan de vol : suit les segments par vent de travers et anticipe les virages', () => {
  const w = fly({ wind: [0, 9] }), { ap, plan } = w; plan.add('A', 0, -12000); plan.add('B', 12000, -20000); plan.add('C', 30000, -14000); w.gps = true; ap.press('AP', w.s); ap.press('ALT', w.s); ap.press('NAV', w.s); const seen = {}; let worst = 0;
  w.run(1100, (s) => { const g = plan.nav; seen[g.name] ??= { t: 0, x: 0 }; const q = seen[g.name]; q.t += 1 / 30; if (q.t > 90) worst = Math.max(worst, Math.abs(g.xtk)); if (plan.done) return false; }); assert.ok(plan.done, 'arrivé'); assert.deepEqual(Object.keys(seen), ['A', 'B', 'C']); assert.ok(worst < 120, `écart au segment ${worst.toFixed(0)} m`); assert.equal(ap.roll, 'NAV');
});
test('VOR : intercepte à 45° et suit la route', () => {
  const w = fly({ x: 0, z: 0, hdg: 30 }), { ap, n, rx } = w, v = rx.all.find((b) => b.id === 'GVA' && b.type === 'VOR'); n.mhz = v.mhz; w.run(1); n.obs = 15; ap.press('AP', w.s); ap.press('ALT', w.s); ap.press('HDG', w.s); ap.press('NAV', w.s); assert.equal(ap.arm, 'NAV'); n.bug = 15;
  w.run(420, () => ap.roll !== 'NAV'); assert.equal(ap.roll, 'NAV', 'route capturée'); w.run(130); near(rx.nav1.dev, 0, 0.12, 'aiguille');
});
for (const [id, turn] of [['ilsGeneve', 0], ['ilsChambery', 0]]) test(`${id} : axe puis plan, jusqu’à 200 ft`, () => {
  const S = situations(R, dirs)[id], q = S.at(), w = fly({ ...q, kias: 90, wind: [2, 4] }), { ap, n, rx } = w, b = rx.ils(S.ap, S.rwy), d = b.dir; n.mhz = b.mhz; n.obs = Math.round(wrap360(b.course - variation(b.lat, b.lon))); w.run(1); ap.press('AP', w.s); ap.press('ALT', w.s); ap.press('HDG', w.s); ap.press('APR', w.s); n.bug = n.obs + turn;
  w.run(900, (s) => s.alt - d.h > 62); assert.equal(ap.roll, 'APR'); assert.equal(ap.pitch, 'GS'); const r = relative(d, w.s.x, w.s.z); near(r.right, 0, 25, 'écart à l’axe, m'); near(rx.nav1.gsDev, 0, 0.35, 'plan'); near(w.s.kias, 90, 8, 'vitesse'); void NM;
});
test('plan : insérer, supprimer, aller tout droit', () => {
  const p = new Plan(), name = () => p.points.map((q) => q.name).join(); p.add('A', 0, 0); p.add('B', 0, -10000); p.add('C', 10000, -10000); p.leg(1); p.update({ x: 0, z: -2000 }, 100); assert.equal(p.nav.name, 'B'); near(p.nav.nm, 8000 / NM, 0.01, 'distance');
  p.add(null, 1000, -5000, 1); assert.equal(name(), 'A,WP1,B,C'); p.update({ x: 0, z: -2000 }, 100); assert.equal(p.nav.name, 'WP1', 'le point inséré devient le prochain'); p.remove(1); p.update({ x: 0, z: -2000 }, 100); assert.equal(p.nav.name, 'B');
  p.direct(2, { x: 0, z: 0 }); p.update({ x: 0, z: 0 }, 100); near(p.nav.dtk, 45, 0.1, 'route directe'); near(p.nav.xtk, 0, 1, 'écart'); p.update({ x: 1000, z: 0 }, 100); assert.ok(p.nav.xtk > 600 && p.nav.dev < 0, 'à droite de la route, aiguille à gauche'); near(p.legs()[0].mag, wrap360(-variation(p.points[0].lat, p.points[0].lon)), 0.1, 'route magnétique');
});
test('REV : revient par l’arrière du localizer', () => {
  const rx = fly({}).rx, b = rx.ils('LSGG', '22'), c = b.course * DEG, m = 7 * NM, off = 500, x = b.at.x + Math.sin(c) * m + Math.cos(c) * off, z = b.at.z - Math.cos(c) * m + Math.sin(c) * off, w = fly({ x, z, ft: 4500, hdg: wrap360(b.course + 180) }), { ap, n } = w; n.mhz = b.mhz; w.run(1); assert.ok(w.rx.nav1.loc?.back, 'faisceau arrière reçu');
  ap.press('AP', w.s); ap.press('ALT', w.s); ap.press('HDG', w.s); ap.press('REV', w.s); n.bug = wrap360(b.course + 180 - variation(w.s.lat, w.s.lon)); w.run(170); assert.equal(ap.roll, 'REV'); assert.notEqual(ap.pitch, 'GS'); near(w.rx.nav1.dev, 0, 0.2, 'aiguille');
});
