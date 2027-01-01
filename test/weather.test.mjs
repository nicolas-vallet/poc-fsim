import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMetar, season, Air, PRESETS } from '../src/weather.js';
test('METAR', () => {
  const { w, icao } = parseMetar('METAR SASA 011400Z 05008G20KT 9999 FEW030 BKN045CB 24/M02 Q1014 NOSIG=');
  assert.deepEqual([icao, w.windDir, w.windKt, w.gustKt, w.visibility, w.cover, w.baseFt, w.tempC, w.dewC, w.qnh], ['SASA', 50, 8, 20, 35000, 0.72, 4500, 24, -2, 1014]);
  assert.equal(parseMetar('SASA 011400Z 00000KT CAVOK 10/05 Q1020').w.visibility, 50000);
  assert.equal(parseMetar('SASA 011400Z 18004KT 0800 FG OVC002 10/10 Q1020').w.visibility, 800);
  assert.equal(parseMetar('bonjour'), null);
});
test('le vent vient d’où il est annoncé', () => {
  const a = new Air(); a.go({ ...PRESETS.clair.w, windDir: 90, windKt: 20, gustKt: 0 }, true);
  const [n, e] = a.mean(10); assert.ok(e < -9 && Math.abs(n) < 1);
});
test('saison : été plus chaud que l’hiver, après-midi plus chaud que la nuit', () => {
  const R = JSON.parse(fs.readFileSync(new URL('../data/salta/region.json', import.meta.url))), t = (iso) => season(new Date(iso), R).tempC;
  assert.ok(t('2027-01-10T18:00:00Z') > t('2027-07-10T18:00:00Z')); assert.ok(t('2027-07-10T18:30:00Z') > 17 && t('2027-07-10T09:00:00Z') < 8);
});
