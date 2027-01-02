// What the A320 says and writes: heights called out on approach, ground proximity warnings, and the messages of the ECAM.
import { clamp, wrap180, DEG, KT, FT, NM } from '../../geo.js';
import { VMO, MMO, VFE, VLE } from './data.js';
import { relative } from '../../flight.js';

const CALLS = [2500, 1000, 500, 400, 300, 200, 100, 50, 40, 30, 20, 10], WORDS = { 2500: 'twenty five hundred', 1000: 'one thousand', 500: 'five hundred', 400: 'four hundred', 300: 'three hundred', 200: 'two hundred', 100: 'one hundred', 50: 'fifty', 40: 'forty', 30: 'thirty', 20: 'twenty', 10: 'ten' };
export class Warnings {
  /** hear: { voice(text, urgent), tone(kind) } */
  constructor(hear = {}) { this.hear = hear; this.reset(); }
  reset() { Object.assign(this, { ra: null, said: {}, t: 0, level: '', terrain: null, look: 0, crc: false, peak: 0, lost: 0, off: 0, athr: 0, off2: [0, 0], ecam: [], memoL: [], memoR: [], flown: false, climbed: false, quiet: 3, prev: '' }); }
  /** Say something again only after a while */
  say(k, text, every, urgent) { if (this.t - (this.said[k] ?? -99) < every) return; this.said[k] = this.t; this.hear.voice?.(text, urgent); }
  /** Relief on the path: nothing, 1 caution (a minute ahead), 2 warning (half a minute) */
  ahead(s, e) {
    if (!e.relief || s.ground || s.gs < 100) return null; const v = s.gs * KT, trk = Math.atan2(s.ve, s.vn) / DEG, vs = s.vs * FT / 60, R = e.runways ?? []; let out = null;
    for (const r of R) { const q = relative(r, s.x, s.z), a = Math.abs(wrap180(trk - r.hdg)), h = (s.alt - r.h) / FT; if (q.along > -12 * NM && q.along < r.len + 9 * NM && Math.abs(q.right) < 600 + Math.abs(Math.min(0, q.along)) * 0.12 && a < 40 && h < 6000 && h > -q.along / NM * 190 - 300) return null; if (Math.hypot(s.x - r.x, s.z - r.z) < 3500 && h < 3000) return null; }
    const ux = Math.sin(trk * DEG), uz = -Math.cos(trk * DEG), w = s.gs > 30 ? 9.81 * Math.tan(clamp(s.phi, -0.6, 0.6)) / v : 0; for (let t = 4; t <= 55; t += 3) { const d = v * t, bend = w * t / 2, x = s.x + (ux * Math.cos(bend) - uz * Math.sin(bend)) * d, z = s.z + (uz * Math.cos(bend) + ux * Math.sin(bend)) * d, h = e.relief(x, z); if (h == null) break; if (s.alt + Math.min(vs, 20) * t < h + 90) { out = t < 28 ? 2 : 1; if (out) { this.where = t; break; } } } return out;
  }
  /** s: state; c: controls; af: autoflight; e: { ils, relief, runways, wind } */
  update(dt, s, c, af, e) {
    this.t += dt; const ra = s.ra / FT, air = !s.ground, V = s.kias, vs = s.vs; if (air && ra > 50) this.flown = true; if (s.ground && s.gs < 30) { this.flown = false; this.climbed = false; } if (this.quiet > 0) { this.quiet -= dt; this.ra = ra; if (air && ra > 50) this.climbed = true; this.peak = s.alt / FT; }
    const was = this.ra ?? ra; this.ra = ra; if (ra > 1500) this.climbed = true;
    // ---- heights
    if (air && this.flown && this.quiet <= 0) for (const h of CALLS) if (was > h && ra <= h && vs < 100) { if (h === 20 && !(af.on && /LAND|FLARE/.test(af.vert ?? '')) || h === 10 && af.on) { this.hear.voice?.(`${WORDS[h]}. Retard`); this.said.retard = this.t; } else if (h !== 10 || ra > 7) this.hear.voice?.(WORDS[h]); break; }
    if ((af.retard || s.ground && this.flown && c.throttle > 0.05 && c.throttle < 0.75 && s.gs > 50) && this.t - (this.said.retard ?? -9) > 1.3) { this.said.retard = this.t; this.hear.voice?.('Retard'); }
    // ---- ground proximity
    let level = ''; if (air && this.flown && this.quiet <= 0) {
      const rate = -vs; if (ra < 2450 && ra > 10) { if (rate > (ra < 284 ? 1455 + 0.898 * ra : 1000 + 2.5 * ra)) level = 'PULL UP'; else if (rate > (ra + 572) / 0.604) level = 'SINK RATE'; }
      this.look -= dt; if (this.look < 0) { this.look = 0.5; const a = this.ahead(s, e); this.terrain = a ? { level: a } : null; } if (this.terrain) level = this.terrain.level > 1 ? 'PULL UP' : level || 'TERRAIN';
      if (!level && ra < 500 && s.gear < 0.9 && V < 190 && vs < -100) level = 'GEAR'; if (!level && ra < 245 && s.gear > 0.9 && V < 165 && c.flaps < 3 && vs < -100) level = 'FLAPS'; if (!level && !af.ga && !this.climbed && ra < 1400 && ra > 30) { this.peak = Math.max(this.peak, s.alt / FT); if (this.peak - s.alt / FT > 30 + ra * 0.1) level = 'DONT SINK'; } if (!level && e.ils?.gs && e.ils.gsDev > 0.75 && ra < 1000 && ra > 60 && s.gear > 0.5) level = 'GLIDE';
      if (Math.abs(s.phi) > 46 * DEG || ra < 120 && Math.abs(s.phi) > (10 + ra * 0.2) * DEG && ra > 10) this.say('bank', 'Bank angle, bank angle', 3);
    } else this.terrain = null;
    if (level === 'PULL UP') this.say('pull', this.terrain ? 'Terrain ahead. Pull up' : 'Whoop whoop. Pull up', 2.2, true); if (level === 'SINK RATE') this.say('sink', 'Sink rate', 2.5); if (level === 'TERRAIN') this.say('terr', 'Terrain ahead', 5); if (level === 'GEAR') this.say('gear', 'Too low, gear', 3); if (level === 'FLAPS') this.say('flaps', 'Too low, flaps', 3); if (level === 'DONT SINK') this.say('dont', 'Don’t sink', 3); if (level === 'GLIDE') this.say('glide', 'Glide slope', 3); this.level = level;
    // ---- ECAM
    const W = [], E = s.engines, vmax = Math.min(VMO, s.gear > 0.05 ? VLE : 999, VFE[[0, 1, 1.5, 2, 3, 4].findIndex((k) => k >= s.station - 0.01)]), over = V > vmax + 4 || s.mach > MMO + 0.006, to = c.throttle > 0.8 && s.ground && s.gs < 80, one = E.map((q, i) => air && (q.on ? q.n2 < 55 : true)); let red = false, amber = '';
    if (over) { W.push(['OVERSPEED', 'red', [s.mach > MMO ? ' -VMO/MMO.......350/.82' : s.gear > 0.05 && V > VLE ? ` -VLE............280/.67` : vmax < 340 ? ` -VFE................${vmax}` : ' -VMO/MMO.......350/.82']]); red = true; }
    if (one[0] && one[1]) { W.push(['ENG ALL ENGINES FAILURE', 'red', [' -OPTIMUM SPEED..260/.74', ' -ENG MASTERS.OFF THEN ON']]); red = true; } else for (const i of [0, 1]) if (one[i]) { W.push([`ENG ${i + 1} ${E[i].on ? 'FAIL' : 'SHUT DOWN'}`, 'amber', E[i].on ? [` -ENG MODE SEL......IGN`, ` -ENG MASTER ${i + 1}......OFF`] : [' FUEL X FEED.........ON']]); amber += 'e' + i; }
    if (to) { const m = []; if (c.flaps < 1 || c.flaps > 3) m.push('FLAPS NOT IN T.O CONFIG'); if (c.spoiler > 0.05) m.push('SPD BRK NOT RETRACTED'); if (c.parking) m.push('PARK BRK ON'); for (const k of m) { W.push([`CONFIG ${k}`, 'red']); red = true; } }
    if (air && this.climbed && ra < 750 && s.gear < 0.9 && c.throttle < 0.69 && (V < 200 || c.flaps >= 3)) { W.push(['L/G GEAR NOT DOWN', 'red', [' -L/G................DOWN']]); red = true; }
    if (af.off > 0) W.push(['AUTO FLT AP OFF', 'red']); if (af.athrOff > 0 && air) { W.push(['AUTO FLT A/THR OFF', 'amber']); } if (s.fuel[0] + s.fuel[1] < 1500) { W.push(['FUEL L+R WING TK LO LVL', 'amber', [' -LAND ASAP']]); amber += 'f'; } if (c.spoiler > 0.05 && air && c.throttle > 0.3 && !(af.athr && c.n1 != null && c.n1 < 0.3)) { this.still = (this.still ?? 0) + dt; if (this.still > 6) { W.push(['F/CTL SPD BRK STILL OUT', 'amber']); amber += 's'; } } else this.still = 0;
    if (red && !this.crc) { this.crc = true; this.hear.tone?.('crc', true); } if (!red && this.crc) { this.crc = false; this.hear.tone?.('crc', false); } if (amber && amber !== this.prev) this.hear.tone?.('chime'); this.prev = amber; const al = af.altAlert(); if (al && al !== this.al && !(af.on && al === 'pulse')) this.hear.tone?.('chord'); this.al = al; this.ecam = W;
    // ---- memos
    const L = [], R = [], line = (t, done, todo) => L.push(done ? [t + done[0], 'green'] : [t, 'green', todo]); const before = s.ground && !this.flown && c.throttle < 0.8 && E[0].n2 > 50, appr = air && ra < 2000 && this.climbed && vs < 300;
    if (before) { line('T.O  AUTO BRK ', c.autobrake === 'MAX' ? ['MAX'] : null, '......MAX'); L.push(['     SIGNS ON', 'green']); line('     SPLRS ', c.armed ? ['ARM'] : null, '.........ARM'); line('     FLAPS ', c.flaps > 0 && c.flaps < 4 ? ['T.O'] : null, '.........T.O'); L.push(['     T.O CONFIG NORMAL', 'green']); if (c.parking) void 0; }
    else if (appr) { line('LDG  LDG GEAR ', s.gear > 0.99 ? ['DN'] : null, '.......DN'); L.push(['     SIGNS ON', 'green']); line('     SPLRS ', c.armed ? ['ARM'] : null, '.........ARM'); line('     FLAPS ', c.flaps === 4 ? ['FULL'] : null, '........FULL'); } else L.push(['SEAT BELTS', 'green'], ['NO SMOKING', 'green']);
    if (s.ground && c.throttle > 0.8 || air && !this.climbed && ra < 1500) R.push(['T.O INHIBIT', 'magenta']); if (air && this.climbed && ra < 800) R.push(['LDG INHIBIT', 'magenta']); if (c.spoiler > 0.05) R.push(['SPEED BRK', c.throttle > 0.3 && af.active !== true ? 'amber' : 'green']); if (c.parking) R.push(['PARK BRK', 'green']); if (c.armed && !before && !appr) R.push(['GND SPLRS ARMED', 'green']); if (e.sw?.strobe === false && air) R.push(['STROBE LT OFF', 'green']); if (e.sw?.land) R.push(['LDG LT', 'green']); if (c.autobrake && !before) R.push([`AUTO BRK ${c.autobrake}`, 'green']); if (!s.ground && !appr && e.sw?.seat) R.push(['SEAT BELTS', 'green']); this.memoL = L; this.memoR = R; return level;
  }
}
