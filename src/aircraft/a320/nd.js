// Navigation display of the A320: arc and rose, flight plan, radio aids, relief around. Geometry after FlyByWire Simulations' A32NX, GPL-3.0: see draw.js.
import { C } from './draw.js';
import { clamp, wrap180, wrap360, DEG, NM, FT } from '../../geo.js';

export const RANGES = [10, 20, 40, 80, 160, 320], MODES = ['ARC', 'ROSE NAV', 'ROSE LS'];
const pad = (v, n) => String(Math.round(v)).padStart(n, '0'), deg3 = (v) => pad(wrap360(Math.round(v)) || 360, 3);
const clock = (h) => { const m = Math.floor(((h % 24) + 24) % 24 * 60); return `${pad(Math.floor(m / 60), 2)}:${pad(m % 60, 2)}`; };

/** Relief seen from above, coloured by its height next to the aeroplane's */
class Relief {
  constructor() { this.c = document.createElement('canvas'); this.w = this.c.width = 96; this.h = this.c.height = 78; this.q = this.c.getContext('2d'); this.img = this.q.createImageData(this.w, this.h); this.t = -9; this.dots = null; }
  look(d, k, cx, cy) {
    if (d.t - this.t < 1.2 && this.k === k) return; this.t = d.t; this.k = k; const p = this.img.data, sp = Math.sin(d.psi), cp = Math.cos(d.psi), low = d.gearDown ? -250 : -500; let top = -9e9, bot = 9e9;
    for (let j = 0, n = 0; j < this.h; j++) for (let i = 0; i < this.w; i++, n += 4) {
      const r = ((i + 0.5) * 8 - cx) / k, f = (cy - (j + 0.5) * 8) / k, h = d.relief(d.x + r * cp + f * sp, d.z + r * sp - f * cp); let a = 0, R = 0, G = 0, B = 0;
      if (h != null) { const ft = h / FT, e = ft - d.altTrue; top = Math.max(top, ft); bot = Math.min(bot, ft); const even = (i + j) % 2; if (d.field != null && ft < d.field + 400) a = 0; else if (e > 2000) { R = 255; a = 255; } else if (e > 1000) { R = 235; G = 165; a = 255; } else if (e > low) { R = 235; G = 165; a = even ? 210 : 60; } else if (e > -1000) { G = 190; a = 220; } else if (e > -2000) { G = 170; a = even ? 190 : 30; } }
      p[n] = R; p[n + 1] = G; p[n + 2] = B; p[n + 3] = a;
    } this.q.putImageData(this.img, 0, 0); this.top = top; this.bot = bot;
  }
}
const relief = new WeakMap();

