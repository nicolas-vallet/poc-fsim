import * as THREE from 'three';
import { bytesOf, textOf, inflate, bitmapOf, pixelsOf } from '../assets.js';
import { Catalog, unpackRelief } from './sources.js';
import { Atmosphere, U, celestial, CLOUD_TILE, sunTransmittance, E0 } from './atmosphere.js';
import { Terrain } from './terrain.js';
import { Scenery } from './scenery.js';
import { Airports } from './airport.js';
import { Rain } from './rain.js';
import { View } from './view.js';
import { groundNoise, cloudMap } from './noise.js';
import { setFrame, toLat, toLon, lerp, FT, KT, smooth, clamp, DEG } from '../geo.js';

const pause = () => new Promise((r) => setTimeout(r));

export class World {
  static async create(canvas) {
    const w = new World(); w.view = new View(canvas); w.noise = groundNoise(); U.uCloudMap.value = cloudMap();
    w.sky = new Atmosphere(w.view.r); w.rain = new Rain(); w.view.scene.add(w.sky.dome, w.rain.mesh);
    w.exposure = 0.3; w.time = 0; w.drift = new THREE.Vector2();
    return w;
  }
  /** Leave the current region, if any, and read another one from data/<id>/ */
  async load(id, progress) {
    const w = this, list = JSON.parse(textOf(id + '/catalog')), region = JSON.parse(textOf(id + '/region')), old = [w.terrain, w.scenery, w.airports]; let i = 0;
    for (const o of old) if (o) { w.view.scene.remove(o.group); o.dispose(); }
    w.terrain = w.scenery = w.airports = w.catalog = null; w.region = region; setFrame(region); U.uZB.value = region.haze;
    for (const d of list) {
      progress(i++ / (list.length + 4), { relief: 'Relief', image: 'Images satellite', cover: 'Nature du sol' }[d.layer]); await pause();
      if (d.layer === 'relief') d.data = unpackRelief(await inflate(await bytesOf(`${id}/${d.file}`)), d.width, d.height);
      else if (d.layer === 'image') { d.bitmap = await bitmapOf(`${id}/${d.file}`, 'image/webp'); const k = d.width > 2048 ? 0.5 : 1; d.pw = d.width * k; d.ph = d.height * k; d.pixels = pixelsOf(d.bitmap, d.pw, d.ph); }
      else { const px = pixelsOf(await bitmapOf(`${id}/${d.file}`, 'image/png')); d.data = new Uint8Array(d.width * d.height); for (let k = 0; k < d.data.length; k++) d.data[k] = px[k * 4]; }
    }
    progress(i++ / (list.length + 4), 'Pistes et sols'); await pause();
    w.catalog = new Catalog(list, JSON.parse(textOf(id + '/airports'))); w.catalog.region = region; w.catalog.preparePads();
    w.terrain = new Terrain(w.catalog, w.noise);
    progress(i++ / (list.length + 4), 'Décor'); await pause();
    w.scenery = new Scenery(w.catalog); w.airports = new Airports(w.catalog, w.noise);
    w.view.scene.add(w.terrain.group, w.airports.group, w.scenery.group); w.quality(w.level ?? 'moyenne'); w.seasonT = null; w.sky.key = '';
  }
  height(x, z) { return this.catalog.height(x, z); }
  /** Snow line of the day, between the middles of two months; none where the region gives none */
  season(date) {
    const day = Math.floor(date.getTime() / 864e5); if (day === this.seasonT) return; this.seasonT = day; const L = this.region.climate.snowline;
    const m = date.getUTCMonth() + (date.getUTCDate() - 15) / 30.5 + 12, line = L ? lerp(L[Math.floor(m) % 12], L[(Math.floor(m) + 1) % 12], m % 1) : 1e5;
    U.uSnow.value.set(line, L ? smooth(2300, 1300, line) : 0); this.scenery.season(line, U.uSnow.value.y);
  }
  quality(q) {
    this.level = q; if (!this.terrain) return;
    const v = this.view, [scale, cs, steps, smp, det, range, dens] = { basse: [0.7, 0.4, 20, 0, 1.7, 1800, 0.5], moyenne: [0.85, 0.5, 30, 4, 2.3, 3000, 0.8], haute: [1, 0.5, 44, 4, 3, 4200, 1], ultra: [1, 0.66, 72, 4, 3.8, 5600, 1.3] }[q];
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
    U.uWet.value = smooth(0.05, 0.4, w.rain);
    this.terrain.updateShade(U.uSunDir.value);
    this.pending = this.terrain.update(cam, budget) + this.scenery.update(cam, Math.max(1, budget >> 1));
    const want = this.sky.exposure(); this.exposure *= Math.pow(want / this.exposure, dt > 1 ? 1 : 1 - Math.exp(-dt / 1.2));
    const night = U.uNight.value, px = this.view.h * this.view.scale / (2 * Math.tan(this.view.cam.fov * DEG / 2));
    this.airports.update(cam, { n: -Math.cos(w.windDir * DEG) * w.windKt * KT, e: -Math.sin(w.windDir * DEG) * w.windKt * KT }, this.time, (1.1 + 2.6 * night) / this.exposure, px);
    this.rain.update(cam, airspeed ?? { x: 0, y: 0, z: 0 }, dt, w.rain * smooth(top, base, cam.y));
  }
  /** Direct light reaching a point: terrain and cloud shadows, for the cockpit */
  sunlight(p) {
    let s = this.terrain.shadeAt(p.x, p.z); const ground = this.height(p.x, p.z); if (p.y > ground + 600) s = 1;
    const c = U.uCloud.value; if (c.x > 0.01 && p.y < c.z) { const up = Math.max(0, c.y + 0.25 * (c.z - c.y) - p.y), d = U.uSunDir.value, k = Math.max(d.y, 0.12), t = U.uCloudMap.value.image, f = (v) => ((v % 1) + 1) % 1, u = f((p.x + d.x / k * up) / CLOUD_TILE + this.drift.x) * t.width | 0, v = f((p.z + d.z / k * up) / CLOUD_TILE + this.drift.y) * t.height | 0, n = t.data[(v * t.width + u) * 4] / 255; s *= 1 - 0.84 * smooth(1 - c.x, 1 - c.x + 0.28, n); }
    return s;
  }
}
