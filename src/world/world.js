import * as THREE from 'three';
import { textOf } from '../assets.js';
import { assemble } from '../region.js';
import { Catalog } from './sources.js';
import { Stream } from './stream.js';
import { Sea } from './sea.js';
import { Boats } from './boats.js';
import { Atmosphere, U, celestial, CLOUD_TILE, sunTransmittance, E0 } from './atmosphere.js';
import { Terrain } from './terrain.js';
import { Scenery } from './scenery.js';
import { Airports } from './airport.js';
import { Stars } from './stars.js';
import { Rain } from './rain.js';
import { View } from './view.js';
import { Grass } from './grass.js';
import { groundNoise, rockTexture, cloudMap } from './noise.js';
import { setFrame, toLat, toLon, lerp, FT, KT, smooth, clamp, DEG } from '../geo.js';

const pause = () => new Promise((r) => setTimeout(r));

export class World {
  static async create(canvas) {
    const w = new World(); w.view = new View(canvas); w.noise = groundNoise(); w.rock = rockTexture(); U.uCloudMap.value = cloudMap(); w.sea = new Sea(); w.boats = new Boats(w.noise);
    w.sky = new Atmosphere(w.view.r); w.stars = new Stars(w.sky.stars); w.rain = new Rain(); w.view.scene.add(w.sky.dome, w.stars.mesh, w.rain.mesh, w.boats.group);
    w.exposure = 0.3; w.time = 0; w.drift = new THREE.Vector2();
    return w;
  }
  /** Leave the current region, if any, and read another one from data/<id>/ : its files, and the ground that is always there. `ensure` brings the rest */
  async load(id, progress) {
    const w = this, pack = assemble(id, (f) => JSON.parse(textOf(f))), region = pack.region;
    if (w.stream) w.stream.dead = true; if (w.terrain) { w.view.scene.remove(w.terrain.group, w.scenery.group, w.airports.whole); for (const o of [w.terrain, w.scenery, w.airports]) o.dispose(); }
    if (w.grass) { w.view.scene.remove(w.grass.mesh); w.grass.dispose(); w.grass = null; }
    w.region = region; w.navaids = pack.navaids; setFrame(region); U.uZB.value = region.haze; const cat = w.catalog = new Catalog(pack.catalog, pack.airports, region); cat.region = region;
    w.terrain = new Terrain(cat, w.noise, w.rock, w.view.r); w.scenery = null; w.fields = null;
    w.stream = new Stream(cat, { all: !region.parts, open: (s) => w.terrain.open(s), close: (s) => w.terrain.close(s), change: (g) => w.changed(g) });
    for (const g of w.stream.groups.filter((q) => !q.priority)) { let i = 0; await w.stream.bring(g, (s) => progress(0.5 * i++ / g.list.length, w.what(s))); }
    progress(0.5, 'Pistes et décor'); await pause(); cat.preparePads();
    w.scenery = new Scenery(cat); w.airports = new Airports(cat, w.noise, w.rock); w.grass = new Grass(cat); w.boats.region(region, cat, w.terrain);
    w.view.scene.add(w.terrain.group, w.airports.whole, w.scenery.group, w.grass.mesh); w.quality(w.level ?? 'moyenne'); w.seasonT = null; w.sky.key = '';
  }
  what(s) { return `${{ relief: 'Relief', image: 'Images satellite', cover: 'Nature du sol' }[s.layer]}, ${this.region.zones[s.id.split('-')[1]] ?? ''}`; }
  /** Everything that a flight from here shows at its start */
  async ensure(x, z, progress = () => {}) { await this.stream.ensure(x, z, (f, s) => progress(f, this.what(s))); this.fields = false; while (this.build()); this.scenery.reset(); }
  /** Zones have come or gone (stream.js) */
  changed(groups) { this.terrain.touch(groups); this.scenery?.touch(groups); if (this.grass) this.grass.at.x = 1e9; this.fields = true; this.onchange?.(); }
  /** Aerodromes whose ground has just come; true while some remain */
  build(slow = false) { const ok = (ap) => this.stream.field(ap); return this.airports.settle(ok, slow) || this.scenery.settle(ok, slow); }
  height(x, z) { return this.catalog.height(x, z); }
  /** Snow line of the day, between the middles of two months; none where the region gives none */
  season(date) {
    const day = Math.floor(date.getTime() / 864e5); if (day === this.seasonT) return; this.seasonT = day; const L = this.region.climate.snowline;
    const m = date.getUTCMonth() + (date.getUTCDate() - 15) / 30.5 + 12, line = L ? lerp(L[Math.floor(m) % 12], L[(Math.floor(m) + 1) % 12], m % 1) : 1e5;
    U.uSnow.value.set(line, L ? smooth(2300, 1300, line) * (this.region.climate.winter ?? 1) : 0); this.scenery.season(line, U.uSnow.value.y);
  }
  quality(q) {
    this.level = q; if (!this.terrain) return;
    const v = this.view, [scale, cs, steps, smp, det, range, dens, ao, shadow, grass] = { basse: [0.7, 0.4, 20, 0, 1.7, 1800, 0.5, false, 1024, 0], moyenne: [0.85, 0.5, 30, 4, 2.3, 3000, 0.8, true, 1536, 9000], haute: [1, 0.5, 42, 4, 3, 4200, 1, true, 2048, 20000], ultra: [1, 0.66, 64, 4, 3.8, 5600, 1.3, true, 3072, 36000] }[q];
    v.ao = ao; v.shadowSize = shadow; this.grass.count(grass);
    v.scale = scale; v.cloudScale = cs; v.cloudU.uSteps.value = steps; v.samples = smp; this.terrain.detail = det; this.scenery.range = range; if (this.scenery.density !== dens) { this.scenery.density = dens; this.scenery.reset(); }
  }
  /** cam: THREE.Vector3 world metres; date; weather state; dt seconds */
  update(cam, date, w, dt, { budget = 2, airspeed = null } = {}) {
    this.season(date); this.time += dt; U.uTime.value = this.time;
    const c = this.celestial = celestial(date, toLat(cam.z), toLon(cam.x));
    this.sky.update({ sun: c.sun, moon: c.moon, moonPhase: c.phase, alt: cam.y, visibility: w.visibility, lst: c.lst, lat: toLat(cam.z) * DEG, cover: w.cover });
    const base = this.region.elev + w.baseFt * FT, top = base + Math.max(300, w.thickFt * FT), a = (w.windDir + 25) * DEG;
    U.uCloud.value.set(w.cover < 0.03 ? 0 : w.cover * 1.02, base, top, 1); this.view.cloudU.uFlat.value = smooth(0.8, 1, w.cover); U.uCirrus.value = w.cirrus;
    const s = w.windKt * KT * 1.5 * dt / CLOUD_TILE; this.drift.x = (this.drift.x + Math.sin(a) * s) % 1; this.drift.y = (this.drift.y - Math.cos(a) * s) % 1; U.uCloudOff.value.copy(this.drift);
    const mu = U.uSunDir.value.y, isMoon = U.uSunDir.value.equals(U.uMoonDir.value), T = sunTransmittance((base + top) / 2, mu, U.uBM.value); this.view.cloudU.uCloudSun.value.setRGB(...T.map((t, i) => t * (isMoon ? U.uMoonLit.value : E0[i] * smooth(-0.05, 0.0, mu))));
    U.uWet.value = smooth(0.05, 0.4, w.rain); U.uOver.value = smooth(0.72, 0.97, w.cover) * smooth(top, base, cam.y);
    const gy = this.height(cam.x, cam.z); this.view.agl = cam.y - gy; this.view.groundY = gy; if (this.view.agl < 60) U.uPlane.value.w = 0;      // near the ground the shadow maps draw the aeroplane's shadow
    if (this.fields && !(this.slow = ((this.slow ?? 0) + 1) % 8)) this.fields = this.build(true);
    this.sea.update(cam, w, dt); this.terrain.updateShade(U.uSunDir.value);
    this.pending = this.terrain.update(cam, budget) + this.scenery.update(cam, Math.max(1, budget >> 1));
    const want = this.sky.exposure() * this.meter(); this.exposure *= Math.pow(want / this.exposure, dt > 1 ? 1 : 1 - Math.exp(-dt / 1.2));
    const night = U.uNight.value, px = this.view.h * this.view.scale / (2 * Math.tan(this.view.cam.fov * DEG / 2));
    this.airports.update(cam, { n: -Math.cos(w.windDir * DEG) * w.windKt * KT, e: -Math.sin(w.windDir * DEG) * w.windKt * KT }, this.time, { px, high: this.view.h * this.view.scale, night, exposure: this.exposure });
    this.boats.update(cam, date, { px, high: this.view.h * this.view.scale, night, exposure: this.exposure }, this.sea, dt);
    this.stars.update(this.view.h * this.view.scale, this.exposure);
    this.grass.update(cam, this.view.agl, w, px); this.rain.update(cam, airspeed ?? { x: 0, y: 0, z: 0 }, dt, w.rain * smooth(top, base, cam.y));
  }
  /** What the picture really holds corrects the exposure computed from the light: facing a low sun, over snow, under cloud */
  meter() { const l = this.view.lum; if (l == null) return 1; const k = 0.27 / (2 ** l * this.sky.exposure()); return clamp(Math.pow(k, 0.72), 0.05, 1 + 0.5 * (1 - U.uNight.value)); }
  /** Direct light reaching a point: terrain and cloud shadows, for the cockpit */
  sunlight(p) {
    let s = this.terrain.shadeAt(p.x, p.z); const ground = this.height(p.x, p.z); if (p.y > ground + 600) s = 1;
    const c = U.uCloud.value; if (c.x > 0.01 && p.y < c.z) { const up = Math.max(0, c.y + 0.25 * (c.z - c.y) - p.y), d = U.uSunDir.value, k = Math.max(d.y, 0.12), t = U.uCloudMap.value.image, f = (v) => ((v % 1) + 1) % 1, u = f((p.x + d.x / k * up) / CLOUD_TILE + this.drift.x) * t.width | 0, v = f((p.z + d.z / k * up) / CLOUD_TILE + this.drift.y) * t.height | 0, n = t.data[(v * t.width + u) * 4] / 255; s *= 1 - 0.84 * smooth(1 - c.x, 1 - c.x + 0.28, n); }
    return s;
  }
}
