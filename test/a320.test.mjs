// The A320neo flies its typical manoeuvres without a screen: take-off, protections, ILS and automatic landing, go-around, landing by hand, plan of flight.
import test from 'node:test';
import assert from 'node:assert/strict';
import { world } from './jet.mjs';
import { A320 } from '../src/aircraft/a320/craft.js';
import { speeds, takeoffSpeeds } from '../src/aircraft/a320/data.js';
import { Warnings } from '../src/aircraft/a320/warn.js';
import { relative } from '../src/flight.js';
import { DEG, FT, NM, clamp } from '../src/geo.js';

const W = await world(), GVA = W.dir('LSGG', '22');
const between = (v, a, b, t) => assert.ok(v >= a && v <= b, `${t} : ${v.toFixed?.(2) ?? v}, attendu de ${a} à ${b}`);
const final = (o = {}) => { const d = GVA, m = (o.nm ?? 3) * NM; return W.fly({ x: d.x - d.ux * m, z: d.z - d.uz * m, hdg: d.hdg, ft: (d.h + 15 + m * Math.tan(3 * DEG)) / FT, gamma: -3, kias: 135, c: { flaps: 4, gear: true, armed: true, autobrake: 'LO' }, d, ils: true, ...o }); };

test('vitesses caractéristiques à 64 t', () => {
  const v = takeoffSpeeds(64000), c = speeds(64000, 0), f = speeds(64000, 5);
  between(v.vr, 125, 150, 'VR'); assert.ok(v.v1 <= v.vr && v.vr < v.v2); between(c.gd, 195, 220, 'point vert'); between(f.vls, 120, 140, 'VLS volets FULL');
});

test('décollage de Genève, montée au pilote automatique, mise en palier', () => {
  const d = GVA, w = W.fly({ x: d.x + d.ux * 40, z: d.z + d.uz * 40, hdg: d.hdg, c: { flaps: 1, armed: true }, d }); w.af.alt = 10000; let roll = 0, pitch = 0; w.run(3);
  w.run(240, (s, c, a) => {
    c.throttle = s.alt / FT > a.red + 20 ? 0.7 : 1; if (!a.on) c.pitch = s.ground ? (s.kias > a.v.vr ? 0.7 : 0) : clamp((a.gc - s.gamma) * 12, -1, 1); if (!roll && !s.ground && s.ra > 3) roll = Math.hypot(s.x - d.x, s.z - d.z); if (s.ra > 120 && !a.on) { c.pitch = 0; a.press('AP1', s); }
    if (s.ra > 20) c.gear = false; if (s.kias > a.lim?.s + 3 && a.phase !== 'takeoff') c.flaps = 0; pitch = Math.max(pitch, s.theta / DEG);
  });
  between(roll, 1000, 2300, 'distance de décollage, m'); between(pitch, 12, 20, 'assiette en montée'); between(w.af.ind, 9950, 10050, 'palier'); between(w.s.kias, 240, 305, 'vitesse en palier'); assert.ok(w.af.ap[0]); assert.equal(w.touches, undefined);
});

test('loi normale : sans ordre la pente tient, l’inclinaison et l’incidence restent bornées', () => {
  const w = W.fly({ x: 0, z: 0, hdg: 90, ft: 12000, kias: 250, c: { flaps: 0, gear: false } }); w.af.press('FD', w.s); w.run(5); const g = w.s.gamma; w.run(20); between((w.s.gamma - g) / DEG, -0.6, 0.6, 'pente, manche lâché');
  let bank = 0; w.run(15, (s, c) => { c.roll = 1; bank = Math.max(bank, Math.abs(s.phi) / DEG); }); between(bank, 60, 69, 'inclinaison, manche à fond'); w.run(12, (s, c) => { c.roll = 0; bank = Math.abs(s.phi) / DEG; }); between(bank, 25, 35, 'inclinaison, manche lâché');
  w.run(6, (s, c) => { c.roll = clamp(-s.phi * 2, -1, 1); }); let al = 0, low = 999; w.run(40, (s, c) => { c.roll = 0; c.throttle = 0; c.pitch = 1; al = Math.max(al, s.alpha); low = Math.min(low, s.kias); }); assert.ok(w.af.lock || w.c.toga || w.c.floor !== false, 'A.FLOOR'); between(al, 8, 17, 'incidence, manche plein arrière'); assert.ok(low > 100, `pas de décrochage : ${low}`);
});

