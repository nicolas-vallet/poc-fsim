import * as THREE from 'three';
import factory from 'jsbsim-glue';
import { Fdm } from './fdm/fdm.js';
import { situations, clock, sunTimes, assemble } from './region.js';
import { World } from './world/world.js';
import { Cockpit, LIGHTING } from './cockpit/cockpit.js';
import { Controls, store } from './controls.js';
import { Sound } from './audio.js';
import { Flight, directions, relative, judge } from './flight.js';
import { Air, PRESETS, season, live, parseMetar } from './weather.js';
import { Menu, h } from './ui/menu.js';
import { Hud } from './ui/hud.js';
import { Chart } from './ui/map.js';
import { Plan } from './nav/plan.js';
import { LIMITS } from './autopilot.js';
import { slant } from './nav/beacons.js';
import { A320 } from './aircraft/a320/craft.js';
import { U } from './world/atmosphere.js';
import { bytesOf, textOf } from './assets.js';
import { toX, toZ, toLat, toLon, variation, FT, NM, KT, DEG, clamp, lerp, smooth, wrap360, wrap180 } from './geo.js';

const $ = (id) => document.getElementById(id), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const bar = (f, t) => { $('loadBar').style.width = `${f * 100}%`; $('loadText').textContent = t; };
/** What can be flown. The Cessna's own numbers stay in this file */
const CESSNA = { id: 'c172', name: 'Cessna 172S', text: 'Monomoteur léger à aiguilles, pour le vol à vue et le tour de piste', pitch: -0.13, orbit: { d: 15, min: 8, max: 90 }, hull: [3, 4, 5, 6], hard: -1300, judge, starts: (R, dirs) => situations(R, dirs), flight: (dirs) => new Flight(dirs) }, CRAFT = [CESSNA, A320];
const LEVELS = ['basse', 'moyenne', 'haute', 'ultra'];

