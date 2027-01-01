// The KAP 140 in the radio stack: a display, seven mode keys, the altitude knob. The keys light up with the cabin lamps.
import * as THREE from 'three';
import * as D from './dials.js';

const KEYS = { AP: 'engager, débrayer', HDG: 'suivre le repère de cap', NAV: 'suivre l’aiguille de NAV 1 ou le plan de vol', APR: 'approche : axe, puis plan de descente', REV: 'localizer par l’arrière', ALT: 'tenir l’altitude, ou revenir à la vitesse verticale', ARM: 'armer la capture de l’altitude choisie', BARO: 'calage altimétrique, puis molette sur le bouton rond', UP: 'vitesse verticale +100 ft/min, ou altitude +20 ft', DN: 'vitesse verticale −100 ft/min, ou altitude −20 ft' };
export { KEYS };

/** Draws the face on a canvas of W x H, for the panel and for the window over the picture */
export function drawFace(q, W, H, f, col = '#ff8a2a') {
  const t = (s, x, y, size, al = 'left', c = col) => { q.fillStyle = c; q.font = `${size * H}px "B612 Mono", "DejaVu Sans Mono", monospace`; q.textAlign = al; q.textBaseline = 'middle'; q.fillText(s, x * W, y * H); };
  t(f.top[0], 0.02, 0.34, 0.46); t(f.top[1], 0.23, 0.34, 0.46); t(f.low[0], 0.02, 0.80, 0.22); t(f.low[1], 0.23, 0.80, 0.22); if (f.ap) t('AP', 0.43, 0.34, 0.27);
  if (f.pt) t('PT' + (f.pt > 0 ? '▲' : '▼'), 0.45, 0.80, 0.25); if (f.alert) t('ALERT', 0.70, 0.80, 0.25, 'center'); t(f.num, 0.90, 0.36, 0.48, 'right'); t(f.unit, 0.995, 0.80, 0.22, 'right');
}
/** Puts the box at (x, y) on the panel; returns what to call at each frame: (dt, brightness of the display) */
export function kap140(ck, P, g, x, y) {
  const ap = ck.ap, box = new THREE.Mesh(new THREE.BoxGeometry(0.158, 0.056, 0.012), ck.plastic(0x141414, 0.55)); box.position.set(x, y, 0.002); box.castShadow = true; g.add(box);
  const scr = D.screen(P, 0.108, 0.0235, 720, (q, W, H, j) => drawFace(q, W, H, JSON.parse(j))); scr.position.set(x - 0.0215, y + 0.0135, 0.0085); g.add(scr); ck.indoor(scr.userData.mat); const gl = new THREE.Mesh(new THREE.PlaneGeometry(0.111, 0.0265), P.glassMat); gl.position.set(x - 0.0215, y + 0.0135, 0.0089); gl.renderOrder = 10; g.add(gl);
  const cap = ck.plastic(0x23211f, 0.5), down = [], key = (k, dx, dy, w = 0.0152, h = 0.0098) => {
    const o = new THREE.Group(); o.position.set(x + dx, y + dy, 0.008); const c = document.createElement('canvas'); c.width = 192; c.height = Math.round(192 * h / w); const q = c.getContext('2d'); q.fillStyle = '#1d1c1a'; q.fillRect(0, 0, 192, c.height); q.fillStyle = D.INK; q.textAlign = 'center'; q.textBaseline = 'middle'; q.font = `700 ${k.length > 3 ? 62 : 74}px ${D.FONT}`; q.fillText({ UP: '▲', DN: '▼' }[k] ?? k, 96, c.height * 0.54); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.006), cap), m = P.mat(t); ck.indoor(m); const f = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.94, h * 0.92), m); f.position.z = 0.0032; b.castShadow = true; o.add(b, f); g.add(o);
    ck.spot(o, `Pilote automatique, ${k}`, { click: () => { ap.press(k, ck.state ?? {}); down.push([o, 0.12]); }, text: () => KEYS[k] + (k === 'AP' ? ' (Z)' : '') });
  };
  ['AP', 'HDG', 'NAV', 'APR', 'REV', 'ALT'].forEach((k, i) => key(k, -0.0695 + i * 0.0172, -0.0155)); key('ARM', 0.0385, -0.0155); key('BARO', 0.0665, -0.0195, 0.0165, 0.0085); key('UP', 0.0425, 0.0195, 0.0115, 0.0085); key('DN', 0.0425, 0.0085, 0.0115, 0.0085);
  const k = new THREE.Group(); k.position.set(x + 0.0655, y + 0.0085, 0.006); g.add(k); P.knob(k, 0, 0, 0.0098, 0x1c1c1c, 0.015);
  ck.spot(k, 'Altitude choisie', { wheel: (d, big) => ap.turn(d, big), text: () => (ap.view === 'baro' ? `calage ${Math.round(ap.baro)} hPa` : `${ap.sel} ft. Molette : 100 ft (Maj : 1000 ft)`) });
  return (dt, bright) => { scr.userData.set(JSON.stringify(ap.face())); scr.userData.mat.emissiveIntensity = bright; for (const d of [...down]) { d[1] -= dt; d[0].position.z = d[1] > 0 ? 0.0055 : 0.008; if (d[1] <= 0) down.splice(down.indexOf(d), 1); } };
}
