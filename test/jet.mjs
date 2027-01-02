// A world for the A320neo without a screen: relief and radio stations of the Alps, flight model, computers, and a pilot.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { load, hands } from './load-a320.mjs';
import { Autoflight } from '../src/aircraft/a320/autoflight.js';
import { Plan } from '../src/nav/plan.js';
import { Gps } from '../src/nav/gps.js';
import { Receivers } from '../src/nav/receivers.js';
import { Catalog, unpackRelief } from '../src/world/sources.js';
import { directions, relative } from '../src/flight.js';
import { setFrame, toX, toZ, toLat, toLon, variation, wrap360, wrap180, DEG, FT, NM, KT, clamp } from '../src/geo.js';
const raw = (f) => fs.readFileSync(new URL('../data/' + f, import.meta.url)), json = (f) => JSON.parse(raw(f));
export async function world(region = 'alpes') {
  const R = json(region + '/region.json'); setFrame(R);
  const cat = new Catalog(json(region + '/catalog.json').filter((d) => d.layer === 'relief').map((d) => ({ ...d, data: unpackRelief(zlib.inflateSync(raw(`${region}/${d.file}`)), d.width, d.height) })), json(region + '/airports.json')); cat.preparePads(); const dirs = directions(cat.airports), f = await load(), h = (x, z) => cat.height(x, z);
  f.atmosphere({ tempC: 12, elevation: 400, qnh: 1013.25 });
  return { R, cat, dirs, f, dir: (ap, n) => dirs.find((d) => d.ap.id === ap && d.name === n), fly(o) {
    const n = { bug: 0, obs: 0, mhz: 0, mhz2: 0, obs2: 0, khz: 0, dmeSrc: '1', adfMode: 'ADF' }, rx = new Receivers(n), plan = new Plan(), said = [], c = hands(o.c); rx.region(json(region + '/navaids.json'), (x, z) => (cat.inside(x, z) ? cat.height(x, z) : null), dirs);
    const g0 = h(o.x, o.z), i = { lat: toLat(o.z), lon: toLon(o.x), ground: g0, hdg: o.hdg, flaps: c.flaps, gear: c.gear ? 1 : 0, wind: o.wind }, unit = new Gps(n, { source() {}, say() {} }); unit.region(cat, dirs, plan, rx);
    if (o.ft) c.throttle = f.startFlying({ ...i, agl: o.ft - g0 / FT, kcas: o.kias, gamma: o.gamma ?? 0 }).throttle; else f.reset(i);
    const w = { s: {}, c, n, rx, plan, said, af: new Autoflight({ say: (t) => said.push(t), tone: (t) => said.push('♪' + t) }), t: 0, most: 0, touch: null, tune(ap, rwy) { const b = rx.ils(ap, rwy); n.mhz = b.mhz; return b; } };
    const look = () => { const s = f.read(w.s); s.x = toX(s.lon); s.z = toZ(s.lat); s.mag = wrap360(s.psi / DEG - variation(s.lat, s.lon)); return s; }; look();
    w.af.reset({ alt: w.s.hp / FT, field: g0 / FT, hdg: w.s.mag, air: !!o.ft, kg: w.s.kg, conf: c.flaps, ils: o.ils });
    w.run = (sec, each) => { const dt = 1 / 30; for (let k = 0; k < sec * 30; k++) { const s = look(); w.t += dt; if (k % 2 === 0) rx.update({ x: s.x, y: s.alt + 1.5, z: s.z }, { hdg: s.psi / DEG, bank: s.phi, night: 0 }, dt * 2, true); unit.guide(s, dt); c.floor = f.law.floor; if (each?.(s, c, w.af) === false) break; c.ap = w.af.update(dt, s, c, { loc: rx.nav1, leg: plan.nav, qnh: 1013.25, windHead: 0 }); f.controls(c); f.wind(...(o.wind ?? [0, 0])); f.advance(dt, { ground: (la, lo) => h(toX(lo), toZ(la)) }); if (f.contact && f.contact !== w.seen) { w.seen = f.contact; (w.touches ??= []).push({ t: w.t, fpm: f.contact.fpm, kias: s.kias, pitch: s.theta / DEG, phi: s.phi / DEG, x: s.x, z: s.z }); } w.most = Math.max(w.most, Math.abs(s.phi) / DEG); } return look(); };
    w.line = () => { const s = w.s, a = w.af, r = o.d && relative(o.d, s.x, s.z), m = a.fma(c), T = (x) => x.filter(Boolean).map((y) => y.slice(0, 1).concat(y[3] ?? []).join(' ')).join('/'); return `${w.t.toFixed(0).padStart(4)} ${s.kias.toFixed(0)}/${(a.target ?? 0).toFixed(0)}kt M${s.mach.toFixed(2)} alt${(a.ind ?? 0).toFixed(0)}/${a.alt} ra${(s.ra / FT).toFixed(0)} vs${s.vs.toFixed(0)} th${(s.theta / DEG).toFixed(1)} al${s.alpha.toFixed(1)} phi${(s.phi / DEG).toFixed(0)} hdg${s.mag.toFixed(0)} N1 ${s.engines[0].n1.toFixed(0)} c${s.conf.toFixed(1)} sb${s.stab.toFixed(1)} | ${T(m.a)} | ${m.joint?.[0] ?? T(m.v)} (${(m.vArm ?? []).map((x) => x[0])}) | ${T(m.l)} (${m.lArm?.[0] ?? ''}) | ${m.c.map((x) => x?.[0]).join(' ')} | ${T(m.e)}${r ? ` | ${(r.along).toFixed(0)}m ${r.right.toFixed(1)}m` : ''}`; };
    return w; } };
}
