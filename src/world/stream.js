// Brings the data of a region in and out as the aeroplane moves: only what lies within reach is held in memory.
// Files of one zone (relief, picture, land cover) come together and go together. In flight the work is cut in
// slices of a few milliseconds, so that the picture does not stop.
import { bytesOf, inflate, bitmapOf, pixelsOf } from '../assets.js';
import { unpacking } from './sources.js';
import { toX, toZ } from '../geo.js';

const REACH = { wide: 75e3, zone: 32e3 }, DROP = 1.45;      // metres around the aeroplane; released beyond DROP times that
const rest = () => new Promise((r) => setTimeout(r));

export class Stream {
  /** open(source): makes what the picture needs of it, a generator ; change(groups): they have come, or gone ; all: hold everything at once */
  constructor(catalog, { open, close, change, all }) {
    Object.assign(this, { cat: catalog, open, close, change, all }); this.groups = []; this.dead = false; this.slice = 12; this.busy = null; this.t = 0;
    const by = new Map(); for (const s of catalog.sources) { const k = s.group ?? s.id; if (!by.has(k)) { const g = { id: k, list: [], on: false, wide: false }; by.set(k, g); this.groups.push(g); } by.get(k).list.push(s); s.on = false; }
    const order = { cover: 0, relief: 1, image: 2 }; for (const g of this.groups) { g.list.sort((a, b) => order[a.layer] - order[b.layer]); g.priority = Math.min(...g.list.map((s) => s.priority)); g.wide = g.priority < 1; }
    this.groups.sort((a, b) => a.priority - b.priority); catalog.sort();
  }
  far(g, x, z) { return g.priority ? Math.min(...g.list.map((s) => s.far(x, z))) : 0; }
  reach(g) { return this.all ? Infinity : g.wide ? REACH.wide : REACH.zone; }
  wanted(x, z, k = 1) { return this.groups.filter((g) => !g.on && this.far(g, x, z) < this.reach(g) * k && (g.sick ?? 0) < performance.now()).sort((a, b) => a.priority - b.priority || this.far(a, x, z) - this.far(b, x, z)); }
  /** Is everything there that says how the ground is at this place? */
  ready(x, z) { return this.groups.every((g) => g.on || this.far(g, x, z) > 0); }
  /** Runs a generator by slices */
  async run(gen) { let end = performance.now() + this.slice; for (;;) { const r = gen.next(); if (r.done) return r.value; if (performance.now() > end) { await rest(); if (this.dead) throw new Error('région quittée'); end = performance.now() + this.slice; } } }
  async bring(g, tell) {
    for (const s of g.list) {
      tell?.(s); const f = `${s.dir ?? ''}/${s.file}`; if (this.dead) throw new Error('région quittée');
      if (s.layer === 'relief') s.data = await this.run(unpacking(await inflate(await bytesOf(f)), s.width, s.height));
      else if (s.layer === 'image') { s.bitmap = await bitmapOf(f, 'image/webp'); await rest(); const k = s.width > 2048 ? 0.5 : 1; s.pw = Math.floor(s.width * k); s.ph = Math.floor(s.height * k); s.pixels = pixelsOf(s.bitmap, s.pw, s.ph); }
      else { const b = await bitmapOf(f, 'image/png'), W = s.width, H = s.height, d = new Uint8Array(W * H); for (let y = 0; y < H; y += 256) { const h = Math.min(256, H - y), px = pixelsOf(await createImageBitmap(b, 0, y, W, h), W, h); for (let i = 0, o = y * W; i < W * h; i++) d[o + i] = px[i * 4]; if (!this.all) await rest(); } b.close(); s.data = d; }
      await this.run(this.open(s)); await rest();
    }
    if (this.dead) throw new Error('région quittée'); g.on = true; for (const s of g.list) s.on = true; this.cat.sort(); this.change([g], true);
  }
  /** All that a flight starting here needs; waits for what was already coming */
  async ensure(x, z, tell) {
    while (this.busy) await this.busy; const was = this.slice; this.slice = 40;
    const work = (async () => { const todo = this.wanted(x, z), n = todo.reduce((k, g) => k + g.list.length, 0); let i = 0; for (const g of todo) await this.bring(g, (s) => tell?.(i++ / n, s)); this.release(x, z); })();
    this.busy = work.catch(() => {}).finally(() => { this.busy = null; this.slice = was; }); await work;
  }
  release(x, z) {
    const out = this.groups.filter((g) => g.on && this.far(g, x, z) > this.reach(g) * DROP); if (!out.length) return;
    for (const g of out) { g.on = false; for (const s of g.list) { s.on = false; s.data = s.pixels = null; } } this.cat.sort(); this.change(out, false); for (const g of out) for (const s of g.list) this.close(s);
  }
  /** Called at each frame of a flight */
  follow(x, z, dt) {
    this.t += dt; if (this.busy || this.t < 1) return; this.t = 0; this.release(x, z); const g = this.wanted(x, z)[0]; if (!g) return; this.slice = 5;
    this.busy = this.bring(g).catch((e) => { if (!this.dead) { console.error(e); g.sick = performance.now() + 20e3; } }).finally(() => { this.busy = null; });
  }
  /** Zones that hold an aerodrome */
  field(ap) { const r = ap.runways[0]; return this.ready(toX(r.a.lon), toZ(r.a.lat)) && this.ready(toX(r.b.lon), toZ(r.b.lat)); }
}
