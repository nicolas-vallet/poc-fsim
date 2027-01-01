import fs from 'node:fs';
import { Fdm } from '../src/fdm/fdm.js';
import { patchedGlue, wasmPath } from '../tools/jsbsim-glue.mjs';
const tmp = new URL('../node_modules/.glue.mjs', import.meta.url);
export async function load() {
  fs.writeFileSync(tmp, patchedGlue());
  const factory = (await import(tmp.href)).default;
  const r = (f) => fs.readFileSync(new URL('../aircraft/c172s/' + f, import.meta.url), 'utf8');
  return Fdm.create({ factory, wasmBinary: fs.readFileSync(wasmPath), model: 'c172s', files: {
    'aircraft/c172s/c172s.xml': r('c172s.xml'), 'engine/eng_io360l2a.xml': r('eng_io360l2a.xml'), 'engine/prop_76in2f.xml': r('prop_76in2f.xml') } });
}
