// Where the aeroplane is in its flight: phases and their numbers, runway geometry, landing report.
import { DEG, FT, NM, wrap180, clamp, toX, toZ } from './geo.js';

/** Both directions of every runway, as a pilot sees them: from the landing threshold, which may stand `disp` metres after the beginning of the paving */
export function directions(airports) { return airports.flatMap((ap) => ap.runways.flatMap((r) => [[r.a, r.b, 1], [r.b, r.a, -1]].map(([e, o, k]) => { const disp = e.disp ?? 0; return { ap, name: e.name, disp, len: r.len - disp, width: r.width, glide: e.glide ?? r.glide ?? 3, x: toX(e.lon) + r.ux * k * disp, z: toZ(e.lat) + r.uz * k * disp, ux: r.ux * k, uz: r.uz * k, h: e.th ?? e.h, hdg: (r.hdg + (k > 0 ? 0 : 180)) % 360 }; }))); }
export const relative = (d, x, z) => { const dx = x - d.x, dz = z - d.z; return { along: dx * d.ux + dz * d.uz, right: -dx * d.uz + dz * d.ux }; };

export class Flight {
  constructor(dirs) { this.dirs = dirs; this.rest = 0; this.reset(); }      // rest: how much higher than the Cessna's its centre of gravity stands on the ground
  reset() { this.touch = null; this.flown = false; this.phase = ''; this.report = null; }
  /** Of two parallel runways in final, the one whose axis is nearer, even if its threshold is farther */
  nearest(s, maxAngle = 60) { let b = null, bd = 1e9; for (const d of this.dirs) { const a = Math.abs(wrap180(s.psi / DEG - d.hdg)), r = relative(d, s.x, s.z), k = Math.hypot(r.right, r.along < 0 ? r.along : Math.max(0, r.along - d.len)); const score = k + (r.along < 0 ? 6 * Math.abs(r.right) : 0); if (a < maxAngle && score < bd) { bd = score; b = { d, ...r, dist: k, angle: a }; } } return b; }
  /** Called each frame; returns a landing report once the landing is over */
  update(s, c, contact, time) {
    const agl = s.agl - this.rest; if (!s.ground && agl > 6) this.flown = true; if (agl > 1.75) this.up = true; let out = null;
    if (contact && contact !== this.seen) {
      this.seen = contact; if (this.flown) { if (this.touch) { if (this.up) this.touch.bounces++; } else { const n = this.nearest(s); this.touch = { t: time, fpm: contact.fpm, kias: s.kias, pitch: s.theta / DEG, bank: s.phi / DEG, crab: s.beta, n, bounces: 0 }; } this.up = false; this.touch.worst = Math.min(this.touch.worst ?? 0, contact.fpm); }
    }
    if (this.touch && (s.ground && s.gs < 22 || !s.ground && time - this.touch.t > 8 && s.agl > 15)) { out = this.touch; out.go = !s.ground; this.touch = null; this.flown = false; }
    this.phase = this.where(s, c); return out;
  }
  where(s, c) {
    const n = this.nearest(s, 40), ft = s.agl / FT, near = n && n.dist < 400 && n.along > -200; if (s.ground) { if (this.touch) return 'rollout'; return c.throttle > 0.6 || s.kias > 35 ? 'takeoff' : 'ground'; }
    if (near && ft < 1000 && s.vs > 200) return 'climb'; if (n && n.along < 0 && n.along > -11 * NM && Math.abs(n.right) < 400 + -n.along * 0.35 && n.angle < 35 && ft < 3500) { this.final = n; return 'final'; }
    for (const leg of ['downwind', 'base']) for (const d of this.dirs) { const r = relative(d, s.x, s.z), a = wrap180(s.psi / DEG - d.hdg), side = Math.abs(r.right); if (ft < 2200 && side > 700 && side < 4200 && r.along > -4500 && r.along < d.len + 2500) { if (leg === 'downwind' && Math.abs(a) > 155) { this.down = { d, ...r, side: Math.sign(r.right) }; return 'downwind'; } if (leg === 'base' && Math.abs(a) > 55 && Math.abs(a) < 125 && r.along < 0) { this.down = { d, ...r }; return 'base'; } } }
    return s.vs > 250 ? 'climbout' : s.vs < -350 ? 'descent' : 'cruise';
  }
}
export function judge(t) {
  const f = -t.fpm, n = t.n, on = n && Math.abs(n.right) < n.d.width / 2 && n.along > -n.d.disp && n.along < n.d.len, L = [];
  L.push(['Vitesse verticale au toucher', `${Math.round(f)} ft/min`, f < 120 ? 'très doux' : f < 240 ? 'bon' : f < 400 ? 'ferme' : 'trop dur']);
  if (on) { L.push(['Distance après le seuil', `${Math.round(n.along)} m`, n.along < 0 ? 'avant le seuil décalé' : n.along < 150 ? 'court' : n.along < 550 ? 'dans la zone' : 'long']); L.push(['Écart à l’axe', `${Math.abs(n.right).toFixed(1)} m ${n.right > 0 ? 'à droite' : 'à gauche'}`, Math.abs(n.right) < 3 ? 'centré' : Math.abs(n.right) < 8 ? 'acceptable' : 'à corriger']); }
  L.push(['Vitesse au toucher', `${Math.round(t.kias)} kt`, t.kias > 68 ? 'trop vite' : t.kias < 42 ? 'au bord du décrochage' : 'bonne']); if (Math.abs(t.bank) > 3) L.push(['Inclinaison', `${Math.abs(t.bank).toFixed(1)}°`, 'ailes à l’horizontale']); if (t.pitch < 1) L.push(['Assiette', `${t.pitch.toFixed(1)}°`, 'arrondi insuffisant']); if (t.bounces) L.push(['Rebonds', String(t.bounces), 'remettre les gaz après un grand rebond']);
  return { title: on ? `${n.d.ap.name}, piste ${n.d.name}` : 'Posé hors piste', rows: L };
}
