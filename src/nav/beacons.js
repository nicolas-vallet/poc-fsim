// Radio beacons and what reaches the aeroplane from them: line of sight over the real relief, and the shape of each beam.
// Local frame: metres east (x), up (y), south (z). Angles in degrees.
import { toX, toZ, clamp, wrap180, wrap360, DEG, NM, smooth } from '../geo.js';

const WAVE = { VOR: 2.65, ILS: 2.7, GS: 0.9, DME: 0.29, NDB: 800, MARKER: 4 };      // wavelengths, metres
const BEND = 2 * 6371000 * 4 / 3;      // twice the Earth's radius as radio waves see it, bent by the air

/** Beacons of a region, placed in the local frame. ground(x, z): height of the land, or null where it is not known. */
export function prepare(list, ground, dirs = []) {
  const put = (b, up) => { const x = toX(b.lon), z = toZ(b.lat), g = ground(x, z); return { x, z, y: Math.max(b.elev ?? -1e3, g ?? b.elev ?? 0) + up }; };
  return list.map((b) => {
    const s = { ...b, seat() { const again = (o, c, up) => { if (o) o.at = put(c, up); }; again(s, b, b.type === 'NDB' ? 10 : 6); if (b.type === 'ILS') { again(s.gs, { ...b.gs, elev: undefined }, 0); again(s.dme, b.dme, 6); } }, at: put(b, b.type === 'NDB' ? 10 : 6) };
    if (b.type !== 'ILS') return s;
    const d = s.dir = dirs.find((q) => q.ap.id === b.ap && q.name === b.rwy); s.name = `ILS ${b.rwy} ${d?.ap.name ?? b.ap}`; s.half = (b.width ?? 4) / 2;
    if (d) {       // the beam is 210 m wide at the threshold; its axis passes there, unless it is offset on purpose
      const dx = s.at.x - d.x, dz = s.at.z - d.z, to = wrap360(Math.atan2(dx, -dz) / DEG); if (Math.abs(wrap180(to - b.course)) < 1.5) s.course = to;
      if (!b.width) s.half = clamp(Math.atan(105 / Math.hypot(dx, dz)) / DEG, 1.5, 3);
    }
    if (b.gs) s.gs = { ...b.gs, at: put({ ...b.gs, elev: undefined }, 0) }; if (b.dme) s.dme = { ...b.dme, at: put(b.dme, 6) };
    return s;
  });
}

/** Loss in dB over the worst ridge between two points (knife edge, ITU-R P.526). Zero when the way is clear. */
export function shadow(a, p, ground, wave) {
  const dx = p.x - a.x, dz = p.z - a.z, d = Math.hypot(dx, dz); if (d < 400) return 0;
  const n = Math.round(clamp(d / 200, 12, 240)); let worst = -9;
  for (let i = 1; i < n; i++) {
    const t = i / n, d1 = d * t, d2 = d - d1; if (d1 < 200 || d2 < 120) continue;      // the clearing round the aerial, and the aeroplane's own place
    const over = (ground(a.x + dx * t, a.z + dz * t) ?? 0) - (a.y + (p.y - a.y) * t - d1 * d2 / BEND), v = over * Math.sqrt(2 * d / (wave * d1 * d2)); if (v > worst) worst = v;
  }
  return worst < -0.78 ? 0 : 6.9 + 20 * Math.log10(Math.hypot(worst - 0.1, 1) + worst - 0.1);
}
/** Strength above what the receiver needs, in dB */
export function margin(type, from, range, p, ground) {
  const d = Math.max(50, Math.hypot(p.x - from.x, p.y - from.y, p.z - from.z)), free = 6 + 20 * Math.log10(range * NM / d);
  return type === 'NDB' ? free - Math.max(0, d / (range * NM) - 1) * 12 : free - shadow(from, p, ground, WAVE[type]);      // long waves follow the ground
}

/** Small steady bends of a beam, from echoes on the relief: the same at the same place. About -1..1 */
const bends = (x, z, k) => 0.6 * Math.sin(x / 410 + k) * Math.sin(z / 530 - k) + 0.4 * Math.sin((x + z) / 1700 + 2 * k);

/** VOR: radial, needle (±10° full scale, positive: needle to the right), 1 TO, 2 FROM, 0 flag */
export function vor(s, p, obs) {
  const dx = p.x - s.at.x, dz = p.z - s.at.z, d = Math.hypot(dx, dz), up = Math.atan2(p.y - s.at.y, d) / DEG;
  const cone = smooth(45, 62, up), radial = wrap360(Math.atan2(dx, -dz) / DEG - s.var + 0.5 * bends(p.x, p.z, s.mhz) + cone * 25 * bends(p.x * 4, p.z * 4, 1));
  let dev = wrap180(obs - radial), to = 2; const side = Math.abs(dev); if (side > 90) { dev = -wrap180(dev + 180); to = 1; }
  if (up > 60 || Math.abs(side - 90) < 4) to = 0;            // overhead, or abeam: neither TO nor FROM
  return { radial, to, dev: dev / 10 };
}
/** Localizer: needle in full scales, positive to the right when the runway axis is on the right of a pilot on the front course */
export function localizer(s, p) {
  const c = s.course * DEG, ux = Math.sin(c), uz = -Math.cos(c), dx = p.x - s.at.x, dz = p.z - s.at.z, along = -(dx * ux + dz * uz), right = -dx * uz + dz * ux, off = Math.atan2(right, Math.abs(along)) / DEG, d = Math.hypot(dx, dz);
  const side = Math.abs(off), ok = side < (s.sector ?? (d < 17 * NM ? 35 : 10)) && (along > 0 || d < 10 * NM) && p.y - s.at.y < Math.max(900, d * 0.25);      // behind the aerial: the weaker back course, needle reversed for whoever flies it inbound
  return { ok, back: along < 0, off, dev: -(off + 0.03 * s.half * bends(p.x, p.z, s.mhz)) / s.half };
}
/** Glide path of a null-reference aerial: needle in full scales, positive upwards. The same sum gives the false path, reversed, at three times the angle. */
export function glide(s, p) {
  const g = s.gs, c = s.course * DEG, dx = p.x - g.at.x, dz = p.z - g.at.z, d = Math.hypot(dx, dz), e = Math.atan2(p.y - g.at.y, d) / DEG, k = e / g.angle * Math.PI / 2, off = Math.abs(Math.atan2(-dx * -Math.cos(c) + dz * Math.sin(c), -(dx * Math.sin(c) - dz * Math.cos(c))) / DEG);
  return { ok: off < 8 + (d < 1500 ? 20 : 0) && e > 0.3 && Math.abs(Math.sin(k)) > 0.25, angle: e, dev: 2.65 * Math.cos(k) };
}
/** Marker beacon: a fan pointing up, narrow along the approach and wide across it */
export function overMarker(s, p) {
  const c = s.course * DEG, dx = p.x - s.at.x, dz = p.z - s.at.z, h = p.y - s.at.y, along = Math.abs(dx * Math.sin(c) - dz * Math.cos(c)), across = Math.abs(dx * Math.cos(c) + dz * Math.sin(c)), k = s.kind === 'O' ? 1 : 0.5;
  return h > 0 && h < 1800 && along < k * (90 + h * 0.55) && across < k * (250 + h * 1.3);
}
export const bearing = (s, p) => wrap360(Math.atan2(s.at.x - p.x, -(s.at.z - p.z)) / DEG);
export const slant = (at, p) => Math.hypot(at.x - p.x, at.y - p.y, at.z - p.z) / NM;
