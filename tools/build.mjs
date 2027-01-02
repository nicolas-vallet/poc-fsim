// Assembles dist/index.html, the page with its code and flight model, and dist/data/<region>/, its heavy files.
// With --complet, also writes dist/simulateur-complet.html: every region inside one file, to open from a disk.
// --complet=mediterranee keeps only these regions, for a lighter file.
import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { patchedGlue, wasmPath } from './jsbsim-glue.mjs';

const root = new URL('..', import.meta.url).pathname, p = (...a) => path.join(root, ...a), dev = process.argv.includes('--dev');
const js = await esbuild.build({
  entryPoints: [p('src/main.js')], bundle: true, format: 'esm', write: false, minify: !dev, target: 'es2022', legalComments: 'eof', define: { 'import.meta.url': '"https://localhost/"' },
  plugins: [{ name: 'glue', setup(b) { b.onResolve({ filter: /^jsbsim-glue$/ }, () => ({ path: 'glue', namespace: 'glue' })); b.onLoad({ filter: /.*/, namespace: 'glue' }, () => ({ contents: patchedGlue({ page: true }), loader: 'js' })); } }],
});
const regions = JSON.parse(fs.readFileSync(p('data/regions.json'), 'utf8'));
const partsOf = (r) => JSON.parse(fs.readFileSync(p('data', r, 'region.json'), 'utf8')).parts ?? [], dirs = (list) => list.flatMap((r) => [r, ...partsOf(r)]), folders = dirs(regions);      // a region may join others
const heavy = folders.flatMap((r) => JSON.parse(fs.readFileSync(p('data', r, 'catalog.json'), 'utf8')).map((d) => [`${r}/${d.file}`, p('data', r, d.file)]));
const texts = [['regions', p('data/regions.json')], ...folders.flatMap((r) => ['region', 'catalog', 'airports', 'navaids'].map((f) => [`${r}/${f}`, p('data', r, f + '.json')])), ...['c172s.xml', 'eng_io360l2a.xml', 'prop_76in2f.xml'].map((f) => [f, p('aircraft/c172s', f)]), ...['a320neo.xml', 'eng_leap1a26.xml', 'direct.xml'].map((f) => [f, p('aircraft/a320neo', f)])];
const safe = (s) => s.replace(/<\/(script)/gi, '<\\/$1');
const text = (s) => s.replace(/<!--[\s\S]*?-->/g, '');      // XML comments would end the script early; notices stay in <note>
const b64 = (f) => fs.readFileSync(f).toString('base64');
const tags = (files, keep) => [
  ...texts.filter(([n]) => !n.includes('/') || dirs(keep).includes(n.split('/')[0])).map(([n, f]) => `<script type="text/plain" data-asset="${n}">${n === 'regions' ? JSON.stringify(keep) : text(fs.readFileSync(f, 'utf8'))}</script>`),
  ...files.map(([n, f]) => `<script type="application/octet-stream" data-asset="${n}">${b64(f)}</script>`),
].join('\n');
const page = (files, keep = regions) => fs.readFileSync(p('src/index.html'), 'utf8')
  .replace('/*CSS*/', () => `@font-face{font-family:Ecam;src:url(data:font/ttf;base64,${b64(p('data/fonts/ECAMFontRegular.ttf'))})}\n${[['B612', 'b612', 400], ['B612', 'b612', 700], ['B612 Mono', 'b612-mono', 400], ['B612 Mono', 'b612-mono', 700]].map(([n, f, w]) => `@font-face{font-family:"${n}";font-weight:${w};src:url(data:font/woff2;base64,${b64(p('data/fonts', `${f}-latin-${w}-normal.woff2`))})}\n`).join('')}` + fs.readFileSync(p('src/ui/style.css'), 'utf8'))
  .replace('<!--DATA-->', () => tags(files, keep))
  .replace('/*JS*/', () => safe(js.outputFiles[0].text));
const write = (f, s) => { fs.mkdirSync(path.dirname(p('dist', f)), { recursive: true }); fs.writeFileSync(p('dist', f), s); return s.length / 1048576; };
fs.rmSync(p('dist/data'), { recursive: true, force: true });
const wasm = ['jsbsim.wasm', wasmPath], size = write('index.html', page([wasm])), sum = {};
for (const [n, f] of heavy) { const r = n.split('/')[0]; sum[r] = (sum[r] ?? 0) + write(`data/${n}.js`, `fsimData("${n}","${b64(f)}")\n`); }
console.log('dist/index.html', size.toFixed(2), 'Mio, code', (js.outputFiles[0].text.length / 1024 | 0), 'Kio ; dist/data :', Object.entries(sum).map(([r, s]) => `${r} ${s.toFixed(1)} Mio`).join(', '));
const whole = process.argv.find((a) => /^--complet(=|$)/.test(a)), only = whole?.split('=')[1]?.split(',');
if (whole) { const keep = regions.filter((r) => !only || only.includes(r)); console.log('dist/simulateur-complet.html', keep.join(', '), write('simulateur-complet.html', page([wasm, ...heavy.filter(([n]) => dirs(keep).includes(n.split('/')[0]))], keep)).toFixed(1), 'Mio'); }