test('ILS de Genève, atterrissage automatique par vent de travers', () => {
  const d = GVA, m = 14 * NM, w = W.fly({ x: d.x - d.ux * m + d.uz * 2200, z: d.z - d.uz * m - d.ux * 2200, hdg: d.hdg + 25, ft: 4000, kias: 220, c: { flaps: 1, gear: false, armed: true, autobrake: 'MED' }, d, ils: true, wind: [5, -5] });
  w.tune('LSGG', '22'); w.af.alt = 4000; w.c.throttle = 0.7; w.run(1); for (const k of ['AP1', 'APPR', 'AP2']) w.af.press(k); const seen = new Set();
  w.run(460, (s, c, a) => {
    seen.add(a.vert); const ft = s.ra / FT; if (/G.S/.test(a.vert ?? '')) { c.flaps = Math.max(c.flaps, ft < 1700 && s.kias < 176 ? 4 : ft < 2000 && s.kias < 185 ? 3 : 2); if (ft < 2400) c.gear = true; } if (a.retard) c.throttle = 0; if (s.ground && s.noseWow) c.throttle = s.gs > 70 ? -1 : 0; if (s.gs < 15) return false;
  });
  for (const v of ['G/S*', 'G/S', 'LAND', 'FLARE', 'ROLL OUT']) assert.ok(seen.has(v), v); const t = w.touches[0], r = relative(d, t.x, t.z); between(-t.fpm, 20, 400, 'vertical au toucher, ft/min'); between(r.along, 150, 900, 'toucher après le seuil, m'); between(Math.abs(r.right), 0, 8, 'écart au toucher, m'); assert.ok(w.s.gs < 16, 'arrêté'); assert.ok(relative(d, w.s.x, w.s.z).along < d.len);
});

test('remise des gaz à 200 ft', () => {
  const w = final(); w.c.throttle = 0.7; w.tune('LSGG', '22'); w.run(1); w.af.press('AP1', w.s); w.af.press('APPR', w.s); let go = 0, low = 999;
  w.run(150, (s, c, a) => { const ft = s.ra / FT; low = Math.min(low, ft); if (ft < 200 && !go) { go = 1; c.throttle = 1; c.flaps = 3; } if (go && s.vs > 500) c.gear = false; if (a.lvrClb) c.throttle = 0.7; if (go && s.kias > a.lim.f) c.flaps = 1; });
  assert.ok(go); between(low, 60, 200, 'hauteur minimale'); assert.ok(w.s.ra / FT > 2000); assert.ok(w.af.ap[0], 'le pilote automatique reste engagé'); assert.equal(w.touches, undefined);
});

test('atterrissage à la main : ralenti et arrondi à 30 ft', () => {
  const w = final(); w.c.throttle = 0.7; w.af.athr = true; w.af.vert = 'V/S'; w.run(130, (s, c, a) => { if (a.retard) c.throttle = 0; c.pitch = s.ra / FT < 30 && !s.ground ? 0.4 : 0; if (s.ground && s.gs < 20) return false; });
  const t = w.touches[0]; between(-t.fpm, 20, 450, 'vertical au toucher'); between(t.pitch, 3, 9.5, 'assiette au toucher'); assert.ok(w.s.gs < 21, 'freinage automatique jusqu’à l’arrêt');
});

test('annonces de hauteur, et alarme si le train reste rentré', () => {
  const fly = (gear) => { const said = [], w = final({ nm: 2.5, c: { flaps: 4, gear, armed: true, autobrake: 'LO' } }), A = new Warnings({ tone() {}, voice: (t) => said.push(t) }); w.run(75, (s, c, a) => { A.update(1 / 30, s, c, a, { ils: null, relief: (x, z) => W.cat.height(x, z), runways: W.dirs, sw: {} }); return s.ra / FT > 60; }); return said.join(' | '); };
  const ok = fly(true); assert.match(ok, /hundred/i); assert.doesNotMatch(ok, /gear|pull up/i); assert.match(fly(false), /Too low, gear/);
});

test('suivi du plan de vol à 290 kt', () => {
  const w = W.fly({ x: 0, z: 0, hdg: 90, ft: 12000, kias: 280, c: { flaps: 0, gear: false } }); w.af.alt = 12000; w.c.throttle = 0.7; for (const [n, x, z] of [['A', 30000, 0], ['B', 30000, 30000], ['C', 60000, 30000]]) w.plan.add(n, x, z); w.run(1); w.af.press('AP1'); w.af.press('HDG+'); let k = 0;
  w.run(330, (s) => { k = Math.max(k, w.plan.active ?? 0); }); assert.ok(k >= 2, 'les points passent'); assert.ok(w.most < 32, `inclinaison ${w.most}`); assert.equal(w.af.lat, 'NAV');
});

test('départs : des pistes assez longues, sur les deux régions', async () => {
  for (const [id, want] of [['alpes', 'solLSGG'], ['salta', 'solSASA']]) { const w = id === 'alpes' ? W : await world(id), rx = w.fly({ x: w.dirs[0].x, z: w.dirs[0].z, hdg: 0, c: {} }).rx, S = A320.starts(w.R, w.dirs, rx); assert.ok(S[want], want); for (const [k, v] of Object.entries(S)) { const q = v.at(); assert.ok(Number.isFinite(q.x + q.z + q.hdg), k); if (q.d) assert.ok(q.d.len >= 1800, `${k} : ${q.d.len} m`); if (q.alt) assert.ok(q.alt - w.cat.height(q.x, q.z) > 250, `${k} trop près du relief`); } }
});
