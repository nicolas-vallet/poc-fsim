// Every region must hold together: its files, its runways, and the places its flights start from.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Catalog, unpackRelief } from '../src/world/sources.js';
import { directions } from '../src/flight.js';
import { clock, sunTimes, situations } from '../src/region.js';
import { setFrame, variation, FT } from '../src/geo.js';
const raw = (f) => fs.readFileSync(new URL('../data/' + f, import.meta.url)), json = (f) => JSON.parse(raw(f));

for (const id of json('regions.json')) test('région ' + id, () => {
  const R = json(id + '/region.json'), list = json(id + '/catalog.json'); setFrame(R);
  for (const d of list) { assert.ok(fs.existsSync(new URL(`../data/${id}/${d.file}`, import.meta.url)), d.file); assert.ok(R.zones[d.id.split('-')[1]], 'nom de zone ' + d.id); }
  const relief = list.filter((d) => d.layer === 'relief').map((d) => ({ ...d, data: unpackRelief(zlib.inflateSync(raw(`${id}/${d.file}`)), d.width, d.height) }));
  const c = new Catalog(relief, json(id + '/airports.json')), dem = (x, z) => c.rawHeight(x, z); c.preparePads(); const dirs = directions(c.airports);
  for (const d of dirs) {
    assert.ok(c.inside(d.x, d.z), d.ap.id); assert.ok(Math.abs(d.h - dem(d.x, d.z)) < 14, `${d.ap.id} ${d.name} : piste ${d.h.toFixed(0)} m, relief ${dem(d.x, d.z).toFixed(0)} m`);
    let off = Math.abs(d.hdg - variation(...[R.origin.lat, R.origin.lon]) - parseInt(d.name) * 10) % 360; off = Math.min(off, 360 - off); assert.ok(off < 11, `${d.ap.id} ${d.name} : ${d.hdg.toFixed(0)}° vrai`);
  }
  for (const [k, s] of Object.entries(situations(R, dirs))) {
    const q = s.at(); assert.ok(Number.isFinite(q.x + q.z + q.hdg), k); assert.ok(c.inside(q.x, q.z), k);
    if (s.kind === 'ils') {       // level flight must meet the glide path from below, clear of the ground
      const b = json(id + '/navaids.json').find((e) => e.type === 'ILS' && e.ap === s.ap && e.rwy === s.rwy), e = dirs.find((g) => g.ap.id === s.ap && g.name === s.rwy); assert.ok(b, k); assert.ok(Math.abs(b.course - q.hdg) < 1, k);
      const path = e.h + Math.hypot(q.x - e.x, q.z - e.z) * Math.tan(b.gs.angle * Math.PI / 180); assert.ok(path - q.alt > 60, `${k} : plan à ${path.toFixed(0)} m`);
      for (let t = 0; t < 0.9; t += 0.01) { const x = q.x + (e.x - q.x) * t, z = q.z + (e.z - q.z) * t, h = Math.min(q.alt, e.h + 15 + (1 - t) * (path - e.h)); assert.ok(h - c.height(x, z) > 20 + 150 * Math.min(1, (1 - t) * 3) * 0.5, `${k} : ${(h - c.height(x, z)).toFixed(0)} m sol`); }
    }
    if (s.kind !== 'finale') continue;
    const d = dirs.find((e) => e.ap.id === s.ap && e.name === s.rwy), n = 200;       // the way down must clear the ground
    for (let i = 0; i < n * 0.93; i++) { const t = i / n, x = q.x + (d.x - q.x) * t, z = q.z + (d.z - q.z) * t, h = q.alt + (d.h + 15 - q.alt) * t; assert.ok(h - c.height(x, z) > 12, `${k} : ${(h - c.height(x, z)).toFixed(0)} m sol à ${((1 - t) * s.nm).toFixed(2)} NM`); }
  }
});
test('Courchevel : la pente publiée', () => {
  const R = json('alpes/region.json'); setFrame(R); const c = new Catalog([{ id: 'plat', layer: 'relief', bounds: [5.62, 44.9, 7.55, 46.4], width: 2, height: 2, priority: 0, cell: 1e5, data: new Uint16Array(4).fill(3800) }], json('alpes/airports.json')); c.preparePads();
  const r = c.airports.find((a) => a.id === 'LFLJ').runways[0], h = (s) => c.height(r.x + r.ux * s, r.z + r.uz * s);
  assert.ok(Math.abs(r.len - 530) < 3, String(r.len));       // 537 m published, 530 m of tarmac on the outline of the IGN
  assert.ok(Math.abs((h(200) - h(340)) / 140 - 0.187) < 0.004); assert.ok(Math.abs(h(10) - 6583 * FT) < 0.5);
});
test('heure locale, été et hiver', () => {
  assert.equal(clock(new Date('2027-01-10T12:00:00Z'), 'Europe/Paris'), 3600e3); assert.equal(clock(new Date('2027-07-10T12:00:00Z'), 'Europe/Paris'), 7200e3); assert.equal(clock(new Date('2027-07-10T12:00:00Z'), 'America/Argentina/Salta'), -3 * 3600e3);
  const [rise, set] = sunTimes(new Date('2027-01-01T12:00:00Z'), { h: 13 }, { lat: 45.93, lon: 6.1 }); assert.ok(Math.abs(rise - 8.27) < 0.15 && Math.abs(set - 17) < 0.15, `${rise} ${set}`);      // éphémérides d'Annecy
});
