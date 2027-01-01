// Radio navigation: geometry of each beam, sense of the needles, and what the mountains hide.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Catalog, unpackRelief } from '../src/world/sources.js';
import { directions } from '../src/flight.js';
import { keying } from '../src/audio.js';
import { Receivers } from '../src/nav/receivers.js';
import { prepare, glide, localizer, shadow } from '../src/nav/beacons.js';
import { setFrame, toX, toZ, FT, NM, DEG, wrap180 } from '../src/geo.js';
const raw = (f) => fs.readFileSync(new URL('../data/' + f, import.meta.url)), json = (f) => JSON.parse(raw(f));
const open = (id) => {
  setFrame(json(id + '/region.json')); const relief = json(id + '/catalog.json').filter((d) => d.layer === 'relief').map((d) => ({ ...d, data: unpackRelief(zlib.inflateSync(raw(`${id}/${d.file}`)), d.width, d.height) }));
  const c = new Catalog(relief, json(id + '/airports.json')); c.preparePads(); const n = { mhz: 0, mhz2: 0, obs: 0, obs2: 0, khz: 0, adfMode: 'ADF', dmeSrc: '1' }, r = new Receivers(n); r.region(json(id + '/navaids.json'), (x, z) => (c.inside(x, z) ? c.height(x, z) : null), directions(c.airports));
  const run = (p, a = {}, t = 12) => { for (let i = 0; i < t * 10; i++) r.update(p, { hdg: 0, bank: 0, night: 0, ...a }, 0.1, true); return r; };
  return { c, n, r, run };
};
const from = (s, brg, nm, y) => ({ x: s.at.x + Math.sin(brg * DEG) * nm * NM, z: s.at.z - Math.cos(brg * DEG) * nm * NM, y });
/** A point nm before the threshold, `right` metres right of the axis seen by the pilot, on a slope of `deg` through the glide aerial */
const final = (s, nm, deg, right = 0) => { const c = s.course * DEG, d = s.dir, p = { x: d.x - Math.sin(c) * nm * NM + Math.cos(c) * right, z: d.z + Math.cos(c) * nm * NM + Math.sin(c) * right }; p.y = s.gs.at.y + Math.hypot(p.x - s.gs.at.x, p.z - s.gs.at.z) * Math.tan(deg * DEG); return p; };

