// Pens of the A320's screens. Shapes, places, sizes and colours follow the displays of FlyByWire Simulations' A32NX
// (fbw-a32nx/src/systems/instruments and fbw-common, commit c395c8c), copyright FlyByWire Simulations, GPL-3.0.
export const C = { white: '#ffffff', grey: '#787878', dark: '#45454f', amber: '#e68000', cyan: '#00ffff', green: '#00ff00', magenta: '#ff94ff', red: '#ff0000', yellow: '#ffff00', back: '#040405', tape: '#45494d', sky: '#1f7fe0', earth: '#7c3f16' };
export const FONT = 'Ecam';
const paths = new Map();
export const P = (d) => { let p = paths.get(d); if (!p) paths.set(d, p = new Path2D(d)); return p; };
/** A canvas with its own units: size in pixels, units across */
export class Screen {
  constructor(px, units) { this.c = document.createElement('canvas'); this.c.width = this.c.height = px; this.q = this.c.getContext('2d', { alpha: false }); this.k = px / units; this.units = units; }
  begin(back = C.back) { const q = this.q; q.setTransform(this.k, 0, 0, this.k, 0, 0); q.fillStyle = back; q.fillRect(0, 0, this.units, this.units); q.lineCap = 'butt'; q.lineJoin = 'miter'; q.globalAlpha = 1; q.setLineDash([]); }
  /** Text on its baseline. al: left, center, right */
  text(s, x, y, size, col = C.white, al = 'center') { const q = this.q; q.font = `${size}px ${FONT}`; q.fillStyle = col; q.textAlign = al; q.textBaseline = 'alphabetic'; q.fillText(s, x, y); }
  stroke(d, col, w) { const q = this.q; q.strokeStyle = col; q.lineWidth = w; q.stroke(typeof d === 'string' ? P(d) : d); }
  fill(d, col) { const q = this.q; q.fillStyle = col; q.fill(typeof d === 'string' ? P(d) : d); }
  /** Stroke with a dark edge, to stand out on the sky */
  edged(d, col, w, e = 2.1) { this.stroke(d, '#000', w * e); this.stroke(d, col, w); }
  line(x, y, X, Y, col, w) { const q = this.q; q.strokeStyle = col; q.lineWidth = w; q.beginPath(); q.moveTo(x, y); q.lineTo(X, Y); q.stroke(); }
  rect(x, y, w, h, col) { this.q.fillStyle = col; this.q.fillRect(x, y, w, h); }
  box(x, y, w, h, col, t) { const q = this.q; q.strokeStyle = col; q.lineWidth = t; q.strokeRect(x, y, w, h); }
  circle(x, y, r, col, w) { const q = this.q; q.beginPath(); q.arc(x, y, r, 0, 6.2832); if (w) { q.strokeStyle = col; q.lineWidth = w; q.stroke(); } else { q.fillStyle = col; q.fill(); } }
  at(x, y, f, turn = 0) { const q = this.q; q.save(); q.translate(x, y); if (turn) q.rotate(turn * Math.PI / 180); f(); q.restore(); }
}
