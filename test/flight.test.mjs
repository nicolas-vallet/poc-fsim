import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Catalog } from '../src/world/sources.js';
import { directions, relative, Flight, judge } from '../src/flight.js';
import { DEG, setFrame } from '../src/geo.js';
const airports = JSON.parse(fs.readFileSync(new URL('../data/salta/airports.json', import.meta.url)));
setFrame(JSON.parse(fs.readFileSync(new URL('../data/salta/region.json', import.meta.url))));
const c = new Catalog([{ id: 'plat', layer: 'relief', bounds: [-66.65, -26.35, -64.9, -24.15], width: 2, height: 2, priority: 0, cell: 1e5, data: new Uint16Array([2400, 2400, 2400, 2400]) }], airports); c.preparePads();
const dirs = directions(airports), d02 = dirs.find((d) => d.ap.id === 'SASA' && d.name === '02');
test('piste 02 de Salta : longueur et orientation publiées', () => { assert.ok(Math.abs(d02.len - 3000) < 25, String(d02.len)); assert.ok(Math.abs(d02.hdg - 11) < 1.5, String(d02.hdg)); });
test('le sol suit la piste', () => { const r = airports[0].runways[1]; assert.ok(Math.abs(c.height(r.x, r.z) - 4088 * .3048) < .01); assert.ok(Math.abs(c.height(r.x + r.ux * r.len, r.z + r.uz * r.len) - 4039 * .3048) < .01); });
test('droite et gauche vues par le pilote', () => { const p = relative(d02, d02.x + 100, d02.z - 20); assert.ok(p.right > 90 && p.along > 0); });
test('bilan d’un atterrissage', () => {
  const f = new Flight(dirs), at = (a, r) => ({ x: d02.x + d02.ux * a - d02.uz * r, z: d02.z + d02.uz * a + d02.ux * r, psi: d02.hdg * DEG, theta: .07, phi: 0, beta: 0, vs: -100, kias: 55, gs: 60, agl: 50, ground: false });
  assert.equal(f.update(at(-2000, 0), { throttle: 0 }, null, 0), null); assert.equal(f.phase, 'final');
  const k = { fpm: -150 }; f.update({ ...at(300, 2), ground: true, agl: 1.2 }, { throttle: 0 }, k, 10); const o = f.update({ ...at(900, 2), ground: true, agl: 1.2, gs: 10, kias: 10 }, { throttle: 0 }, k, 30);
  const j = judge(o); assert.match(j.title, /piste 02/); assert.equal(j.rows[1][2], 'dans la zone'); assert.match(j.rows[2][1], /2\.0 m à droite/);
});
