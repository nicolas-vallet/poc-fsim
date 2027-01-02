// What a region's file (data/<region>/region.json) means: its clock, its daylight, the places a flight may start from.
import { toX, toZ, NM, DEG, wrap360 } from './geo.js';
import { celestial } from './world/atmosphere.js';

/** All the files of a region. One that names `parts` joins other regions: their sources, aerodromes, beacons and starts come
 * with its own, in its frame, and its own sources lie under theirs. read(name): a file of data/, already parsed */
export function assemble(id, read) {
  const own = read(id + '/region'), ids = own.parts ?? [], parts = ids.map((p) => read(p + '/region')), all = [id, ...ids], from = (f) => all.flatMap((d) => read(`${d}/${f}`));
  const catalog = all.flatMap((dir) => read(dir + '/catalog').map((d) => ({ ...d, dir, group: `${dir}/${d.id.split('-')[1]}`, ...(dir !== id && !d.priority ? { priority: 0.5, wide: true, edge: 0.03 } : {}) })));
  const region = { ...own, zones: Object.assign({}, ...parts.map((p) => p.zones), own.zones), credits: [...new Set([...(own.credits ?? []), ...parts.flatMap((p) => p.credits ?? [])])],
    starts: [...own.starts.map((s) => ({ ...s, group: ids.length ? 'D’une rive à l’autre' : '' })), ...parts.flatMap((p) => p.starts.map((s) => ({ ...s, group: p.pick, tuned: p.radio })))],
    homes: (parts.length ? parts : [own]).map((p) => ({ id: p.id, name: p.name, lat: p.origin.lat, lon: p.origin.lon, start: p.start })) };
  return { region, catalog, airports: from('airports'), navaids: from('navaids') };
}

const clocks = new Map();
/** Local time minus UTC, in milliseconds, summer time included */
export function clock(date, tz) {
  let f = clocks.get(tz); if (!f) clocks.set(tz, (f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })));
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(date.getTime() / 1000) * 1000;
}
/** Local hours of sunrise and sunset on the day of `date` */
export function sunTimes(date, local, { lat, lon }) {
  const zero = date.getTime() - local.h * 3600e3, up = (h) => celestial(new Date(zero + h * 3600e3), lat, lon).sun.y > -0.0145; let rise = 7, set = 19;
  for (let h = 0.05; h < 24; h += 0.05) { const a = up(h - 0.05), b = up(h); if (!a && b) rise = h; if (a && !b) set = h; } return [rise, set];
}
/** The starts of the region. `at()` gives the place, in metres of the local frame; heights above sea level. */
export function situations(region, dirs) {
  const place = {
    piste: (d, s) => ({ x: d.x + d.ux * (25 - d.disp), z: d.z + d.uz * (25 - d.disp), hdg: d.hdg, flaps: s.flaps }),
    finale: (d, s) => { const m = s.nm * NM, g = d.glide; return { x: d.x - d.ux * m, z: d.z - d.uz * m, hdg: d.hdg, alt: d.h + 15 + m * Math.tan(g * DEG), kcas: s.kcas ?? 75, flaps: 10, gamma: -g }; },
    ventArriere: (d, s) => ({ x: d.x + d.ux * 1500 - d.uz * 1700 * s.side, z: d.z + d.uz * 1500 + d.ux * 1700 * s.side, hdg: wrap360(d.hdg + 180), alt: d.h + 305, kcas: 90 }),
    // on the axis of an ILS, level, below its glide path: what remains is to catch it
    ils: (d, s) => { const m = s.nm * NM, c = s.course == null ? d.hdg : s.course, a = c * DEG; return { x: d.x - Math.sin(a) * m + Math.cos(a) * (s.right ?? 0), z: d.z + Math.cos(a) * m + Math.sin(a) * (s.right ?? 0), hdg: c, alt: s.alt, kcas: s.kcas ?? 90 }; },
    vol: (d, s) => ({ x: toX(s.lon), z: toZ(s.lat), hdg: s.hdg, agl: s.agl, alt: s.alt, kcas: s.kcas }),
  };
  return Object.fromEntries(region.starts.map((s) => { const d = dirs.find((q) => q.ap.id === s.ap && q.name === s.rwy); return [s.id, { ...s, at: () => place[s.kind](d, s) }]; }));
}
