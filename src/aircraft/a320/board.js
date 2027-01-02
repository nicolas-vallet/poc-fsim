// A control panel of the A320: one painted canvas, whose keys stand out of it. Each key wears the piece of the painting
// that lies under it, so that a lit caption needs no texture of its own.
import * as THREE from 'three';
import { C, FONT } from './draw.js';
import { finish } from '../../cockpit/surfaces.js';

export const BLUE = '#66757f', KEY = '#15171a', INK = '#e9ecee';
export class Board {
  /** w, h: metres; k: pixels for a metre; paint(board, ...values): draws it all, called again when a value changes */
  constructor(cockpit, w, h, k, paint, { color = BLUE, thick = 0.02, key = 'board' } = {}) {
    this.cockpit = cockpit; this.w = w; this.h = h; this.k = k; this.paint = paint; this.color = color; const c = this.c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); this.q = c.getContext('2d'); this.keys = []; this.g = new THREE.Group();
    const t = this.tex = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; this.mat = cockpit.P.mat(t, { roughness: 0.66 }); this.mat.userData.dim = 0.2; finish(this.mat, { ambient: cockpit.ambient, size: 0.05, bump: 0.00008, wear: 0.35, key, glow: true });
    this.face = new THREE.Mesh(new THREE.BoxGeometry(w, h, thick).translate(0, 0, -thick / 2), [1, 1, 1, 1, 0, 1].map((e) => (e ? (cockpit.edge ??= cockpit.plastic(0x4a555d, 0.8)) : this.mat))); this.face.castShadow = this.face.receiveShadow = true; this.g.add(this.face); this.last = null;
  }
  X(x) { return (x / this.w + 0.5) * this.c.width; } Y(y) { return (0.5 - y / this.h) * this.c.height; }
  /** A key standing out. Places in metres from the middle of the panel */
  key(x, y, w, h, name, ctl, d = 0.0045) {
    const geo = new THREE.BoxGeometry(w, h, d).translate(0, 0, d / 2), uv = geo.attributes.uv, p = geo.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + p.getX(i) * 0.96) / this.w + 0.5, (y + p.getY(i) * 0.96) / this.h + 0.5); const m = new THREE.Mesh(geo, this.mat); m.position.set(x, y, 0); m.castShadow = m.receiveShadow = true; this.g.add(m); if (ctl) this.cockpit.spot(m, name, ctl); return m;
  }
  /** Keys that only look the part, in one mesh: [[x, y, w, h]...] */
  dummies(list, d = 0.004) { if (!list.length) return; const pos = [], uvs = [], nor = [], idx = []; for (const [x, y, w, h] of list) { const b = new THREE.BoxGeometry(w, h, d).translate(x, y, d / 2), o = pos.length / 3, p = b.attributes.position; pos.push(...p.array); nor.push(...b.attributes.normal.array); for (let i = 0; i < p.count; i++) uvs.push((x + (p.getX(i) - x) * 0.96) / this.w + 0.5, (y + (p.getY(i) - y) * 0.96) / this.h + 0.5); idx.push(...Array.from(b.index.array, (i) => i + o)); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); const m = new THREE.Mesh(g, this.mat); m.castShadow = m.receiveShadow = true; this.g.add(m); }
  set(...v) { const j = JSON.stringify(v); if (j === this.last) return; this.last = j; const q = this.q; q.setTransform(1, 0, 0, 1, 0, 0); q.fillStyle = this.color; q.fillRect(0, 0, this.c.width, this.c.height); this.paint(this, ...v); this.tex.needsUpdate = true; }
  rect(x, y, w, h, col, r = 0) { const q = this.q; q.fillStyle = col; q.beginPath(); q.roundRect(this.X(x - w / 2), this.Y(y + h / 2), w * this.k, h * this.k, r * this.k); q.fill(); }
  frame(x, y, w, h, col, t = 0.0004) { const q = this.q; q.strokeStyle = col; q.lineWidth = t * this.k; q.strokeRect(this.X(x - w / 2), this.Y(y + h / 2), w * this.k, h * this.k); }
  line(x, y, X, Y, col = INK, t = 0.0005) { const q = this.q; q.strokeStyle = col; q.lineWidth = t * this.k; q.beginPath(); q.moveTo(this.X(x), this.Y(y)); q.lineTo(this.X(X), this.Y(Y)); q.stroke(); }
  /** size: height of the letters in millimetres */
  text(s, x, y, size = 2.6, col = INK, al = 'center', font = '"B612", "DejaVu Sans", sans-serif', weight = 400) { const q = this.q; q.fillStyle = col; q.textAlign = al; q.textBaseline = 'middle'; q.font = `${weight} ${size * 1.38 * this.k / 1000}px ${font}`; q.fillText(s, this.X(x), this.Y(y)); }
  lcd(s, x, y, size, col, al = 'center') { this.text(s, x, y, size, col, al, FONT); }
  screw(x, y) { const q = this.q, r = 0.0021 * this.k; q.fillStyle = 'rgba(0,0,0,.35)'; q.beginPath(); q.arc(this.X(x), this.Y(y) + 1.5, r * 1.15, 0, 7); q.fill(); q.fillStyle = '#8d979d'; q.beginPath(); q.arc(this.X(x), this.Y(y), r, 0, 7); q.fill(); q.strokeStyle = '#3b4348'; q.lineWidth = r * 0.3; const a = x * 91 + y * 57; for (const d of [0, 1.571]) { q.beginPath(); q.moveTo(this.X(x) - Math.cos(a + d) * r * 0.6, this.Y(y) - Math.sin(a + d) * r * 0.6); q.lineTo(this.X(x) + Math.cos(a + d) * r * 0.6, this.Y(y) + Math.sin(a + d) * r * 0.6); q.stroke(); } }
  /** Painted key: caption above, and a lower half that lights up */
  cap(x, y, w, h, top, lit, col = '#35e05a', size = 2.2) { this.rect(x, y, w, h, KEY, 0.001); this.frame(x, y, w * 0.96, h * 0.96, '#3a3e42'); if (top) this.text(top, x, lit === undefined ? y : y + h * 0.2, size); if (lit !== undefined) { if (lit === true || lit === false) for (const k of [-1, 0, 1]) this.rect(x, y - h * 0.16 + k * h * 0.11, w * 0.62, h * 0.05, lit ? col : '#24282b'); else if (lit) this.text(lit, x, y - h * 0.22, size, col); } }
}
export { C };