class App {
  async load(first, craft) {
    await Promise.all(['16px B612', '700 16px B612', '16px "B612 Mono"', '700 16px "B612 Mono"'].map((f) => document.fonts.load(f))).catch(() => {});
    this.regions = JSON.parse(textOf('regions')).map((id) => assemble(id, (f) => JSON.parse(textOf(f))).region);
    bar(0.02, 'Dynamique de vol'); await new Promise((r) => setTimeout(r));
    this.factory = factory; this.fdm = await Fdm.create({ factory, wasmBinary: await bytesOf('jsbsim.wasm'), model: 'c172s', files: { 'aircraft/c172s/c172s.xml': textOf('c172s.xml').trim(), 'engine/eng_io360l2a.xml': textOf('eng_io360l2a.xml').trim(), 'engine/prop_76in2f.xml': textOf('prop_76in2f.xml').trim() } });
    bar(0.06, 'Cockpit'); await new Promise((r) => setTimeout(r));
    this.opt = { sheet: true, nums: false, hud: true, rudder: true, quality: 'auto', fov: 62, yoke: true, head: !still, dimmer: 0.8, volume: 0.7, ...store.get('opt', {}) };
    this.world = await World.create($('view')); this.view = this.world.view; this.cockpit = new Cockpit(this.view); this.ctl = new Controls(); this.sound = new Sound(); this.air = new Air();
    this.s = {}; this.time = { offset: 0, real: true }; this.wx = { mode: 'season', text: '' }; this.head = { yaw: 0, pitch: -0.13, fov: 1, ty: 0, tp: -0.13, tf: 1 }; this.orbit = { a: 2.5, e: 0.16, d: 15 }; this.shake = new THREE.Vector3(); this.external = true; this.fps = 60; this.level = 'moyenne'; this.sun = 1;
    this.plan = new Plan((d) => store.set('plan.' + this.region.id, d)); this.crafts = CRAFT; this.craft = CESSNA; this.sound0 = this.sound; this.menu = new Menu(this); this.hud = new Hud(this); this.hangar = { c172: { fdm: this.fdm, cockpit: this.cockpit, sound: this.sound, hud: this.hud } }; this.chart = new Chart(this); this.cockpit.ap.hear = { tone: (k) => this.sound.tone(k), say: (t, w) => this.say(t, 3, w) }; this.set('rudder', this.opt.rudder); this.setLevel(this.opt.quality === 'auto' ? 'moyenne' : this.opt.quality); this.events();
    const wanted = craft ?? store.get('craft', 'c172'); if (wanted !== 'c172') await this.board(wanted).catch((e) => console.error(e));
    const asked = this.home(first ?? store.get('region', null)); await this.enter(asked ?? this.regions[0].id, bar); requestAnimationFrame((t) => { this.last = t; this.loop(t); });
    bar(1, 'Prêt'); this.weather('live', true);
  }
  /** The region that bears this name, or that joined it since; then the flight starts where it used to */
  home(id) { const r = this.regions.find((q) => q.id === id || q.homes.some((p) => p.id === id)); if (r && r.id !== id) { const jet = this.craft.jet ? '.' + this.craft.id : '', old = store.get(`start.${id}${jet}`, null) ?? (jet ? null : r.homes.find((p) => p.id === id).start); if (old) store.set(`start.${r.id}${jet}`, old); if (!store.get('plan.' + r.id, null)) store.set('plan.' + r.id, store.get('plan.' + id, null)); } return r?.id ?? null; }
  /** Everything that depends on where we are in the world */
  async enter(id, report) {
    this.frozen = true; const R = this.region = this.regions.find((r) => r.id === id); $('loadTitle').textContent = $('menuTitle').textContent = R.title; $('loadSub').textContent = `${this.craft.name}. ${R.sub}`;
    await this.world.load(id, (f, t) => report(0.1 + f * 0.88, t)); store.set('region', id); this.world.onchange = () => { this.cockpit.rx.settle(); this.chart.moved(); };
    await this.settle((f, t) => report(0.54 + f * 0.44, t));
  }
  /** The aeroplane in hand takes its place in the region */
  async settle(report) {
    const R = this.region, id = R.id; this.dirs = directions(this.world.catalog.airports); { const c = this.world.catalog; this.cockpit.region(this.world.navaids, R.radio, (x, z) => (c.inside(x, z) ? c.height(x, z) : null), this.dirs); } this.flight = this.craft.flight(this.dirs); this.starts = this.craft.starts(R, this.dirs, this.cockpit.rx); this.plan.open(store.get('plan.' + id, null)); this.cockpit.gps = null; this.cockpit.nav.gps = false; this.cockpit.unit.region(this.world.catalog, this.dirs, this.plan, this.cockpit.rx); this.craft.region?.(this, this.cockpit); this.chart.region();
    this.started = false; this.external = true; if (this.wx.mode !== 'main') this.air.go(season(this.date(), R), true); { const k = this.key(store.get(this.startsKey, null)), q = this.starts[k].at(); await this.world.ensure(q.x, q.z, report); this.place(k); } this.sunT = 0; this.openMenu(); this.last = performance.now(); this.frozen = false;
  }
  get startsKey() { return `start.${this.region.id}${this.craft.jet ? '.' + this.craft.id : ''}`; }
  /** Take another aeroplane out of the hangar; the first time, build it */
  async board(id) {
    const k = CRAFT.find((c) => c.id === id) ?? CESSNA; if (k === this.craft) return; const was = this.craft, q = this.hangar[k.id] ??= await k.load(this); this.cockpit.show(false); this.sound.stop?.(); if (was.jet) this.hangar[was.id].hud.update(9, false, innerWidth); else this.hud.update(9, false, innerWidth);
    this.craft = k; Object.assign(this, { fdm: q.fdm, cockpit: q.cockpit, sound: q.sound, hud: q.hud }); this.cockpit.show(true); this.ctl.hands = k.hands ?? null; if (k.hands) k.hands.fit(this.ctl); this.cockpit.onClick = () => this.sound.click(); this.orbit.d = k.orbit.d; store.set('craft', k.id); this.hitSeen = null; this.s = {}; if (this.started) this.sound.start();
  }
  async choose(id) {
    if (this.moving || id === this.craft.id) return; this.moving = true; this.frozen = true; $('bFly').disabled = true; this.menu.busy(id); await new Promise((r) => setTimeout(r, 60)); let bad = '';
    try { await this.board(id); } catch (e) { console.error(e); delete this.hangar[id]; bad = `Cet avion n’a pas pu être préparé (${e.message ?? e}).`; }
    await this.settle(); this.moving = false; $('bFly').disabled = false; this.lost = bad; this.menu.show('vol'); this.lost = '';
  }
  async travel(id) {
    if (this.moving || id === this.region.id) return; this.moving = true; const l = $('load'), from = this.region.id; l.hidden = false; l.classList.remove('off'); this.paused = true; $('menu').hidden = true;
    try { await this.enter(id, bar); if (this.wx.mode === 'live' || this.wx.mode === 'season') this.weather('live', true); else this.chip(); }
    catch (e) { console.error(e); await this.enter(from, bar); this.lost = `Cette région n’a pas pu être chargée (${e.message}).`; this.openMenu('vol'); this.lost = ''; }
    this.moving = false; l.classList.add('off'); setTimeout(() => { if (!this.moving) l.hidden = true; }, 900);
  }
  // ---- time
  date() { return new Date(Date.now() + this.time.offset); }
  local() { const l = new Date(this.date().getTime() + clock(this.date(), this.region.tz)); return { h: l.getUTCHours() + l.getUTCMinutes() / 60, iso: l.toISOString().slice(0, 10) }; }
  at(iso, hour) { const [y, m, d] = iso.split('-').map(Number), t = Date.UTC(y, m - 1, d) + hour * 3600e3; this.time.offset = t - clock(new Date(t - clock(new Date(t), this.region.tz)), this.region.tz) - Date.now(); this.time.real = false; this.chip(); }
  hour(v) { this.at(this.local().iso, v); if (this.wx.mode === 'season') this.air.go(season(this.date(), this.region)); } day(iso) { this.at(iso, this.local().h); if (this.wx.mode === 'season') this.air.go(season(this.date(), this.region)); } now() { this.time = { offset: 0, real: true }; this.chip(); if (this.wx.mode === 'season') this.air.go(season(this.date(), this.region)); }
  sunTimes() { return sunTimes(this.date(), this.local(), this.region.origin); }
  // ---- weather
  async weather(mode, now = false) {
    const go = (w) => this.air.go(w, now || (this.paused && !this.started)); this.wx.warn = false;
    if (mode === 'live') {
      try { const p = this.sky = this.near(), r = await live(p); this.wx = { mode, text: `Relevé Open-Meteo pour ${p.name}, ${new Date(r.time).toLocaleTimeString('fr-FR', { timeZone: this.region.tz, hour: '2-digit', minute: '2-digit' })} heure locale.` }; go(r.w); clearTimeout(this.wxT); this.wxT = setTimeout(() => this.wx.mode === 'live' && this.weather('live'), 15 * 60e3); }
      catch { this.wx = { mode: 'season', warn: true, text: 'Météo réelle indisponible : cette page n’a pas le droit de joindre Open-Meteo, ou le réseau ne répond pas. Le temps affiché est le temps habituel du mois et de l’heure, ce n’est pas un relevé. Pour le vrai temps, colle un METAR de la région ci-dessous, ou ouvre le jeu depuis ton ordinateur.' }; go(season(this.date(), this.region)); }
    } else if (mode === 'season') { this.wx = { mode, text: 'Temps habituel de la région pour ce mois et cette heure. Ce n’est pas un relevé.' }; go(season(this.date(), this.region)); }
    else { this.wx = { mode, text: this.started ? 'Le temps change peu à peu, comme en vrai.' : '' }; go(PRESETS[mode].w); }
    this.chip();
  }
  metar(t) { const r = parseMetar(t); if (!r) return false; this.wx = { mode: 'metar', metar: t, text: `METAR ${r.icao ?? 'collé'} appliqué.` }; this.air.go(r.w, !this.started); this.chip(); return true; }
  tweak(k, v) { const w = { ...this.air.target, [k]: v }; if (this.wx.mode !== 'main') this.wx = { mode: 'main', text: 'Réglage à la main.' }; this.air.go(w, this.paused); this.chip(); }
  chip() { const n = { live: 'Météo réelle', season: 'Météo de saison', metar: 'METAR', main: 'Météo réglée' }[this.wx.mode] ?? PRESETS[this.wx.mode]?.label, l = this.local(); $('chip').textContent = `${n}, ${String(Math.floor(l.h)).padStart(2, '0')}:${String(Math.floor(l.h % 1 * 60)).padStart(2, '0')}`; }
  // ---- options
  set(k, v) { this.opt[k] = v; store.set('opt', this.opt); if (k === 'rudder') this.ctl.auto.rudder = v; if (k === 'quality') this.setLevel(v === 'auto' ? this.level : v); }
  /** Sizes of the picture. The landscape keeps its budget; the cockpit and the instruments use every pixel of a fine screen, or a little more on a coarse one */
  fit() {
    const d = devicePixelRatio || 1, w = innerWidth, h = innerHeight, i = LEVELS.indexOf(this.level), cap = Math.sqrt([2.6e6, 4.2e6, 7.4e6, 9.5e6][i] / (w * h)), out = Math.max(Math.min(d, 1), Math.min(d, [1.25, 1.5, 2, 2][i], cap));
    this.view.resize(w, h, Math.min(d, out, i === 3 ? 2 : 1.25), out, i < 2 ? out : Math.max(out, Math.min(1.5 * d, 2, cap)));
  }
  setLevel(l) { this.level = l; this.world.quality(l); this.slow = this.quick = 0; }
  // ---- where a flight starts
  key(k) { return this.starts[k] ? k : this.starts[this.region.start] ? this.region.start : Object.keys(this.starts)[0]; }
  place(key) {
    key = this.key(key); const q = this.starts[key].at(), w = this.world, g = w.height(q.x, q.z), c = this.ctl, W = this.air.w; this.startKey = key; store.set(this.startsKey, key); this.hitSeen = null;
    if (this.craft.jet) { this.craft.place(this, q, g, W); this.flight.reset(); this.crashed = false; this.sense(); if (!this.plan.done) this.plan.from = null; else this.plan.leg(0); this.chart.trail = []; if (this.chart.follow) this.chart.center(); $('report').hidden = true; this.view.reset = true; this.world.exposure = 1; this.fresh = 2; this.step(1 / 120); this.hitSeen = this.fdm.contact; return; }
    const alt = q.alt ?? (q.agl ? g + q.agl : null), da = (alt ?? g) / FT, mix = clamp(1 - (da - 3000) / 30000, 0.7, 1), m = this.air.mean(alt ? alt - g : 2); this.fdm.atmosphere({ tempC: W.tempC, elevation: this.region.elev, qnh: W.qnh });
    const o = { lat: toLat(q.z), lon: toLon(q.x), ground: g, hdg: q.hdg, mixture: da > 3000 ? mix : 1, flaps: q.flaps ?? 0, wind: alt ? m : [0, 0] };
    Object.assign(c, { pitch: 0, roll: 0, yaw: 0, flaps: o.flaps, mixture: o.mixture, magnetos: 3, starter: false, brake: 0, parking: !alt, throttle: 0, trim: 0 }); c.kb = { pitch: 0, roll: 0, yaw: 0 };
    if (alt) { const t = this.fdm.startFlying({ ...o, agl: (alt - g) / FT, kcas: q.kcas, gamma: q.gamma ?? 0 }); c.throttle = clamp(t.throttle, 0, 1); c.trim = t.trim; } else { this.fdm.reset(o); this.fdm.controls(c); for (let i = 0; i < 600; i++) this.fdm.advance(1 / 120, { ground: () => g }); }
    const n = this.cockpit.nav; if (this.starts[key].tuned) Object.assign(n, this.starts[key].tuned); n.hi = null; n.drift = (Math.random() - 0.5) * 2; n.obs = Math.round(wrap360(q.hdg - variation(toLat(q.z), toLon(q.x)))); n.bug = n.obs; n.qnh = Math.round(W.qnh); { const q = this.starts[key], rx = this.cockpit.rx, b = q && /^(ils|finale)$/.test(q.kind) && rx.ils(q.ap, q.rwy); rx.reset(); if (b) this.tune('1', b); Object.assign(n, q?.radio); n.card = n.obs; } this.cockpit.ch = undefined; this.flight.reset(); this.crashed = false; this.sense(); n.gps = false; this.cockpit.gps = null; this.cockpit.unit.reset(); if (!this.plan.done) this.plan.from = null; else this.plan.leg(0); this.cockpit.ap.reset(this.s.hp / FT + (W.qnh - 1013.25) * 27.3, W.qnh); this.chart.trail = []; if (this.chart.follow) this.chart.center(); $('report').hidden = true; this.view.reset = true; this.world.exposure = 1;
    this.fresh = 2;
  }
  /** Put a beacon on a radio: '1', '2' or 'adf'. The frequency it replaces goes to standby */
  tune(set, b) {
    const n = this.cockpit.nav, [f, s, o, v] = { 1: ['mhz', 'sby', 'obs', b.mhz], 2: ['mhz2', 'sby2', 'obs2', b.mhz], adf: ['khz', 'khzS', null, b.khz] }[set]; if (n[f] !== v) { n[s] = n[f]; n[f] = v; }
    if (o && b.type === 'ILS') n[o] = Math.round(wrap360(b.course - variation(b.lat, b.lon)));
    if (set === '1' && n.gps) { n.gps = false; this.say('L’indicateur NAV 1 quitte le GPS et suit la radio'); }
  }
  /** Connect NAV 1's needles and the autopilot to the flight plan, or back to the radio */
  guide(on) { if (on) this.cockpit.gps = this.guidance(); if (this.cockpit.source(on)) this.say(on ? 'NAV 1 et pilote automatique sur le plan de vol' : 'NAV 1 sur la radio'); }
  guidance(dt = 0) { const p = this.cockpit.unit.guide(this.s, dt)?.past; if (p && this.cockpit.nav.gps) { const g = this.plan.nav; this.say(this.plan.done ? `Arrivé à ${p.name}` : `${p.name} passé. Vers ${g.name}, route ${String(Math.round(g.mag) || 360).padStart(3, '0')}°, ${g.nm.toFixed(1)} NM`, 5); } return this.plan.nav; }
  cabin() { const q = this.cockpit.sw; this.cockpit.cycleLight(); this.sound.click(); this.say(`Éclairage : ${LIGHTING[q.cabin]}${q.cabin && !q.master ? ' (batterie coupée, pas de lumière)' : ''}`, 1.6); }
  async begin(key) {
    if (this.moving) return; const q = this.starts[key].at(), w = this.world; if (w.stream.wanted(q.x, q.z).length) {      // the ground there is not in memory yet
      const l = $('load'); this.moving = this.frozen = true; l.hidden = false; l.classList.remove('off'); $('menu').hidden = true; bar(0, 'Décor');
      try { await w.ensure(q.x, q.z, bar); } catch (e) { console.error(e); this.lost = `Le décor de ce départ n’a pas pu être chargé (${e.message}).`; this.openMenu('vol'); this.lost = ''; return; } finally { this.moving = this.frozen = false; this.last = performance.now(); l.classList.add('off'); setTimeout(() => { if (!this.moving) l.hidden = true; }, 900); }
    }
    this.place(key); this.fly(); this.say(this.starts[key].label);
  }
  /** Of the places whose weather the region knows, the nearest to the aeroplane */
  near() { const s = this.s, H = this.region.homes, d = (h) => Math.hypot(toX(h.lon) - (s.x ?? 0), toZ(h.lat) - (s.z ?? 0)); return H.reduce((a, b) => (d(b) < d(a) * (a === this.sky ? 0.8 : 1) ? b : a), H.includes(this.sky) ? this.sky : H[0]); }
  fly() { this.started = true; this.external = false; $('menu').hidden = true; $('hud').hidden = false; $('top').parentElement.classList.remove('idle0'); this.paused = false; this.sound.start(); $('view').focus(); this.head.ty = 0; this.head.tp = this.craft.pitch; this.head.tf = 1; this.labels(); if (this.ctl.parking && this.s.ground && !this.told) { this.told = true; this.say(this.craft.jet ? 'Frein de parc serré : P pour le desserrer, F4 pour la poussée de décollage' : 'Frein de parc serré : P pour le desserrer, F4 pour plein gaz', 7); } }
  openMenu(tab) { this.paused = true; $('menu').hidden = false; $('hud').hidden = true; this.chart.toggle(false); this.menu.show(tab); }
  labels() { $('bCam').textContent = this.external ? 'Cockpit' : 'Vue extérieure'; }
  say(t, sec = 3, warn = false) { const e = $('toast'); e.textContent = t; e.className = 'on' + (warn ? ' warn' : ''); clearTimeout(this.toastT); this.toastT = setTimeout(() => (e.className = ''), sec * 1000); }
  camera(v = !this.external) { this.external = v; this.labels(); this.view.reset = true; }
  // ---- input
  events() {
    const cv = $('view'), ndc = (e) => [e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2]; $('bMenu').onclick = () => this.openMenu(); $('bCam').onclick = () => this.camera(); $('bMap').onclick = () => this.chart.toggle(); $('chip').onclick = () => this.openMenu('meteo'); $('bFull').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())?.catch?.(() => this.say('Le navigateur refuse le plein écran ici'));
    this.ctl.on.gear = () => this.cockpit.gear(); this.ctl.on.panel = (k) => this.cockpit.ap.press(k, this.s); this.ctl.on.range = () => { const o = this.cockpit.scr; o.range(o.o.range === 320 ? -5 : 1); this.say(`Écran de navigation : ${o.o.range} NM`, 1.2); };
    this.ctl.on.change = (c) => { const k = this.ctl; if (this.craft.jet) { const t = this.craft.hands.tell(k, c, this.cockpit.leverName(k.throttle)); if (t) this.say(t, 1.5); this.sound.click(); return; } if (/^F[1-4]$/.test(c)) this.say(c === 'F1' ? 'Gaz réduits' : c === 'F4' ? 'Plein gaz' : `Gaz ${Math.round(k.throttle * 100)} %`, 1.2); if (/^F[5-8]$/.test(c)) this.say(k.flaps ? `Volets ${k.flaps}°` : 'Volets rentrés', 1.4); if (c === 'KeyP') this.say(k.parking ? 'Frein de parc serré' : 'Frein de parc desserré', 1.6); if (c === 'KeyT') { this.cockpit.ap.off(); this.say('Compensé', 1); } if (c === 'KeyY') this.say(k.mouseYoke ? 'Manche à la souris : centre de l’écran au neutre' : 'Manche au clavier', 2.5); this.sound.click(); }; this.ctl.on.view = () => this.camera(); this.ctl.on.menu = () => this.openMenu(); this.cockpit.onClick = () => this.sound.click();
    addEventListener('keydown', (e) => {
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) { if (e.code === 'Escape') e.target.blur(); return; } if (e.code === 'Escape' && $('menu').hidden && this.chart.open) { this.chart.toggle(false); return; } if (e.code === 'Escape') { if ($('menu').hidden) this.openMenu(); else if (this.started) this.fly(); return; } if (!$('menu').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
      const f = { KeyC: () => this.camera(), KeyG: () => this.set('sheet', !this.opt.sheet), KeyH: () => (this.external ? this.set('hud', !this.opt.hud) : this.set('nums', !this.opt.nums)), KeyL: () => this.cabin(), KeyM: () => this.chart.toggle(), KeyZ: () => this.cockpit.ap.press('AP', this.s), KeyR: () => this.begin(this.startKey), Space: () => { this.paused = !this.paused; this.say(this.paused ? 'Pause' : 'Reprise', this.paused ? 9999 : 1); }, ...(this.craft.jet ? Object.fromEntries(Object.entries(this.craft.views(this.cockpit)).map(([k, v]) => [k, () => this.gaze(...v)])) : { Digit1: () => this.gaze(0, -0.13, 1), Digit2: () => this.gaze(0.04, -0.42, 0.62), Digit3: () => this.gaze(1.35, -0.06, 1), Digit4: () => this.gaze(-1.2, -0.06, 1), Digit5: () => this.gaze(-0.31, -0.55, 0.52), Digit6: () => this.gaze(-0.47, -0.4, 0.17), Digit7: () => { const [x, y] = this.cockpit.kapAt, E = this.cockpit.eye; this.gaze(Math.atan2(E.x - x, 0.66), Math.atan2(y - E.y, Math.hypot(E.x - x, 0.66)), 0.18); } }) }[e.code]; if (f) { if (!e.repeat) f(); e.preventDefault(); return; } if (this.ctl.key(e, true)) e.preventDefault();
    }); addEventListener('keyup', (e) => this.ctl.key(e, false)); addEventListener('blur', () => { this.ctl.down.clear(); this.ctl.starter = false; }); document.addEventListener('visibilitychange', () => { if (document.hidden && this.started && $('menu').hidden) this.openMenu(); });
    let drag = null; cv.addEventListener('contextmenu', (e) => e.preventDefault()); cv.addEventListener('pointerdown', (e) => { cv.focus(); const s = e.button === 0 && !this.external && !this.paused ? this.cockpit.pick(...ndc(e)) : null; drag = { s, x: e.clientX, y: e.clientY, m: 0 }; cv.setPointerCapture(e.pointerId); s?.press?.(true); });
    cv.addEventListener('pointermove', (e) => { const [x, y] = ndc(e); this.ctl.mouse = { x: clamp(x * 1.3, -1, 1), y: clamp(-y * 1.3, -1, 1) }; this.ptr = e; if (!drag) { this.hover = true; return; } const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.m += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY; if (drag.s) { drag.s.drag?.(dx, dy); this.tip(drag.s); } else if (this.external) { this.orbit.a -= dx * 0.006; this.orbit.e = clamp(this.orbit.e + dy * 0.005, -0.1, 1.4); } else { const k = 0.0028 * this.head.fov; this.head.ty = clamp(this.head.ty + dx * k, -2.6, 2.6); this.head.tp = clamp(this.head.tp + dy * k, -1.2, 1.1); } });
    const up = (e) => { if (drag?.s) { drag.s.press?.(false); if (drag.m < 5 && drag.s.click) { drag.s.click(!!e.shiftKey); this.sound.click(); } this.tip(drag.s); } drag = null; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('dblclick', (e) => { if (!this.external && !this.cockpit.pick(...ndc(e))) this.gaze(0, this.craft.pitch, 1); });
    cv.addEventListener('wheel', (e) => { e.preventDefault(); const d = -Math.sign(e.deltaY || e.deltaX); if (this.external) { this.orbit.d = clamp(this.orbit.d * (1 - d * 0.1), this.craft.orbit.min, this.craft.orbit.max); return; } const s = this.cockpit.pick(...ndc(e)); if (s?.wheel) { s.wheel(d, e.shiftKey); this.tip(s); } else this.head.tf = clamp(this.head.tf * (1 - d * 0.08), 0.14, 1.25); }, { passive: false }); cv.addEventListener('pointerleave', () => this.tip(null));
    addEventListener('gamepadconnected', (e) => this.say(`Commande reconnue : ${e.gamepad.id.slice(0, 50)}`, 4)); cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.say('La carte graphique a coupé l’image. Recharge la page, puis baisse la qualité.', 9999, true); });
  }
  gaze(y, p, f) { this.external = false; this.labels(); Object.assign(this.head, { ty: y, tp: p, tf: f }); }
  tip(s) { const t = $('tip'); if (!s) { t.style.display = 'none'; $('view').style.cursor = ''; return; } t.replaceChildren(h('b', { textContent: s.name }), s.text ? ' ' + s.text() : ''); t.style.display = 'block'; $('view').style.cursor = 'pointer'; const e = this.ptr; if (e) t.style.transform = `translate(${Math.min(e.clientX + 16, innerWidth - 330)}px,${Math.min(e.clientY + 18, innerHeight - 50)}px)`; }
  // ---- simulation
  sense() { const s = this.fdm.read(this.s); s.x = toX(s.lon); s.z = toZ(s.lat); s.mag = wrap360(s.psi / DEG - variation(s.lat, s.lon)); return s; }
  step(dt) {
    const s = this.s, c = this.ctl, f = this.fdm, w = this.world, k = this.cockpit; if (this.craft.jet) this.craft.step(this, dt); else this.fly172(dt, s, c, f, w, k);
    this.check(s, c, f);
  }
  fly172(dt, s, c, f, w, k) {
    c.update(dt, s); if (c.down.has('Home') || c.down.has('End')) k.ap.off();      // the trim switch lets go of the autopilot
    k.gps = this.guidance(dt); k.ap.update(dt, s, c, { power: k.sw.master && k.sw.avionics, hi: k.nav.hi ?? 0, bug: k.nav.bug, cdi: k.cdi(s) }); this.air.update(dt); const W = this.air.w; f.atmosphere({ tempC: W.tempC, elevation: this.region.elev, qnh: W.qnh });
    const a = this.air.at(s.x, s.z, Math.max(s.agl - 1.25, 0), s.ktas * KT, dt, (x, z) => w.height(x, z), U.uTrueSun.value.y); const still0 = s.ground && s.gs < 1 ? 0.0 : 1; f.wind(a.n * still0 + a.mn * (1 - still0), a.e * still0 + a.me * (1 - still0), a.d * still0); f.controls({ ...c, magnetos: c.magnetos });
    f.advance(dt, { ground: (la, lo) => w.height(toX(lo), toZ(la)) }); this.sense();
  }
  /** Accidents, touches, landing report */
  check(s, c, f) {
    const K = this.craft, hit = K.hull.some((i) => f.get(`gear/unit[${i}]/WOW`) > 0), t = f.contact, wet = s.ground && this.world.catalog.sea(s.x, s.z); if (!this.crashed && (wet || (t && t !== this.hitSeen && t.fpm < K.hard) || (hit && s.gs > 18) || !Number.isFinite(s.alt) || Math.abs(s.phi) > 1.2 && s.ground)) { this.crashed = true; this.paused = true; this.sound.hit(0.9, 200); const e = $('report'); e.replaceChildren(h('h3', { textContent: 'Accident' }), h('p', { textContent: t && t.fpm < K.hard ? `Contact à ${Math.round(-t.fpm)} ft/min.` : wet ? 'L’avion a touché l’eau.' : 'La cellule a touché le sol.' }), h('div', { className: 'row' }, h('button', { className: 'go', textContent: 'Recommencer (R)', onclick: () => this.begin(this.startKey) }), h('button', { textContent: 'Choisir un départ', onclick: () => this.openMenu('vol') }))); e.hidden = false; }
    if (t && t !== this.hitSeen) { this.hitSeen = t; this.sound.hit(clamp(-t.fpm / 500, 0.1, 0.7), 1300); this.shake.y -= clamp(-t.fpm / 12000, 0, 0.05); }
    const r = this.flight.update(s, c, t, f.time); if (r && !this.crashed) this.report(r);
  }
  report(t) { const j = this.craft.judge(t), e = $('report'); e.replaceChildren(h('h3', { textContent: j.title }), h('table', {}, ...j.rows.map((r) => h('tr', {}, ...r.map((x) => h('td', { textContent: x }))))), h('div', { className: 'row' }, h('button', { className: 'go', textContent: 'Continuer', onclick: () => { e.hidden = true; $('view').focus(); } }), h('button', { textContent: 'Recommencer (R)', onclick: () => this.begin(this.startKey) }))); e.hidden = false; if (t.go) setTimeout(() => (e.hidden = true), 9000); }
  sheet() {
    const e = $('sheet'), s = this.s, c = this.ctl; if (!this.opt.sheet) { if (e.firstChild) e.replaceChildren(); return; } if (this.craft.jet) return this.advise(this.craft.sheet(this)); const n = this.flight.final, W = this.air.w, hp = s.hp / FT, da = hp + 118.8 * (s.tempK - 273.15 - (15 - 1.98 * hp / 1000)), lean = da > 3000, near = (v, t, k) => Math.abs(v - t) <= k, R = (l, v, ok) => [l, v, ok];
    const P = {
      ground: ['Avant le décollage', [R('Altitude-densité', `${Math.round(da / 100) * 100} ft`), R('Mélange', lean ? 'appauvrir un peu (J)' : 'plein riche', lean ? c.mixture < 0.97 : c.mixture > 0.97), R('Volets', '0 à 10°', c.flaps <= 10), R('Compensateur', 'neutre', Math.abs(c.trim) < 0.12), R('Frein de parc', c.parking ? 'serré, P' : 'desserré', !c.parking), R('Puis', 'plein gaz')]],
      takeoff: ['Décollage', [R('Gaz', 'à fond', c.throttle > 0.95), R('Axe', 'au palonnier'), R('Rotation', '55 kt', s.kias > 53), R('Ensuite', '74 kt')]],
      climb: ['Montée initiale', [R('Vitesse', '74 kt', near(s.kias, 74, 6)), R('Gaz', 'à fond', c.throttle > 0.95), R('Volets', 'rentrés', c.flaps === 0), R('Virage vent traversier', 'vers 700 ft sol')]],
      climbout: ['Montée', [R('Vitesse', '75 à 85 kt', s.kias > 72 && s.kias < 88), R('Mélange', lean ? 'appauvri' : 'riche', !lean || c.mixture < 0.97), R('Compensateur', 'T pour relâcher')]],
      cruise: ['Croisière', [R('Régime', '2200 à 2500 tr/min', s.rpm > 2150 && s.rpm < 2550), R('Mélange', lean ? 'appauvri' : 'riche', !lean || c.mixture < 0.97), R('Conservateur de cap', 'recaler sur le compas')]],
      descent: ['Descente', [R('Vitesse', 'sous 129 kt', s.kias < 129), R('Gaz', 'vers 2000 tr/min'), R('Mélange', 'enrichir en descendant')]],
      downwind: ['Vent arrière', [R('Hauteur', '1000 ft sol', near(s.agl / FT, 1000, 200)), R('Vitesse', '90 kt', near(s.kias, 90, 8)), R('Travers du seuil', '1500 tr/min'), R('Volets', '10° sous 110 kt', c.flaps >= 10)]],
      base: ['Étape de base', [R('Vitesse', '75 kt', near(s.kias, 75, 6)), R('Volets', '20°', c.flaps >= 20), R('Descente', 'environ 500 ft/min', s.vs < -250 && s.vs > -800)]],
      rollout: ['Roulage à l’atterrissage', [R('Gaz', 'ralenti', c.throttle < 0.05), R('Axe', 'au palonnier'), R('Freins', 'B, en douceur')]],
    };
    if (this.flight.phase === 'final' && n) { const r = relative(n.d, s.x, s.z), d = -r.along, want = n.d.h + 15 + d * Math.tan(n.d.glide * DEG), dh = (s.alt - 1.25 - want) / FT; P.final = [`Finale, piste ${n.d.name}`, [R('Seuil à', `${(d / NM).toFixed(1)} NM`), R('Vitesse', '65 kt', near(s.kias, 65, 5)), R('Volets', '30°', c.flaps === 30), R(`Plan de ${String(n.d.glide).replace('.', ',')}°`, Math.abs(dh) < 60 ? 'dessus' : `${Math.round(Math.abs(dh) / 10) * 10} ft trop ${dh > 0 ? 'haut' : 'bas'}`, Math.abs(dh) < 60), R('Axe', Math.abs(r.right) < 15 + d * 0.01 ? 'centré' : `${Math.round(Math.abs(r.right) / 10) * 10} m à ${r.right > 0 ? 'droite' : 'gauche'}`, Math.abs(r.right) < 15 + d * 0.01), R('Vent', `${String(Math.round(wrap360(W.windDir - variation(toLat(s.z), toLon(s.x))) / 10) * 10 || 360).padStart(3, '0')}° ${Math.round(W.windKt)} kt`)]]; }
    const v = this.cockpit.rx.nav1, l = v.loc; if (l && !l.back && !s.ground && Math.abs(wrap180(s.psi / DEG - v.s.course)) < 70 && v.s.gs && this.flight.phase !== 'climb' && (this.flight.phase !== 'final' || slant(v.s.gs?.at ?? v.s.at, this.cockpit.at) > 5.5)) {
      const d = this.cockpit.rx.dme, say = (x, a, b) => (Math.abs(x) < 0.25 ? 'centré' : x > 0 ? a : b); P.ils = [`Approche ${v.s.name.replace(/^(ILS \d+).*/, '$1')}`, [R('Axe', say(v.dev, 'à droite', 'à gauche'), Math.abs(v.dev) < 0.25), R('Plan', v.gs ? say(v.gsDev, 'au-dessus, garde le palier', 'au-dessous, descends') : 'pas encore reçu', v.gs ? Math.abs(v.gsDev) < 0.25 : undefined), R('Distance DME', d.nm == null ? 'pas de DME' : `${d.nm.toFixed(1)} NM`), R('Vitesse', '90 kt', near(s.kias, 90, 8)), R('Plan accroché', `${Math.round(s.gs * 101.27 * Math.tan(v.s.gs.angle * DEG) / 10) * 10} ft/min`)]];
    }
    const ap = this.cockpit.ap, g = this.cockpit.gps; if (ap.on) { const low = s.agl / FT < (P.ils || this.flight.phase === 'final' ? LIMITS.approach : LIMITS.other), q = P.ils ?? P[this.flight.phase] ?? P.cruise; if (low || s.kias < LIMITS.min || s.kias > LIMITS.max || c.flaps > LIMITS.flaps) q[1].push(R('Pilote automatique', low ? 'trop bas, débrayer (Z)' : c.flaps > LIMITS.flaps ? 'volets 10° au plus' : `${LIMITS.min} à ${LIMITS.max} kt`, false)); else if (ap.arm && ap.remind > 0 && !this.cockpit.nav.gps) q[1].push(R('Repère de cap', `sur ${String(Math.round(v.s?.type === 'ILS' ? wrap360(v.s.course - variation(v.s.lat, v.s.lon)) : this.cockpit.nav.obs) || 360).padStart(3, '0')}°, maintenant`, false)); }
    if (g && this.cockpit.nav.gps && !P.ils && /^(climbout|cruise|descent)$/.test(this.flight.phase)) { const q = P[this.flight.phase]; q[0] = `Vers ${g.name}`; q[1].unshift(R('Route', `${String(Math.round(g.mag) || 360).padStart(3, '0')}°, ${g.nm.toFixed(1)} NM`), R('Écart', near(g.xtk, 0, 200) ? 'sur la route' : `${(Math.abs(g.xtk) / NM).toFixed(1)} NM à ${g.xtk > 0 ? 'droite' : 'gauche'}`, near(g.xtk, 0, 200))); }
    this.advise(P.ils ?? P[this.flight.phase] ?? P.cruise);
  }
  advise(p) {
    const e = $('sheet'), key = JSON.stringify(p); if (key === this.sheetKey && e.firstChild) return; this.sheetKey = key; e.replaceChildren(h('h3', { textContent: p[0] }), h('ul', {}, ...p[1].map(([l, v, ok]) => h('li', {}, l, h('b', { className: ok == null ? '' : ok ? 'ok' : 'no', textContent: v })))));
  }
  loop(t) {
    requestAnimationFrame((q) => this.loop(q)); const raw = (t - this.last) / 1000, dt = clamp(raw, 0, 0.1); this.last = t; if (this.frozen) return; this.fps = lerp(this.fps, 1 / Math.max(raw, 0.004), 0.04); this.frame(this.paused ? 0 : dt, dt);
    if (this.opt.quality === 'auto' && !document.hidden && raw < 0.5) { this.slow = this.fps < 32 ? this.slow + dt : 0; this.quick = this.fps > 56 ? this.quick + dt : 0; const i = LEVELS.indexOf(this.level); if (this.slow > 3 && i > 0) { this.ceil = i - 1; this.setLevel(LEVELS[i - 1]); } else if (this.quick > 8 && i < Math.min(2, this.ceil ?? 2)) this.setLevel(LEVELS[i + 1]); }
  }
  frame(dt, wall) {
    const s = this.s, W = this.air.w, v = this.view; if (dt > 0 && !this.crashed) this.step(dt); else if (!this.started || this.paused) this.air.update(wall * 2); this.fit();
    // camera
    const H = this.head, k = 1 - Math.exp(-wall * 9); if (!this.paused && !this.external) { H.ty = clamp(H.ty - this.ctl.look.x * wall * 2.2, -2.6, 2.6); H.tp = clamp(H.tp - this.ctl.look.y * wall * 1.6, -1.2, 1.1); } H.yaw += (H.ty - H.yaw) * k; H.pitch += (H.tp - H.pitch) * k; H.fov += (H.tf - H.fov) * k;
    const at = new THREE.Vector3(s.x, s.alt, s.z), R = this.cockpit.root, near = v.nearCam, cam = v.cam; R.rotation.set(s.theta, -s.psi, -s.phi, 'YXZ'); R.updateMatrixWorld();
    if (this.external) { if (!this.started && !still) this.orbit.a += wall * 0.05; const o = this.orbit, a = o.a - s.psi, e = o.e; near.position.set(Math.sin(a) * Math.cos(e) * o.d, Math.sin(e) * o.d + 0.6, Math.cos(a) * Math.cos(e) * o.d); const y = this.world.height(at.x + near.position.x, at.z + near.position.z) + 1.1 - at.y; near.position.y = Math.max(near.position.y, y); near.up.set(0, 1, 0); near.lookAt(!this.started ? new THREE.Vector3(-Math.cos(a) * o.d * 0.2, 0.4, Math.sin(a) * o.d * 0.2) : (() => { const side = this.chart.open ? Math.min(0.9, $('map').offsetWidth / innerWidth) * 0.384 * near.aspect * o.d : 0; return new THREE.Vector3(Math.cos(a) * side, 0.3 - (this.opt.hud && $('menu').hidden ? o.d * 0.09 : 0), -Math.sin(a) * side); })()); near.fov = 42; }
    else { const g = this.shake, q = this.opt.head && dt > 0; if (q) { const m = Math.min(wall, 0.05); this.sv ??= new THREE.Vector3(); this.sv.y += (-(s.nz * -1 - 1) * -0.0 - (Math.abs(s.nz) - 1) * 1.6 - g.y * 90 - this.sv.y * 13) * m; this.sv.x += (-s.ny * 1.2 - g.x * 90 - this.sv.x * 13) * m; this.sv.z += (s.nx * 0.9 - g.z * 90 - this.sv.z * 13) * m; g.addScaledVector(this.sv, m); g.clampLength(0, 0.05); } const lean = smooth(0.6, 2.0, Math.abs(H.yaw)); near.position.copy(this.cockpit.eye).sub(this.cockpit.cg).add(new THREE.Vector3(-Math.sign(H.yaw) * lean * 0.06, 0, 0)).add(g).applyMatrix4(R.matrixWorld); near.quaternion.copy(R.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(H.pitch, H.yaw, 0, 'YXZ'))); near.fov = this.opt.fov * H.fov; }
    near.updateProjectionMatrix(); cam.fov = near.fov; cam.aspect = near.aspect; cam.updateProjectionMatrix(); cam.position.copy(near.position).add(at); cam.quaternion.copy(near.quaternion);
    // world
    const vel = { x: s.ve, y: s.vs * 0.00508, z: -s.vn }; if (!this.sunT || (this.sunT += wall) > 0.25) { this.sunT = 1e-6; this.sunGoal = this.world.sunlight(at); } this.sun += ((this.sunGoal ?? 1) - this.sun) * Math.min(1, wall * 2.5);
    const gy = this.world.height(s.x, s.z), d = U.uSunDir.value, up = s.alt - gy - 0.1, kx = Math.max(d.y, 0.1); U.uPlane.value.set(s.x - d.x / kx * up - cam.position.x, s.z - d.z / kx * up - cam.position.z, clamp(0.05 + up * 0.012, 0.05, 1.2), up < 130 && d.y > 0.03 && !this.craft.jet ? 0.8 * smooth(130, 50, up) : 0); U.uPlaneDir.value.set(Math.sin(s.psi), -Math.cos(s.psi));
    if (!this.frozen) this.world.stream.follow(s.x, s.z, wall); if (this.wx.mode === 'live' && this.region.homes.length > 1 && (this.skyT = (this.skyT ?? 0) + wall) > 20) { this.skyT = 0; if (this.near() !== this.sky) this.weather('live'); }      // the weather of the shore that comes nearer
    this.world.update(cam.position, this.date(), W, this.fresh ? 2 : wall, { budget: this.fresh ? 400 : this.paused ? 6 : 2, airspeed: vel }); if (this.fresh) this.fresh--;
    this.cockpit.update(s, wall, { qnh: W.qnh, exposure: this.world.exposure, night: U.uNight.value, temp: s.tempK - 273.15, date: this.date(), sunlight: this.sun, dt }, { controls: this.ctl, external: this.external, yoke: this.opt.yoke, dimmer: this.opt.dimmer }); v.render(this.world.exposure);
    // what is written over the picture
    if (!this.paused && this.hover && this.ptr && !this.external && !this.ctl.mouseYoke) { this.hover = false; this.tip(this.cockpit.pick(this.ptr.clientX / innerWidth * 2 - 1, 1 - this.ptr.clientY / innerHeight * 2)); } else if (this.external) this.tip(null);
    const room = innerWidth - (this.chart.open ? $('map').offsetWidth : 0), hud = this.external && this.opt.hud && this.started && $('menu').hidden; if (room !== this.room) { this.room = room; $('hud').style.setProperty('--room', (room > 420 ? room : innerWidth) + 'px'); } this.hud.update(wall, hud, room > 420 ? room : innerWidth); this.chart.update(dt || (this.paused ? 0 : wall));
    this.uiT = (this.uiT ?? 0) + wall; if (this.uiT > 0.2) { this.uiT = 0; this.sheet(); $('nums').innerHTML = this.opt.nums && !hud ? (this.craft.numbers?.(this) ?? [['IAS', s.kias, 'kt'], ['ALT', s.hp / FT + (this.cockpit.nav.qnh - 1013.25) * 27.3, 'ft'], ['CAP', wrap360(this.cockpit.mag), '°'], ['VZ', s.vs, ''], ['SOL', s.agl / FT - 4, 'ft'], ['RPM', s.rpm, ''], ['GAZ', this.ctl.throttle * 100, '%'], ['VOLETS', this.ctl.flaps, '°'], ['COMP', this.ctl.trim * 100, '']]).map(([l, x, u]) => `<div><span>${l}</span> ${Math.round(x)}${u}</div>`).join('') : ''; if ((this.chipT = (this.chipT ?? 0) + 1) % 50 === 0) this.chip(); const f = $('fps'); if (f) f.textContent = `${Math.round(this.fps)} images par seconde, niveau ${this.level}`; }
    this.sound.update(s, { paused: this.paused, volume: this.opt.volume, throttle: this.ctl.throttle, external: this.external, radio: [this.cockpit.rx.idents(), this.cockpit.nav.listen, this.cockpit.rx.marker, this.cockpit.sw.master && this.cockpit.sw.avionics], rain: W.rain, flaps: this.ctl.flaps });
  }
}

