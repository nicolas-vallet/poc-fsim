// The cabin of the Cessna 172S: panel, dials, radios, yoke, levers, and what the mouse can move.
import * as THREE from 'three';
import * as D from './dials.js';
import { Airframe } from './airframe.js';
import { U, WORLD } from '../world/atmosphere.js';
import { clamp, lerp, smooth, DEG, FT, NM, toX, toZ, toLat, toLon, wrap180, wrap360, variation } from '../geo.js';

export const CG = new THREE.Vector3(0, 0.95, 1.10);      // the flight model gives the position of this point
export const EYE = new THREE.Vector3(-0.28, 1.265, 1.0);
const PZ = 0.34, X0 = -0.28;

const fabric = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), d = g.createImageData(128, 128); for (let i = 0; i < 128 * 128; i++) { const v = 110 + Math.random() * 70; d.data.set([v, v, v, 255], i * 4); } g.putImageData(d, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; })();

export class Cockpit {
  constructor(view, navaids) {
    this.view = view; this.navaids = navaids; this.ambient = { value: 0.4 };
    const root = this.root = new THREE.Group(), body = this.body = new THREE.Group(); body.position.copy(CG).negate(); root.add(body); view.near.add(root);
    this.frame = new Airframe(this.ambient); body.add(this.frame.group); this.cabin = new THREE.Group(); body.add(this.cabin); this.spots = [];
    this.nav = { mhz: 116.7, obs: 20, mhz2: 112.9, obs2: 0, com: 128.85, bug: 20, qnh: 1013.25, drift: 0, hi: 20 };
    this.sw = { master: true, avionics: true, pump: false, bcn: true, land: false, taxi: false, nav: false, strobe: false, pitot: false };
    this.lights(); this.panel(); this.levers(); this.furniture();
    this.ray = new THREE.Raycaster(); this.sens = { kias: 0 };
  }
  // materials of the cabin see only part of the sky
  indoor(m) { const a = this.ambient; m.onBeforeCompile = (s) => { s.uniforms.uIn = a; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uIn;').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse*=uIn; reflectedLight.indirectSpecular*=uIn*.6;'); }; m.customProgramCacheKey = () => 'indoor'; return m; }
  plastic(col, rough = 0.8) { const m = new THREE.MeshStandardMaterial({ color: col, roughness: rough, bumpMap: fabric, bumpScale: 0.25 }); return this.indoor(m); }
  lights() {
    const s = this.sun = new THREE.DirectionalLight(0xffffff, 1); s.castShadow = true; s.shadow.mapSize.set(2048, 2048); s.shadow.bias = -0.0006; s.shadow.normalBias = 0.004; s.shadow.radius = 2; this.view.near.add(s, s.target);
    const m = this.mapLight = new THREE.PointLight(0xffb070, 0, 2.5, 2); m.position.set(-0.05, 1.5, 0.95); this.body.add(m);
    // reflections and sky light, from the same sky as outside
    this.pmrem = new THREE.PMREMGenerator(this.view.r); this.envScene = new THREE.Scene();
    this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), new THREE.ShaderMaterial({ uniforms: U, side: THREE.BackSide, toneMapped: false, vertexShader: 'varying vec3 vRel;void main(){vRel=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: WORLD + 'varying vec3 vRel;void main(){vec3 d=normalize(vRel);vec3 g=uAmbG*.3183;gl_FragColor=vec4(mix(g,min(skyAt(d),vec3(40.))*mix(1.,.8,uCloud.x)+uAmb*.1*uCloud.x,smoothstep(-.06,.0,d.y)),1.);}' })));
    this.envT = 99;
  }
  panel() {
    const P = this.P = new D.Panel(), S = 0.0955, r = 0.0385, y1 = 0.985, y2 = y1 - S, y3 = y2 - S, g = P.group; g.position.z = PZ; this.cabin.add(g);
    this.i = {
      asi: D.airspeed(P, X0 - S, y1, r), ai: D.attitude(P, X0, y1, r), alt: D.altimeter(P, X0 + S, y1, r),
      tc: D.turn(P, X0 - S, y2, r), hi: D.heading(P, X0, y2, r), vsi: D.vertical(P, X0 + S, y2, r),
      vor1: D.vor(P, X0 + 2 * S + 0.006, y1, r), vor2: D.vor(P, X0 + 2 * S + 0.006, y2, r), tach: D.tach(P, X0 + S, y3, r),
      fuel: D.twin(P, X0 - 1.98 * S, y1 + 0.016, 0.0255, 'FUEL GAL', ['L', 0, 26, 0, 0, 0, [[0, 'E'], [13, '13'], [26, 'F']]], ['R', 0, 26, 0, 0, 0, [[0, 'E'], [13, '13'], [26, 'F']]]),
      oil: D.twin(P, X0 - 1.98 * S, y1 - 0.052, 0.0255, 'OIL', ['°F', 75, 250, 100, 245, 245, [[100, '100'], [245, '245']]], ['PSI', 0, 115, 50, 90, [20, 115], [[20, ''], [60, '60'], [115, '']]]),
      egt: D.twin(P, X0 - 1.98 * S, y1 - 0.120, 0.0255, 'EGT  FLOW', ['°F', 1000, 1600, 0, 0, null, [[1000, ''], [1300, '13'], [1600, '16']]], ['GPH', 0, 20, 0, 12, null, [[0, '0'], [10, '10'], [20, '20']]]),
      vac: D.twin(P, X0 - 1.98 * S, y1 - 0.188, 0.0255, 'VAC  AMP', ['IN HG', 3, 7, 4.5, 5.5, null, [[3, '3'], [5, '5'], [7, '7']]], ['', -60, 60, 0, 0, null, [[-60, '−'], [0, '0'], [60, '+']]]),
    };
    // the panel sheet, pierced for every dial
    const sh = new THREE.Shape(); const w = 0.515, top = 1.05, bot = 0.60; sh.moveTo(-w, bot); sh.lineTo(w, bot); sh.lineTo(w, top - 0.05); sh.quadraticCurveTo(w, top, w - 0.07, top + 0.004); sh.quadraticCurveTo(0, top + 0.022, -w + 0.07, top + 0.004); sh.quadraticCurveTo(-w, top, -w, top - 0.05); sh.closePath();
    for (const k of Object.values(this.i)) { const q = k.g ?? k; const h = new THREE.Path(); h.absarc(q.position.x, q.position.y, q.userData.r * 1.02, 0, 6.2832, true); sh.holes.push(h); }
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: false, curveSegments: 40 }); geo.translate(0, 0, -0.012);
    const c = document.createElement('canvas'), W = 2048, H = 1024; c.width = W; c.height = H; const q = c.getContext('2d'), px = (x) => (x + 0.55) / 1.1 * W, py = (y) => (1 - (y - 0.55) / 0.55) * H; q.fillStyle = '#4d4a45'; q.fillRect(0, 0, W, H);
    for (let i = 0; i < 26000; i++) { q.fillStyle = `rgba(${i & 1 ? '255,250,240' : '0,0,0'},${0.02 + Math.random() * 0.035})`; q.fillRect(Math.random() * W, Math.random() * H, 2, 2); }
    const label = (s, x, y, size = 13, col = '#e6e1d2') => { q.fillStyle = col; q.font = `${size}px ${D.FONT}`; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillText(s, px(x), py(y)); }; this.label = label;
    label('LV-FSM', 0.33, 1.022, 24); label('MANEUVER SPEED 105 KIAS AT 2550 LB', 0.33, 0.70, 13); label('FLAPS  10°  110 KIAS    20°–30°  85 KIAS', 0.33, 0.684, 13); label('NO SMOKING', 0.33, 0.668, 12);
    this.labels = { c, q }; const t = this.panelTex = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.repeat.set(1 / 1.1, 1 / 0.55); t.offset.set(0.5, -1);
    const m = P.mat(t, { roughness: 0.82 }); m.userData.dim = 0.16; this.indoor(m); this.sheet = new THREE.Mesh(geo, m); this.sheet.castShadow = this.sheet.receiveShadow = true; g.add(this.sheet);
    for (const l of P.lit) this.indoor(l);
    this.radios(P, g); this.switches(P, g); t.needsUpdate = true;
    const spot = (o, name, ctl) => this.spot(o, name, ctl), n = this.nav, turnKnob = (i, name, f) => spot(i, name, f);
    turnKnob(this.i.alt.g, 'Altimètre, calage', { wheel: (d) => { n.qnh = clamp(n.qnh + d, 940, 1060); }, text: () => `${Math.round(n.qnh)} hPa`, click: () => { n.qnh = Math.round(this.env?.qnh ?? 1013); } });
    turnKnob(this.i.hi.g, 'Conservateur de cap, repère', { wheel: (d) => { n.bug = wrap360(n.bug + d); }, text: () => `repère ${String(Math.round(n.bug) || 360).padStart(3, '0')}°, clic : recaler sur le compas`, click: () => { n.drift = 0; } });
    turnKnob(this.i.vor1.g, 'VOR 1, radial', { wheel: (d) => { n.obs = wrap360(n.obs + d); }, text: () => `${String(Math.round(n.obs) || 360).padStart(3, '0')}°` }); turnKnob(this.i.vor2.g, 'VOR 2, radial', { wheel: (d) => { n.obs2 = wrap360(n.obs2 + d); }, text: () => `${String(Math.round(n.obs2) || 360).padStart(3, '0')}°` });
  }
  radios(P, g) {
    const x = 0.055, w = 0.158, black = this.plastic(0x141414, 0.55), face = (y, h) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h - 0.002, 0.012), black); b.position.set(x, y, 0.002); b.castShadow = true; g.add(b); };
    const seg = (q, W, H, items) => { q.textBaseline = 'middle'; for (const [s, X, size, col, al] of items) { q.textAlign = al ?? 'left'; q.fillStyle = col ?? '#ff8a2a'; q.font = `${size}px "B612 Mono", "DejaVu Sans Mono", monospace`; q.fillText(s, X * W, H * 0.54); } };
    const scr = (y, w2, h2, px, draw, dx = -0.018) => { const s = D.screen(P, w2, h2, px, draw); s.position.set(x + dx, y, 0.0085); g.add(s); this.indoor(s.userData.mat); return s; };
    face(1.012, 0.030); this.label('MKR', x - 0.062, 1.012, 12);
    const rows = [['com', 0.975], ['nav', 0.932]]; this.scr = {};
    face(0.9535, 0.083); this.scr.com = scr(0.972, 0.112, 0.022, 448, (q, W, H, f) => seg(q, W, H, [['COM', 0.02, 24, '#9a8f7a'], [f.toFixed(2), 0.24, 62], ['COMM', 0.99, 22, '#9a8f7a', 'right']]));
    this.scr.nav = scr(0.934, 0.112, 0.022, 448, (q, W, H, f, id) => seg(q, W, H, [['NAV', 0.02, 24, '#9a8f7a'], [f.toFixed(2), 0.24, 62], [id, 0.99, 44, '#ff8a2a', 'right']])); face(0.866, 0.083); this.scr.nav2 = scr(0.885, 0.112, 0.022, 448, (q, W, H, f, id) => seg(q, W, H, [['NAV2', 0.02, 24, '#9a8f7a'], [f.toFixed(2), 0.24, 62], [id, 0.99, 44, '#ff8a2a', 'right']]));
    this.scr.dme = scr(0.847, 0.112, 0.022, 448, (q, W, H, d, k, m) => seg(q, W, H, [['DME', 0.02, 24, '#9a8f7a'], [d, 0.44, 56, '#ff8a2a', 'right'], ['NM', 0.46, 20, '#9a8f7a'], [k, 0.72, 42, '#ff8a2a', 'right'], ['KT', 0.735, 20, '#9a8f7a'], [m, 0.95, 42, '#ff8a2a', 'right'], ["'", 0.96, 30, '#9a8f7a']]));
    face(0.795, 0.045); this.scr.xpdr = scr(0.795, 0.112, 0.022, 448, (q, W, H, a) => seg(q, W, H, [['FL', 0.02, 24, '#9a8f7a'], [a, 0.1, 52], ['ALT', 0.47, 24, '#9a8f7a'], ['7000', 0.98, 60, '#ff8a2a', 'right']])); face(0.743, 0.045);
    this.scr.clock = D.screen(P, 0.040, 0.030, 256, (q, W, H, a, b) => { q.fillStyle = '#9aa58c'; q.fillRect(0, 0, W, H); q.fillStyle = '#14160f'; q.textAlign = 'center'; q.textBaseline = 'middle'; q.font = '76px "B612 Mono", monospace'; q.fillText(b, W / 2, H * 0.68); q.font = '50px "B612 Mono", monospace'; q.fillText(a, W / 2, H * 0.25); }); this.scr.clock.position.set(X0 - 1.98 * 0.0955, 0.735, 0.003); this.indoor(this.scr.clock.userData.mat); g.add(this.scr.clock);
    const n = this.nav, tune = (k) => ({ wheel: (d, big) => { n[k] = Math.round((clamp(n[k] + d * (big ? 1 : 0.05), 108, 117.95)) * 100) / 100; }, text: () => `${n[k].toFixed(2)} MHz ${this.find(n[k])?.name ?? ''} (Maj : MHz)` }); this.spot(this.scr.nav, 'NAV 1', tune('mhz')); this.spot(this.scr.nav2, 'NAV 2', tune('mhz2')); this.spot(this.scr.com, 'COM 1', { text: () => `${n.com.toFixed(2)} MHz, tour de Salta (radio muette dans cette version)` }); this.spot(this.scr.dme, 'DME', { text: () => 'distance oblique de NAV 1' });
    for (const y of [0.972, 0.934, 0.885, 0.847, 0.795]) { const o = new THREE.Group(); o.position.set(x + 0.060, y, 0.006); g.add(o); P.knob(o, 0, 0, 0.0075, 0x1c1c1c, 0.012); }
  }
  switches(P, g) {
    const y = 0.665, list = [['master', 'MASTER', 'Batterie et alternateur', 0xb02418], ['pump', 'FUEL PUMP', 'Pompe à carburant'], ['bcn', 'BCN', 'Feu anticollision'], ['land', 'LAND', 'Phare d’atterrissage'], ['taxi', 'TAXI', 'Phare de roulage'], ['nav', 'NAV', 'Feux de navigation'], ['strobe', 'STROBE', 'Feux à éclats'], ['pitot', 'PITOT', 'Réchauffage Pitot'], ['avionics', 'AVIONICS', 'Radios']]; this.rock = {};
    list.forEach(([k, l, fr, col], i) => { const x = -0.43 + i * 0.033 + (i ? 0.012 : 0), o = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.024, 0.010), new THREE.MeshStandardMaterial({ color: col ?? 0xd8d4c8, roughness: 0.45 })); this.indoor(o.material); o.position.set(x, y, 0.003); o.castShadow = true; g.add(o); this.rock[k] = o; this.label(l, x, y - 0.022, 10.5); this.spot(o, fr, { click: () => { this.sw[k] = !this.sw[k]; this.onClick?.(); }, text: () => (this.sw[k] ? 'en marche' : 'coupé') }); });
    const key = this.key = new THREE.Group(); key.position.set(-0.475, y + 0.002, 0.002); g.add(key); const b = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.006, 24), P.screwMat); b.rotation.x = Math.PI / 2; key.add(b); const t = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.022, 0.018), P.screwMat); t.position.z = 0.01; key.add(t); for (const [s, a] of [['OFF', -60], ['R', -30], ['L', 0], ['BOTH', 30], ['START', 62]]) this.label(s, -0.475 + Math.sin(a * DEG) * 0.024, y + 0.002 + Math.cos(a * DEG) * 0.021, 9.5);
    this.spot(key, 'Magnétos et démarreur', { hold: true, press: (v) => { if (this.ctl) { if (this.ctl.magnetos === 3 && !v) { /* released from START */ } if (v && this.ctl.magnetos < 3) this.ctl.magnetos = 3; this.ctl.starter = v; } }, wheel: (d) => { if (this.ctl) this.ctl.magnetos = clamp(this.ctl.magnetos + Math.sign(d), 0, 3); }, text: () => ['OFF', 'R', 'L', 'BOTH'][this.ctl?.magnetos ?? 3] + ', maintenir pour démarrer, molette pour choisir' });
  }
  levers() {
    const g = this.cabin, P = this.P, metal = this.indoor(new THREE.MeshStandardMaterial({ color: 0xaaaaaa, roughness: 0.25, metalness: 0.9 })), cap = (c) => this.indoor(new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 }));
    const push = (x, y, col, r, shape) => { const o = new THREE.Group(); o.position.set(x, y, PZ); const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.12, 14), metal); rod.rotation.x = Math.PI / 2; rod.position.z = -0.035; const k = new THREE.Mesh(shape, cap(col)); k.rotation.x = Math.PI / 2; k.position.z = 0.034; k.castShadow = rod.castShadow = true; o.add(rod, k); g.add(o); return o; };
    this.thr = push(0.03, 0.675, 0x0b0b0b, 0, new THREE.LatheGeometry([[0, 0.014], [0.014, 0.013], [0.0185, 0.006], [0.0185, -0.004], [0.013, -0.012], [0, -0.013]].map(([a, b]) => new THREE.Vector2(a, b)), 32)); const star = new THREE.LatheGeometry([[0, 0.011], [0.013, 0.010], [0.016, 0.003], [0.016, -0.006], [0, -0.009]].map(([a, b]) => new THREE.Vector2(a, b)), 12); this.mix = push(0.105, 0.675, 0xb3190f, 0, star);
    this.label('THROTTLE', 0.03, 0.645, 12); this.label('PUSH OPEN', 0.03, 0.634, 9); this.label('MIXTURE', 0.105, 0.645, 12); this.label('PUSH RICH', 0.105, 0.634, 9); this.label('WING FLAPS', 0.205, 0.752, 12); for (const [s, k] of [['UP', 0], ['10°', 1], ['20°', 2], ['FULL', 3]]) this.label(s, 0.232, 0.735 - k * 0.026, 12); this.label('PARKING BRAKE', -0.475, 0.632, 9);
    const fl = this.flap = new THREE.Group(); fl.position.set(0.195, 0.735, PZ); const fb = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.006, 0.04), metal); fb.position.z = 0.02; const fk = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.008, 0.016), cap(0xe8e5da)); fk.position.z = 0.042; fk.castShadow = true; fl.add(fb, fk); g.add(fl); const slot = new THREE.Mesh(new THREE.PlaneGeometry(0.008, 0.095), cap(0x050505)); slot.position.set(0.195, 0.696, PZ + 0.0006); g.add(slot);
    const pd = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.42, 0.16), this.plastic(0x2c2a27)); pd.position.set(0.05, 0.39, 0.345); pd.receiveShadow = true; g.add(pd); const tw = this.trimW = new THREE.Group(); tw.position.set(0.02, 0.53, 0.40); tw.rotation.y = Math.PI / 2; const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.022, 48), cap(0x101010)); ring.rotation.x = Math.PI / 2; tw.add(ring); for (let i = 0; i < 24; i++) { const a = i / 24 * 6.2832, b = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.004, 0.024), i ? cap(0x2e2e2e) : cap(0xe8e5da)); b.position.set(Math.cos(a) * 0.066, Math.sin(a) * 0.066, 0); b.rotation.z = a; tw.add(b); } g.add(tw);
    // yokes
    const grip = this.plastic(0x121212, 0.55), path = new THREE.CatmullRomCurve3([[-0.128, 0.078, 0.012], [-0.136, 0.035, 0.006], [-0.128, -0.012, 0], [-0.085, -0.032, 0], [0, -0.026, 0], [0.085, -0.032, 0], [0.128, -0.012, 0], [0.136, 0.035, 0.006], [0.128, 0.078, 0.012]].map((p) => new THREE.Vector3(...p))), yoke = (x) => { const o = new THREE.Group(); o.position.set(x, 0.775, PZ + 0.13); const t = new THREE.Mesh(new THREE.TubeGeometry(path, 60, 0.0125, 12), grip); t.castShadow = t.receiveShadow = true; const hub = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.05, 0.028, 1, 1, 1), grip); hub.castShadow = true; hub.position.y = -0.014; for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.0125, 12, 10), grip); e.position.set(s * 0.128, 0.078, 0.012); o.add(e); } const col = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.0125, 0.34, 20), metal); col.rotation.x = Math.PI / 2; col.position.set(0, -0.012, -0.18); const ptt = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.01, 12), cap(0xa01810)); ptt.position.set(-0.128, 0.092, 0.012); o.add(t, hub, col, ptt); g.add(o); return o; };
    this.yokes = [yoke(X0), yoke(0.28)];
    this.panelTex.needsUpdate = true;
    const c = () => this.ctl, drag = (o, name, get, set, k, text) => this.spot(o, name, { wheel: (d) => set(clamp(get() + d * k, 0, 1)), drag: (dx, dy) => set(clamp(get() - dy / 220, 0, 1)), text });
    drag(this.thr, 'Gaz', () => c().throttle, (v) => { c().throttle = v; }, 0.02, () => `${Math.round(c().throttle * 100)} %`); drag(this.mix, 'Mélange', () => c().mixture, (v) => { c().mixture = v; }, 0.01, () => (c().mixture < 0.02 ? 'étouffoir' : `${Math.round(c().mixture * 100)} % riche`));
    this.spot(fl, 'Volets', { wheel: (d) => { c().flaps = clamp(c().flaps + (d > 0 ? -10 : 10), 0, 30); }, click: () => { c().flaps = c().flaps >= 30 ? 0 : c().flaps + 10; }, text: () => `${c().flaps}°` }); this.spot(tw, 'Compensateur de profondeur', { wheel: (d) => { c().trim = clamp(c().trim + d * 0.006, -1, 1); }, drag: (dx, dy) => { c().trim = clamp(c().trim - dy / 900, -1, 1); }, text: () => `${c().trim >= 0 ? 'cabré' : 'piqué'} ${Math.abs(c().trim * 100).toFixed(0)}` });
    const pk = this.park = push(-0.475, 0.617, 0x111111, 0, new THREE.CylinderGeometry(0.011, 0.011, 0.014, 20)); pk.position.y = 0.612; this.spot(pk, 'Frein de parc', { click: () => { c().parking = !c().parking; }, text: () => (c().parking ? 'serré' : 'desserré') });
  }
  furniture() {
    const g = this.cabin, black = this.plastic(0x191817, 0.95);
    const pr = new THREE.Shape([[0.40, 1.055], [0.405, 1.066], [0.395, 1.078], [0.34, 1.086], [0.12, 1.082], [0.10, 1.05], [0.33, 1.048]].map(([z, y]) => new THREE.Vector2(-z, y))); const gs = new THREE.Mesh(new THREE.ExtrudeGeometry(pr, { depth: 1.05, bevelEnabled: false }), black); gs.rotation.y = Math.PI / 2; gs.position.x = -0.525; gs.castShadow = gs.receiveShadow = true; g.add(gs);
    const floor = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.02, 2.4), this.plastic(0x3a3630, 1)); floor.position.set(0, 0.24, 1.3); floor.receiveShadow = true; g.add(floor); const fw = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.85, 0.02), black); fw.position.set(0, 0.63, 0.06); g.add(fw);
    const seat = (x, z) => { const m = this.plastic(0x6e675b, 0.95), a = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.13, 0.46), m), b = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.56, 0.11), m), h = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.08), m); a.position.set(x, 0.52, z); b.position.set(x, 0.86, z + 0.27); b.rotation.x = 0.16; h.position.set(x, 1.22, z + 0.34); for (const q of [a, b, h]) { q.castShadow = q.receiveShadow = true; g.add(q); } return [a, b, h]; }; this.pilotSeat = seat(-0.28, 1.05); seat(0.28, 1.05); seat(-0.25, 1.9); seat(0.25, 1.9);
    for (const s of [-1, 1]) { const ar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 0.42), this.plastic(0x4b463e, 0.9)); ar.position.set(s * 0.50, 0.90, 0.95); g.add(ar); const v = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 0.3), this.plastic(0x8b8478)); v.visible = false; g.add(v); for (const z of [0.36]) { const p = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.006, 10, 24), black); p.position.set(s * 0.465, 1.02, PZ + 0.008); g.add(p); } }
    // visor, and the wet compass on the windscreen's centre post
    const cs = new THREE.Group(); cs.position.set(0, 1.155, 0.305); const box = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.056, 0.05), this.plastic(0x141414, 0.5)); box.position.z = -0.012; box.castShadow = true; const st = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.06, 0.02), black); st.position.set(0, -0.045, -0.01); const c = document.createElement('canvas'); c.width = 1440; c.height = 80; const q = c.getContext('2d'); q.fillStyle = '#0d0d0d'; q.fillRect(0, 0, 1440, 80); q.fillStyle = q.strokeStyle = D.INK; q.textAlign = 'center'; q.textBaseline = 'middle'; q.lineWidth = 2.4; for (let d = 0; d < 360; d += 5) { const X = (360 - d) % 360 * 4; q.beginPath(); q.moveTo(X, 80); q.lineTo(X, d % 10 ? 66 : 56); q.stroke(); if (!(d % 30)) { q.font = `${d % 90 ? 34 : 40}px ${D.FONT}`; const t = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[d] ?? String(d / 10); q.fillText(t, X, 28); if (!d) q.fillText(t, 1440, 28); } }
    const t = this.compassTex = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.x = 70 / 360; t.anisotropy = 8; const fm = this.P.mat(t); this.indoor(fm); const f = new THREE.Mesh(new THREE.PlaneGeometry(0.052, 0.026), fm); f.position.z = 0.0135; const lub = new THREE.Mesh(new THREE.PlaneGeometry(0.0009, 0.028), new THREE.MeshStandardMaterial({ color: 0xe06a1a, emissive: 0xe06a1a, emissiveIntensity: 0.02 })); lub.position.z = 0.0142; cs.add(box, st, f, lub); g.add(cs); this.spot(box, 'Compas magnétique', { text: () => `${String(Math.round(this.mag ?? 0) || 360).padStart(3, '0')}°, fiable en vol stabilisé seulement` });
  }
  spot(o, name, ctl) { o.traverse((m) => { if (m.isMesh) { m.userData.spot = ctl; } }); ctl.name = name; this.spots.push(o); }
  /** Control under the pointer (normalised device coordinates) */
  pick(x, y) { this.ray.setFromCamera({ x, y }, this.view.nearCam); const h = this.ray.intersectObjects([...this.spots, this.sheet], true)[0]; return h?.object.userData.spot ?? null; }
  /** Another region: its beacons, and frequencies already tuned */
  region(navaids, radio) { this.navaids = navaids; Object.assign(this.nav, radio); }
  find(mhz) { return this.navaids.find((n) => Math.abs(n.mhz - mhz) < 0.01); }
  receive(mhz, obs, s) {     // VOR: bearing from the station, deviation, to/from, slant distance
    const n = this.find(mhz); if (!n || !this.sw.avionics || !this.sw.master) return { to: 0, dev: 0 }; const dx = s.x - toX(n.lon), dz = s.z - toZ(n.lat), d = Math.hypot(dx, dz), h = s.alt - n.elev;
    if (d / 1000 > 4.12 * (Math.sqrt(Math.max(h, 1)) + 3)) return { to: 0, dev: 0 };        // beyond the radio horizon
    const radial = wrap360(Math.atan2(dx, -dz) / DEG - n.var); let dev = wrap180(obs - radial), to = 2; if (Math.abs(dev) > 90) { dev = wrap180(dev + 180) * -1; to = 1; } if (h > d * 1.2) to = 0; return { n, to, dev, radial, nm: Math.hypot(d, h) / NM };
  }
  update(s, dt, env, opt) {     // s: state of the flight model, env: {qnh, sun, exposure, night, temp, date}
    this.env = env; const c = this.ctl = opt.controls, i = this.i, n = this.nav, out = opt.external, on = this.sw.master;
    this.root.rotation.set(s.theta, -s.psi, -s.phi, 'YXZ'); this.cabin.visible = true; for (const m of this.pilotSeat) m.visible = out; this.frame.cabin.visible = true;
    this.frame.update(s, dt, { night: env.night, strobe: 1 / env.exposure, lights: { nav: on && this.sw.nav, bcn: on && this.sw.bcn } });
    // instruments, with the errors real ones have
    const mag = this.mag = wrap360(s.psi / DEG - variation(toLat(s.z), toLon(s.x))), indAlt = (s.hp / FT) + (n.qnh - 1013.25) * 27.3, air = s.kias;
    n.drift += dt * 0.0011 * (this.running ? 1 : 0) * (1 + Math.abs(s.phi) * 2); const gyroOk = clamp((this.gyro ??= 1) + (s.rpm > 700 ? dt / 20 : -dt / 60), 0, 1); this.gyro = gyroOk;
    i.asi.set(air < 20 ? air * 0.4 : air, dt); i.alt.set(indAlt, n.qnh, dt); i.vsi.set(s.vs, dt); i.ai.set(s.theta * gyroOk + (1 - gyroOk) * 0.12 - 0.02, s.phi + (1 - gyroOk) * 0.35); n.hi = wrap360(mag + n.drift); i.hi.set(n.hi, n.bug); i.tc.set(s.r * 57.3 * 0.8 + s.p * 57.3 * 0.25, s.ny / Math.max(0.3, Math.abs(s.nz)) * -1, dt); i.tach.set(s.rpm, dt);
    i.fuel.set(on ? s.fuelL : 0, on ? s.fuelR : 0, dt); i.oil.set(on ? s.oilT : 75, s.rpm > 100 ? clamp(s.oilP, 0, 115) : 0, dt); i.egt.set(on ? s.egt : 1000, on ? s.fuelFlow : 0, dt); i.vac.set(clamp(3 + s.rpm / 1100, 3, 5.1), on ? (s.rpm > 900 ? 6 : -14) : 0, dt);
    const v1 = this.v1 = this.receive(n.mhz, n.obs, s), v2 = this.receive(n.mhz2, n.obs2, s); i.vor1.set(n.obs, v1.dev, v1.to, dt); i.vor2.set(n.obs2, v2.dev, v2.to, dt);
    // compass: it leads, lags and swings; only steady flight gives the true answer
    const turnErr = Math.sin(s.phi) * 28 * Math.cos(mag * DEG), acc = s.nx * 20 * Math.sin(mag * DEG); this.cv ??= 0; this.ch ??= mag; const e = wrap180(mag + (s.ground ? 0 : turnErr * 0.6 + acc * 0.4) - this.ch); this.cv += (e * 9 - this.cv * 2.2) * Math.min(dt, 0.05); this.ch = wrap360(this.ch + this.cv * Math.min(dt, 0.05)); this.compassTex.offset.x = ((360 - this.ch - 35) / 360) % 1;
    const radio = on && this.sw.avionics, k = this.scr; if (v1.n && v1.to) { this.dt0 = (this.dt0 ?? 0) + dt; if (this.dt0 > 1) { this.dmek = this.dmeD == null ? 0 : Math.abs(v1.nm - this.dmeD) / this.dt0 * 3600; this.dmeD = v1.nm; this.dt0 = 0; } } else this.dmeD = null;
    k.com.userData.set(n.com); k.nav.userData.set(n.mhz, v1.to ? v1.n.id : '---'); k.nav2.userData.set(n.mhz2, v2.to ? v2.n.id : '---'); k.dme.userData.set(v1.to ? v1.nm.toFixed(1) : '--.-', v1.to ? Math.round(this.dmek ?? 0) : '---', v1.to && this.dmek > 20 ? Math.min(99, Math.round(v1.nm / this.dmek * 60)) : '--'); k.xpdr.userData.set(String(Math.max(0, Math.round(s.hp / FT / 100))).padStart(3, '0')); const l = new Date(env.date.getTime() - 3 * 3600e3); k.clock.userData.set(`${Math.round(env.temp)}°C`, `${String(l.getUTCHours()).padStart(2, '0')}:${String(l.getUTCMinutes()).padStart(2, '0')}`);
    const bright = (1.15 - 0.35 * env.night) / env.exposure; for (const [q, m] of Object.entries(k)) m.userData.mat.emissiveIntensity = q === 'clock' ? 0.25 * env.night / env.exposure : radio ? bright : 0;
    const dim = opt.dimmer * env.night * (on ? 1 : 0) / env.exposure; for (const m of this.P.lit) m.emissiveIntensity = dim * 0.85 * (m.userData.dim ?? 1); this.mapLight.intensity = dim * 0.055;
    // levers
    this.thr.position.z = PZ + 0.062 * (1 - c.throttle); this.mix.position.z = PZ + 0.055 * (1 - c.mixture); this.flap.position.y += (0.735 - c.flaps / 10 * 0.026 - this.flap.position.y) * Math.min(1, dt * 12); this.trimW.rotation.z = c.trim * 14; this.park.position.z = PZ + (c.parking ? 0.03 : 0); this.key.rotation.z = -(c.starter ? 62 : [-60, -30, 0, 30][c.magnetos]) * DEG; for (const q in this.rock) this.rock[q].rotation.x = this.sw[q] ? -0.28 : 0.28;
    for (const y of this.yokes) { y.visible = out || opt.yoke; y.rotation.z = -c.roll * 78 * DEG; y.position.z = PZ + 0.13 + c.pitch * 0.07; }
    // light
    const d = U.uSunDir.value; this.sun.position.copy(d).multiplyScalar(9); this.sun.color.copy(U.uSunCol.value); this.sun.intensity = env.sunlight; const R = out ? 7 : 1.9, sc = this.sun.shadow.camera; if (sc.right !== R) { sc.left = sc.bottom = -R; sc.right = sc.top = R; sc.near = 1; sc.far = 18; sc.updateProjectionMatrix(); this.sun.shadow.normalBias = out ? 0.03 : 0.004; this.sun.shadow.bias = out ? -0.0015 : -0.0006; }
    if (!out) { const e = new THREE.Vector3(0, 1.1, 0.8).sub(CG).applyQuaternion(this.root.quaternion); this.sun.target.position.copy(e); this.sun.position.add(e); } else this.sun.target.position.set(0, 0, 0);
    this.ambient.value = lerp(1.55, 0.4, env.night); this.envT += dt; const key = U.uSunDir.value.y.toFixed(2) + Math.round(s.alt / 500) + U.uCloud.value.x.toFixed(1); if (this.envT > 2 && key !== this.envK || this.envT > 60) { this.envT = 0; this.envK = key; const old = this.envRT; this.envRT = this.pmrem.fromScene(this.envScene, 0, 0.1, 50); this.view.near.environment = this.envRT.texture; old?.dispose(); }
  }
}
