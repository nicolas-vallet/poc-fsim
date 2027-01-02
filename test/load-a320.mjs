import fs from 'node:fs';
import { JetFdm } from '../src/aircraft/a320/fdm.js';
import { patchedGlue, wasmPath } from '../tools/jsbsim-glue.mjs';
const tmp = new URL('../node_modules/.glue-a320.mjs', import.meta.url);
export async function load() {
  fs.writeFileSync(tmp, patchedGlue()); const factory = (await import(tmp.href)).default, r = (f) => fs.readFileSync(new URL('../aircraft/a320neo/' + f, import.meta.url), 'utf8');
  return JetFdm.create({ factory, wasmBinary: fs.readFileSync(wasmPath), model: 'a320neo', files: { 'aircraft/a320neo/a320neo.xml': r('a320neo.xml'), 'engine/eng_leap1a26.xml': r('eng_leap1a26.xml'), 'engine/direct.xml': r('direct.xml') } });
}
export const hands = (o = {}) => ({ pitch: 0, roll: 0, yaw: 0, throttle: 0, flaps: 0, brake: 0, parking: false, gear: true, spoiler: 0, armed: false, autobrake: '', engines: [true, true], n1: null, ap: null, ...o });
