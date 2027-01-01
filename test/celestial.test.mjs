import test from 'node:test';
import assert from 'node:assert/strict';
import { celestial } from '../src/world/atmosphere.js';
const elev = (iso) => Math.asin(celestial(new Date(iso), -24.856, -65.486).sun.y) * 180 / Math.PI;
test('soleil à Salta', () => {
  // solstice d'été austral, midi solaire : 90 - (24.856 - 23.44) = 88.6°
  assert.ok(Math.abs(elev('2026-12-21T16:20:00Z') - 88.6) < 1, String(elev('2026-12-21T16:20:00Z')));
  assert.ok(elev('2027-01-01T09:20:00Z') < 0 && elev('2027-01-01T10:00:00Z') > 0);   // lever vers 6 h 40, heure locale
  const am = celestial(new Date('2027-06-21T12:00:00Z'), -24.856, -65.486).sun;
  assert.ok(am.x > 0 && am.z < 0);                                                  // le matin d'hiver, au nord-est
});
test('lune : pleine le 22 janvier 2027', () => assert.ok(celestial(new Date('2027-01-22T12:00:00Z'), -24.8, -65.5).phase > 0.98));
