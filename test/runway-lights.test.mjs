// The lights of the runways: right colour, seen from the right side, at the right place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { layLights, Lamps, intervals } from '../src/world/runway-lights.js';

const lay = (r, main = true) => { const lamps = [], papis = []; layLights({ x: 0, z: 0, ux: 1, uz: 0, len: 2000, width: 45, a: { name: '09' }, b: { name: '27' }, ...r }, () => 0, main, (x, z, up, col, size, o) => lamps.push({ x, z, up, col, size, ...o }) - 1, (at, limit) => papis.push({ ...lamps[at], limit })); return { lamps, papis }; };
const hue = ({ col: [r, g, b] }) => (g > 2 * r ? 'vert' : g < 0.2 * r ? 'rouge' : b < 0.3 * g ? 'jaune' : 'blanc');

test('bords : blancs puis jaunes sur les 600 derniers mètres, dans chaque sens, 60 m au plus entre deux feux', () => {
  const { lamps } = lay({}), side = lamps.filter((l) => l.wide);
  for (const k of [1, -1]) {      // k : sens du pilote, qui voit les feux tournés vers lui
    const mine = side.filter((l) => l.dir[0] * k < 0 && l.z > 0).map((l) => ({ s: k > 0 ? l.x : 2000 - l.x, c: hue(l) })).sort((a, b) => a.s - b.s);
    for (const l of mine) assert.equal(l.c, l.s > 1400 ? 'jaune' : 'blanc', `à ${l.s} m`);
    for (let i = 1; i < mine.length; i++) assert.ok(mine[i].s - mine[i - 1].s <= 60.1); assert.equal(mine.at(-1).s, 2000); assert.equal(mine.length, intervals({ len: 2000 }) + 1);
  }
});
test('seuil vert pour qui arrive, extrémité rouge pour qui s’en va', () => {
  const { lamps } = lay({}), near = lamps.filter((l) => l.x < 0 && l.x > -3 && !l.wide);
  assert.ok(near.some((l) => hue(l) === 'vert') && near.some((l) => hue(l) === 'rouge'));
  for (const l of near) assert.equal(hue(l), l.dir[0] < 0 ? 'vert' : 'rouge');
});
test('rampe d’approche : longueur déclarée, aucune si l’aérodrome n’en a pas, éclats et axe seulement où ils existent', () => {
  const far = (r) => -Math.min(...lay(r).lamps.map((l) => l.x));
  assert.equal(far({ a: { approach: ['cat1', 900] } }), 900); assert.equal(far({ a: { approach: ['simple', 540] } }), 540); assert.ok(far({ a: { approach: [] } }) < 3); assert.equal(lay({}).lamps.filter((l) => l.flash).length, 0);
  assert.equal(lay({ a: { flash: true } }).lamps.filter((l) => l.flash).length, 2); assert.ok(lay({ centre: 30 }).lamps.filter((l) => Math.abs(l.z) < 1 && l.x > 0 && l.x < 2000).every((l) => hue(l) !== 'rouge' || (l.dir[0] < 0 ? 2000 - l.x : l.x) <= 900));
});
test('seuil décalé : vert et PAPI au seuil, bords rouges avant, rien de rouge après pour qui arrive', () => {
  const { lamps, papis } = lay({ papi: true, a: { disp: 300, papi: 3 }, b: {} }), mine = lamps.filter((l) => l.dir?.[0] < 0);
  for (const l of mine.filter((l) => hue(l) === 'vert')) assert.equal(l.x, 299);
  for (const l of mine.filter((l) => l.wide)) assert.equal(hue(l) === 'rouge', l.x < 299, `à ${l.x} m`);
  assert.ok(papis.filter((p) => p.dir[0] < 0).every((p) => Math.abs(p.x - 300 - 15 / Math.tan(3 * Math.PI / 180)) < 1)); assert.equal(lay({ papi: true, a: { papi: 0 } }).papis.filter((p) => p.dir[0] < 0).length, 0);
});
test('PAPI : à gauche, et sur son angle deux feux blancs, deux rouges', () => {
  const { papis } = lay({ papi: true, a: { papi: 3.5 }, b: { glide: 5.3 } }), west = papis.filter((p) => p.dir[0] < 0);
  assert.ok(west.every((p) => p.z < 0)); assert.equal(west.filter((p) => p.limit < 3.5).length, 2); assert.ok(papis.filter((p) => p.dir[0] > 0).every((p) => Math.abs(p.limit - 5.3) < 0.51));
});
test('chaque aérodrome des régions se laisse éclairer', () => {
  for (const id of ['alpes', 'provence', 'corse', 'salta']) for (const ap of JSON.parse(readFileSync(new URL(`../data/${id}/airports.json`, import.meta.url)))) {
    const L = new Lamps({ runways: ap.runways.map((r) => ({ ...r, x: 0, z: 0, ux: 1, uz: 0, len: 1500 })) }, () => 400);
    assert.ok([...L.p, ...L.c, ...L.d, ...L.m].every(Number.isFinite), ap.id); assert.equal(L.p.length > 0, ap.runways.some((r) => r.lights), ap.id);
  }
});
