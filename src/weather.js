// Weather: live when the page may reach Open-Meteo, a pasted METAR, a preset, or the usual weather of
// the season in the region. Whatever the origin, it becomes the same state, and changes come in gradually.
import { clamp, lerp, smooth, DEG, FT, KT, wrap180, hash } from './geo.js';

// wind in degrees true (from) and knots; cloud base in feet above the region's main airport; cover 0..1
const mk = (o) => ({ windDir: 50, windKt: 6, gustKt: 0, tempC: 20, dewC: 10, qnh: 1015, visibility: 40000, cover: 0.3, baseFt: 5000, thickFt: 3500, cirrus: 0.2, rain: 0, ...o });
export const PRESETS = {
  clair: { label: 'Ciel clair, air calme', w: mk({ windDir: 40, windKt: 4, tempC: 18, cover: 0.05, cirrus: 0.15, visibility: 70000, qnh: 1018 }) },
  cumulus: { label: 'Cumulus de beau temps', w: mk({ windDir: 60, windKt: 8, tempC: 24, cover: 0.38, baseFt: 4800, thickFt: 3600, cirrus: 0.25, visibility: 45000 }) },
  travers: { label: 'Vent de travers, rafales', w: mk({ windDir: 290, windKt: 15, gustKt: 23, tempC: 21, cover: 0.25, baseFt: 6500, thickFt: 2200, cirrus: 0.4, visibility: 50000, qnh: 1009 }) },
  bas: { label: 'Plafond bas, pluie fine', w: mk({ windDir: 130, windKt: 7, tempC: 15, dewC: 13, cover: 0.97, baseFt: 1400, thickFt: 2600, cirrus: 0, rain: 0.35, visibility: 7000, qnh: 1019 }) },
  orage: { label: 'Orage d’été', w: mk({ windDir: 200, windKt: 18, gustKt: 31, tempC: 24, dewC: 19, cover: 0.72, baseFt: 3200, thickFt: 15000, cirrus: 0.5, rain: 0.8, visibility: 11000, qnh: 1007 }) },
  brume: { label: 'Brume du matin', w: mk({ windDir: 20, windKt: 2, tempC: 11, dewC: 10, cover: 0.1, baseFt: 9000, thickFt: 1500, cirrus: 0.3, visibility: 4500, qnh: 1020 }) },
};
/** Usual weather of the month and hour in a region (data/<region>/region.json). Not an observation. */
export function season(date, { climate: { tmax: TMAX, tmin: TMIN, wet: WET, windDir }, origin }) {
  const l = new Date(date.getTime() + (origin.lon / 15 + 1.366) * 3600e3), m = l.getUTCMonth(), h = l.getUTCHours() + l.getUTCMinutes() / 60, wet = WET[m];      // hottest 1 h 20 after the sun is highest, at 15.5
  const day = Math.exp(-(((h - 15.5 + 24) % 24 > 12 ? (h - 15.5 + 24) % 24 - 24 : (h - 15.5 + 24) % 24) ** 2) / 40), conv = smooth(10, 16, h) * smooth(22, 18, h);
  return mk({ windDir: windDir + 20 * conv, windKt: 2 + 6 * conv, tempC: lerp(TMIN[m], TMAX[m], day), dewC: lerp(2, 16, wet), cover: 0.10 + 0.32 * wet * (0.5 + conv * 0.9), baseFt: lerp(7500, 4300, wet), thickFt: lerp(1500, 5200, wet * conv), cirrus: 0.15 + 0.2 * wet, visibility: lerp(60000, 38000, wet), qnh: lerp(1018, 1012, wet) });
}

