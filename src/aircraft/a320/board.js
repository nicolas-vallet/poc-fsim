// A control panel of the A320: one painted canvas, whose keys stand out of it. Each key wears the piece of the painting
// that lies under it, so that a lit caption needs no texture of its own.
import * as THREE from 'three';
import { C, FONT } from './draw.js';
import { finish } from '../../cockpit/surfaces.js';
import { slab, join } from './cabin.js';

export const BLUE = '#6b767c', KEY = '#15171a', INK = '#e9ecee';
const LABEL = '"B612", "Helvetica Neue", Arial, "DejaVu Sans", sans-serif'; let dzus = null;
/** Head of a fastener: a shallow dome with its slot */
const fastener = () => (dzus ??= (() => { const g = new THREE.LatheGeometry([[0.0026, 0], [0.0026, 0.0004], [0.0021, 0.0009], [0.0011, 0.00115], [0, 0.0012]].map(([a, b]) => new THREE.Vector2(a, b)), 20).rotateX(Math.PI / 2); return g; })());
export class Board {
  /** w, h: metres; k: pixels for a metre; paint(board, ...values): draws it all, called again when a value changes */
  constructor(cockpit, w, h, k, paint, { color = BLUE, thick = 0.02, key = 'board' } = {}) {
    this.cockpit = cockpit; this.w = w; this.h = h; k = this.k = k * 1.65; this.screws = new Map(); this.paint = paint; this.color = color; const c = this.c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); this.q = c.getContext('2d'); this.keys = []; this.g = new THREE.Group();
    const t = this.tex = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; this.mat = cockpit.P.mat(t, { roughness: 0.66 }); this.mat.userData.dim = 0.2; finish(this.mat, { ambient: cockpit.ambient, size: 0.05, bump: 0.00008, wear: 0.35, key, glow: true });
this.face = new THREE.Mesh(slab(w, h, thick, { r: 0.0018, b: 0.0009, map: [0, 0, w, h] }), this.mat); this.face.castShadow = this.face.receiveShadow = true; this.g.add(this.face); this.last = null;
  }
  X(x) { return (x / this.w + 0.5) * this.c.width; } Y(y) { return (0.5 - y / this.h) * this.c.height; }
  /** A key standing out. Places in metres from the middle of the panel */
  key(x, y, w, h, name, ctl, d = 0.0045) {
    const geo = slab(w - 0.0006, h - 0.0006, d, { r: 0.0011, b: 0.0007, top: d, map: [x, y, this.w, this.h], dish: 0.0003 }), m = new THREE.Mesh(geo, this.mat); m.position.set(x, y, 0); m.castShadow = m.receiveShadow = true; this.g.add(m); if (ctl) this.cockpit.spot(m, name, ctl); return m;
  }
  /** Keys that only look the part, in one mesh: [[x, y, w, h]...] */
dummies(list, d = 0.004) { if (!list.length) return; const m = new THREE.Mesh(join(list.map(([x, y, w, h]) => slab(w - 0.0006, h - 0.0006, d, { r: 0.0011, b: 0.0007, top: d, map: [x, y, this.w, this.h], n: 2, dish: 0.0003 }).translate(x, y, 0))), this.mat); m.castShadow = m.receiveShadow = true; this.g.add(m); }
  set(...v) { const j = JSON.stringify(v); if (j === this.last) return; this.last = j; const q = this.q; q.setTransform(1, 0, 0, 1, 0, 0); q.fillStyle = this.color; q.fillRect(0, 0, this.c.width, this.c.height); this.frame(0, 0, this.w - 0.0008, this.h - 0.0008, 'rgba(10,14,17,.55)', 0.0012); this.frame(0, 0, this.w - 0.0034, this.h - 0.0034, 'rgba(255,255,255,.07)', 0.0005); const first = !this.screws.size; this.paint(this, ...v); this.tex.needsUpdate = true; if (first && this.screws.size) this.fasten(); }
  /** The quarter-turn fasteners, in relief */
  fasten() { const m = new THREE.InstancedMesh(fastener(), this.cockpit.studMat, this.screws.size), M = new THREE.Matrix4(), q = new THREE.Quaternion(), z = new THREE.Vector3(0, 0, 1), one = new THREE.Vector3(1, 1, 1); let i = 0; for (const [x, y] of this.screws.values()) m.setMatrixAt(i++, M.compose(new THREE.Vector3(x, y, this.lift ?? 0), q.setFromAxisAngle(z, x * 91 + y * 57), one)); m.receiveShadow = true; this.g.add(m); }
  rect(x, y, w, h, col, r = 0) { const q = this.q; q.fillStyle = col; q.beginPath(); q.roundRect(this.X(x - w / 2), this.Y(y + h / 2), w * this.k, h * this.k, r * this.k); q.fill(); }
  frame(x, y, w, h, col, t = 0.0004) { const q = this.q; q.strokeStyle = col; q.lineWidth = t * this.k; q.strokeRect(this.X(x - w / 2), this.Y(y + h / 2), w * this.k, h * this.k); }
  line(x, y, X, Y, col = INK, t = 0.0005) { const q = this.q; q.strokeStyle = col; q.lineWidth = t * this.k; q.beginPath(); q.moveTo(this.X(x), this.Y(y)); q.lineTo(this.X(X), this.Y(Y)); q.stroke(); }
  /** size: height of the letters in millimetres */
  text(s, x, y, size = 2.6, col = INK, al = 'center', room = 0, font = LABEL) { const q = this.q; let px = size * 1.38 * this.k / 1000 * (font === LABEL ? 1.3 : 1); q.fillStyle = col; q.textAlign = al; q.textBaseline = 'middle'; q.font = `600 ${px}px ${font}`; if (room) { const w = q.measureText(s).width; if (w > room * this.k) q.font = `600 ${px *= room * this.k / w}px ${font}`; } q.fillText(s, this.X(x), this.Y(y) + px * 0.03); }
  lcd(s, x, y, size, col, al = 'center') { this.text(s, x, y, size, col, al, 0, FONT); }
  screw(x, y) { const q = this.q, r = 0.0026 * this.k; this.screws.set(`${x},${y}`, [x, y]); q.fillStyle = 'rgba(0,0,0,.42)'; q.beginPath(); q.arc(this.X(x), this.Y(y), r * 1.16, 0, 7); q.fill(); }
  /** Painted key: caption above, and a lower half that lights up */
  cap(x, y, w, h, top, lit, col = '#35e05a', size = 2.2) {
    this.rect(x, y, w + 0.0014, h + 0.0014, '#07090a', 0.0016); this.rect(x, y, w, h, KEY, 0.0012); this.frame(x, y, w * 0.9, h * 0.88, 'rgba(150,160,168,.13)', 0.0003); const two = lit !== undefined, room = w * 0.84; if (top) this.text(top, x, two ? y + h * 0.2 : y, size * 1.12, INK, 'center', room);
    if (lit === true || lit === false) for (const k of [-1, 0, 1]) this.rect(x, y - h * 0.17 + k * h * 0.11, w * 0.62, h * 0.055, lit ? col : '#262b2e', 0.0002); else if (lit) this.text(lit, x, y - h * 0.22, size * 1.12, col, 'center', room);
  }
}
export { C };