export function drawNd(g, d, o) {
  g.begin(); const q = g.q; if (!d.adr) { g.text('HDG', 384, 241, 26, C.red); g.text('MAP NOT AVAIL', 384, 330, 26, C.red); return; }
  const arc = o.mode === 'ARC', ls = o.mode === 'ROSE LS', cx = 384, cy = arc ? 620 : 384, R = arc ? 492 : 250, k = R / (o.range * NM), sp = Math.sin(d.psi), cp = Math.cos(d.psi), at = (x, z) => { const dx = x - d.x, dz = z - d.z; return [cx + (dx * cp + dz * sp) * k, cy - (dx * sp - dz * cp) * k]; }, dir = (a) => [Math.sin(a * DEG), -Math.cos(a * DEG)];
  const clip = () => { q.beginPath(); if (arc) { q.moveTo(0, 312); q.arc(cx, cy, 492, Math.atan2(312 - 620, -384), Math.atan2(312 - 620, 384)); q.lineTo(768, 562); q.lineTo(648, 562); q.lineTo(591, 625); q.lineTo(591, 768); q.lineTo(174, 768); q.lineTo(174, 683); q.lineTo(122, 625); q.lineTo(0, 625); } else q.arc(cx, cy, R, 0, 7); q.closePath(); q.clip(); };
  if (!ls) {
    q.save(); clip();
    if (o.terr && d.relief) { let r = relief.get(g); if (!r) relief.set(g, r = new Relief()); r.look(d, k, cx, cy); q.imageSmoothingEnabled = false; q.globalAlpha = 0.8; q.drawImage(r.c, 0, 0, 768, 624); q.globalAlpha = 1; }
    // ---- runways to scale, then beacons and aerodromes around
    for (const r of d.runways ?? []) { const [x, y] = at(r.x, r.z), [X, Y] = at(r.x + r.ux * r.len, r.z + r.uz * r.len); if (Math.hypot(x - cx, y - cy) > 800) continue; if (o.range <= 20) { const w = 3, dx = X - x, dy = Y - y, L = Math.hypot(dx, dy) || 1, nx = -dy / L * w, ny = dx / L * w; q.strokeStyle = C.white; q.lineWidth = 2; q.beginPath(); q.moveTo(x + nx, y + ny); q.lineTo(X + nx, Y + ny); q.moveTo(x - nx, y - ny); q.lineTo(X - nx, Y - ny); q.stroke(); } }
    for (const a of o.show.includes('ARPT') ? d.airports : []) { const [x, y] = at(a.x, a.z); if (x < 0 || x > 768 || y < 100 || y > 768) continue; if (o.range > 20) for (const e of [0, 45, 90, 135]) { const [u, v] = dir(e); g.line(x - u * 11, y - v * 11, x + u * 11, y + v * 11, C.magenta, 2); } g.text(a.id, x + 14, y + 22, 20, C.magenta, 'left'); }
    for (const b of d.beacons ?? []) { const kind = b.type === 'VOR' ? 'VOR' : b.type === 'NDB' ? 'NDB' : null; if (!kind || !o.show.includes(kind)) continue; const [x, y] = at(b.at.x, b.at.z); if (x < 0 || x > 768 || y < 100 || y > 768) continue; const col = d.tuned?.includes(b) ? C.cyan : C.magenta; if (kind === 'VOR') { if (b.dme) g.circle(x, y, 9, col, 2); g.line(x - 15, y, x + 15, y, col, 2); g.line(x, y - 15, x, y + 15, col, 2); } else { q.strokeStyle = col; q.lineWidth = 2; q.beginPath(); q.moveTo(x, y - 10); q.lineTo(x + 10, y + 9); q.lineTo(x - 10, y + 9); q.closePath(); q.stroke(); } g.text(b.id, x + 15, y - 6, 20, col, 'left'); }
    // ---- flight plan
    const P = d.plan; if (P?.points.length) {
      const pts = P.points, on = P.active, from = P.from ?? pts[on - 1], managed = d.af.lat === 'NAV' || d.af.lat === 'FINAL' || d.af.latArm === 'NAV'; const leg = (a, b, live) => { const [x, y] = at(a.x, a.z), [X, Y] = at(b.x, b.z); q.setLineDash(live || managed ? [] : [16, 12]); g.line(x, y, X, Y, C.green, 3); q.setLineDash([]); };
      if (from && pts[on]) leg(from, pts[on], managed); for (let i = on; i < pts.length - 1; i++) leg(pts[i], pts[i + 1], managed);
      pts.forEach((p, i) => { if (i < on - 1) return; const [x, y] = at(p.x, p.z), col = i === on ? C.white : C.green; q.strokeStyle = '#000'; q.lineWidth = 6; q.lineJoin = 'miter'; q.beginPath(); q.moveTo(x - 10, y); q.lineTo(x, y - 10); q.lineTo(x + 10, y); q.lineTo(x, y + 10); q.closePath(); q.stroke(); q.strokeStyle = col; q.lineWidth = 2.4; q.stroke(); g.text(p.name, x + 15, y + 22, 20, col, 'left'); });
    }
    if (d.gs > 30 && !(d.af.lat === 'NAV' || d.af.lat === 'FINAL' || /LOC|LAND/.test(d.af.lat ?? ''))) { const [u, v] = dir(d.trk - d.mag); g.line(cx, cy, cx + u * R, cy + v * R, C.green, 2.5); }
    q.restore();
  }
  // ---- rings and the ranges on them
  q.setLineDash([15, 10.5]); if (arc) for (const r of [369, 246, 123]) { q.strokeStyle = C.white; q.lineWidth = 1.8; q.beginPath(); const a = r === 369 ? [Math.PI * 1.06, Math.PI * 1.94] : [Math.PI, Math.PI * 2]; q.arc(cx, cy, r, ...(r === 123 ? [Math.PI * 0.9, Math.PI * 2.1] : a)); q.stroke(); } else { q.strokeStyle = C.white; q.lineWidth = 1.8; q.beginPath(); q.arc(cx, cy, 125, 0, 7); if (!ls) q.stroke(); } q.setLineDash([]);
  if (arc) { const t = (f) => String(+(o.range * f).toFixed(1)); for (const s of [0, 1]) { g.text(t(0.75), s ? 712 : 58, 482, 22, C.cyan, s ? 'right' : 'left'); g.text(t(0.5), s ? 592 : 175, 528, 22, C.cyan, s ? 'right' : 'left'); } } else if (!ls) { g.text(String(o.range / 4 * 1), cx - 92, cy + 105, 22, C.cyan, 'right'); g.text(String(o.range / 2), cx - 180, cy + 195, 22, C.cyan, 'right'); }
  // ---- compass
  q.strokeStyle = C.white; q.lineWidth = 2.8; q.beginPath(); if (arc) q.arc(cx, cy, 492, Math.atan2(312 - 620, -384), Math.atan2(312 - 620, 384)); else q.arc(cx, cy, 250, 0, 7); q.stroke();
  const span = arc ? 54 : 180; for (let h = Math.ceil((d.mag - span) / 5) * 5; h < d.mag + span; h += 5) { const [u, v] = dir(h - d.mag), long = h % 10 === 0, l = long ? 22 : 13; g.line(cx + u * R, cy + v * R, cx + u * (R + l), cy + v * (R + l), C.white, 2.8); const every = arc ? 10 : 30; if (h % every === 0) { const n = wrap360(h) / 10; g.at(cx + u * (R + l + 8), cy + v * (R + l + 8), () => g.text(n, 0, 0, arc ? (h % 30 ? 22 : 34) : 24, C.white), h - d.mag); } }
  if (!arc) for (const e of [45, 90, 135, 180, 225, 270, 315]) { const [u, v] = dir(e); g.line(cx + u * 277, cy + v * 277, cx + u * 293, cy + v * 293, C.white, 3); }
  // ---- selected heading, course of the landing system, track
  const tick = (h, f) => { const a = wrap180(h - d.mag); if (arc && Math.abs(a) > 50) return false; g.at(cx, cy, () => { q.translate(0, -R); f(); }, a); return true; };
  if (d.hdgSel != null && !tick(d.hdgSel, () => { q.strokeStyle = C.cyan; q.lineWidth = 3; q.lineJoin = 'round'; q.beginPath(); q.moveTo(-2, -1); q.lineTo(-14, -29); q.lineTo(14, -29); q.lineTo(2, -1); q.closePath(); q.stroke(); })) { const a = wrap180(d.hdgSel - d.mag), [u, v] = dir(Math.sign(a) * 47); g.at(cx + u * 530, cy + v * 530, () => g.text(deg3(d.hdgSel), 0, 0, 26, C.cyan), Math.sign(a) * 47); }
  if (d.ils && (ls || o.ls)) tick(d.ils.course, () => { g.line(0, -2, 0, -38, C.magenta, 3); g.line(-9, -27, 9, -27, C.magenta, 3); });
  if (d.gs > 30) tick(d.trk, () => { q.strokeStyle = '#000'; q.lineWidth = 6; q.beginPath(); q.moveTo(0, 0); q.lineTo(-8, 13); q.lineTo(0, 26); q.lineTo(8, 13); q.closePath(); q.stroke(); q.strokeStyle = C.green; q.lineWidth = 2.6; q.stroke(); });
  // ---- bearings of the tuned beacons
  for (const [i, b] of (d.needles ?? []).entries()) if (b && !ls) g.at(cx, cy, () => { const col = b.adf ? C.green : C.white; q.strokeStyle = col; q.lineWidth = 2.4; q.beginPath(); if (!i) { q.moveTo(0, -R + 2); q.lineTo(0, -R + 62); q.moveTo(-9, -R + 20); q.lineTo(0, -R + 2); q.lineTo(9, -R + 20); q.moveTo(0, R - 62); q.lineTo(0, R - 2); } else { q.moveTo(0, -R + 2); q.lineTo(-9, -R + 18); q.lineTo(-4, -R + 18); q.lineTo(-4, -R + 62); q.moveTo(0, -R + 2); q.lineTo(9, -R + 18); q.lineTo(4, -R + 18); q.lineTo(4, -R + 62); q.moveTo(-4, R - 62); q.lineTo(-4, R - 4); q.moveTo(4, R - 62); q.lineTo(4, R - 4); } q.stroke(); }, b.rel);
  // ---- landing system in the rose
  if (ls && d.ils) { const I = d.ils, a = wrap180(I.course - d.mag); g.at(cx, cy, () => { for (const x of [-148, -74, 74, 148]) g.circle(x, 0, 5, C.white, 2.2); g.line(0, -240, 0, -125, C.magenta, 4.5); g.line(0, 240, 0, 125, C.magenta, 4.5); g.line(-20, -170, 20, -170, C.magenta, 4.5); if (I.loc != null) { const x = clamp(I.loc * 148, -165, 165); g.line(x, -118, x, 118, C.magenta, 4.5); } }, a); for (const y of [-148, -74, 74, 148]) g.circle(736, cy + y, 5, C.white, 2.2); g.line(724, cy, 748, cy, C.yellow, 4); if (I.gs != null) { const y = cy + clamp(-I.gs * 148, -165, 165); q.strokeStyle = C.magenta; q.lineWidth = 3; q.beginPath(); q.moveTo(736, y - 18); q.lineTo(724, y); q.lineTo(736, y + 18); q.lineTo(748, y); q.closePath(); q.stroke(); } }
  // ---- own aeroplane
  const plane = () => { q.beginPath(); q.moveTo(-41, 0); q.lineTo(41, 0); q.moveTo(0, -29.5); q.lineTo(0, 40.75); q.moveTo(-11.7, 31); q.lineTo(11.7, 31); q.stroke(); }; g.at(cx, cy, () => { q.strokeStyle = '#000'; q.lineWidth = 8; plane(); q.strokeStyle = C.yellow; q.lineWidth = 5; plane(); }); g.line(cx, cy - R - 24, cx, cy - R + 20, C.yellow, 5);
  // ---- numbers around
  g.text('GS', 5, 28, 22, C.white, 'left'); g.text(pad(d.gs, 0), 91, 28, 26, C.green, 'right'); g.text('TAS', 99, 28, 22, C.white, 'left'); g.text(d.tas > 60 ? pad(d.tas, 0) : '---', 197, 28, 26, C.green, 'right');
  if (d.tas > 100) { const w = d.wind; g.text(`${deg3(w.from)}/${pad(w.kt, w.kt < 10 ? 1 : 2)}`, 4, 60, 23, C.green, 'left'); if (w.kt >= 2) g.at(28, 88, () => { q.strokeStyle = C.green; q.lineWidth = 2.6; q.beginPath(); q.moveTo(0, -20); q.lineTo(0, 20); q.moveTo(-7, 8); q.lineTo(0, 20); q.lineTo(7, 8); q.stroke(); }, w.from - d.mag); } else g.text('---/--', 4, 60, 23, C.green, 'left');
  const n = d.nav; if (ls) { if (d.ils) { const I = d.ils; g.text('ILS1', 748, 30, 24, C.magenta, 'right'); g.text(I.mhz.toFixed(2), 748, 58, 24, C.magenta, 'right'); g.text('CRS', 660, 86, 22, C.white, 'right'); g.text(`${deg3(I.course)}°`, 748, 86, 24, C.magenta, 'right'); g.text(I.id, 748, 114, 24, C.magenta, 'right'); } } else if (n) { g.text(n.name, 614, 30, 25, C.white, 'right'); g.text(`${deg3(n.brgMag)}`, 715, 30, 25, C.green, 'right'); g.text('°', 735, 30, 25, C.cyan, 'right'); g.text(n.nm >= 20 ? pad(n.nm, 0) : n.nm.toFixed(1), 712, 59, 25, C.green, 'right'); g.text('NM', 752, 59, 20, C.cyan, 'right'); if (n.min != null) g.text(clock(d.utc + n.min / 60), 752, 90, 25, C.green, 'right'); if (Math.abs(n.xtk) > 0.02 && arc) g.text(`${Math.abs(n.xtk).toFixed(n.xtk > 9.9 ? 0 : 1)}${n.xtk > 0 ? 'R' : 'L'}`, n.xtk > 0 ? cx + 56 : cx - 56, 617, 22, C.green, n.xtk > 0 ? 'left' : 'right'); }
  (d.sets ?? []).forEach((b, i) => { if (!b || ls) return; const x = i ? 660 : 10, col = b.adf ? C.green : C.white; g.text(b.adf ? `ADF${i + 1}` : `VOR${i + 1}`, x + 26, 692, 22, col, 'left'); g.text(b.id ?? b.f, x + 26, 722, 22, col, 'left'); if (b.nm != null) { g.text(b.nm >= 20 ? pad(b.nm, 0) : b.nm.toFixed(1), x + 62, 752, 22, C.green, 'right'); g.text('NM', x + 98, 752, 18, C.cyan, 'right'); } q.strokeStyle = col; q.lineWidth = 2; q.beginPath(); if (!i) { q.moveTo(x + 10, 700); q.lineTo(x + 10, 742); q.moveTo(x + 3, 714); q.lineTo(x + 10, 700); q.lineTo(x + 17, 714); } else { q.moveTo(x + 10, 698); q.lineTo(x + 3, 712); q.lineTo(x + 17, 712); q.closePath(); q.moveTo(x + 7, 712); q.lineTo(x + 7, 742); q.moveTo(x + 13, 712); q.lineTo(x + 13, 742); } q.stroke(); });
  if (o.terr && !ls) { const r = relief.get(g); g.text('TERR', 752, 640, 21, C.cyan, 'right'); if (r && r.top > -9e8) { const f = (v) => pad(Math.max(0, v) / 100, 3), e = r.top - d.altTrue; g.text(f(r.top), 752, 664, 21, e > 2000 ? C.red : e > -500 ? C.amber : C.green, 'right'); } }
  if (d.terrain) { const w = d.terrain.level > 1, x = w ? 'TERR AHEAD' : 'TERR AHEAD'; if (d.t % 1 < 0.6) g.text(x, cx, 740, 27, w ? C.red : C.amber); } else if (d.af.lat === 'FINAL' || d.af.latArm === 'FINAL') { g.rect(283, 719, 202, 30, C.back); g.box(283, 719, 202, 30, C.white, 1.7); g.text('GPS PRIMARY', 384, 742, 22, C.green); }
}