export async function live({ lat, lon }) {
  const q = 'temperature_2m,dew_point_2m,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover_low,cloud_cover_mid,cloud_cover_high,visibility,precipitation';
  const c = new AbortController(), t = setTimeout(() => c.abort(), 6000);
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=${q}&wind_speed_unit=kn&timezone=UTC`, { signal: c.signal, referrerPolicy: 'no-referrer' });
    const d = (await r.json()).current, low = d.cloud_cover_low / 100, mid = d.cloud_cover_mid / 100, spread = Math.max(0, d.temperature_2m - d.dew_point_2m);
    return { time: d.time + 'Z', w: mk({ windDir: d.wind_direction_10m, windKt: d.wind_speed_10m, gustKt: d.wind_gusts_10m > d.wind_speed_10m + 8 ? d.wind_gusts_10m : 0, tempC: d.temperature_2m, dewC: d.dew_point_2m, qnh: d.pressure_msl, visibility: clamp(d.visibility ?? 40000, 800, 80000), cover: Math.max(low, mid * 0.7), baseFt: low > 0.1 ? clamp(spread * 400, 500, 9000) : 9000, thickFt: 1500 + 4500 * low, cirrus: d.cloud_cover_high / 100, rain: clamp(d.precipitation / 4, 0, 1) }) };
  } finally { clearTimeout(t); }
}

/** METAR of any field of the region, e.g. « SASA 011400Z 05008KT 9999 SCT040 24/14 Q1014 » */
export function parseMetar(text) {
  const s = ' ' + text.toUpperCase().replace(/=/g, ' ').replace(/\s+/g, ' ') + ' ', w = mk({ cover: 0.03, cirrus: 0.1, windKt: 0, baseFt: 6000 }), g = (re) => s.match(re); let ok = 0, m;
  if ((m = g(/ (\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?(KT|MPS) /))) { const k = m[4] === 'MPS' ? 1.94384 : 1; w.windDir = m[1] === 'VRB' ? 50 : +m[1]; w.windKt = m[2] * k; w.gustKt = m[3] ? m[3] * k : 0; ok++; }
  if (/ CAVOK /.test(s)) { w.visibility = 50000; ok++; } else if ((m = g(/ (\d{4})(?:NDV)? (?!\d{4}\/)/))) { w.visibility = +m[1] >= 9999 ? 35000 : Math.max(200, +m[1]); ok++; }
  const k = { FEW: 0.2, SCT: 0.42, BKN: 0.72, OVC: 1 };
  for (const c of s.matchAll(/ (FEW|SCT|BKN|OVC)(\d{3})(CB|TCU)?(?= )/g)) { const ft = c[2] * 100; if (ft > 18000) w.cirrus = Math.max(w.cirrus, k[c[1]]); else if (k[c[1]] > w.cover) { w.cover = k[c[1]]; w.baseFt = Math.max(300, ft); w.thickFt = c[3] === 'CB' ? 16000 : c[3] ? 9000 : c[1] === 'OVC' ? 2600 : 3000; } }
  if ((m = g(/ (M?\d{2})\/(M?\d{2}) /))) { const t = (v) => +v.replace('M', '-'); w.tempC = t(m[1]); w.dewC = t(m[2]); ok++; }
  if ((m = g(/ Q(\d{4}) /))) { w.qnh = +m[1]; ok++; } else if ((m = g(/ A(\d{4}) /))) { w.qnh = m[1] / 100 * 33.8639; ok++; }
  if ((m = g(/ ([-+]?)(?:VC)?(?:SH|TS|FZ)?(RA|DZ)[A-Z]* /))) w.rain = m[2] === 'DZ' ? 0.2 : { '-': 0.3, '': 0.6, '+': 1 }[m[1]];
  const icao = s.match(/^ (?:METAR |SPECI )?(?:COR )?([A-Z]{4}) /)?.[1];
  return ok >= 2 ? { w, icao } : null;
}

export class Air {
  constructor() { this.w = mk({}); this.target = this.w; this.g = [0, 0, 0]; this.out = { n: 0, e: 0, d: 0 }; this.t = 0; }
  go(w, now = false) { this.target = { ...w }; if (now) this.w = { ...w }; }
  update(dt) {
    const k = 1 - Math.exp(-dt / 9), w = this.w, t = this.target;
    for (const q in t) if (q === 'windDir') w.windDir += wrap180(t.windDir - w.windDir) * k; else if (q === 'visibility') w[q] = Math.exp(lerp(Math.log(w[q]), Math.log(t[q]), k)); else w[q] = lerp(w[q], t[q], k);
  }
  /** Mean wind, where the air goes (m/s north, east), height above ground in metres */
  mean(agl) {
    const w = this.w, h = Math.max(agl, 1), s = w.windKt * KT * clamp(Math.log(h / 0.05) / Math.log(10 / 0.05), 0.35, 1.75) * (1 + 0.5 * smooth(300, 2500, h)), a = (w.windDir + 35 * smooth(50, 1500, h)) * DEG;
    return [-Math.cos(a) * s, -Math.sin(a) * s];
  }
  /** Full air motion at the aeroplane: wind, gusts, thermals, and air pushed up or down by the slopes */
  at(x, z, agl, tas, dt, ground, sun) {
    this.t += dt; const w = this.w, m = this.mean(agl), sp = Math.hypot(m[0], m[1]), gust = Math.max(0, w.gustKt - w.windKt) * KT;
    const near = smooth(0, 25, agl) * (1 - 0.5 * smooth(600, 2500, agl)), heat = Math.max(0, sun) * (1 - 0.7 * w.cover) * smooth(6, 24, w.tempC) * 1.1 + w.rain * 1.5;
    const sigma = (0.10 * sp + 0.55 * gust * 0.5 + 0.35 * heat) * (0.35 + 0.65 * near), L = clamp(agl * 1.2, 30, 500), a = Math.exp(-Math.max(tas, 12) * dt / L), q = Math.sqrt(1 - a * a) * sigma;
    for (let i = 0; i < 3; i++) this.g[i] = this.g[i] * a + q * (Math.random() + Math.random() + Math.random() - 1.5) * 2;
    if (!this.slopeT || this.t > this.slopeT) { this.slopeT = this.t + 0.2; const r = 500, gx = (ground(x + r, z) - ground(x - r, z)) / (2 * r), gz = (ground(x, z + r) - ground(x, z - r)) / (2 * r); this.up = (m[1] * gx - m[0] * gz) * Math.exp(-agl / 900) * 0.8; this.therm = this.thermal(x, z, agl) * heat * 0.75; }
    const o = this.out, s = smooth(2, 40, agl); this.upS = lerp(this.upS ?? 0, this.up + this.therm, 1 - Math.exp(-dt / 0.6));
    o.n = m[0] + this.g[0]; o.e = m[1] + this.g[1]; o.d = -(this.upS * s + this.g[2] * 0.6 * s); o.mn = m[0]; o.me = m[1]; return o;
  }
  thermal(x, z, agl) {      // bumps of warm air a kilometre across, drifting with the wind
    const m = this.mean(500), u = (x - m[1] * this.t) / 900, v = (z + m[0] * this.t) / 900, i = Math.floor(u), j = Math.floor(v), f = (a) => a * a * (3 - 2 * a), a = f(u - i), b = f(v - j), h = (p, q) => hash(p, q, 91);
    const n = lerp(lerp(h(i, j), h(i + 1, j), a), lerp(h(i, j + 1), h(i + 1, j + 1), a), b), top = this.w.baseFt * FT + 300;
    return ((n - 0.5) * 3.2 + Math.max(0, n - 0.72) * 9) * smooth(20, 250, agl) * smooth(top * 1.15, top * 0.8, agl);
  }
}