const app = new App();
// a new version of the page reloads it: put the pilot back where they were
const hot = window.claude?.hot; hot?.snapshot?.(() => { const s = app.s ?? {}; return app.started ? { craft: app.craft.id, region: app.region.id, start: app.startKey, offset: app.time.offset, real: app.time.real, wx: app.wx.mode, metar: app.wx.metar ?? null, air: app.air.target, fly: s.ground ? null : { lat: s.lat, lon: s.lon, alt: s.alt, hdg: s.psi / DEG, kcas: s.kias, flaps: app.ctl.flaps } } : {}; });
const resume = async (d) => { if (!d?.start) return; if (d.craft && d.craft !== app.craft.id) await app.choose(d.craft); const home = app.home(d.region); if (home && home !== app.region.id) await app.travel(home); app.time = { offset: d.offset, real: d.real }; app.wx = { mode: d.wx, metar: d.metar, text: 'Repris après la mise à jour de la page.' }; app.air.go(d.air, true); if (d.fly && !app.craft.jet) { const f = d.fly; app.starts.reprise = { label: 'Reprendre le vol', tag: 'avant la mise à jour', text: 'Même position, même vitesse.', at: () => ({ x: toX(f.lon), z: toZ(f.lat), alt: f.alt, hdg: f.hdg, kcas: clamp(f.kcas, 65, 115), flaps: f.flaps }) }; { const q = app.starts.reprise.at(); await app.world.ensure(q.x, q.z); } app.place('reprise'); } else { const k = app.key(d.start), q = app.starts[k].at(); await app.world.ensure(q.x, q.z); app.place(k); } app.openMenu(); };
// in an artifact, the state before an update is known at once: start in the same region. #alpes, #mediterranee, #salta in the address also choose one (#provence and #corse: their shore of it), #alpes,a320 the aeroplane too
const hash = location.hash.slice(1).split(',').filter(Boolean);
app.load(hot?.data?.region ?? (hash.find((v) => v !== 'a320') || undefined), hot?.data?.craft ?? (hash.includes('a320') ? 'a320' : undefined)).then(() => { $('load').classList.add('off'); setTimeout(() => ($('load').hidden = true), 900); window.sim = app; window.ready = true; if (hot?.ready) hot.ready(resume); else resume(hot?.data); }).catch((e) => { console.error(e); $('loadText').textContent = /webgl/i.test(String(e)) ? 'Ce navigateur n’ouvre pas WebGL 2, nécessaire à l’image.' : 'Le simulateur n’a pas démarré : ' + (e.message ?? e); window.ready = 'err'; });
