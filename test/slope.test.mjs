// On a slope the aeroplane must feel its weight, whatever JSBSim believes about the ground.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load-fdm.mjs';
const f = await load(), M = 111200; f.atmosphere({ tempC: 5, elevation: 1900, qnh: 1013 });
const ground = (k) => (la) => 1900 + (la - 45.4) * M * k;        // rises towards the north
const c = { pitch: 0, roll: 0, yaw: 0, trim: 0, throttle: 0, mixture: 0.8, flaps: 0, brake: 0, parking: false, magnetos: 3, starter: false };
function roll(k, hdg, o, seconds) { f.reset({ lat: 45.4, lon: 6.6, ground: 1900, hdg }); for (let i = 0; i < seconds * 120; i++) { f.controls({ ...c, ...o }); f.advance(1 / 120, { ground: ground(k) }); } return f.read(); }
test('frein de parc serré sur 18 %', () => { const s = roll(0.18, 180, { parking: true }, 10); assert.ok(s.gs < 0.3, String(s.gs)); assert.ok(Math.abs(s.theta * 57.3 + 10.2) < 2.5, 'assiette ' + s.theta * 57.3); });
test('sans frein, moteur au ralenti, il descend', () => { const s = roll(0.18, 180, {}, 6); assert.ok(s.gs > 12 && s.gs < 30, String(s.gs)); });
test('sur le plat, rien ne change', () => { const s = roll(0, 180, { parking: true }, 5); assert.equal(f.get('external_reactions/slope/magnitude'), 0); assert.ok(s.gs < 0.3); });
