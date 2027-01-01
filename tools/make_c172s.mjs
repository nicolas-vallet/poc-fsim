// Derives the Cessna 172S from the C172 distributed with JSBSim. Every change is listed here, so
// that the difference between the two files can be read, checked and improved.
import fs from 'node:fs';
const root = new URL('..', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const sub = (s, a, b) => { if (!(a instanceof RegExp ? a.test(s) : s.includes(a))) throw new Error('missing ' + a); return s.replace(a, b); };

let x = read('third_party/jsbsim/aircraft/c172p.xml');
x = sub(x, '<fdm_config name="c172"', '<fdm_config name="c172s"');
x = sub(x, '<description> Cessna C-172 </description>', `<description> Cessna 172S, derived from the JSBSim C172 </description>
      <note>
        Modified for poc-fsim (see tools/make_c172s.mjs): IO-360-L2A engine of 180 hp and its
        76 inch propeller, empty weight, fuel tanks, drag, flap drag, tyre rolling friction,
        idle friction, pull of a sloping runway. Checked against published C172S performance by test/fdm.test.mjs.
      </note>`);
x = sub(x, '<emptywt unit="LBS"> 1500 </emptywt>', '<emptywt unit="LBS"> 1680 </emptywt>');
x = x.replaceAll('<capacity unit="LBS"> 185 </capacity>', '<capacity unit="LBS"> 168 </capacity>')
     .replaceAll('<contents unit="LBS"> 100 </contents>', '<contents unit="LBS"> 120 </contents>');
x = sub(x, 'eng_io320', 'eng_io360l2a'); x = sub(x, 'prop_75in2f', 'prop_76in2f');
// the slope of a runway, which JSBSim cannot feel: see terrain() in src/fdm/fdm.js
x = sub(x, '</ground_reactions>', `</ground_reactions>
    <external_reactions>
        <force name="slope" frame="LOCAL">
            <location unit="IN"> <x> 41 </x> <y> 0 </y> <z> 36.5 </z> </location>
            <direction> <x> 1 </x> <y> 0 </y> <z> 0 </z> </direction>
        </force>
    </external_reactions>`);
const P = JSON.parse(process.env.C172S ?? '{}');
const cfg = { cd0: 0.0325, t0: 1.45, t5: 1.2, t8: 0.97, windmill: 0.3, power: 0.9, flapDrag: 1.6, roll: 0.02, bsfc: 0.45, ...P };
x = sub(x, '<value>0.027</value>', `<value>${cfg.cd0}</value>`);
x = sub(x, /10\.0000\s+0\.0070\s+20\.0000\s+0\.0120\s+30\.0000\s+0\.0180/, [[10, .007], [20, .012], [30, .018]].map(([a, d]) => `${a}.0000 ${(d * cfg.flapDrag).toFixed(4)}`).join('\n'));
x = x.replaceAll('<rolling_friction> 0.02 </rolling_friction>', `<rolling_friction> ${cfg.roll} </rolling_friction>`);

let e = read('third_party/jsbsim/engine/eng_io320.xml');
e = e.replaceAll('IO320', 'IO360L2A'); e = sub(e, '160.0 hp', '180.0 hp');
e = sub(e, /320\.0(\s+<\/displacement>)/, '361.0$1'); e = sub(e, /160\.0(\s+<\/maxhp>)/, '180.0$1');
e = sub(e, /0\.32(\s+<\/bsfc>)/, `${cfg.bsfc}$1`);

let p = read('third_party/jsbsim/engine/prop_75in2f.xml');
p = sub(p, '75-inch', '76-inch'); p = sub(p, '<diameter unit="IN"> 75.0', '<diameter unit="IN"> 76.0');
p = p.replace(/<!--table[\s\S]*?<\/table-->/g, '');
const scale = (name, k) => { p = p.replace(new RegExp(`(<table name="${name}"[\\s\\S]*?<tableData>)([\\s\\S]*?)(</tableData>)`), (_, a, t, b) =>
  a + '\n' + t.trim().split('\n').map((l) => { const [j, v] = l.trim().split(/\s+/); return `      ${j}   ${(+v * (typeof k === 'function' ? k(+j, +v) : k)).toFixed(4)}`; }).join('\n') + '\n    ' + b); };
// more thrust at take-off and climb advance ratios, less windmilling drag than the original table
const lerp = (x, [[a, u], [b, v], ...r]) => x <= b || !r.length ? u + (v - u) * Math.min(1, Math.max(0, (x - a) / (b - a))) : lerp(x, [[b, v], ...r]);
scale('C_THRUST', (j, v) => v < 0 ? cfg.windmill : lerp(j, [[0, cfg.t0], [0.5, cfg.t5], [0.8, cfg.t8]])); scale('C_POWER', cfg.power);

const out = (f, s) => fs.writeFileSync(new URL('aircraft/c172s/' + f, root), s);
out('c172s.xml', x); out('eng_io360l2a.xml', e); out('prop_76in2f.xml', p);
