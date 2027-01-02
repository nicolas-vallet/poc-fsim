// Every region must hold together: its files, its runways, and the places its flights start from.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Catalog, unpackRelief } from '../src/world/sources.js';
import { directions } from '../src/flight.js';
import { clock, sunTimes, situations, assemble } from '../src/region.js';
import { along, lane } from '../src/world/boats.js';
import { waveField } from '../src/world/sea.js';
import { setFrame, variation, FT } from '../src/geo.js';
const raw = (f) => fs.readFileSync(new URL('../data/' + f, import.meta.url)), json = (f) => JSON.parse(raw(f));

for (const id of json('regions.json')) test('région ' + id, () => {
  const { region: R, catalog: list, airports, navaids } = assemble(id, (f) => json(f + '.json')); setFrame(R);
  for (const d of list) { assert.ok(fs.existsSync(new URL(`../data/${d.dir}/${d.file}`, import.meta.url)), d.file); assert.ok(R.zones[d.id.split('-')[1]], 'nom de zone ' + d.id); }
  const relief = list.filter((d) => d.layer === 'relief').map((d) => ({ ...d, data: unpackRelief(zlib.inflateSync(raw(`${d.dir}/${d.file}`)), d.width, d.height) }));
  const c = new Catalog(relief, airports, R), dem = (x, z) => c.rawHeight(x, z); c.preparePads(); const dirs = directions(c.airports);
  for (const d of dirs) {
    assert.ok(c.inside(d.x, d.z), d.ap.id); assert.ok(Math.abs(d.h - dem(d.x, d.z)) < 14, `${d.ap.id} ${d.name} : piste ${d.h.toFixed(0)} m, relief ${dem(d.x, d.z).toFixed(0)} m`);
    let off = Math.abs(d.hdg - variation(...[R.origin.lat, R.origin.lon]) - parseInt(d.name) * 10) % 360; off = Math.min(off, 360 - off); assert.ok(off < 11, `${d.ap.id} ${d.name} : ${d.hdg.toFixed(0)}° vrai`);
  }
  for (const [k, s] of Object.entries(situations(R, dirs))) {
    const q = s.at(); assert.ok(Number.isFinite(q.x + q.z + q.hdg), k); assert.ok(c.inside(q.x, q.z), k);
    if (s.kind === 'ils') {       // level flight must meet the glide path from below, clear of the ground
      const b = navaids.find((e) => e.type === 'ILS' && e.ap === s.ap && e.rwy === s.rwy), e = dirs.find((g) => g.ap.id === s.ap && g.name === s.rwy); assert.ok(b, k); assert.ok(Math.abs(b.course - q.hdg) < 1, k);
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

test('la mer : elle continue au-delà des données, et on ne s’y pose pas', () => {
  const R = json('provence/region.json'); setFrame(R); const flat = (layer, v) => ({ id: layer, layer, bounds: [4.72, 42.88, 7.7, 44.72], width: 4, height: 4, priority: 0, cell: 7e4, data: Array.from({ length: 16 }, (_, i) => (i > 11 ? v : layer === 'relief' ? 900 : 1)) });
  const c = new Catalog([flat('relief', 0), flat('cover', 8)], [], R), s = c.relief[0]; assert.ok(c.height(0, s.z1 + 90000) < 1); assert.ok(c.sea(0, s.z1 + 90000)); assert.ok(c.height(0, s.z0 - 90000) > 100); assert.ok(!c.sea(0, s.z0 - 90000));
});
test('seuils décalés : Marseille 31R se pose 659 m plus loin, et décolle du début de la piste', () => {
  const R = json('provence/region.json'); setFrame(R); const c = new Catalog([{ id: 'plat', layer: 'relief', bounds: [4.72, 42.88, 7.7, 44.72], width: 2, height: 2, priority: 0, cell: 1e5, data: new Uint16Array(4) }], json('provence/airports.json'), R); c.preparePads(); const dirs = directions(c.airports), d = dirs.find((q) => q.ap.id === 'LFML' && q.name === '31R'), r = c.airports.find((a) => a.id === 'LFML').runways[1];
  assert.equal(d.disp, 659); assert.ok(Math.abs(d.len - r.len + 659) < 0.01); assert.ok(d.h < r.b.h); const q = situations(R, dirs).marseille.at(); assert.ok(Math.abs(Math.hypot(q.x - d.x, q.z - d.z) - 634) < 1);
});
test('grands aéroports : postes et points d’arrêt sur le revêtement, avions garés sans se toucher', async () => {
  const { parked } = await import('../src/world/ramp.js');
  for (const id of ['provence', 'corse']) { const R = json(id + '/region.json'); setFrame(R); const c = new Catalog([], json(id + '/airports.json'), R);
    for (const ap of c.airports.filter((a) => a.major)) { const { toX, toZ } = await import('../src/geo.js'); for (const h of ap.holds) assert.ok([[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => c.paved(toX(h.at[0]) + a, toZ(h.at[1]) + b)), `${ap.id} ${h.name}`);
      const P = parked(ap).map((p) => { const t = p.hdg * Math.PI / 180; return { r: p.r, x: p.x - Math.sin(t) * p.r, z: p.z + Math.cos(t) * p.r }; }); P.forEach((p, i) => P.slice(i + 1).forEach((q) => assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > (p.r + q.r) * 0.85, `${ap.id} ${i}`))); } }
});

test('Provence et Corse réunies : départs, réglages radio et distances', () => {
  const { region: R, airports, navaids } = assemble('mediterranee', (f) => json(f + '.json')); setFrame(R); const ap = (id) => airports.find((a) => a.id === id); assert.ok(ap('LFMN') && ap('LFKC') && ap('LFKB')); assert.deepEqual(R.homes.map((h) => h.id), ['provence', 'corse']);
  const c = new Catalog([{ id: 'plat', layer: 'relief', bounds: [4.2, 40.5, 10.8, 45.1], width: 2, height: 2, priority: 0, cell: 1e5, data: new Uint16Array(4) }], airports, R); c.preparePads(); const dirs = directions(c.airports), a = dirs.find((d) => d.ap.id === 'LFMN'), b = dirs.find((d) => d.ap.id === 'LFKC'), km = Math.hypot(a.x - b.x, a.z - b.z) / 1000; assert.ok(Math.abs(km - 176) < 6, `Nice à Calvi : ${km.toFixed(0)} km`);
  assert.equal(new Set(navaids.map((n) => n.id + n.type + (n.ap ?? '') + (n.rwy ?? '') + n.lat)).size, navaids.length); for (const h of R.homes) assert.ok(R.starts.some((s) => s.id === h.start), h.start);
});
test('navires : leur route reste sur l’eau, sans saut', () => {
  const { region: R, catalog } = assemble('mediterranee', (f) => json(f + '.json')); setFrame(R); const load = (d) => ({ ...d, data: unpackRelief(zlib.inflateSync(raw(`${d.dir}/${d.file}`)), d.width, d.height) }), c = new Catalog(catalog.filter((d) => d.layer === 'relief' && (d.priority ?? 0) < 1).map(load), [], R);
  for (const q of R.lanes) { const p = lane(q.pts), T = p.length; let o = along(p, 0); for (let s = 100; s < 2 * T; s += 100) { const a = along(p, s), off = Math.min(s % T, T - s % T); assert.ok(Math.hypot(a.x - o.x, a.z - o.z) < 260, 'saut'); o = a; if (off > 1500) assert.ok(c.rawHeight(a.x, a.z) < 1.5, `${q.kind} ${q.pts[0]} à ${(s / 1000).toFixed(0)} km : ${c.rawHeight(a.x, a.z).toFixed(0)} m`); } }
});
test('vagues : pentes de variance 1, moyenne nulle, crêtes plus vives que les creux', () => {
  const n = 256, f = waveField(n); let v = 0, m = 0, h3 = 0; for (let i = 0; i < f.length; i += 4) { v += f[i] ** 2 + f[i + 1] ** 2; m += f[i + 2]; { const x = i / 4 % n, e = x === n - 1 ? i - (n - 1) * 4 : i + 4; h3 += (f[e] - f[i]) ** 3; } } v /= n * n; m /= n * n; assert.ok(Math.abs(v - 1) < 0.01, String(v)); assert.ok(Math.abs(m) < 0.01, String(m)); assert.ok(h3 < 0);      // sharp above, round below
});
