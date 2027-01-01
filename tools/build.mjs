// Assembles dist/index.html: one page with its code, flight model and data inside.
import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { patchedGlue, wasmPath } from './jsbsim-glue.mjs';

const root = new URL('..', import.meta.url).pathname, p = (...a) => path.join(root, ...a), dev = process.argv.includes('--dev');
const js = await esbuild.build({
  entryPoints: [p('src/main.js')], bundle: true, format: 'esm', write: false, minify: !dev, target: 'es2022', legalComments: 'eof', define: { 'import.meta.url': '"https://localhost/"' },
  plugins: [{ name: 'glue', setup(b) { b.onResolve({ filter: /^jsbsim-glue$/ }, () => ({ path: 'glue', namespace: 'glue' })); b.onLoad({ filter: /.*/, namespace: 'glue' }, () => ({ contents: patchedGlue({ page: true }), loader: 'js' })); } }],
});
const catalog = JSON.parse(fs.readFileSync(p('data/catalog.json'), 'utf8'));
const files = [['jsbsim.wasm', wasmPath], ...catalog.map((d) => [d.file, p('data', d.file)])];
const texts = [['catalog', p('data/catalog.json')], ['airports', p('data/airports.json')], ['navaids', p('data/navaids.json')], ...['c172s.xml', 'eng_io360l2a.xml', 'prop_76in2f.xml'].map((f) => [f, p('aircraft/c172s', f)])];
const safe = (s) => s.replace(/<\/(script)/gi, '<\\/$1');
const text = (s) => s.replace(/<!--[\s\S]*?-->/g, '');      // XML comments would end the script early; notices stay in <note>
const tags = [
  ...texts.map(([n, f]) => `<script type="text/plain" data-asset="${n}">${text(fs.readFileSync(f, 'utf8'))}</script>`),
  ...files.map(([n, f]) => `<script type="application/octet-stream" data-asset="${n}">${fs.readFileSync(f).toString('base64')}</script>`),
].join('\n');
const html = fs.readFileSync(p('src/index.html'), 'utf8')
  .replace('/*CSS*/', () => fs.readFileSync(p('src/ui/style.css'), 'utf8'))
  .replace('<!--DATA-->', () => tags)
  .replace('/*JS*/', () => safe(js.outputFiles[0].text));
fs.mkdirSync(p('dist'), { recursive: true }); fs.writeFileSync(p('dist/index.html'), html);
console.log('dist/index.html', (html.length / 1048576).toFixed(2), 'Mio, code', (js.outputFiles[0].text.length / 1024 | 0), 'Kio');
