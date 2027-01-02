// Flight data over the outside view: speed, heading, altitude, vertical speed, radio navigation, autopilot.
// It shows what the instruments of the cockpit show, with their settings and their faults.
import { clamp, wrap180, wrap360, DEG, FT } from '../geo.js';
import { drawFace, KEYS } from '../cockpit/autopilot-panel.js';
import { h } from './menu.js';

const W = 860, H = 196, INK = '#eef2f4', DIM = '#a9b6c0', ACC = '#4fd1e0', MAG = '#ff8adf', ORA = '#ffb765', BG = 'rgba(14,22,32,.72)';
const three = (v) => String(Math.round(wrap360(v)) || 360).padStart(3, '0');

export class Hud {
  constructor(app) {
    this.app = app; const cv = this.c = h('canvas', { 'aria-hidden': 'true' }), f = this.f = h('canvas', { width: 620, height: 108, 'aria-label': 'Afficheur du pilote automatique' }); this.q = cv.getContext('2d');
    const ap = app.cockpit.ap, key = (k) => h('button', { textContent: { UP: '▲', DN: '▼' }[k] ?? k, title: KEYS[k], 'aria-label': `Pilote automatique, ${k}, ${KEYS[k]}`, onclick: (e) => { ap.press(k, app.s); app.sound.click(); if (e.detail) document.getElementById('view').focus(); } });
    const sel = h('button', { textContent: '', title: 'Altitude choisie : molette, 100 ft ; Maj, 1000 ft ; clic, +500 ft', onclick: () => ap.turn(5) }), bug = h('button', { title: 'Repère de cap : molette, 1° ; Maj, 10° ; clic, cap actuel', onclick: () => { app.cockpit.nav.bug = Math.round(app.cockpit.nav.hi); } }), wheel = (b, go) => b.addEventListener('wheel', (e) => { e.preventDefault(); go(-Math.sign(e.deltaY || e.deltaX), e.shiftKey); }, { passive: false }); this.sel = sel; this.bug = bug;
    wheel(sel, (d, big) => ap.turn(d, big)); wheel(bug, (d, big) => { const n = app.cockpit.nav; n.bug = wrap360(Math.round(n.bug) + d * (big ? 10 : 1)); });
    this.bar = h('div', { className: 'apbar' }, f, ...['AP', 'HDG', 'NAV', 'APR', 'ALT', 'UP', 'DN'].map(key), bug, sel); document.getElementById('flight').append(this.bar, cv); this.el = document.getElementById('flight'); this.t = 9;
  }
  /** room: width left free by the map */
  update(dt, show, room) {
    this.el.hidden = !show; if (!show || (this.t += dt) < 1 / 31) return; this.t = 0; const k = Math.min(1, (room - 20) / W, innerHeight * 0.27 / H), r = Math.min(devicePixelRatio || 1, 2); this.el.style.width = room + 'px'; const w = Math.round(W * k * r), e = Math.round(H * k * r); if (this.c.width !== w) { this.c.width = w; this.c.height = e; this.c.style.width = `${W * k}px`; }
    const q = this.q; q.setTransform(w / W, 0, 0, w / W, 0, 0); q.clearRect(0, 0, W, H); this.draw(q);
    const ap = this.app.cockpit.ap, j = JSON.stringify(ap.face()), n = this.app.cockpit.nav; if (j !== this.j) { this.j = j; const g = this.f.getContext('2d'); g.fillStyle = '#090807'; g.fillRect(0, 0, 620, 108); drawFace(g, 620, 108, JSON.parse(j)); } const a = `ALT ${ap.sel}`, b = `CAP ${three(n.bug)}`; if (this.sel.textContent !== a) this.sel.textContent = a; if (this.bug.textContent !== b) this.bug.textContent = b;
  }
  text(s, x, y, size = 14, col = INK, al = 'center', face = '"B612 Mono"') { const q = this.q; q.font = `${size}px ${face}, monospace`; q.fillStyle = col; q.textAlign = al; q.textBaseline = 'middle'; q.fillText(s, x, y); }
  box(x, y, w, e, col = BG) { const q = this.q; q.fillStyle = col; q.beginPath(); q.roundRect(x, y, w, e, 7); q.fill(); }
  line(x, y, X, Y, col = INK, w = 1.5) { const q = this.q; q.strokeStyle = col; q.lineWidth = w; q.beginPath(); q.moveTo(x, y); q.lineTo(X, Y); q.stroke(); }
  /** Vertical tape: value in the middle, `per` units for a pixel */
  tape(x, w, v, per, step, every, side, bands = []) {
    const q = this.q, y = H / 2; q.save(); this.box(x, 0, w, H); q.beginPath(); q.rect(x, 2, w, H - 4); q.clip(); const e = side > 0 ? x + w : x;
    for (const [a, b, c] of bands) { q.fillStyle = c; const t = y - (b - v) / per; q.fillRect(side > 0 ? x + w - 5 : x, t, 5, (b - a) / per); }
    for (let i = Math.ceil((v - y * per) / step); i <= (v + y * per) / step; i++) { const u = i * step; if (u < 0 && bands.length) continue; const t = y - (u - v) / per, big = i % every === 0; this.line(e - side * 6, t, e - side * (big ? 16 : 11), t); if (big) this.text(String(u), e - side * 21, t, 14, DIM, side > 0 ? 'right' : 'left'); } q.restore();
  }
  draw(q) {
    const a = this.app, s = a.s, c = a.cockpit, n = c.nav, rx = c.rx, on = c.sw.master && c.sw.avionics, y = H / 2, alt = s.hp / FT + (n.qnh - 1013.25) * 27.3, ias = s.kias, ap = c.ap;
    // speed
    this.tape(0, 88, ias, 0.42, 5, 4, 1, [[48, 129, '#2f9e44'], [129, 163, '#e6b91e'], [163, 170, '#d6281e']]); this.box(4, y - 17, 62, 34, '#05090d'); this.text(Math.round(ias), 60, y, 25, INK, 'right'); this.text('KT', 10, 12, 11, DIM, 'left'); this.box(4, H - 21, 62, 18, '#0e1620'); this.text(`SOL ${Math.round(s.gs)}`, 8, H - 12, 12, DIM, 'left');
    // altitude, and vertical speed at its right
    const ax = W - 176; this.tape(ax, 104, alt, 4.2, 100, 2, -1); if (Math.abs(ap.sel - alt) < 400) { const t = y - (ap.sel - alt) / 4.2; q.fillStyle = ACC; q.beginPath(); q.moveTo(ax, t - 9); q.lineTo(ax + 7, t); q.lineTo(ax, t + 9); q.fill(); }
    this.box(ax + 20, y - 17, 82, 34, '#05090d'); this.text(Math.round(alt / 10) * 10, ax + 96, y, 24, INK, 'right'); this.text('FT', ax + 98, 12, 11, DIM, 'right'); this.box(ax + 24, H - 21, 78, 18, '#0e1620'); this.text(`${Math.round(n.qnh)} hPa`, ax + 98, H - 12, 12, DIM, 'right');
    const vx = W - 66, vy = (v) => y - Math.sign(v) * Math.sqrt(Math.min(Math.abs(v), 2000) / 2000) * 82; this.box(vx, 0, 66, H); for (const v of [-2000, -1000, -500, 0, 500, 1000, 2000]) { this.line(vx + 4, vy(v), vx + 13, vy(v), DIM); if (v) this.text(Math.abs(v) / 1000, vx + 17, vy(v), 10, DIM, 'left'); }
    const vs = s.vs; this.line(vx + 12, vy(vs), vx + 30, y, ORA, 3); this.text(`${vs > 25 ? '+' : vs < -25 ? '−' : ''}${Math.abs(Math.round(vs / 50) * 50)}`, W - 4, y + (vs >= 0 ? 15 : -15), 13, INK, 'right'); this.text('VARIO', W - 4, 12, 10, DIM, 'right');
    // heading
    const L = 98, R = ax - 10, m = (L + R) / 2, hi = c.mag ?? 0, px = (d) => m + wrap180(d - hi) * 5.4; this.box(L, 0, R - L, 62); q.save(); q.beginPath(); q.rect(L + 4, 0, R - L - 8, 62); q.clip();
    for (let d = Math.ceil((hi - 52) / 5) * 5; d <= hi + 52; d += 5) { const big = d % 10 === 0, D = wrap360(d); this.line(px(d), 60, px(d), big ? 50 : 54, INK); if (d % 30 === 0) this.text({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[D] ?? D / 10, px(d), 41, 16); else if (big) this.text(D / 10, px(d), 42, 12, DIM); }
    const bx = clamp(px(n.bug), L + 10, R - 10); q.fillStyle = ACC; q.beginPath(); q.moveTo(bx - 8, 62); q.lineTo(bx + 8, 62); q.lineTo(bx + 8, 56); q.lineTo(bx, 61); q.lineTo(bx - 8, 56); q.fill(); const trk = wrap360(Math.atan2(s.ve, s.vn) / DEG - s.psi / DEG + hi); if (s.gs > 15) { q.fillStyle = MAG; q.beginPath(); q.moveTo(px(trk), 50); q.lineTo(px(trk) - 4, 57); q.lineTo(px(trk) + 4, 57); q.fill(); } q.restore();
    this.box(m - 30, 3, 60, 26, '#05090d'); this.text(three(hi) + '°', m + 2, 16, 20); this.line(m, 29, m, 36, INK, 2);
    // radio navigation
    this.box(L, 70, R - L, H - 70); const d = c.cdi(s), dme = rx.dme, src = n.gps ? 'GPS' : 'NAV 1'; if (!on) { this.text('Radios coupées', m, 130, 15, DIM); return; }
    const name = (v, f) => (v.s ? `${v.s.id}` : '---') + ` ${f.toFixed(2)}`, flag = (v) => (v.s?.type === 'ILS' ? (v.loc?.back ? 'ARR' : 'LOC') : ['', 'TO', 'FR'][v.to]), row = (i, l, t, u, col = INK) => { const Y = 84 + i * 19; this.text(l, L + 9, Y, 12, DIM, 'left'); this.text(t, L + 60, Y, 14, col, 'left'); this.text(u, L + 262, Y, 14, INK, 'right'); };
    const v1 = rx.nav1, v2 = rx.nav2, rad = (v, o) => (v.s ? (v.s.type === 'ILS' ? `${flag(v)}` : `${three(o)} ${flag(v)}`) : ''); row(0, 'NAV 1', name(v1, n.mhz), rad(v1, n.obs)); row(1, 'NAV 2', name(v2, n.mhz2), rad(v2, n.obs2));
    row(2, { 1: 'DME 1', 2: 'DME 2', H: 'DME H' }[n.dmeSrc], dme.nm == null ? '--.- NM' : `${dme.nm.toFixed(1)} NM`, dme.nm == null ? '' : `${Math.round(dme.kt)} kt`); row(3, 'ADF', `${rx.adf.s?.id ?? '---'} ${n.khz}`, rx.adf.ok ? `vers ${three((n.hi ?? hi) + rx.adf.rel)}` : '');
    const g = c.gps; row(4, 'PLAN', g ? g.name.slice(0, 14) : 'aucun', g ? `${g.nm.toFixed(1)} NM${g.min == null ? '' : ` ${Math.round(g.min)} min`}` : '', g ? MAG : DIM); if (rx.marker) { const k = { O: ['#2f8cff', 'O'], M: ['#ffb020', 'M'], I: ['#f4f4f0', 'I'] }[rx.marker]; this.box(L + 268, 76, 20, 18, k[0]); this.text(k[1], L + 278, 86, 13, '#06080c'); }
    // needles
    const cx = R - 128, cy = 127, S = 84, col = n.gps ? MAG : '#8fe0a0'; for (let i = -5; i <= 5; i++) { q.fillStyle = i ? DIM : INK; q.beginPath(); q.arc(cx + i * S / 5, cy, i ? 2 : 3.5, 0, 7); q.fill(); } this.text(src, cx - S, 84, 12, col, 'left'); this.text(n.gps ? (g ? `route ${three(g.mag)}°` : '') : v1.s?.type === 'ILS' ? v1.s.name.replace(/^(ILS \d+\w?).*/, '$1') : `OBS ${three(n.obs)}°`, cx + S, 84, 12, INK, 'right');
    if (d.valid) { const X = cx + clamp(d.dev / (d.full ?? 1), -1.08, 1.08) * S; this.line(X, 98, X, 156, col, 3); } else this.text('pas de signal', cx, 148, 12, ORA); this.text(n.gps ? `${(d.full ?? 1).toFixed(1).replace('.', ',')} NM pleine échelle` : d.valid ? { LOC: 'axe de piste', VOR: '10° pleine échelle' }[d.kind] : '', cx, 184, 11, DIM);
    const gx = R - 16; if (d.gs) { for (let i = -2; i <= 2; i++) { q.fillStyle = i ? DIM : INK; q.beginPath(); q.arc(gx, cy + i * 17, i ? 2 : 3.5, 0, 7); q.fill(); } const Y = cy - clamp(d.gsDev, -1.1, 1.1) * 34; q.fillStyle = col; q.beginPath(); q.moveTo(gx - 9, Y); q.lineTo(gx, Y - 6); q.lineTo(gx + 9, Y); q.lineTo(gx, Y + 6); q.fill(); this.text('GS', gx, 184, 11, DIM); }
  }
}
