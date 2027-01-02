// The GPS in the radio stack: screen, keys that light up with the panel, two pairs of knobs. It also holds COM 1 and NAV 1.
import * as THREE from 'three';
import * as D from './dials.js';
import { GpsFace } from './gps-face.js';
import { RANGES } from '../nav/gps.js';

export const SIZE = [0.158, 0.116];
const W = 0.1016, H = 0.0762, DY = 0.0135, KEYS = {
  C: ['C⇆', 'COM, permuter active et attente'], V: ['V⇆', 'VLOC (NAV 1), permuter active et attente'], IN: ['▲', 'carte : agrandir'], OUT: ['▼', 'carte : réduire'], DTO: ['D▸', 'route directe vers un point'], MENU: ['MENU', 'carte : nord ou route en haut ; plan de vol : inverser'], CLR: ['CLR', 'annuler, effacer ; carte : alléger'], ENT: ['ENT', 'valider'],
  CDI: ['CDI', 'aiguille de NAV 1 et pilote automatique : GPS ou radio'], OBS: ['OBS', 'route choisie à la main avec le bouton OBS de NAV 1, sans passer au point suivant'], MSG: ['MSG', 'messages'], FPL: ['FPL', 'plan de vol'], VNAV: ['VNAV', 'calcul de descente'], PROC: ['PROC', 'finale vers une piste, avec plan de descente'],
};
/** Puts the box at (x, y) on the panel; returns what to call at each frame: (seconds, brightness of the display, is the cockpit in view) */
export function gpsUnit(ck, P, g, x, y, who) {
  const gps = ck.unit, n = ck.nav, add = (geo, m, X, Y, Z) => { const o = new THREE.Mesh(geo, m); o.position.set(x + X, y + Y, Z); o.castShadow = o.receiveShadow = true; g.add(o); return o; }, hull = ck.plastic(0x1a1b1c, 0.6); add(new THREE.BoxGeometry(SIZE[0], SIZE[1] - 0.001, 0.012), hull, 0, 0, 0.002); add(new THREE.BoxGeometry(W + 0.006, H + 0.006, 0.001), ck.plastic(0x060606, 0.35), 0, DY, 0.0082);
  const face = new GpsFace(gps), scr = D.screen(P, W, H, 800, (q) => face.draw(q)); scr.position.set(x, y + DY, 0.0089); g.add(scr); ck.indoor(scr.userData.mat); const gl = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.003, H + 0.003), P.glassMat); gl.position.set(x, y + DY, 0.0093); gl.renderOrder = 10; g.add(gl);
  ck.spot(scr, 'GPS', { wheel: (d, big) => gps.turn(d, big), click: () => gps.flip(-1), text: () => (!gps.on ? 'en attente' : gps.win || gps.page === 3 ? 'molette : choisir. Clic : page suivante' : `carte ${RANGES[gps.range]} NM. Molette : échelle. Clic : page suivante`) });
  const cap = ck.plastic(0x2b2a28, 0.5), down = [], key = (k, X, Y, w = 0.0152, h = 0.0092) => {
    const o = new THREE.Group(), [t, help] = KEYS[k]; o.position.set(x + X, y + Y, 0.008); const c = document.createElement('canvas'); c.width = 192; c.height = Math.round(192 * h / w); const q = c.getContext('2d'); q.fillStyle = '#232220'; q.fillRect(0, 0, 192, c.height); q.fillStyle = D.INK; q.textAlign = 'center'; q.textBaseline = 'middle'; q.font = `700 ${t.length > 3 ? 62 : 76}px ${D.FONT}`; q.fillText(t, 96, c.height * 0.54); const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8;
    const m = P.mat(tx); ck.indoor(m); const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.006), cap), f = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.94, h * 0.92), m); f.position.z = 0.0032; b.castShadow = true; o.add(b, f); g.add(o); ck.spot(o, `GPS, ${{ IN: 'RNG ▲', OUT: 'RNG ▼', DTO: 'Direct-To' }[k] ?? t}`, { click: () => { gps.press(k); down.push([o, 0.12]); }, text: () => help });
  };
  const R = 0.0652; key('C', -R, 0.0475); key('V', -R, 0.0125); key('IN', R, 0.0475); key('OUT', R, 0.0375); key('DTO', R, 0.0235); key('MENU', R, 0.0115); key('CLR', R, -0.0005); key('ENT', R, -0.0125); ['CDI', 'OBS', 'MSG', 'FPL', 'VNAV', 'PROC'].forEach((k, i) => key(k, -0.0415 + i * 0.0166, -0.0355));
  // volume of each radio: the lower one also lets the identifier of NAV 1 be heard
  const knob = (X, Y, r, z, col, h, name, ctl) => { const o = new THREE.Group(); o.position.set(x + X, y + Y, z); P.knob(o, 0, 0, r, col, h); g.add(o); ck.spot(o, name, ctl); };
  knob(-R, 0.0305, 0.0058, 0.006, 0x1c1c1c, 0.012, 'COM, volume', { text: () => '(radio muette dans cette version)' }); knob(-R, -0.0045, 0.0058, 0.006, 0x1c1c1c, 0.012, 'NAV 1, indicatif morse', { click: () => { n.listen.nav1 = !n.listen.nav1; }, text: () => (n.listen.nav1 ? 'écouté, clic : couper' : 'coupé, clic : écouter') });
  const freq = () => (gps.knob === 'COM' ? `COM, attente ${n.comS.toFixed(3)}` : `NAV 1, attente ${n.sby.toFixed(2)}${who(n.sby)}`) + '. Clic : COM ou VLOC', left = (big) => ({ wheel: (d, b) => gps.tune(d, big || b), click: () => gps.swapKnob(), text: freq });
  knob(-0.0645, -0.0395, 0.0105, 0.006, 0x1c1c1c, 0.011, 'Fréquence, MHz', left(true)); knob(-0.0645, -0.0395, 0.0066, 0.0165, 0x242424, 0.010, 'Fréquence, kHz', left(false));
  knob(0.0645, -0.0395, 0.0105, 0.006, 0x1c1c1c, 0.011, 'GPS, grand bouton', { wheel: (d) => (gps.win ? gps.turn(d, true) : gps.flip(-d)), click: () => gps.flip(-1), text: () => (gps.win ? 'molette : avancer vite' : 'molette : changer de page') }); knob(0.0645, -0.0395, 0.0066, 0.0165, 0x242424, 0.010, 'GPS, petit bouton', { wheel: (d, b) => gps.turn(d, b), click: () => gps.press('ENT'), text: () => (gps.win || gps.page === 3 ? 'molette : choisir. Clic : valider' : 'molette : échelle de la carte') });
  let t = 0, k = 0, seen = -1; return (dt, bright, near) => {
    for (const d of [...down]) { d[1] -= dt; d[0].position.z = d[1] > 0 ? 0.0055 : 0.008; if (d[1] <= 0) down.splice(down.indexOf(d), 1); } scr.userData.mat.emissiveIntensity = bright * 0.9; t += dt; if (!near || t < 0.2 && seen === gps.version) return; t = 0; seen = gps.version; scr.userData.set(++k);      // five pictures a second, and one at each key
  };
}