const S = open('salta'), id = (w, i, t) => w.r.all.find((s) => s.id === i && (!t || s.type === t));
test('VOR : radial, sens de l’aiguille, TO et FROM', () => {
  setFrame(json('salta/region.json')); const s = id(S, 'SAL'), { n } = S; n.mhz = 116.7;
  const south = from(s, 180 + s.var, 15, 3000);      // on the magnetic radial 180
  n.obs = 0; let v = S.run(south).nav1; assert.ok(Math.abs(wrap180(v.radial - 180)) < 0.6); assert.equal(v.to, 1, 'TO'); assert.ok(Math.abs(v.dev) < 0.07);
  n.obs = 180; v = S.run(south).nav1; assert.equal(v.to, 2, 'FROM'); assert.ok(Math.abs(v.dev) < 0.07);
  const west = from(s, 185 + s.var, 15, 3000);       // 5° west of the axis, flying north: the axis is on the right
  n.obs = 0; v = S.run(west).nav1; assert.ok(Math.abs(v.dev - 0.5) < 0.08, String(v.dev)); n.obs = 180; v = S.run(west).nav1; assert.ok(Math.abs(v.dev + 0.5) < 0.08, String(v.dev));
  assert.equal(S.run(from(s, 0, 0.2, 4000)).nav1.to, 0, 'cône de silence'); assert.equal(S.run(from(s, 90 + s.var, 10, 3000)).nav1.to, 0, 'par le travers');
});
test('DME : distance oblique et vitesse', () => {
  const s = id(S, 'SAL'), { n, r } = S; n.mhz = 116.7; n.dmeSrc = '1'; r.reset(); const p = (t) => from(s, 180, 10 - t / 36, s.at.y + 6076 * FT);      // 100 kt inbound, one mile up
  r.update(p(0), { hdg: 0, bank: 0, night: 0 }, 0.1, true); assert.equal(r.dme.nm, null, 'pas de réponse immédiate');
  for (let i = 1; i < 300; i++) r.update(p(i / 10), { hdg: 0, bank: 0, night: 0 }, 0.1, true);
  assert.ok(Math.abs(r.dme.nm - Math.hypot(10 - 29.9 / 36, 1)) < 0.01); assert.ok(Math.abs(r.dme.kt - 99.3) < 1.5, String(r.dme.kt));
  n.dmeSrc = 'H'; n.hold = 116.7; n.mhz = 110.3; for (let i = 0; i < 30; i++) r.update(p(30), { hdg: 0, bank: 0, night: 0 }, 0.1, true); assert.ok(r.dme.nm > 0, 'HOLD garde la station'); n.dmeSrc = '1';
});
test('ILS 02 de Salta : axe, plan, sens, pleine échelle', () => {
  const s = id(S, 'SA'), { n } = S; n.mhz = 110.3; n.obs = 200;      // the course selector does nothing on a localizer
  let v = S.run(final(s, 5, 3)).nav1; assert.ok(Math.abs(v.dev) < 0.05 && v.gs && Math.abs(v.gsDev) < 0.02, JSON.stringify([v.dev, v.gsDev, v.gs]));
  assert.ok(S.run(final(s, 5, 3, 200)).nav1.dev < -0.3, 'à droite de l’axe : aiguille à gauche'); assert.ok(S.run(final(s, 5, 2.6)).nav1.gsDev > 0.4, 'trop bas : aiguille en haut'); assert.ok(S.run(final(s, 5, 3.4)).nav1.gsDev < -0.4);
  const edge = final(s, 0, 3, 105); assert.ok(Math.abs(localizer(s, edge).dev + 1) < 0.04, 'pleine échelle à 105 m au seuil'); assert.ok(Math.abs(glide(s, final(s, 4, 3.72)).dev + 1) < 0.03, 'pleine échelle à 0,24 fois l’angle');
  assert.ok(glide(s, final(s, 4, 8.5)).dev < 0 && glide(s, final(s, 4, 9.5)).dev > 0, 'faux plan à 9°, inversé'); assert.ok(!glide(s, final(s, 4, 6)).ok, 'drapeau entre les deux');
  const om = S.r.all.find((q) => q.kind === 'O' && q.ap === 'SASA'); assert.equal(S.run({ x: om.at.x, z: om.at.z, y: om.at.y + 350 }, {}, 1).marker, 'O'); assert.equal(S.run({ x: om.at.x, z: om.at.z + 3000, y: om.at.y + 350 }, {}, 1).marker, null);
});
test('ADF : gisement, erreur en virage, aiguille au repos', () => {
  const s = id(S, 'L', 'NDB'), { n } = S; n.khz = 305; n.adfMode = 'ADF'; const p = from(s, 270, 5, 2200);
  assert.ok(Math.abs(wrap180(S.run(p, { hdg: 30 }, 20).adf.rel - 60)) < 3, String(S.r.adf.rel)); assert.ok(Math.abs(wrap180(S.run(p, { hdg: 90 }, 20).adf.rel)) < 3);
  assert.ok(Math.abs(wrap180(S.run(p, { hdg: 90, bank: 0.5 }, 20).adf.rel)) > 4, 'incliné'); n.adfMode = 'ANT'; assert.ok(Math.abs(S.run(p, {}, 20).adf.rel - 90) < 1); n.adfMode = 'ADF';
});
test('indicatif en morse', () => { const k = keying('SA', 1); assert.deepEqual(k.on, [[0, 1], [2, 3], [4, 5], [8, 9], [10, 13]]); });
const A = open('alpes');
test('le relief cache les balises', () => {
  setFrame(json('alpes/region.json')); const cham = { x: toX(6.87), z: toZ(45.923) }, g = A.c.height(cham.x, cham.z); A.n.mhz = 115.75; A.n.obs = 0;
  assert.ok(!A.run({ ...cham, y: g + 300 }).nav1.s, 'rien au fond de la vallée de Chamonix'); assert.equal(A.run({ ...cham, y: 4200 }).nav1.s?.id, 'GVA', 'reçu au-dessus des sommets');
  assert.equal(shadow({ x: 0, y: 500, z: 0 }, { x: 30000, y: 3000, z: 0 }, () => 0, 2.65), 0); assert.ok(shadow({ x: 0, y: 500, z: 0 }, { x: 30000, y: 600, z: 0 }, (x) => (x > 14000 && x < 16000 ? 2500 : 0), 2.65) > 25);
});
for (const [name, W] of [['salta', S], ['alpes', A]]) test('chaque ILS, région ' + name + ' : reçu sur son axe', () => {
  setFrame(json(name + '/region.json')); const all = prepare(json(name + '/navaids.json'), (x, z) => W.c.height(x, z), directions(W.c.airports)).filter((s) => s.type === 'ILS'); assert.ok(all.length);
  for (const s of all) {
    assert.ok(s.dir, s.id); W.n.mhz = s.mhz; const c = s.course * DEG, q = W.r.ils(s.ap, s.rwy), nm = 6, p = { x: q.gs.at.x - Math.sin(c) * nm * NM, z: q.gs.at.z + Math.cos(c) * nm * NM };
    const off = -(p.x - q.at.x) * -Math.cos(c) + (p.z - q.at.z) * Math.sin(c); p.x -= Math.cos(c) * off; p.z -= Math.sin(c) * off; p.y = q.gs.at.y + nm * NM * Math.tan(q.gs.angle * DEG);
    const v = W.run(p).nav1; assert.equal(v.s, q, `${s.id} reçu`); assert.ok(Math.abs(v.dev) < 0.08, `${s.id} axe ${v.dev}`); assert.ok(v.gs && Math.abs(v.gsDev) < 0.05, `${s.id} plan ${v.gs} ${v.gsDev}`);
    if (!s.width) { const at = q.gs.at.y + Math.hypot(q.dir.x - q.gs.at.x, q.dir.z - q.gs.at.z) * Math.tan(q.gs.angle * DEG) - q.dir.h; assert.ok(at > 8 && at < 36, `${s.id} : ${at.toFixed(0)} m au seuil`); }
  }
});
